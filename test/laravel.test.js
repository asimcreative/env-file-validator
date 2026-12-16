import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { checkAppKey, laravelChecks } from '../src/laravel.js';

const key32 = `base64:${randomBytes(32).toString('base64')}`;
const key16 = `base64:${randomBytes(16).toString('base64')}`;
const summary = (issues) => issues.map((i) => `${i.level}:${i.code}`);

test('a key from key:generate passes', () => {
  assert.equal(checkAppKey(key32), null);
  assert.equal(checkAppKey(key32, 'AES-256-GCM'), null);
});

test('16-byte keys need an AES-128 cipher', () => {
  assert.match(checkAppKey(key16).message, /decodes to 16 bytes; AES-256-CBC needs 32/);
  assert.equal(checkAppKey(key16, 'AES-128-CBC'), null);
  assert.match(checkAppKey(key32, 'aes-128-gcm').message, /decodes to 32 bytes; aes-128-gcm needs 16/);
});

test('missing, empty and malformed keys', () => {
  assert.match(checkAppKey(undefined).message, /not set/);
  assert.match(checkAppKey('').message, /empty/);
  assert.match(checkAppKey('base64:').message, /not valid base64/);
  assert.match(checkAppKey('base64:not*base64!').message, /not valid base64/);
  assert.match(checkAppKey('base64:abc').message, /not valid base64/, 'wrong padding');
  assert.match(checkAppKey('SomeRandomString').message, /must be "base64:" followed by/);
});

test('a raw 32-character key is accepted with a warning', () => {
  const result = checkAppKey('a'.repeat(32));
  assert.equal(result.level, 'warning');
  assert.match(result.message, /raw 32-character key/);
});

test('messages never contain the key', () => {
  for (const value of [key16, 'base64:abc', 'SomeRandomString', 'b'.repeat(32)]) {
    const result = checkAppKey(value);
    assert.equal(result.message.includes(value), false);
    assert.equal(result.message.includes(value.slice(7, 15)), false);
  }
});

test('APP_DEBUG=true in production is a warning', () => {
  const base = { APP_KEY: key32, APP_URL: 'https://example.com' };
  assert.deepEqual(summary(laravelChecks({ ...base, APP_ENV: 'production', APP_DEBUG: 'true' })), ['warning:laravel-debug']);
  assert.deepEqual(summary(laravelChecks({ ...base, APP_ENV: 'production', APP_DEBUG: '(true)' })), ['warning:laravel-debug']);
  assert.deepEqual(summary(laravelChecks({ ...base, APP_ENV: 'production', APP_DEBUG: 'false' })), []);
  assert.deepEqual(summary(laravelChecks({ ...base, APP_ENV: 'local', APP_DEBUG: 'true' })), []);
});

test('APP_URL must be an absolute http(s) URL', () => {
  const base = { APP_KEY: key32, APP_ENV: 'local' };
  assert.deepEqual(summary(laravelChecks({ ...base, APP_URL: 'http://localhost' })), []);
  assert.deepEqual(summary(laravelChecks({ ...base, APP_URL: 'example.com' })), ['error:laravel-url']);
  assert.deepEqual(summary(laravelChecks({ ...base, APP_URL: 'ftp://example.com' })), ['error:laravel-url']);
  assert.deepEqual(summary(laravelChecks({ ...base, APP_URL: '' })), ['error:laravel-url']);
  assert.deepEqual(summary(laravelChecks({ ...base })), ['warning:laravel-url']);
  assert.deepEqual(summary(laravelChecks({ ...base, APP_ENV: 'production', APP_URL: 'http://example.com' })), ['warning:laravel-url']);
});

test('keys already reported as missing are not repeated', () => {
  assert.deepEqual(summary(laravelChecks({}, { skip: new Set(['APP_KEY', 'APP_URL']) })), []);
  assert.deepEqual(summary(laravelChecks({})), ['error:laravel-app-key', 'warning:laravel-url']);
});
