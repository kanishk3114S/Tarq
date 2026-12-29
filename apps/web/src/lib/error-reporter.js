/**
 * Tells an error tracker where the code broke, and nothing else (OBS-04). A message can repeat what somebody typed or
 * said, so it never leaves the browser: only the kind of the error, the lines of our own code, and the page without its
 * ids. No cookies, no clicks, no recording of the screen. It speaks the Sentry protocol by hand, because the official
 * package collects much more by default and is bigger than the rest of the page.
 */
const MOST_PER_PAGE = 10;
const FRAME = /([\w$.<>[\] ]*?)(?: \(|@|at )?(https?:\/\/[^\s()]+?):(\d+):(\d+)\)?$/;
const KIND = /^[A-Z][A-Za-z]{2,40}$/;
const CODE = /^[A-Z][A-Z_]{2,40}$/;

/** An id is anything with a digit or an underscore in it. `/app/debate/dbt_1f` becomes `/app/debate/:id`. @param {string} path */
export const pageOf = (path) => path.replace(/\/[^/]*[\d_][^/]*/g, '/:id').slice(0, 100);

/** Our own files only, newest call last, as the protocol wants it. @param {string} [stack] @param {string} [origin] */
export function framesOf(stack = '', origin = window.location.origin) {
  return stack
    .split('\n')
    .flatMap((line) => {
      const found = FRAME.exec(line.trim());
      if (!found || !found[2].startsWith(origin)) return [];
      const [, name, url, row, column] = found;
      return {
        function: name.replace(/^at /, '').trim() || '?',
        filename: new URL(url).pathname,
        lineno: Number(row),
        colno: Number(column),
        in_app: true,
      };
    })
    .slice(0, 20)
    .reverse();
}

/**
 * @param {any} error @param {{release: string, appEnv: string, path: string, origin?: string, at?: Date, id?: string}} about
 */
export function reportOf(error, { release, appEnv, path, origin, at = new Date(), id = crypto.randomUUID() }) {
  const kind = KIND.test(error?.name) ? error.name : 'Error';
  return {
    event_id: id.replaceAll('-', ''),
    timestamp: at.toISOString(),
    platform: 'javascript',
    level: 'error',
    release,
    environment: appEnv,
    transaction: pageOf(path),
    ...(CODE.test(error?.code) && { tags: { code: error.code } }),
    exception: { values: [{ type: kind, stacktrace: { frames: framesOf(error?.stack, origin) } }] },
  };
}

/** @param {{errorTrackerDsn: string | null, release: string, appEnv: string}} config @returns {() => void} Stop. */
export function startErrorReporter({ errorTrackerDsn, release, appEnv }) {
  if (!errorTrackerDsn) return () => {};
  const dsn = new URL(errorTrackerDsn);
  const parts = dsn.pathname.split('/');
  const project = parts.pop();
  const address = `${dsn.origin}${parts.join('/')}/api/${project}/envelope/?sentry_key=${dsn.username}&sentry_version=7`;
  const told = new Set();

  const report = (error) => {
    const event = reportOf(error, { release, appEnv, path: window.location.pathname });
    const same = JSON.stringify(event.exception);
    // Something that breaks on every frame is one report.
    if (told.has(same) || told.size >= MOST_PER_PAGE) return;
    told.add(same);
    const body = [{ event_id: event.event_id }, { type: 'event' }, event]
      .map((part) => JSON.stringify(part))
      .join('\n');
    // A plain text body needs no question to the tracker first. Whether it arrives is no concern of the person's.
    fetch(address, {
      method: 'POST',
      body,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive: true,
    }).catch(() => {});
  };
  const onError = (event) => report(event.error);
  const onRejection = (event) => report(event.reason);
  const onCrash = (event) => report(event.detail);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  window.addEventListener('tarq:crash', onCrash);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    window.removeEventListener('tarq:crash', onCrash);
  };
}
