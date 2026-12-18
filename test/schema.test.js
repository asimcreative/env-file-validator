import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileSchema, parseSchema, checkValue, SchemaError } from '../src/schema.js';

const rule = (r) => compileSchema({ X: r }).get('X');
const ok = (r, value) => assert.equal(checkValue('X', value, rule(r)), null, `${JSON.stringify(r)} should accept ${JSON.stringify(value)}`);
const bad = (r, value, message) => assert.equal(checkValue('X', value, rule(r)), message);

test('string with length limits', () => {
  ok('string', 'anything at all');
  ok({ type: 'string', minLength: 3, maxLength: 5 }, 'abcd');
  bad({ type: 'string', minLength: 3 }, 'ab', 'X must be at least 3 characters long');
  bad({ type: 'string', maxLength: 2 }, 'abc', 'X must be at most 2 characters long');
});

test('int with min and max', () => {
  ok('int', '42');
  ok('int', '-7');
  ok({ type: 'int', min: 1, max: 10 }, '10');
  bad('int', '4.5', 'X must be a whole number');
  bad('int', '12abc', 'X must be a whole number');
  bad({ type: 'int', min: 1 }, '0', 'X must be at least 1');
  bad({ type: 'int', max: 10 }, '11', 'X must be at most 10');
});

test('bool accepts the usual spellings', () => {
  for (const v of ['true', 'false', 'TRUE', '1', '0', 'yes', 'no', 'on', 'off', '(true)', '(false)']) ok('bool', v);
  bad('bool', 'enabled', 'X must be a boolean (true/false, 1/0, yes/no, on/off)');
  bad('bool', '2', 'X must be a boolean (true/false, 1/0, yes/no, on/off)');
});

test('port is 1-65535', () => {
  ok('port', '1');
  ok('port', '3306');
  ok('port', '65535');
  for (const v of ['0', '65536', '-1', '80a', '']) bad('port', v, 'X must be a port number (1-65535)');
});

test('url with allowed protocols', () => {
  ok('url', 'https://example.com/path?q=1');
  ok('url', 'http://localhost:8000');
  ok({ type: 'url', protocols: ['redis', 'rediss'] }, 'rediss://:pass@cache:6380/0');
  bad('url', 'example.com', 'X must be an absolute URL (http, https)');
  bad('url', 'ftp://example.com', 'X must use http or https');
  bad({ type: 'url', protocols: ['https'] }, 'http://example.com', 'X must use https');
});

test('email', () => {
  ok('email', 'hello@example.com');
  ok('email', 'first.last+tag@sub.example.co.uk');
  for (const v of ['hello', 'hello@', '@example.com', 'a@b', 'a b@example.com', 'a@example.c']) bad('email', v, 'X must be an email address');
});

test('enum is case-sensitive', () => {
  const r = { type: 'enum', values: ['local', 'staging', 'production'] };
  ok(r, 'production');
  bad(r, 'Production', 'X must be one of: local, staging, production');
});

test('regex with flags', () => {
  ok({ type: 'regex', pattern: '^pk_(test|live)_[a-z0-9]+$' }, 'pk_live_abc123');
  ok({ type: 'regex', pattern: '^abc$', flags: 'i' }, 'ABC');
  bad({ type: 'regex', pattern: '^\\d{4}$' }, '123', 'X does not match the pattern /^\\d{4}$/');
  const g = rule({ type: 'regex', pattern: 'a', flags: 'g' });
  assert.equal(checkValue('X', 'a', g), null);
  assert.equal(checkValue('X', 'a', g), null, 'global flag does not carry state between checks');
});

test('messages never contain the value', () => {
  const secret = 'Sup3r-S3cret-Value';
  const rules = ['int', 'bool', 'port', 'url', 'email', { type: 'enum', values: ['a'] }, { type: 'regex', pattern: '^x$' }, { type: 'string', maxLength: 3 }];
  for (const r of rules) {
    const message = checkValue('X', secret, rule(r));
    assert.ok(message, JSON.stringify(r));
    assert.equal(message.includes(secret), false, message);
  }
});

