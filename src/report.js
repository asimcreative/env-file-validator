// Text and JSON output. Values never reach this module; issues only carry
// masked lengths.

function paint(enabled) {
  const wrap = (code) => (text) => (enabled ? `\u001b[${code}m${text}\u001b[0m` : String(text));
  return { red: wrap(31), yellow: wrap(33), green: wrap(32), bold: wrap(1), dim: wrap(2) };
}

function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function headline(context, summary) {
  const parts = [`Checked ${context.envName} (${plural(summary.keys, 'key')})`];
  const against = [];
  if (context.exampleName) against.push(`${context.exampleName} (${plural(summary.exampleKeys, 'key')})`);
  if (context.schemaName) against.push(`schema ${context.schemaName} (${plural(summary.schemaKeys, 'rule')})`);
  if (context.preset) against.push(`preset ${context.preset}`);
  if (against.length) parts.push(`against ${against.join(', ')}`);
  return parts.join(' ');
}

export function verdict(result, strict) {
  const failed = !result.ok || (strict && result.summary.warnings > 0);
  return { failed, text: `${failed ? 'FAILED' : 'OK'}: ${plural(result.summary.errors, 'error')}, ${plural(result.summary.warnings, 'warning')}` };
}

export function formatText(result, context, { color = false, strict = false } = {}) {
  const c = paint(color);
  const out = [headline(context, result.summary)];
  const location = (i) => `${i.file}${i.line ? `:${i.line}` : ''}`;
  const width = Math.max(0, ...result.issues.map((i) => location(i).length));
  const line = (i) => `  ${location(i).padEnd(width)}  ${i.message}${i.masked ? ` (value: ${i.masked})` : ''}  ${c.dim(`[${i.code}]`)}`;

  const errors = result.issues.filter((i) => i.level === 'error');
  const warnings = result.issues.filter((i) => i.level === 'warning');
  if (errors.length) out.push('', c.bold(c.red(`ERRORS (${errors.length})`)), ...errors.map(line));
  if (warnings.length) out.push('', c.bold(c.yellow(`WARNINGS (${warnings.length})`)), ...warnings.map(line));

  const v = verdict(result, strict);
  out.push('', (v.failed ? c.red : c.green)(v.text));
  return `${out.join('\n')}\n`;
}

export function formatJson(result, context, { strict = false } = {}) {
  const v = verdict(result, strict);
  return `${JSON.stringify(
    {
      ok: !v.failed,
      env: context.envName,
      example: context.exampleName ?? null,
      schema: context.schemaName ?? null,
      preset: context.preset ?? null,
      strict,
      summary: result.summary,
      issues: result.issues,
    },
    null,
    2,
  )}\n`;
}
