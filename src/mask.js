// Values in .env files are secrets. Anything shown to the user goes through
// mask(), which keeps only the length and whether the value is empty.

export function mask(value) {
  if (value === undefined || value === null) return '(not set)';
  const text = String(value);
  if (text === '') return '(empty)';
  const length = [...text].length;
  return `${'*'.repeat(Math.min(length, 8))} (${length} char${length === 1 ? '' : 's'})`;
}
