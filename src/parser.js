// A .env parser that follows the syntax shared by the common loaders
// (dotenv for Node, vlucas/phpdotenv for Laravel, python-dotenv, Docker
// Compose):
//
//   KEY=value                 unquoted, trailing " # comment" removed
//   export KEY=value          optional "export " prefix
//   KEY="a\nb ${OTHER}"       double quotes: escapes and ${VAR} expansion,
//                             may span several lines
//   KEY='literal $x \n'       single quotes: taken literally, may span lines
//   KEY=`literal`             backticks: taken literally
//   # comment                 full-line comment
//
// The parser never throws. Problems are returned as issues with a line
// number, and messages never include values, because values are secrets.

export const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

// "\$" in double quotes is a literal dollar sign that must survive ${VAR}
// expansion, so it is held as a private-use character until then.
const LITERAL_DOLLAR = '\u{E000}';
const DOUBLE_QUOTE_ESCAPES = { n: '\n', r: '\r', t: '\t', f: '\f', v: '\v', '"': '"', '\\': '\\', $: LITERAL_DOLLAR };
const QUOTES = new Set(['"', "'", '`']);
const ASSIGNMENT_LINE = /^[ \t]*(export[ \t]+)?[A-Z_][A-Z0-9_]*[ \t]*=/;

function issue(level, code, line, message, key) {
  return key === undefined ? { level, code, line, message } : { level, code, line, message, key };
}

/**
 * Reads a quoted value that starts right after the opening quote.
 * Returns { value, rest, endIndex, closed } where endIndex is the index of
 * the line holding the closing quote.
 */
function readQuoted(lines, startIndex, firstChunk, quote) {
  let buf = firstChunk;
  let index = startIndex;
  let value = '';
  for (;;) {
    for (let j = 0; j < buf.length; j++) {
      const c = buf[j];
      if (quote === '"' && c === '\\' && j + 1 < buf.length) {
        const next = buf[j + 1];
        value += next in DOUBLE_QUOTE_ESCAPES ? DOUBLE_QUOTE_ESCAPES[next] : `\\${next}`;
        j++;
        continue;
      }
      if (c === quote) {
        return { value, rest: buf.slice(j + 1), endIndex: index, closed: true };
      }
      value += c;
    }
    if (index + 1 >= lines.length) return { value, rest: '', endIndex: index, closed: false };
    // A forgotten closing quote would swallow the rest of the file. Stop at
    // a line that looks like the next assignment (PEM and JSON lines do not).
    if (ASSIGNMENT_LINE.test(lines[index + 1])) return { value, rest: '', endIndex: index, closed: false };
    index++;
    buf = lines[index];
    value += '\n';
  }
}

/**
 * Expands ${NAME}, ${NAME:-default} (default when unset or empty) and
 * ${NAME-default} (default only when unset) using keys defined earlier in
 * the file, as Docker Compose does. A hyphen ends the name, so ${A-B} is A
 * with the default B, not a variable called "A-B".
 */
function expand(value, defined) {
  const refs = [];
  const unresolved = [];
  const out = value.replace(/\$\{([A-Za-z_][A-Za-z0-9_.]*)(?:(:?)-([^}]*))?\}/g, (match, name, colon, fallback) => {
    refs.push(name);
    const current = defined.get(name);
    if (fallback !== undefined && (current === undefined || (colon === ':' && current === ''))) return fallback;
    if (current === undefined) unresolved.push(name);
    return current ?? '';
  });
  return { value: out, refs, unresolved };
}

/**
 * Parses .env text. Returns { entries, issues }.
 *
 * entry: { key, value, line, endLine, quote, exported, comment, refs, unresolved }
 *   value       the value after unquoting, escapes and ${VAR} expansion
 *   quote       '"', "'", '`' or null
 *   comment     the inline comment after the value, without "#"
 *   unresolved  ${VAR} references to keys not defined earlier in the file
 *
 * issue: { level: 'error' | 'warning', code, line, message, key? }
 */