test('compileSchema: shorthand, defaults, $ keys and required', () => {
  const rules = compileSchema({ $schema: 'x', $comment: 'y', A: 'int', B: { required: true }, C: { type: 'url', protocols: ['HTTPS:'] } });
  assert.deepEqual([...rules.keys()], ['A', 'B', 'C']);
  assert.deepEqual(rules.get('A'), { type: 'int', required: false, min: undefined, max: undefined });
  assert.equal(rules.get('B').type, 'string');
  assert.equal(rules.get('B').required, true);
  assert.deepEqual(rules.get('C').protocols, ['https']);
});

test('compileSchema rejects mistakes with a clear message', () => {
  const cases = [
    [[], /must be a JSON object/],
    [{ A: 5 }, /A must be a type name or an object/],
    [{ A: 'number' }, /unknown type "number"/],
    [{ A: { type: 'int', minLength: 2 } }, /unknown property "minLength" for type int/],
    [{ A: { type: 'enum' } }, /enum needs "values"/],
    [{ A: { type: 'enum', values: [1, 2] } }, /enum needs "values"/],
    [{ A: { type: 'regex' } }, /regex needs a "pattern"/],
    [{ A: { type: 'regex', pattern: '([' } }, /invalid pattern/],
    [{ A: { type: 'int', min: 1.5 } }, /"min" must be a whole number/],
    [{ A: { required: 'yes' } }, /"required" must be true or false/],
    [{ A: { type: 'url', protocols: [] } }, /"protocols" must be a list/],
    [{ A: { type: 'int', min: 10, max: 1 } }, /A: "min" is greater than "max"/],
    [{ A: { type: 'string', minLength: 8, maxLength: 4 } }, /A: "minLength" is greater than "maxLength"/],
  ];
  assert.equal(compileSchema({ A: { type: 'int', min: 5, max: 5 } }).get('A').max, 5, 'min equal to max is allowed');
  for (const [schema, message] of cases) {
    assert.throws(() => compileSchema(schema), (err) => err instanceof SchemaError && message.test(err.message), JSON.stringify(schema));
  }
});

test('parseSchema reports invalid JSON', () => {
  assert.throws(() => parseSchema('{ "A": ', 'env.schema.json'), /env.schema.json is not valid JSON/);
  assert.equal(parseSchema('\u{FEFF}{"A":"bool"}').get('A').type, 'bool');
});

test('the example schemas compile and accept matching values', async () => {
  const { readFileSync } = await import('node:fs');
  const { randomBytes } = await import('node:crypto');
  const { validateEnv } = await import('../src/validate.js');
  const read = (name) => readFileSync(new URL(`../examples/${name}`, import.meta.url), 'utf8');

  const laravel = parseSchema(read('laravel.schema.json'), 'laravel.schema.json');
  assert.equal(laravel.get('APP_KEY').type, 'regex');
  const env = [
    'APP_NAME="My Shop"',
    'APP_ENV=production',
    `APP_KEY=base64:${randomBytes(32).toString('base64')}`,
    'APP_DEBUG=false',
    'APP_URL=https://shop.example.com',
    'DB_CONNECTION=mysql',
    'DB_PORT=3306',
    'DB_PASSWORD=x',
    'MAIL_FROM_ADDRESS=orders@shop.example.com',
  ].join('\n');
  assert.deepEqual(validateEnv({ env, schema: laravel, preset: 'laravel' }).issues, []);
  const example = read('laravel.env.example');
  assert.deepEqual(validateEnv({ env: example, schema: laravel }).issues.map((i) => `${i.code}:${i.key}`), [
    'empty-value:APP_KEY',
  ]);

  const node = parseSchema(read('node-api.schema.json'), 'node-api.schema.json');
  assert.equal(node.size, 10);
});
