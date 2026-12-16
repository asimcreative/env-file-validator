// Checks for Laravel applications (the "laravel" preset).
//
// APP_KEY: Laravel's encrypter needs a key of exactly the cipher's size,
// 32 bytes for AES-256-CBC/GCM (the default) or 16 bytes for AES-128.
// `php artisan key:generate` writes it as "base64:" + base64(32 random bytes).

const TRUE_VALUES = new Set(['true', '(true)', '1', 'yes', 'on']);
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function expectedKeyBytes(cipher) {
  return /^aes-128-/i.test(cipher || '') ? 16 : 32;
}

/** Returns { level, code, message } or null. Never includes the key itself. */
export function checkAppKey(value, cipher) {
  const want = expectedKeyBytes(cipher);
  const cipherName = cipher || 'AES-256-CBC';
  if (value === undefined) return { level: 'error', code: 'laravel-app-key', message: 'APP_KEY is not set; run php artisan key:generate' };
  if (value === '') return { level: 'error', code: 'laravel-app-key', message: 'APP_KEY is empty; run php artisan key:generate' };

  if (value.startsWith('base64:')) {
    const encoded = value.slice(7);
    if (!encoded || !BASE64.test(encoded)) {
      return { level: 'error', code: 'laravel-app-key', message: 'APP_KEY has the base64: prefix but the rest is not valid base64' };
    }
    const bytes = Buffer.from(encoded, 'base64').length;
    if (bytes !== want) {
      return {
        level: 'error',
        code: 'laravel-app-key',
        message: `APP_KEY decodes to ${bytes} bytes; ${cipherName} needs ${want}. Run php artisan key:generate`,
      };
    }
    return null;
  }

  const length = Buffer.byteLength(value);
  if (length === want) {
    return {
      level: 'warning',
      code: 'laravel-app-key',
      message: `APP_KEY is a raw ${want}-character key; it works, but php artisan key:generate writes a base64: key with more entropy`,
    };
  }
  return {
    level: 'error',
    code: 'laravel-app-key',
    message: `APP_KEY must be "base64:" followed by a base64-encoded ${want}-byte key (or exactly ${want} raw characters); run php artisan key:generate`,
  };
}

/**
 * Runs the Laravel checks over the parsed values.
 * `skip` holds keys already reported as missing, to avoid repeating them.
 */
export function laravelChecks(env, { skip = new Set() } = {}) {
  const issues = [];
  const appEnv = env.APP_ENV;

  if (!(env.APP_KEY === undefined && skip.has('APP_KEY'))) {
    const keyIssue = checkAppKey(env.APP_KEY, env.APP_CIPHER);
    if (keyIssue) issues.push({ ...keyIssue, key: 'APP_KEY' });
  }

  if (appEnv === 'production' && env.APP_DEBUG !== undefined && TRUE_VALUES.has(env.APP_DEBUG.toLowerCase())) {
    issues.push({
      level: 'warning',
      code: 'laravel-debug',
      key: 'APP_DEBUG',
      message: 'APP_DEBUG is true while APP_ENV=production; error pages will show stack traces and environment details',
    });
  }

  if (env.APP_URL === undefined) {
    if (!skip.has('APP_URL')) issues.push({ level: 'warning', code: 'laravel-url', key: 'APP_URL', message: 'APP_URL is not set; links in emails, queues and the console will be wrong' });
  } else {
    let url = null;
    try {
      url = new URL(env.APP_URL);
    } catch {
      // Reported below.
    }
    if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname) {
      issues.push({ level: 'error', code: 'laravel-url', key: 'APP_URL', message: 'APP_URL must be an absolute http(s) URL, such as https://example.com' });
    } else if (appEnv === 'production' && url.protocol === 'http:') {
      issues.push({ level: 'warning', code: 'laravel-url', key: 'APP_URL', message: 'APP_URL uses http:// while APP_ENV=production' });
    }
  }

  return issues;
}
