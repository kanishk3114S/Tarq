/**
 * Strips environment variables belonging to other processes before anything loads (SEC-06, ADR-0032).
 * Note: the hosting platform still passes all project variables into each container; this only limits
 * what lives in `process.env` inside Node.
 */
const FOR_AI_ONLY =
  /^(LLM_|STT_|TTS_|LANGSMITH_|LANGCHAIN_|CHECKPOINT_|HMAC_KEY|PROVIDER_CONFIG_PATH$|ALLOW_LIVE_PROVIDERS$)/;

/** @param {NodeJS.ProcessEnv} [env] */
export function filterNodeEnv(env = process.env) {
  const removed = [];
  for (const key of Object.keys(env)) {
    if (FOR_AI_ONLY.test(key)) {
      delete env[key];
      removed.push(key);
    }
  }
  return removed;
}
