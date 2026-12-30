/**
 * Checks a deployment env file for api, worker, ai, and web at once. Never prints a value.
 * Usage: npm run check:env -- --file=.env.staging.local
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { ConfigError, loadConfig } from '../../services/api/src/platform/config.js';

const PLACEHOLDER =
  /change[_-]?me|replace[_-]?me|placeholder|<(?![^<>@\s]+@[^<>@\s]+\.[^<>@\s]+>)[^>]+>|your[-_]|example\.com/i;
const URL_VARS = [
  'WEB_ORIGIN',
  'API_ORIGIN',
  'VITE_API_BASE_URL',
  'MONGODB_URI',
  'CHECKPOINT_MONGODB_URI',
  'REDIS_URL',
  'REDIS_CACHE_URL',
  'OBJECT_STORAGE_ENDPOINT',
  'STORAGE_ORIGIN',
  'EMAIL_SMTP_URL',
  'AI_SERVICE_URL',
];
const SECRET_VARS = [
  'JWT_ACCESS_SECRET',
  'OTP_PEPPER',
  'USER_REF_SECRET',
  'MEDIA_TOKEN_SECRET',
  'JOB_PAYLOAD_KEY',
  'AI_SERVICE_HMAC_KEY',
  'HMAC_KEY',
];

/** Load env values safely (raw lines preserve leading/trailing spaces & quotes for mistake detection). */
export function inspectEnvFile(filePath, { allowMissingAiUrl = true } = {}) {
  if (!existsSync(filePath)) return [`File not found: ${filePath}`];
  const rawText = readFileSync(filePath, 'utf8');
  const problems = [];
  const rawMap = new Map();

  for (const line of rawText.split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const rawVal = line.slice(eq + 1);
    rawMap.set(key, rawVal);
    if (!rawVal) continue;
    if (rawVal !== rawVal.trim()) problems.push(`${key} has leading or trailing spaces`);
    if (/^["'].*["']$/.test(rawVal.trim())) problems.push(`${key} is wrapped in quotes (remove quotes)`);
    if (PLACEHOLDER.test(rawVal)) problems.push(`${key} still contains a placeholder`);
  }

  const env = parseEnv(rawText);
  const target = env.APP_ENV || 'staging';
  const deployed = target === 'staging' || target === 'production';

  // Common URL mistakes (never print the URL!).
  for (const name of URL_VARS) {
    const val = env[name]?.trim();
    if (!val) continue;
    if (['WEB_ORIGIN', 'API_ORIGIN', 'STORAGE_ORIGIN'].includes(name) && val.endsWith('/')) {
      problems.push(`${name} must not have a trailing slash`);
    }
    if (
      deployed &&
      ['WEB_ORIGIN', 'API_ORIGIN', 'VITE_API_BASE_URL', 'OBJECT_STORAGE_ENDPOINT', 'STORAGE_ORIGIN'].includes(name) &&
      val.startsWith('http://')
    ) {
      problems.push(`${name} must use https:// in ${target}`);
    }
    if (deployed && (name === 'REDIS_URL' || name === 'REDIS_CACHE_URL') && val.startsWith('redis://')) {
      problems.push(`${name} must use rediss:// (TLS) in ${target}`);
    }
    if (name === 'MONGODB_URI' || name === 'CHECKPOINT_MONGODB_URI') {
      const raw = rawMap.get(name) ?? val;
      const schemeIdx = raw.indexOf('://');
      const rest = schemeIdx >= 0 ? raw.slice(schemeIdx + 3) : '';
      const atIdx = rest.lastIndexOf('@');
      if (atIdx >= 0) {
        const userinfo = rest.slice(0, atIdx);
        const colonIdx = userinfo.indexOf(':');
        const pass = colonIdx >= 0 ? userinfo.slice(colonIdx + 1) : '';
        if (/[#?@\s]/.test(pass)) {
          problems.push(`${name} password contains characters that must be percent-encoded`);
        }
      }
      try {
        const parsed = new URL(val);
        if (!parsed.pathname || parsed.pathname === '/') {
          problems.push(`${name} is missing a database name at the end (e.g. /tarq)`);
        }
      } catch {
        problems.push(`${name} is not a valid URL (check password percent-encoding)`);
      }
    }
  }

  // Shared HMAC check.
  if (env.HMAC_KEY && env.AI_SERVICE_HMAC_KEY && env.HMAC_KEY !== env.AI_SERVICE_HMAC_KEY) {
    problems.push('HMAC_KEY and AI_SERVICE_HMAC_KEY must match identically');
  }
  if (!env.HMAC_KEY) problems.push('HMAC_KEY is missing (copy AI_SERVICE_HMAC_KEY)');
  if (!env.CHECKPOINT_MONGODB_URI) problems.push('CHECKPOINT_MONGODB_URI is missing');
  if (!env.PROVIDER_CONFIG_PATH) problems.push('PROVIDER_CONFIG_PATH is missing');
  if (!env.STORAGE_ORIGIN) problems.push('STORAGE_ORIGIN is missing');
  if (!env.VITE_API_BASE_URL) problems.push('VITE_API_BASE_URL is missing');
  if (!env.VITE_APP_ENV) problems.push('VITE_APP_ENV is missing');
  if (target === 'production' && /^(true|1)$/i.test(env.LANGSMITH_TRACING ?? '')) {
    problems.push('LANGSMITH_TRACING must be false in production');
  }

  // Distinct secrets across the 6 Node secrets (HMAC_KEY matches AI_SERVICE_HMAC_KEY).
  const seen = new Map();
  for (const name of SECRET_VARS) {
    if (name === 'HMAC_KEY') continue;
    const val = env[name]?.trim();
    if (!val) continue;
    if (seen.has(val)) problems.push(`${name} must not reuse the value of ${seen.get(val)}`);
    seen.set(val, name);
  }

  // Reuse Node's authoritative loadConfig (allowing blank AI_SERVICE_URL when Vercel binding supplies it).
  const forLoad = allowMissingAiUrl && !env.AI_SERVICE_URL ? { ...env, AI_SERVICE_URL: 'http://tarq-ai:8080' } : env;
  try {
    loadConfig(forLoad);
  } catch (error) {
    if (error instanceof ConfigError) {
      for (const item of error.problems) {
        if (!problems.includes(item)) problems.push(item);
      }
    } else {
      throw error;
    }
  }

  return [...new Set(problems)];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = process.argv.find((item) => item.startsWith('--file='));
  if (!arg) {
    console.error('Usage: npm run check:env -- --file=.env.staging.local');
    process.exit(1);
  }
  const filePath = resolve(arg.slice('--file='.length));
  const problems = inspectEnvFile(filePath);
  if (problems.length) {
    console.error(`Found ${problems.length} problem(s) in ${filePath}:`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  console.log(`PASS check:env: ${filePath} looks valid (no values printed).`);
}
