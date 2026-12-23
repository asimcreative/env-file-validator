import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv, toObject } from '../src/parser.js';

const values = (text) => toObject(parseEnv(text).entries);
const codes = (text) => parseEnv(text).issues.map((i) => `${i.line}:${i.code}`);

test('plain assignments, empty values, comments and blank lines', () => {
  const text = '# Application\nAPP_NAME=Shop\n\nAPP_ENV=local\nEMPTY=\n   # indented comment\n';
  assert.deepEqual(values(text), { APP_NAME: 'Shop', APP_ENV: 'local', EMPTY: '' });
  assert.deepEqual(parseEnv(text).issues, []);
});

test('values may contain "=" and other punctuation', () => {
  assert.deepEqual(values('DATABASE_URL=postgres://user:p%40ss@db:5432/app?sslmode=require&x=1'), {
    DATABASE_URL: 'postgres://user:p%40ss@db:5432/app?sslmode=require&x=1',
  });
});

test('export prefix and indentation', () => {
  const { entries, issues } = parseEnv('export API_URL=https://api.example.com\n    export  TOKEN=abc\n\tPLAIN=1');
  assert.deepEqual(toObject(entries), { API_URL: 'https://api.example.com', TOKEN: 'abc', PLAIN: '1' });
  assert.equal(entries[0].exported, true);
  assert.equal(entries[2].exported, false);
  assert.deepEqual(issues, []);
});

test('a bare "export KEY" line is a warning, not an assignment', () => {
  const { entries, issues } = parseEnv('export PATH\nA=1');
  assert.deepEqual(toObject(entries), { A: '1' });
  assert.deepEqual(issues.map((i) => [i.level, i.code, i.line]), [['warning', 'syntax', 1]]);
});

test('trailing whitespace is trimmed from unquoted values', () => {
  assert.deepEqual(values('A=value   \nB=  padded'), { A: 'value', B: 'padded' });
});

test('spaces around "=" are accepted with a warning', () => {
  const { entries, issues } = parseEnv('A = 1\nB= 2\nC =3');
  assert.deepEqual(toObject(entries), { A: '1', B: '2', C: '3' });
  assert.deepEqual(issues.map((i) => i.code), ['spaces-around-equals', 'spaces-around-equals', 'spaces-around-equals']);
  assert.deepEqual(parseEnv('EMPTY= # just a comment\nALSO=   ').issues, [], 'an empty value with a comment is fine');
});

test('inline comments need whitespace before "#" in unquoted values', () => {
  const { entries, issues } = parseEnv('A=value # the comment\nB=abc#123\nC=#only-comment\nD=x\t# tab comment');
  assert.deepEqual(toObject(entries), { A: 'value', B: 'abc#123', C: '', D: 'x' });
  assert.equal(entries[0].comment, 'the comment');
  assert.deepEqual(issues.map((i) => `${i.line}:${i.code}`), ['2:inline-hash']);
});

test('double quotes: escapes, "#" and inline comments', () => {
  const text = [
    'A="line1\\nline2"',
    'B="tab\\there"',
    'C="say \\"hi\\""',
    'D="back\\\\slash"',
    'E="keep \\d unknown escapes"',
    'F="# not a comment" # but this is',
    'G="  spaces kept  "',
    'H=""',
  ].join('\n');
  const { entries, issues } = parseEnv(text);
  assert.deepEqual(toObject(entries), {
    A: 'line1\nline2',
    B: 'tab\there',
    C: 'say "hi"',
    D: 'back\\slash',
    E: 'keep \\d unknown escapes',
    F: '# not a comment',
    G: '  spaces kept  ',
    H: '',
  });
  assert.equal(entries[5].comment, 'but this is');
  assert.equal(entries[0].quote, '"');
  assert.deepEqual(issues, []);
});

test('double-quoted values can span lines', () => {
  const text = 'BEFORE=1\nPRIVATE_KEY="-----BEGIN KEY-----\nMIIBOgIBAAJBAKj34\n-----END KEY-----"\nAFTER=2';
  const { entries, issues } = parseEnv(text);
  assert.deepEqual(toObject(entries), {
    BEFORE: '1',
    PRIVATE_KEY: '-----BEGIN KEY-----\nMIIBOgIBAAJBAKj34\n-----END KEY-----',
    AFTER: '2',
  });
  assert.equal(entries[1].line, 2);
  assert.equal(entries[1].endLine, 4);
  assert.equal(entries[2].line, 5);
  assert.deepEqual(issues, []);
});

test('single quotes and backticks are literal', () => {
  const text = "A='no \\n escapes ${HOME} $x'\nB='multi\nline'\nC=`back ${tick}`\nD='it''s'";
  const { entries, issues } = parseEnv(text.replace("\nD='it''s'", ''));
  assert.deepEqual(toObject(entries), { A: 'no \\n escapes ${HOME} $x', B: 'multi\nline', C: 'back ${tick}' });
  assert.deepEqual(issues, []);
});

test('${VAR} expansion in unquoted and double-quoted values', () => {
  const text = [
    'HOST=example.com',
    'URL=https://${HOST}/api',
    'QUOTED="${HOST}:${PORT:-8080}"',
    'LITERAL="\\${HOST}"',
    "SINGLE='${HOST}'",
    'PRICE=$5',
  ].join('\n');
  const { entries, issues } = parseEnv(text);
  assert.deepEqual(toObject(entries), {
    HOST: 'example.com',
    URL: 'https://example.com/api',
    QUOTED: 'example.com:8080',
    LITERAL: '${HOST}',
    SINGLE: '${HOST}',
    PRICE: '$5',
  });
  assert.deepEqual(entries[1].refs, ['HOST']);
  assert.deepEqual(issues, []);
});

