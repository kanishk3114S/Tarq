const APP_ENVS = ['local', 'ci', 'staging', 'production'];

/**
 * Check the public variables. Everything here ends up in the browser, so nothing secret may be added (SEC-05).
 * @param {Record<string, string | undefined>} env
 */
export function readWebConfig(env) {
  const problems = [];
  const production = env.VITE_APP_ENV === 'production' || env.VITE_APP_ENV === 'staging';
  if (!APP_ENVS.includes(env.VITE_APP_ENV ?? '')) problems.push(`VITE_APP_ENV must be one of ${APP_ENVS.join(', ')}`);
  let apiBaseUrl = '';
  try {
    const url = new URL(env.VITE_API_BASE_URL ?? '');
    if (!['http:', 'https:'].includes(url.protocol) || (production && url.protocol !== 'https:')) throw new Error();
    apiBaseUrl = url.href.replace(/\/$/, '');
  } catch {
    problems.push(`VITE_API_BASE_URL must be ${production ? 'an https' : 'a'} URL`);
  }
  let errorTrackerDsn = null;
  if (env.VITE_ERROR_TRACKER_DSN) {
    // https://<public key>@<host>/<project>. The key is meant for browsers: it can only add reports.
    const dsn = /^https:\/\/\w+@[\w.-]+(:\d+)?\/(\w+\/)*\d+$/.exec(env.VITE_ERROR_TRACKER_DSN);
    if (dsn) errorTrackerDsn = dsn[0];
    else problems.push('VITE_ERROR_TRACKER_DSN must look like https://key@host/project');
  }
  if (problems.length) throw new Error(`Web configuration is invalid:\n- ${problems.join('\n- ')}`);
  return Object.freeze({
    apiBaseUrl,
    appEnv: /** @type {string} */ (env.VITE_APP_ENV),
    errorTrackerDsn,
    release: env.VITE_RELEASE || 'local',
  });
}
