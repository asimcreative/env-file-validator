import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main, parseCli } from '../src/cli.js';

const BIN = fileURLToPath(new URL('../bin/env-file-validator.js', import.meta.url));
const SECRET = 'hunter2-Very-Secret-Pa55';
const APP_KEY = `base64:${randomBytes(32).toString('base64')}`;

let dir;
const file = (name, content) => {
  const path = join(dir, name);
  writeFileSync(path, content);
  return path;
};

function capture() {
  const io = { out: '', err: '', env: {} };
  io.stdout = { write: (s) => (io.out += s), isTTY: false };
  io.stderr = { write: (s) => (io.err += s) };
  return io;
}

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'env-validator-'));
  file('.env.example', 'APP_ENV=local\nDB_PASSWORD= # @required\nMAIL_HOST=\n');
  file('good.env', `APP_ENV=local\nDB_PASSWORD=${SECRET}\nMAIL_HOST=smtp.example.com\n`);
  file('bad.env', `APP_ENV=prod\nDB_PASSWORD=\nEXTRA=${SECRET}\nEXTRA=again\n`);
  file('warn.env', `APP_ENV=local\nDB_PASSWORD=${SECRET}\nMAIL_HOST=smtp.example.com\nUNLISTED=${SECRET}\n`);
  file('schema.json', JSON.stringify({ APP_ENV: { type: 'enum', values: ['local', 'production'] }, DB_PASSWORD: { type: 'string', minLength: 30 } }));
  file('broken-schema.json', '{ "APP_ENV": { "type": "colour" } }');
  file('laravel.env', `APP_NAME="Shop"\nAPP_ENV=production\nAPP_KEY=${APP_KEY}\nAPP_DEBUG=true\nAPP_URL=https://shop.example.com\n`);
});

after(() => rmSync(dir, { recursive: true, force: true }));

const p = (name) => join(dir, name);

test('exit 0 and a short report for a valid file', async () => {
  const io = capture();
  const code = await main([p('good.env'), '-x', p('.env.example')], io);
  assert.equal(code, 0);
  assert.match(io.out, /^Checked .*good\.env \(3 keys\) against .*\.env\.example \(3 keys\)\n\nOK: 0 errors, 0 warnings\n$/);
});

test('exit 1 with errors and warnings listed by file and line', async () => {
  const io = capture();
  const code = await main(['--env', p('bad.env'), '--example', p('.env.example'), '--schema', p('schema.json')], io);
  assert.equal(code, 1);
  assert.match(io.out, /ERRORS \(4\)/);
  assert.match(io.out, /bad\.env:1 +APP_ENV must be one of: local, production \(value: \*{4} \(4 chars\)\) +\[type\]/);
  assert.match(io.out, /bad\.env:2 +DB_PASSWORD is required but empty +\[empty-value\]/);
  assert.match(io.out, /bad\.env:4 +EXTRA is defined 2 times \(lines 3, 4\)/);
  assert.match(io.out, /bad\.env +MAIL_HOST is in .*\.env\.example but missing from .*bad\.env +\[missing-key\]/);
  assert.match(io.out, /WARNINGS \(1\)\n.*EXTRA is not in/);
  assert.match(io.out, /FAILED: 4 errors, 1 warning\n$/);
});

test('--strict turns warnings into a failure', async () => {
  assert.equal(await main([p('warn.env'), '-x', p('.env.example')], capture()), 0);
  const io = capture();
  assert.equal(await main([p('warn.env'), '-x', p('.env.example'), '--strict'], io), 1);
  assert.match(io.out, /FAILED: 0 errors, 1 warning/);
  assert.equal(await main([p('warn.env'), '-x', p('.env.example'), '--strict', '--ignore-extra'], capture()), 0);
});

test('--format json', async () => {
  const io = capture();
  const code = await main([p('bad.env'), '-x', p('.env.example'), '-f', 'json'], io);
  assert.equal(code, 1);
  const report = JSON.parse(io.out);
  assert.equal(report.ok, false);
  assert.equal(report.summary.errors, 3);
  assert.equal(report.preset, null);
  assert.ok(report.issues.every((i) => i.file && i.level && i.code && i.message));
});

