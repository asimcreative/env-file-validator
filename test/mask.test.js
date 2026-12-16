import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mask } from '../src/mask.js';

test('mask hides the value and keeps only its length', () => {
  assert.equal(mask('secret'), '****** (6 chars)');
  assert.equal(mask('x'), '* (1 char)');
  assert.equal(mask('a-very-long-api-token-value'), '******** (27 chars)');
  assert.equal(mask('\u{1F511}\u{1F511}'), '** (2 chars)');
});

test('mask describes empty and missing values', () => {
  assert.equal(mask(''), '(empty)');
  assert.equal(mask(undefined), '(not set)');
  assert.equal(mask(null), '(not set)');
});
