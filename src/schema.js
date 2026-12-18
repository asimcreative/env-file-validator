// Schema files describe the expected type of each variable:
//
//   {
//     "APP_ENV":   { "type": "enum", "values": ["local", "staging", "production"], "required": true },
//     "APP_DEBUG": "bool",
//     "DB_PORT":   { "type": "port" },
//     "API_URL":   { "type": "url", "protocols": ["https"] },
//     "WORKERS":   { "type": "int", "min": 1, "max": 32 },
//     "TOKEN":     { "type": "regex", "pattern": "^tok_[a-z0-9]{24}$" }
//   }
//
// Keys starting with "$" (such as "$schema" or "$comment") are ignored.
// Error messages describe the expected format and never include the value.

export const TYPES = ['string', 'int', 'bool', 'url', 'email', 'enum', 'regex', 'port'];

const COMMON_PROPS = ['type', 'required', 'description'];
const TYPE_PROPS = {
  string: ['minLength', 'maxLength'],
  int: ['min', 'max'],
  bool: [],
  url: ['protocols'],
  email: [],
  enum: ['values'],
  regex: ['pattern', 'flags'],
  port: [],
};

const BOOL_VALUES = new Set(['true', 'false', '1', '0', 'yes', 'no', 'on', 'off', '(true)', '(false)']);
const EMAIL = /^[^\s@"(),:;<>[\]\\]+@[^\s@"(),:;<>[\]\\]+\.[^\s@"(),:;<>[\]\\.]{2,}$/;

export class SchemaError extends Error {}

function isNumber(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

/** Validates a parsed schema object and returns Map(key -> rule). */
export function compileSchema(raw, source = 'schema') {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new SchemaError(`${source} must be a JSON object of variable names`);
  }
  const rules = new Map();
  for (const [key, value] of Object.entries(raw)) {
    if (key.startsWith('$')) continue;
    const where = `${source}: ${key}`;
    const rule = typeof value === 'string' ? { type: value } : value;
    if (rule === null || typeof rule !== 'object' || Array.isArray(rule)) {
      throw new SchemaError(`${where} must be a type name or an object`);
    }
    const type = rule.type ?? 'string';
    if (!TYPES.includes(type)) throw new SchemaError(`${where} has unknown type "${type}" (use ${TYPES.join(', ')})`);
    for (const prop of Object.keys(rule)) {
      if (!COMMON_PROPS.includes(prop) && !TYPE_PROPS[type].includes(prop)) {
        throw new SchemaError(`${where} has unknown property "${prop}" for type ${type}`);
      }
    }
    if (rule.required !== undefined && typeof rule.required !== 'boolean') throw new SchemaError(`${where}: "required" must be true or false`);

    const compiled = { type, required: rule.required === true };
    if (type === 'string') {
      for (const p of ['minLength', 'maxLength']) {
        if (rule[p] !== undefined && !(Number.isInteger(rule[p]) && rule[p] >= 0)) throw new SchemaError(`${where}: "${p}" must be a whole number`);
        compiled[p] = rule[p];
      }
      if (compiled.minLength !== undefined && compiled.maxLength !== undefined && compiled.minLength > compiled.maxLength) {
        throw new SchemaError(`${where}: "minLength" is greater than "maxLength", so no value can pass`);
      }
    } else if (type === 'int') {
      for (const p of ['min', 'max']) {
        if (rule[p] !== undefined && !Number.isInteger(rule[p])) throw new SchemaError(`${where}: "${p}" must be a whole number`);
        compiled[p] = rule[p];
      }
      if (compiled.min !== undefined && compiled.max !== undefined && compiled.min > compiled.max) {
        throw new SchemaError(`${where}: "min" is greater than "max", so no value can pass`);
      }
    } else if (type === 'url') {
      const protocols = rule.protocols ?? ['http', 'https'];
      if (!Array.isArray(protocols) || protocols.length === 0 || !protocols.every((p) => typeof p === 'string' && p)) {
        throw new SchemaError(`${where}: "protocols" must be a list such as ["https"]`);
      }
      compiled.protocols = protocols.map((p) => p.replace(/:$/, '').toLowerCase());
    } else if (type === 'enum') {
      if (!Array.isArray(rule.values) || rule.values.length === 0 || !rule.values.every((v) => typeof v === 'string')) {
        throw new SchemaError(`${where}: enum needs "values", a list of strings`);
      }
      compiled.values = rule.values;
    } else if (type === 'regex') {
      if (typeof rule.pattern !== 'string') throw new SchemaError(`${where}: regex needs a "pattern" string`);
      try {
        compiled.regex = new RegExp(rule.pattern, rule.flags ?? '');
      } catch (err) {
        throw new SchemaError(`${where}: invalid pattern (${err.message})`);
      }
    }
    rules.set(key, compiled);
  }
  return rules;
}

/** Parses schema JSON text. */
export function parseSchema(text, source = 'schema') {
  let raw;
  try {
    raw = JSON.parse(String(text).replace(/^\u{FEFF}/u, ''));
  } catch (err) {
    throw new SchemaError(`${source} is not valid JSON: ${err.message}`);
  }
  return compileSchema(raw, source);
}

/**
 * Checks one value against a rule. Returns null when it is fine, otherwise
 * a message that does not contain the value.
 */
export function checkValue(key, value, rule) {
  switch (rule.type) {
    case 'string': {
      const length = [...value].length;
      if (isNumber(rule.minLength) && length < rule.minLength) return `${key} must be at least ${rule.minLength} characters long`;
      if (isNumber(rule.maxLength) && length > rule.maxLength) return `${key} must be at most ${rule.maxLength} characters long`;
      return null;
    }
    case 'int': {
      if (!/^[+-]?\d+$/.test(value)) return `${key} must be a whole number`;
      const n = Number(value);
      if (isNumber(rule.min) && n < rule.min) return `${key} must be at least ${rule.min}`;
      if (isNumber(rule.max) && n > rule.max) return `${key} must be at most ${rule.max}`;
      return null;
    }
    case 'bool':
      return BOOL_VALUES.has(value.toLowerCase()) ? null : `${key} must be a boolean (true/false, 1/0, yes/no, on/off)`;
    case 'port':
      return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65535 ? null : `${key} must be a port number (1-65535)`;
    case 'url': {
      let url;
      try {
        url = new URL(value);
      } catch {
        return `${key} must be an absolute URL (${rule.protocols.join(', ')})`;
      }
      if (!rule.protocols.includes(url.protocol.replace(/:$/, ''))) return `${key} must use ${rule.protocols.join(' or ')}`;
      if (['http:', 'https:'].includes(url.protocol) && !url.hostname) return `${key} must include a host name`;
      return null;
    }
    case 'email':
      return EMAIL.test(value) ? null : `${key} must be an email address`;
    case 'enum':
      return rule.values.includes(value) ? null : `${key} must be one of: ${rule.values.join(', ')}`;
    case 'regex':
      rule.regex.lastIndex = 0;
      return rule.regex.test(value) ? null : `${key} does not match the pattern ${rule.regex}`;
    default:
      return null;
  }
}
