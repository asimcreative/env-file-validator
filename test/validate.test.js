import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { validateEnv } from '../src/validate.js';
import { compileSchema } from '../src/schema.js';

const key32 = `base64:${randomBytes(32).toString('base64')}`;
const list = (result) => result.issues.map((i) => `${i.level}:${i.code}:${i.key ?? '-'}${i.line ? `@${i.line}` : ''}`);

test('a matching .env passes', () => {
  const result = validateEnv({ env: 'A=1\nB=2\n', example: 'A=\nB=\n' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.summary, { errors: 0, warnings: 0, keys: 2, exampleKeys: 2, schemaKeys: 0 });
});

test('missing keys are errors, extra keys are warnings', () => {
  const result = validateEnv({ env: 'A=1\nEXTRA=x\n', example: 'A=\nB=\nC=default\n' });
  assert.equal(result.ok, false);
  assert.deepEqual(list(result), ['warning:extra-key:EXTRA@2', 'error:missing-key:B', 'error:missing-key:C']);
  assert.equal(result.issues[1].message, 'B is in .env.example but missing from .env');
  assert.deepEqual(list(validateEnv({ env: 'A=1\nEXTRA=x', example: 'A=', ignoreExtra: true })), []);
});

test('empty values only fail when required', () => {
  const env = 'DB_PASSWORD=\nMAIL_FROM=\nSENTRY_DSN=\n';
  const example = 'DB_PASSWORD= # @required\nMAIL_FROM=\nSENTRY_DSN= # @optional\n';
  assert.deepEqual(list(validateEnv({ env, example })), ['error:empty-value:DB_PASSWORD@1']);
  assert.deepEqual(list(validateEnv({ env, example, requireValues: true })), ['error:empty-value:DB_PASSWORD@1', 'error:empty-value:MAIL_FROM@2']);
});

test('duplicate keys are errors in .env and warnings in the example', () => {
  const result = validateEnv({ env: 'A=1\nB=2\nA=3\nA=4\n', example: 'A=\nB=\nB=\n' });
  assert.deepEqual(list(result), ['error:duplicate-key:A@3', 'warning:duplicate-key:B@3']);
  assert.equal(result.issues[0].message, 'A is defined 3 times (lines 1, 3, 4); only the last value is used');
  assert.equal(result.issues[1].file, '.env.example');
});

test('syntax issues from both files are included with their file name', () => {
  const result = validateEnv({ env: 'A=1\nnot a line\n', envName: '.env.production', example: 'A=\nB="open\n', exampleName: 'example.env' });
  assert.deepEqual(
    result.issues.map((i) => `${i.file}:${i.line}:${i.code}`),
    ['.env.production:2:syntax', 'example.env:2:syntax'],
  );
});

test('schema types, required keys and unresolved references', () => {
  const schema = compileSchema({
    APP_ENV: { type: 'enum', values: ['local', 'production'], required: true },
    PORT: 'port',
    DEBUG: 'bool',
    ADMIN_EMAIL: { type: 'email', required: true },
    API_URL: 'url',
    OPTIONAL_INT: 'int',
    FROM_REF: 'url',
  });
  const env = 'APP_ENV=Production\nPORT=99999\nDEBUG=yes\nAPI_URL=api.example.com\nOPTIONAL_INT=\nFROM_REF=${HOST}/x\n';
  const result = validateEnv({ env, schema });
  assert.deepEqual(list(result), [
    'error:type:APP_ENV@1',
    'error:type:PORT@2',
    'error:type:API_URL@4',
    'warning:undefined-reference:FROM_REF@6',
    'error:missing-key:ADMIN_EMAIL',
  ]);
  assert.equal(result.issues[0].message, 'APP_ENV must be one of: local, production');
  assert.equal(result.issues[1].masked, '***** (5 chars)');
});

test('schema-required keys missing from .env are reported once', () => {
  const schema = compileSchema({ A: { required: true } });
  assert.deepEqual(list(validateEnv({ env: '', example: 'A=', schema })), ['error:missing-key:A']);
  assert.deepEqual(list(validateEnv({ env: 'A=', schema })), ['error:empty-value:A@1']);
});

test('laravel preset', () => {
  const env = `APP_NAME=My Shop\nAPP_ENV=production\nAPP_KEY=base64:c2hvcnQ=\nAPP_DEBUG=true\nAPP_URL=shop.example.com\n`;
  const result = validateEnv({ env, preset: 'laravel' });
  assert.deepEqual(list(result), ['error:unquoted-space:APP_NAME@1', 'error:laravel-app-key:APP_KEY@3', 'warning:laravel-debug:APP_DEBUG@4', 'error:laravel-url:APP_URL@5']);
  assert.match(result.issues[0].message, /Laravel \(phpdotenv\) refuses to load the file$/);
  assert.equal(result.issues[1].masked, '******** (15 chars)');

  const good = `APP_NAME="My Shop"\nAPP_ENV=production\nAPP_KEY=${key32}\nAPP_DEBUG=false\nAPP_URL=https://shop.example.com\n`;
  assert.deepEqual(validateEnv({ env: good, preset: 'laravel' }).issues, []);
});

test('laravel preset does not repeat keys missing from the example', () => {
  const result = validateEnv({ env: 'APP_ENV=local\n', example: 'APP_ENV=\nAPP_KEY=\nAPP_URL=\n', preset: 'laravel' });
  assert.deepEqual(list(result), ['error:missing-key:APP_KEY', 'error:missing-key:APP_URL']);
});

test('unknown presets are rejected', () => {
  assert.throws(() => validateEnv({ env: '', preset: 'rails' }), /Unknown preset "rails"/);
});

test('no value ever appears in the issues', () => {
  const secrets = ['hunter2-Secret', 'sk_live_9f8e7d6c5b4a', 'p@ss w0rd'];
  const env = [
    `DB_PASSWORD=${secrets[0]}`,
    `DB_PASSWORD=${secrets[0]}`,
    `STRIPE_SECRET=${secrets[1]}`,
    `MAIL_PASSWORD=${secrets[2]}`,
    `APP_KEY=${secrets[1]}`,
    `APP_URL=${secrets[0]}`,
    `PORT=${secrets[1]}`,
  ].join('\n');
  const schema = compileSchema({ STRIPE_SECRET: { type: 'regex', pattern: '^sk_test_' }, PORT: 'port', MAIL_PASSWORD: { type: 'string', maxLength: 4 } });
  const result = validateEnv({ env, example: 'DB_PASSWORD=\nOTHER=\n', schema, preset: 'laravel' });
  assert.ok(result.issues.length >= 8);
  const json = JSON.stringify(result);
  for (const secret of secrets) assert.equal(json.includes(secret), false, secret);
});

test('values that come from the server environment are not reported as empty or invalid', () => {
  const env = 'APP_KEY=${SERVER_APP_KEY}\nAPP_URL=${SCHEME}://shop.example\nDB_PASSWORD="${SERVER_DB_PASSWORD}"\n';
  const example = 'APP_KEY= # @required\nAPP_URL=\nDB_PASSWORD= # @required\n';
  assert.deepEqual(list(validateEnv({ env, example, preset: 'laravel', requireValues: true })), [
    'warning:undefined-reference:APP_KEY@1',
    'warning:undefined-reference:APP_URL@2',
    'warning:undefined-reference:DB_PASSWORD@3',
  ]);
  // The last definition counts: this one really is empty.
  const twice = validateEnv({ env: 'A=${SERVER_A}\nA=\n', example: 'A= # @required\n' });
  assert.ok(list(twice).includes('error:empty-value:A@2'));
  // A reference that this file does define is still checked.
  assert.ok(list(validateEnv({ env: 'B=\nA=${B}\n', example: 'A= # @required\nB=\n' })).includes('error:empty-value:A@2'));
});
