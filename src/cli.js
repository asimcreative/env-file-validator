import { parseArgs } from 'node:util';
import { readFileSync, existsSync } from 'node:fs';
import { validateEnv, PRESETS } from './validate.js';
import { parseSchema, SchemaError } from './schema.js';
import { formatText, formatJson, verdict } from './report.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export const HELP = `env-file-validator ${pkg.version}

Validate a .env file against .env.example, a JSON schema and presets.
Values are never printed.

Usage:
  env-file-validator [env-file] [options]

Files:
  -e, --env <file>        File to check (default .env)
  -x, --example <file>    Reference file (default .env.example, skipped if absent)
      --skip-example      Do not compare with an example file
  -s, --schema <file>     JSON schema with types and required keys

Checks:
  -p, --preset <name>     Extra checks: ${PRESETS.join(', ')}
      --require-values    Every key in the example must have a value
                          (mark exceptions with "# @optional" in the example)
      --ignore-extra      Do not warn about keys that are not in the example
      --strict            Fail on warnings too

Output:
  -f, --format <f>        text or json (default text)
  -q, --quiet             Print nothing when there are no problems
      --no-color          Plain output (also honours NO_COLOR)
  -h, --help              Show this help
  -v, --version           Show the version

Exit codes:
  0  no errors (and no warnings with --strict)
  1  errors found (or warnings with --strict)
  2  invalid arguments, unreadable file or invalid schema
`;

const OPTIONS = {
  env: { type: 'string', short: 'e' },
  example: { type: 'string', short: 'x' },
  'skip-example': { type: 'boolean' },
  schema: { type: 'string', short: 's' },
  preset: { type: 'string', short: 'p' },
  'require-values': { type: 'boolean' },
  'ignore-extra': { type: 'boolean' },
  strict: { type: 'boolean' },
  format: { type: 'string', short: 'f' },
  quiet: { type: 'boolean', short: 'q' },
  'no-color': { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
};

export class UsageError extends Error {}

export function parseCli(argv) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  } catch (err) {
    throw new UsageError(err.message);
  }
  const { values, positionals } = parsed;
  if (values.help || values.version) return { command: values.help ? 'help' : 'version' };
  if (positionals.length > 1) throw new UsageError('Give at most one env file');
  if (positionals.length && values.env) throw new UsageError('Give the env file either as an argument or with --env, not both');
  if (values.example && values['skip-example']) throw new UsageError('--example and --skip-example cannot be combined');
  const format = values.format ?? 'text';
  if (format !== 'text' && format !== 'json') throw new UsageError('--format must be text or json');
  if (values.preset !== undefined && !PRESETS.includes(values.preset)) throw new UsageError(`--preset must be one of: ${PRESETS.join(', ')}`);

  return {
    command: 'check',
    env: positionals[0] ?? values.env ?? '.env',
    example: values.example,
    exampleExplicit: values.example !== undefined,
    skipExample: Boolean(values['skip-example']),
    schema: values.schema,
    preset: values.preset,
    requireValues: Boolean(values['require-values']),
    ignoreExtra: Boolean(values['ignore-extra']),
    strict: Boolean(values.strict),
    format,
    quiet: Boolean(values.quiet),
    noColor: Boolean(values['no-color']),
  };
}

function read(file, what) {
  try {
    return readFileSync(file, 'utf8');
  } catch (err) {
    throw new UsageError(`cannot read ${what} ${file}: ${err.code === 'ENOENT' ? 'file not found' : err.message}`);
  }
}

export async function main(argv, io = {}) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  const env = io.env ?? process.env;

  let options;
  try {
    options = parseCli(argv);
  } catch (err) {
    stderr.write(`error: ${err.message}\nRun "env-file-validator --help" for usage.\n`);
    return 2;
  }
  if (options.command === 'help') {
    stdout.write(HELP);
    return 0;
  }
  if (options.command === 'version') {
    stdout.write(`${pkg.version}\n`);
    return 0;
  }

  let envText;
  let exampleText;
  let exampleName;
  let schema;
  try {
    envText = read(options.env, 'env file');
    if (!options.skipExample) {
      exampleName = options.example ?? '.env.example';
      if (options.exampleExplicit || existsSync(exampleName)) exampleText = read(exampleName, 'example file');
      else exampleName = undefined;
    }
    if (options.schema) schema = parseSchema(read(options.schema, 'schema'), options.schema);
  } catch (err) {
    if (!(err instanceof UsageError) && !(err instanceof SchemaError)) throw err;
    stderr.write(`error: ${err.message}\n`);
    return 2;
  }

  if (exampleText === undefined && !schema && !options.preset && !options.skipExample && options.format === 'text' && !options.quiet) {
    stderr.write('note: no .env.example found, so only syntax and duplicate checks run. Use --example, --schema or --preset.\n');
  }

  const result = validateEnv({
    env: envText,
    envName: options.env,
    example: exampleText,
    exampleName,
    schema,
    preset: options.preset,
    requireValues: options.requireValues,
    ignoreExtra: options.ignoreExtra,
  });
  const context = { envName: options.env, exampleName, schemaName: options.schema, preset: options.preset };
  const { failed } = verdict(result, options.strict);

  if (options.format === 'json') {
    stdout.write(formatJson(result, context, { strict: options.strict }));
  } else if (!(options.quiet && result.issues.length === 0)) {
    const color = !options.noColor && !env.NO_COLOR && Boolean(stdout.isTTY);
    stdout.write(formatText(result, context, { color, strict: options.strict }));
  }
  return failed ? 1 : 0;
}