export function parseEnv(source) {
  const text = String(source ?? '').replace(/^\u{FEFF}/u, '');
  const lines = text.split(/\r\n|\n|\r/);
  const entries = [];
  const issues = [];
  const defined = new Map();

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const line = lines[i].replace(/^[ \t]+/, '');
    if (line.trim() === '' || line.startsWith('#')) continue;

    let rest = line;
    let exported = false;
    const exportPrefix = /^export[ \t]+/.exec(rest);
    if (exportPrefix) {
      exported = true;
      rest = rest.slice(exportPrefix[0].length);
    }

    const eq = rest.indexOf('=');
    if (eq === -1) {
      // The line is not echoed: a line without "=" may be a pasted secret.
      if (exported && KEY_PATTERN.test(rest.trim())) {
        issues.push(issue('warning', 'syntax', lineNo, '"export NAME" without a value; most loaders ignore this line'));
      } else {
        issues.push(issue('error', 'syntax', lineNo, 'Not a KEY=value line (missing "=")'));
      }
      continue;
    }

    const rawKey = rest.slice(0, eq);
    const key = rawKey.trim();
    if (!KEY_PATTERN.test(key)) {
      issues.push(issue('error', 'syntax', lineNo, 'Invalid variable name: use letters, digits and underscores, not starting with a digit'));
      continue;
    }
    const spaced = /^[ \t]+(.*)$/.exec(rest.slice(eq + 1));
    if (/[ \t]$/.test(rawKey) || (spaced && spaced[1] !== '' && !spaced[1].startsWith('#'))) {
      issues.push(issue('warning', 'spaces-around-equals', lineNo, `Spaces around "=" for ${key}; Docker --env-file and some loaders keep them as part of the name or value`, key));
    }
    if (/[.-]/.test(key)) {
      issues.push(issue('warning', 'key-name', lineNo, `${key} contains "." or "-", which shells and some loaders do not accept`, key));
    }

    const afterEq = rest.slice(eq + 1).replace(/^[ \t]+/, '');
    let value;
    let quote = null;
    let comment = null;
    let endIndex = i;

    if (QUOTES.has(afterEq[0])) {
      quote = afterEq[0];
      const read = readQuoted(lines, i, afterEq.slice(1), quote);
      if (!read.closed) {
        issues.push(issue('error', 'syntax', lineNo, `Unterminated ${quote === '"' ? 'double' : quote === "'" ? 'single' : 'backtick'}-quoted value for ${key}`, key));
        continue;
      }
      endIndex = read.endIndex;
      const trailing = read.rest.trim();
      if (trailing && !trailing.startsWith('#')) {
        issues.push(issue('error', 'syntax', endIndex + 1, `Unexpected characters after the closing quote of ${key}`, key));
        i = endIndex;
        continue;
      }
      if (trailing.startsWith('#')) comment = trailing.slice(1).trim();
      value = read.value;
    } else {
      value = afterEq;
      const hash = /(^|[ \t])#/.exec(value);
      if (hash) {
        comment = value.slice(hash.index + hash[0].length).trim();
        value = value.slice(0, hash.index);
      }
      value = value.replace(/[ \t]+$/, '');
      if (/[ \t]/.test(value)) {
        issues.push(issue('warning', 'unquoted-space', lineNo, `Value of ${key} contains spaces but is not quoted`, key));
      }
      if (value.includes('#')) {
        issues.push(issue('warning', 'inline-hash', lineNo, `Unquoted value of ${key} contains "#"; some loaders treat the rest as a comment, so quote it`, key));
      }
      if (/["'`]/.test(value[0] || '') || /["'`]$/.test(value)) {
        issues.push(issue('warning', 'stray-quote', lineNo, `Value of ${key} has an unmatched quote`, key));
      }
    }

    let refs = [];
    let unresolved = [];
    if (quote === null || quote === '"') {
      ({ value, refs, unresolved } = expand(value, defined));
      for (const name of unresolved) {
        issues.push(issue('warning', 'undefined-reference', lineNo, `${key} references \${${name}}, which is not defined earlier in this file`, key));
      }
    }

    value = value.replaceAll(LITERAL_DOLLAR, '$');
    entries.push({ key, value, line: lineNo, endLine: endIndex + 1, quote, exported, comment, refs, unresolved });
    defined.set(key, value);
    i = endIndex;
  }

  return { entries, issues };
}

/** Plain object of the parsed values. For duplicate keys the last one wins, as in dotenv for Node and phpdotenv. */
export function toObject(entries) {
  const out = {};
  for (const e of entries) out[e.key] = e.value;
  return out;
}
