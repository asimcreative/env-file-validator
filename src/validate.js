// Puts the checks together: syntax, duplicates, .env.example comparison,
// schema types, required values and presets.

import { parseEnv, toObject } from './parser.js';
import { checkValue } from './schema.js';
import { laravelChecks } from './laravel.js';
import { mask } from './mask.js';

export const PRESETS = ['laravel'];

function duplicates(entries) {
  const lines = new Map();
  for (const e of entries) {
    if (!lines.has(e.key)) lines.set(e.key, []);
    lines.get(e.key).push(e.line);
  }
  return [...lines].filter(([, list]) => list.length > 1);
}

function uniqueKeys(entries) {
  return [...new Set(entries.map((e) => e.key))];
}

/**
 * Validates .env text.
 *
 * options:
 *   env, envName              .env contents and its display name
 *   example, exampleName      .env.example contents (optional)
 *   schema                    compiled schema (Map from compileSchema/parseSchema)
 *   preset                    "laravel" or undefined
 *   requireValues             every key in the example must have a value
 *   ignoreExtra               do not warn about keys missing from the example
 *
 * Returns { ok, issues, summary }. Issues never contain values; `masked`
 * gives the length of a value where that helps.
 */
export function validateEnv({ env, envName = '.env', example, exampleName = '.env.example', schema, preset, requireValues = false, ignoreExtra = false }) {
  if (preset !== undefined && !PRESETS.includes(preset)) throw new Error(`Unknown preset "${preset}" (available: ${PRESETS.join(', ')})`);
  const issues = [];
  const add = (file, item) => issues.push({ file, ...item });

  const parsed = parseEnv(env);
  const values = toObject(parsed.entries);
  const lineOf = new Map();
  // Keys whose value depends on a ${VAR} that this file does not define. The
  // real value is only known at runtime, so checks on the value are skipped.
  const unresolved = new Set();
  for (const e of parsed.entries) {
    lineOf.set(e.key, e.line);
    if (e.unresolved.length) unresolved.add(e.key);
    else unresolved.delete(e.key);
  }

  for (const item of parsed.issues) {
    if (item.code === 'unquoted-space' && preset === 'laravel') {
      add(envName, { ...item, level: 'error', message: `${item.message}; Laravel (phpdotenv) refuses to load the file` });
    } else {
      add(envName, item);
    }
  }
  for (const [key, lines] of duplicates(parsed.entries)) {
    add(envName, {
      level: 'error',
      code: 'duplicate-key',
      key,
      line: lines[1],
      message: `${key} is defined ${lines.length} times (lines ${lines.join(', ')}); only the last value is used`,
    });
  }

  const missing = new Set();
  const required = new Set();
  let exampleKeys = [];

  if (example !== undefined) {
    const ex = parseEnv(example);
    exampleKeys = uniqueKeys(ex.entries);
    for (const item of ex.issues) add(exampleName, item);
    for (const [key, lines] of duplicates(ex.entries)) {
      add(exampleName, { level: 'warning', code: 'duplicate-key', key, line: lines[1], message: `${key} is listed ${lines.length} times (lines ${lines.join(', ')})` });
    }
    const markers = new Map(ex.entries.map((e) => [e.key, e.comment || '']));
    for (const key of exampleKeys) {
      const marker = markers.get(key);
      if (/(^|\s)@required\b/.test(marker) || (requireValues && !/(^|\s)@optional\b/.test(marker))) required.add(key);
      if (!(key in values)) {
        missing.add(key);
        add(envName, { level: 'error', code: 'missing-key', key, message: `${key} is in ${exampleName} but missing from ${envName}` });
      }
    }
    if (!ignoreExtra) {
      const known = new Set(exampleKeys);
      for (const key of uniqueKeys(parsed.entries)) {
        if (!known.has(key)) add(envName, { level: 'warning', code: 'extra-key', key, line: lineOf.get(key), message: `${key} is not in ${exampleName}` });
      }
    }
  }

  if (schema) {
    for (const [key, rule] of schema) {
      if (rule.required) required.add(key);
      const value = values[key];
      if (value === undefined || value === '' || unresolved.has(key)) continue;
      const message = checkValue(key, value, rule);
      if (message) add(envName, { level: 'error', code: 'type', key, line: lineOf.get(key), message, masked: mask(value) });
    }
  }

  for (const key of required) {
    if (!(key in values)) {
      if (!missing.has(key)) {
        missing.add(key);
        add(envName, { level: 'error', code: 'missing-key', key, message: `${key} is required but missing from ${envName}` });
      }
    } else if (values[key] === '' && !unresolved.has(key)) {
      add(envName, { level: 'error', code: 'empty-value', key, line: lineOf.get(key), message: `${key} is required but empty` });
    }
  }

  if (preset === 'laravel') {
    for (const item of laravelChecks(values, { skip: missing })) {
      if (unresolved.has(item.key)) continue;
      const extra = item.key === 'APP_KEY' && values.APP_KEY !== undefined ? { masked: mask(values.APP_KEY) } : {};
      add(envName, { ...item, line: lineOf.get(item.key), ...extra });
    }
  }

  const fileOrder = (f) => (f === envName ? 0 : 1);
  issues.sort((a, b) => fileOrder(a.file) - fileOrder(b.file) || (a.line ?? Number.MAX_SAFE_INTEGER) - (b.line ?? Number.MAX_SAFE_INTEGER));
  for (const item of issues) if (item.line === undefined) delete item.line;

  const errors = issues.filter((i) => i.level === 'error').length;
  return {
    ok: errors === 0,
    issues,
    summary: {
      errors,
      warnings: issues.length - errors,
      keys: uniqueKeys(parsed.entries).length,
      exampleKeys: exampleKeys.length,
      schemaKeys: schema ? schema.size : 0,
    },
  };
}
