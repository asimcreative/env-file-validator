# env-file-validator: validate .env files against .env.example (Laravel, Node.js, Docker)

env-file-validator is a free, open-source command-line tool for developers and DevOps teams that checks a `.env` file against `.env.example` and an optional JSON schema, and reports missing and empty keys, wrong types, duplicates, syntax errors, unquoted spaces and Laravel mistakes like a bad `APP_KEY` or `APP_DEBUG=true` in production. Secret values are never printed. Built by [Muhammad Asim Saleem](https://www.asimsaleem.dev).

```bash
npx @asimcreative/env-file-validator
```

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-339933?logo=node.js&logoColor=white)
![Dependencies: 0](https://img.shields.io/badge/dependencies-0-brightgreen)
[![CI](https://github.com/asimcreative/env-file-validator/actions/workflows/ci.yml/badge.svg)](https://github.com/asimcreative/env-file-validator/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@asimcreative/env-file-validator.svg)](https://www.npmjs.com/package/@asimcreative/env-file-validator)

## Sample output

```text
$ env-file-validator --schema env.schema.json --preset laravel
Checked .env (15 keys) against .env.example (15 keys), schema env.schema.json (6 rules), preset laravel

ERRORS (7)
  .env:1   Value of APP_NAME contains spaces but is not quoted; Laravel (phpdotenv) refuses to load the file  [unquoted-space]
  .env:3   APP_KEY decodes to 8 bytes; AES-256-CBC needs 32. Run php artisan key:generate (value: ******** (19 chars))  [laravel-app-key]
  .env:9   DB_PORT must be a port number (1-65535) (value: ****** (6 chars))  [type]
  .env:12  DB_PASSWORD is required but empty  [empty-value]
  .env:13  DB_USERNAME is defined 2 times (lines 11, 13); only the last value is used  [duplicate-key]
  .env:17  MAIL_FROM_ADDRESS must be an email address (value: ******** (11 chars))  [type]
  .env     MAIL_HOST is in .env.example but missing from .env  [missing-key]

WARNINGS (2)
  .env:4   APP_DEBUG is true while APP_ENV=production; error pages will show stack traces and environment details  [laravel-debug]
  .env:18  STRIPE_SECRET is not in .env.example  [extra-key]

FAILED: 7 errors, 2 warnings
```

(Real output, exit code `1`.)

## Why

Most "the site is down after deploy" incidents on small projects come down to the `.env` file: a key added to `.env.example` but never set on the server, a password with a space that is not quoted, a copied `APP_KEY` that lost a character, `APP_DEBUG=true` left on in production, or the same key twice with different values. The app often boots anyway and fails later, on the first email, queue job or encrypted cookie.

`env-file-validator` checks the file in a fraction of a second, from a terminal, a deploy script or CI, and tells you exactly which line is wrong without ever showing the secret on that line. That last part matters: the output is safe to paste into a ticket or keep in CI logs.

## Features

- **Compare with `.env.example`**: keys missing from `.env` are errors, keys not in the example are warnings (`--ignore-extra` to silence).
- **Required values**: mark keys with `# @required` in `.env.example`, use `"required": true` in the schema, or `--require-values` for all keys (with `# @optional` exceptions). Empty required values are errors.
- **Schema types** in a small JSON file: `string`, `int`, `bool`, `url`, `email`, `enum`, `regex` and `port`, with `min`/`max`, `minLength`/ `maxLength`, `protocols`, `values` and `pattern`.
- **File problems**: syntax errors with line numbers, duplicate keys, unquoted values with spaces, `#` inside unquoted values, unmatched quotes, spaces around `=`, odd key names and `${VAR}` references to undefined keys.
- **Laravel preset** (`--preset laravel`): `APP_KEY` must be `base64:` plus a 32-byte key (16 bytes for an `AES-128-*` `APP_CIPHER`), `APP_DEBUG=true` with `APP_ENV=production` is flagged, `APP_URL` must be an absolute http(s) URL, and unquoted spaces become errors because phpdotenv refuses them.
- **Never prints values**: messages name the key and the rule, and at most show `******** (19 chars)`. The test suite checks this for every output.
- **dotenv-compatible parser**: `export` prefix, single, double and backtick quotes, escapes (`\n`, `\t`, `\"`, `\\`, `\$`) and multi-line values in double quotes, `${VAR}` and `${VAR:-default}` expansion, inline comments, CRLF line endings and a UTF-8 BOM.
- **Text or JSON output**, `--strict` to fail on warnings, clear exit codes.
- **Zero dependencies**: Node.js 20+ only.

## Install

Run it once without installing:

```bash
npx @asimcreative/env-file-validator
```

Install the command globally:

```bash
npm install -g @asimcreative/env-file-validator
env-file-validator
```

Or add it to a project as a dev dependency:

```bash
npm install --save-dev @asimcreative/env-file-validator
```

```json
{
  "scripts": {
    "env:check": "env-file-validator --schema env.schema.json"
  }
}
```

Requires Node.js 20 or newer. It works for any project that uses `.env` files (Laravel, Node.js, Django, Docker Compose); only the preset is Laravel-specific.

## Usage

```bash
env-file-validator [env-file] [options]
```

```bash
# .env against .env.example in the current folder
env-file-validator

# Another file, a schema and the Laravel checks
env-file-validator .env.production --schema env.schema.json --preset laravel

# Every key in the example must have a value, warnings fail too
env-file-validator --require-values --strict

# Machine-readable output
env-file-validator --format json
```

A clean run:

```text
$ env-file-validator .env.production --schema env.schema.json --preset laravel
Checked .env.production (15 keys) against .env.example (15 keys), schema env.schema.json (6 rules), preset laravel

OK: 0 errors, 0 warnings
```

### Marking required keys in `.env.example`

```bash
APP_KEY=            # @required
DB_PASSWORD=        # @required
MAIL_USERNAME=      # @optional  (allowed to stay empty with --require-values)
MAIL_FROM_ADDRESS="hello@example.com"
```

The marker is an ordinary inline comment, so every loader ignores it.

### Schema file

```json
{
  "APP_ENV": { "type": "enum", "values": ["local", "staging", "production"], "required": true },
  "APP_DEBUG": "bool",
  "DB_PORT": "port",
  "MAIL_PORT": "port",
  "MAIL_FROM_ADDRESS": { "type": "email", "required": true },
  "STRIPE_SECRET": { "type": "regex", "pattern": "^sk_(test|live)_[A-Za-z0-9]+$" }
}
```

A rule is either a type name or an object. Keys starting with `$` (such as `$comment`) are ignored. Unknown types or properties stop the run with exit code `2`, so a typo in the schema cannot silently disable a check.

| Type | Accepts | Options |
| --- | --- | --- |
| `string` | anything (the default) | `minLength`, `maxLength` |
| `int` | whole numbers such as `42` or `-7` | `min`, `max` |
| `bool` | `true`/`false`, `1`/`0`, `yes`/`no`, `on`/`off`, `(true)`/`(false)` | |
| `url` | absolute URLs | `protocols` (default `["http", "https"]`), e.g. `["redis", "rediss"]` |
| `email` | `name@domain.tld` | |
| `enum` | one of a fixed list (case-sensitive) | `values` (required) |
| `regex` | values matching a JavaScript regular expression | `pattern` (required), `flags` |
| `port` | `1` to `65535` | |

Every rule also takes `required` (`true` means the key must exist and must not be empty) and `description`. Empty values of optional keys are not type checked. Ready-made schemas: [`examples/laravel.schema.json`](examples/laravel.schema.json) and [`examples/node-api.schema.json`](examples/node-api.schema.json).

### JSON output

```json
{
  "ok": false,
  "env": ".env",
  "example": ".env.example",
  "schema": "env.schema.json",
  "preset": "laravel",
  "strict": false,
  "summary": { "errors": 7, "warnings": 2, "keys": 15, "exampleKeys": 15, "schemaKeys": 6 },
  "issues": [
    {
      "file": ".env",
      "level": "error",
      "code": "laravel-app-key",
      "message": "APP_KEY decodes to 8 bytes; AES-256-CBC needs 32. Run php artisan key:generate",
      "key": "APP_KEY",
      "line": 3,
      "masked": "******** (19 chars)"
    }
  ]
}
```

## Options

| Option | Default | Description |
| --- | --- | --- |
| `[env-file]`, `-e, --env <file>` | `.env` | File to check. |
| `-x, --example <file>` | `.env.example` | Reference file. When not given and `.env.example` does not exist, the comparison is skipped with a note. |
| `--skip-example` | off | Do not compare with an example file. |
| `-s, --schema <file>` | none | JSON schema with types and required keys. |
| `-p, --preset <name>` | none | `laravel`. |
| `--require-values` | off | Every key in the example must have a value, except keys marked `# @optional`. |
| `--ignore-extra` | off | Do not warn about keys that are not in the example. |
| `--strict` | off | Exit `1` on warnings too. |
| `-f, --format <f>` | `text` | `text` or `json`. |
| `-q, --quiet` | off | Print nothing when there are no problems. |
| `--no-color` | off | Plain text. Colour is also off when stdout is not a terminal or `NO_COLOR` is set. |
| `-h, --help` / `-v, --version` | | Help and version. |

## Checks

| Code | Level | Meaning |
| --- | --- | --- |
| `syntax` | error | Line is not `KEY=value`, invalid name, unterminated quote, text after a closing quote. |
| `missing-key` | error | Key from the example or a required schema key is not in the file. |
| `empty-value` | error | Required key has an empty value. |
| `duplicate-key` | error | Key is set more than once. The usual loaders (phpdotenv in Laravel, dotenv for Node) keep the last value, so the earlier line has no effect. (Warning in the example file.) |
| `type` | error | Value does not match its schema type. |
| `unquoted-space` | warning | `KEY=two words`. Error with `--preset laravel`. |
| `inline-hash` | warning | `KEY=abc#123`: some loaders cut the value at `#`. |
| `stray-quote` | warning | Value starts or ends with an unmatched quote. |
| `spaces-around-equals` | warning | `KEY = value`: Docker `--env-file` keeps the spaces. |
| `key-name` | warning | Name contains `.` or `-`. |
| `undefined-reference` | warning | `${NAME}` refers to a key not defined earlier in the file. |
| `extra-key` | warning | Key is not in the example. |
| `laravel-app-key` | error/warning | Missing, empty, malformed or wrong-size `APP_KEY` (warning for a raw 32-character key). |
| `laravel-debug` | warning | `APP_DEBUG=true` while `APP_ENV=production`. |
| `laravel-url` | error/warning | `APP_URL` is not an absolute http(s) URL (warning when missing, or `http://` in production). |

## Recipes

### Laravel deploy script: stop before `php artisan migrate`

```bash
#!/usr/bin/env bash
set -e
cd /home/user/app
git pull --ff-only
npx -y @asimcreative/env-file-validator --preset laravel --schema env.schema.json
composer install --no-dev --optimize-autoloader
php artisan migrate --force
php artisan config:cache
```

`set -e` aborts the deploy when the validator exits with `1`.

### CI: validate the committed test environment

GitHub Actions step:

```yaml
- name: Validate .env.testing
  run: npx -y @asimcreative/env-file-validator .env.testing --schema env.schema.json --strict
```

GitLab CI job that checks the real file from a protected variable:

```yaml
env-check:
  image: node:22-alpine
  script:
    - printf '%s' "$PRODUCTION_ENV" > .env.production
    - npx -y @asimcreative/env-file-validator .env.production --preset laravel --schema env.schema.json -f json
```

The output never contains values, so the job log is safe to keep.

### Nightly check of every client server (cron)

```cron
# 06:00 daily. cron mails any output; --quiet keeps clean runs silent.
0 6 * * *  for d in /home/*/public_html; do [ -f "$d/.env" ] && (cd "$d" && npx -y @asimcreative/env-file-validator --preset laravel --quiet || echo "^ $d"); done
```

### Git pre-commit hook

```bash
# .git/hooks/pre-commit (make it executable)
npx --no-install env-file-validator --quiet
```

### Use it as a library

```js
import { readFileSync } from 'node:fs';
import { validateEnv, parseSchema } from '@asimcreative/env-file-validator';

const result = validateEnv({
  env: readFileSync('.env', 'utf8'),
  example: readFileSync('.env.example', 'utf8'),
  schema: parseSchema(readFileSync('env.schema.json', 'utf8')),
  preset: 'laravel',
});
if (!result.ok) console.error(result.issues);
```

`parseEnv(text)` is exported too, if you only need the parser.

## Syntax supported

```bash
# Full-line comment
APP_NAME=Shop
PLAIN=value                      # inline comment (needs a space before #)
EMPTY=
export EXPORTED=1                # "export " prefix is ignored
DOUBLE="tab\there\nnew line"     # escapes: \n \r \t \f \v \" \\ \$
SINGLE='literal $HOME \n'        # no escapes, no expansion
BACKTICK=`literal`
EXPANDED="${APP_NAME} (${APP_ENV:-local})"
MULTILINE="-----BEGIN KEY-----
MIIBOgIBAAJBAKj34
-----END KEY-----"
```

Quoted values can span lines. If a closing quote is forgotten, the value ends at the next line that looks like an assignment (`UPPER_CASE=`), which is reported as an unterminated value, and checking continues from there.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | No errors. Warnings are allowed unless `--strict` is set. |
| `1` | Errors found, or warnings with `--strict`. |
| `2` | Invalid arguments, a file that cannot be read, or an invalid schema. |

## Troubleshooting

**"note: no .env.example found".** Only the syntax and duplicate checks ran. Point to the reference with `--example path/to/file`, or add `--schema`/`--preset`.

**A key in the example has a real default and may stay as it is.** That is fine: empty values are only errors for required keys. Use `# @optional` to exempt a key from `--require-values`.

**`undefined-reference` for a variable set by the server.** `${VAR}` is resolved from keys defined earlier in the same file. If the value comes from the real environment at runtime, the warning is expected; the type, required-value and Laravel checks are skipped for that key, because its value is not known here.

**`duplicate-key` but the app works.** Laravel (phpdotenv) and Node's dotenv both use the last value, so the earlier line is dead: someone who edits that one sees no change. Delete one.

**Windows line endings.** CRLF files are read correctly.

## FAQ

### Is env-file-validator free?

Yes. It is open source under the MIT licence, has zero dependencies and only needs Node.js 20 or newer.

### Does it print my secret values?

No. Messages name the key and the rule and at most show a mask such as `******** (19 chars)`, and the test suite checks this for every output, so the text and JSON output are safe to keep in CI logs or paste into a ticket.

### Does it only work with Laravel?

No. It checks any project that uses `.env` files, such as Laravel, Node.js, Django or Docker Compose. Only the `--preset laravel` checks (`APP_KEY`, `APP_DEBUG`, `APP_URL` and unquoted spaces) are Laravel-specific.

### How do I stop a deploy when the .env file is broken?

Run it before your deploy steps: it exits with code `1` on errors (or on warnings with `--strict`), so `set -e` in a shell script or a failing CI step stops the deploy. See the Recipes section for a Laravel deploy script, GitHub Actions and GitLab CI.

### Why does Laravel refuse to load my .env file?

A common cause is a value with spaces that is not quoted, such as `APP_NAME=My Shop`: phpdotenv refuses to load the file. env-file-validator reports it as `unquoted-space`, an error with `--preset laravel`. Quote the value: `APP_NAME="My Shop"`.

### Which value wins when a key is defined twice?

The last one, in Laravel (phpdotenv 5) as well as Node's dotenv. The earlier line has no effect, and editing it by mistake changes nothing. That is why `duplicate-key` is an error; delete one of the lines.

## License

[MIT](LICENSE) © 2026 Muhammad Asim Saleem. Made in Karachi by [asimsaleem.dev](https://www.asimsaleem.dev).