test('--preset laravel', async () => {
  const io = capture();
  const code = await main([p('laravel.env'), '--skip-example', '--preset', 'laravel'], io);
  assert.equal(code, 0, 'warnings only');
  assert.match(io.out, /APP_DEBUG is true while APP_ENV=production/);
  assert.match(io.out, /OK: 0 errors, 1 warning/);
});

test('--require-values and --quiet', async () => {
  const io = capture();
  await main([p('good.env'), '-x', p('.env.example'), '--quiet'], io);
  assert.equal(io.out, '');
  const strict = capture();
  file('partial.env', 'APP_ENV=local\nDB_PASSWORD=x\nMAIL_HOST=\n');
  assert.equal(await main([p('partial.env'), '-x', p('.env.example'), '--require-values'], strict), 1);
  assert.match(strict.out, /MAIL_HOST is required but empty/);
});

test('secret values never appear in any output', async () => {
  const runs = [
    [p('good.env'), '-x', p('.env.example')],
    [p('bad.env'), '-x', p('.env.example'), '-s', p('schema.json')],
    [p('warn.env'), '-x', p('.env.example'), '-f', 'json'],
    [p('good.env'), '-x', p('.env.example'), '-s', p('schema.json'), '-f', 'json'],
    [p('laravel.env'), '--skip-example', '-p', 'laravel', '-f', 'json'],
  ];
  for (const args of runs) {
    const io = capture();
    await main(args, io);
    const all = io.out + io.err;
    assert.equal(all.includes(SECRET), false, args.join(' '));
    assert.equal(all.includes(APP_KEY.slice(7)), false, args.join(' '));
  }
});

test('the default .env.example is optional', async () => {
  const io = capture();
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    file('.env', 'A=1\n');
    rmSync(p('.env.example'));
    assert.equal(await main([], io), 0);
    assert.match(io.err, /note: no \.env\.example found/);
    assert.match(io.out, /^Checked \.env \(1 key\)\n/);
  } finally {
    process.chdir(cwd);
    file('.env.example', 'APP_ENV=local\nDB_PASSWORD= # @required\nMAIL_HOST=\n');
  }
});

test('exit 2 for usage errors, missing files and invalid schemas', async () => {
  const cases = [
    [['a.env', 'b.env'], /at most one env file/],
    [['a.env', '--env', 'b.env'], /either as an argument or with --env/],
    [['-f', 'xml'], /--format must be text or json/],
    [['-p', 'rails'], /--preset must be one of: laravel/],
    [['-x', 'a', '--skip-example'], /cannot be combined/],
    [[p('missing.env')], /cannot read env file .*missing\.env: file not found/],
    [[p('good.env'), '-x', p('nope.example')], /cannot read example file/],
    [[p('good.env'), '-s', p('broken-schema.json')], /unknown type "colour"/],
    [['--what'], /Unknown option/],
  ];
  for (const [args, message] of cases) {
    const io = capture();
    assert.equal(await main(args, io), 2, args.join(' '));
    assert.match(io.err, message);
  }
});

test('parseCli defaults', () => {
  assert.deepEqual(parseCli([]), {
    command: 'check',
    env: '.env',
    example: undefined,
    exampleExplicit: false,
    skipExample: false,
    schema: undefined,
    preset: undefined,
    requireValues: false,
    ignoreExtra: false,
    strict: false,
    format: 'text',
    quiet: false,
    noColor: false,
  });
});

test('help, version and the bin script', async () => {
  const io = capture();
  assert.equal(await main(['--help'], io), 0);
  assert.match(io.out, /Usage:\n  env-file-validator \[env-file\] \[options\]/);
  const v = capture();
  await main(['--version'], v);
  assert.equal(v.out, '1.0.1\n');

  const run = (args) =>
    new Promise((resolve) => execFile(process.execPath, [BIN, ...args], (error, stdout) => resolve({ code: error ? error.code : 0, stdout })));
  assert.equal((await run([p('good.env'), '-x', p('.env.example')])).code, 0);
  assert.equal((await run([p('bad.env'), '-x', p('.env.example')])).code, 1);
  assert.equal((await run([p('missing.env')])).code, 2);
});
