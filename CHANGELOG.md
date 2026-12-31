# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## 1.0.3 - 2026-12-31

Published from GitHub Actions with npm provenance, so npm shows where and how this version was built.

## 1.0.2 - 2026-12-31

Published to npm as `@asimcreative/env-file-validator`.

### Fixed

- `${NAME-default}` (without the colon) was read as a reference to a variable called `NAME-default`, so it expanded to an empty value and warned about an undefined reference. The default is now used when `NAME` is unset, as in Docker Compose; `${NAME:-default}` still also covers an empty value.

## 1.0.1 - 2026-12-21

### Fixed

- Schema rules with `min` greater than `max` (int) or `minLength` greater than `maxLength` (string) are now rejected as schema mistakes (exit code `2`) instead of silently failing every value.
- The `duplicate-key` message and the README said that loaders disagree and that Laravel (phpdotenv) uses the first value. Checked with phpdotenv 5.8 and dotenv 18: both use the last value. The message now says "only the last value is used".
- A required key set from the server environment, such as `DB_PASSWORD=${SERVER_DB_PASSWORD}`, was reported as "required but empty", and the Laravel preset called `APP_KEY=${...}` empty and `APP_URL=${SCHEME}://...` invalid. These keys now get only the `undefined-reference` warning, as the README already said for type checks.

## 1.0.0 - 2026-12-16

First public release.

### Added

- CLI `env-file-validator [env-file]` that checks `.env` (or any file) and compares it with `.env.example` when present: missing keys are errors, extra keys are warnings (`--ignore-extra`).
- Required values via `# @required` markers in the example, `"required": true` in the schema or `--require-values` (with `# @optional` exceptions).
- JSON schema files with the types `string`, `int`, `bool`, `url`, `email`, `enum`, `regex` and `port`, and the options `min`, `max`, `minLength`, `maxLength`, `protocols`, `values`, `pattern` and `flags`. Mistakes in the schema stop the run with exit code `2`.
- File checks: syntax errors with line numbers, duplicate keys, unquoted values with spaces, `#` in unquoted values, unmatched quotes, spaces around `=`, key names with `.` or `-`, and `${VAR}` references to undefined keys.
- Laravel preset: `APP_KEY` format and size (32 bytes, or 16 with an `AES-128-*` `APP_CIPHER`), `APP_DEBUG=true` with `APP_ENV=production`, `APP_URL` as an absolute http(s) URL, and unquoted spaces as errors.
- dotenv-compatible parser: `export` prefix, single, double and backtick quotes, escapes and multi-line values in double quotes, `${VAR}` and `${VAR:-default}` expansion, inline comments, CRLF and BOM handling, and a guard that stops a forgotten closing quote from swallowing the file.
- Values are never printed; messages show at most a masked length.
- Text and JSON output, `--strict`, `--quiet` and `--no-color`.
- Exit codes: `0` no errors, `1` errors (or warnings with `--strict`), `2` usage, file or schema errors.
- Example schemas for Laravel and Node.js APIs, and an annotated `.env.example`.
- Library API: `parseEnv`, `validateEnv`, `parseSchema`, `checkValue`, `checkAppKey`, `mask` and the formatters.
