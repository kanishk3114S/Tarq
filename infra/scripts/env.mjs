/** Local environment: reads .env and gives each process only the variables it needs (SEC-05). */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export const pythonPath = fileURLToPath(
  new URL(
    process.platform === 'win32' ? '../../services/ai/.venv/Scripts/python.exe' : '../../services/ai/.venv/bin/python',
    import.meta.url,
  ),
);

export const readEnvFile = (name = '.env') => {
  const path = resolve(root, name);
  return existsSync(path) ? parseEnv(readFileSync(path, 'utf8')) : null;
};

const AI_ONLY =
  /^(AI_PORT|AI_LOG_LEVEL|CHECKPOINT_|PROVIDER_CONFIG_PATH|LLM_|STT_|TTS_|LANGSMITH_|ALLOW_LIVE_PROVIDERS)/;
const pick = (env, test) => Object.fromEntries(Object.entries(env).filter(([name]) => test(name)));
/** What the operating system needs to start a program at all. */
const base = pick(process.env, (name) =>
  /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|TEMP|TMP|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|COMSPEC|LANG|TERM|NO_COLOR|FORCE_COLOR)$/i.test(
    name,
  ),
);

/** @param {'node' | 'ai' | 'web'} kind @param {Record<string, string>} env */
export function serviceEnv(kind, env) {
  if (kind === 'web') return { ...base, ...pick(env, (name) => name.startsWith('VITE_')) };
  if (kind === 'node') return { ...base, ...pick(env, (name) => !name.startsWith('VITE_') && !AI_ONLY.test(name)) };
  return {
    ...base,
    ...pick(env, (name) => AI_ONLY.test(name)),
    APP_ENV: env.APP_ENV,
    RELEASE: env.RELEASE,
    PORT: env.AI_PORT,
    LOG_LEVEL: env.AI_LOG_LEVEL,
    HMAC_KEY: env.AI_SERVICE_HMAC_KEY,
    HMAC_KEY_PREVIOUS: env.AI_SERVICE_HMAC_KEY_PREVIOUS ?? '',
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONUNBUFFERED: '1',
  };
}

/** Replace every CHANGE_ME with its own random value. */
export async function fillSecrets(text) {
  const { randomBytes } = await import('node:crypto');
  return text.replace(/=CHANGE_ME$/gm, () => `=${randomBytes(32).toString('base64url')}`);
}