test('references to undefined or later keys are reported', () => {
  const { entries, issues } = parseEnv('A=${LATER}/x\nLATER=1');
  assert.equal(entries[0].value, '/x');
  assert.deepEqual(entries[0].unresolved, ['LATER']);
  assert.deepEqual(issues.map((i) => [i.code, i.line, i.message]), [
    ['undefined-reference', 1, 'A references ${LATER}, which is not defined earlier in this file'],
  ]);
});

test('syntax errors are reported with line numbers and parsing continues', () => {
  const text = ['GOOD=1', 'NO_EQUALS', '1BAD=x', 'my key=x', 'just some words', 'OPEN="never closed', 'NEXT=2', 'TRAIL="ok"junk', 'LAST=3'].join('\n');
  const { entries, issues } = parseEnv(text);
  assert.deepEqual(toObject(entries), { GOOD: '1', NEXT: '2', LAST: '3' });
  assert.deepEqual(
    issues.map((i) => [i.line, i.level, i.message]),
    [
      [2, 'error', 'Not a KEY=value line (missing "=")'],
      [3, 'error', 'Invalid variable name: use letters, digits and underscores, not starting with a digit'],
      [4, 'error', 'Invalid variable name: use letters, digits and underscores, not starting with a digit'],
      [5, 'error', 'Not a KEY=value line (missing "=")'],
      [6, 'error', 'Unterminated double-quoted value for OPEN'],
      [8, 'error', 'Unexpected characters after the closing quote of TRAIL'],
    ],
  );
});

test('unquoted values with spaces and stray quotes are warned about', () => {
  assert.deepEqual(codes('APP_NAME=My Shop\nA="half\nB=half"'), ['1:unquoted-space', '2:syntax', '3:stray-quote']);
});

test('keys with dots or dashes parse with a warning', () => {
  const { entries, issues } = parseEnv('spring.datasource.url=jdbc\nmy-key=1');
  assert.deepEqual(toObject(entries), { 'spring.datasource.url': 'jdbc', 'my-key': '1' });
  assert.deepEqual(issues.map((i) => i.code), ['key-name', 'key-name']);
});

test('handles CRLF, CR and a byte order mark', () => {
  assert.deepEqual(values('\u{FEFF}A=1\r\nB="x\r\ny"\r\nC=3'), { A: '1', B: 'x\ny', C: '3' });
  assert.deepEqual(values('A=1\rB=2'), { A: '1', B: '2' });
});

test('duplicate keys are all returned, last one wins in toObject', () => {
  const { entries } = parseEnv('A=1\nA=2');
  assert.equal(entries.length, 2);
  assert.equal(toObject(entries).A, '2');
});

test('issue messages never contain values', () => {
  const secret = 'S3cr3t-Pa55word';
  const text = [
    `NO_EQ ${secret}`,
    `bad key=${secret}`,
    `OPEN="${secret}`,
    `TRAIL="${secret}"x`,
    `SPACES=${secret} ${secret}`,
    `HASH=${secret}#1`,
    `REF=${secret}\${MISSING}`,
    `${secret}`,
  ].join('\n');
  const { issues } = parseEnv(text);
  assert.ok(issues.length >= 7);
  assert.equal(JSON.stringify(issues).includes(secret), false);
  assert.equal(JSON.stringify(issues).includes('Pa55'), false);
});

test('never throws on odd input', () => {
  for (const input of [undefined, null, '', '=', '==', '"', "KEY='", 'KEY=`', 'export', 'export =1', '\u{0}=\u{0}']) {
    assert.doesNotThrow(() => parseEnv(input), String(input));
  }
});

test('multi-line JSON values and the forgotten-quote guard', () => {
  const json = 'CONFIG="{\n  \\"retries\\": 3,\n  \\"mode\\": \\"fast\\"\n}"\nNEXT=1';
  assert.deepEqual(values(json), { CONFIG: '{\n  "retries": 3,\n  "mode": "fast"\n}', NEXT: '1' });
  // Lower-case lines with "=" are content, an UPPER_CASE= line ends the search.
  assert.deepEqual(values('A="x\nfoo=bar"'), { A: 'x\nfoo=bar' });
  const { entries, issues } = parseEnv('A="forgot to close\nB=2\nC=3');
  assert.deepEqual(toObject(entries), { B: '2', C: '3' });
  assert.deepEqual(issues.map((i) => [i.line, i.message]), [[1, 'Unterminated double-quoted value for A']]);
});

test('${VAR-default} uses the default only when VAR is unset, ${VAR:-default} also when empty', () => {
  const { entries, issues } = parseEnv(['EMPTY=', 'SET=x', 'A=${UNSET-fallback}', 'B=${EMPTY-fallback}', 'C=${EMPTY:-fallback}', 'D=${SET-fallback}'].join('\n'));
  assert.deepEqual(toObject(entries), { EMPTY: '', SET: 'x', A: 'fallback', B: '', C: 'fallback', D: 'x' });
  assert.deepEqual(issues, []);
  assert.deepEqual(entries.find((e) => e.key === 'A').refs, ['UNSET']);
});
