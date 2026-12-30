/**
 * The second part of `check:staging`: one test account, on staging only. It leaves nothing behind but deleted drafts.
 */
import { randomUUID } from 'node:crypto';

const MODES = ['solo', 'duo', 'group'];
/** Why the server may refuse to start a debate that setup calls closed. */
const CLOSED_CODES = ['MODE_DISABLED', 'CAPACITY_REACHED'];
/** The stand-in writes a sentence every 0.35 s. Everything at once means that a proxy or CDN held the events back. */
const MIN_SPREAD_MS = 300;
const STREAM_LIMIT_MS = 20_000;

/** @param {{webOrigin: string, apiOrigin: string, email: string, password: string, attempt: (name: string, work: () => Promise<{ok: boolean, detail: string}>) => Promise<void>, send: typeof fetch}} options */
export async function runAccountChecks({ webOrigin, apiOrigin, email, password, attempt, send }) {
  const headers = { origin: webOrigin, 'x-tarq-client': 'web' };
  const ask = async (method, path, body, more = {}) => {
    const response = await send(`${apiOrigin}/api/v1${path}`, {
      method,
      headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}), ...more },
      body: body && JSON.stringify(body),
    });
    const json = await response.json().catch(() => null);
    return { status: response.status, headers: response.headers, data: json?.data, code: json?.error?.code };
  };
  const once = () => ({ 'idempotency-key': randomUUID() });

  let jobId = null;
  // Production has no skeleton, so only a server that starts one may be written to.
  await attempt('auth.not_production', async () => {
    const { status, data } = await ask('POST', '/skeleton/jobs', {}, once());
    jobId = status === 201 ? data?.job_id : null;
    if (jobId) return { ok: true, detail: 'this is not production' };
    return { ok: false, detail: `/skeleton/jobs answered ${status}: production, or not ready. Nothing was written` };
  });
  if (!jobId) return;

  await attempt('auth.login', async () => {
    const { status, data, headers: answer } = await ask('POST', '/auth/login', { email, password });
    if (status !== 200) return { ok: false, detail: `HTTP ${status}` };
    const cookie = answer.get('set-cookie') ?? '';
    if (!/HttpOnly/i.test(cookie) || !/SameSite=Strict/i.test(cookie))
      return { ok: false, detail: 'refresh cookie missing HttpOnly or SameSite=Strict' };
    if (apiOrigin.startsWith('https:') && !/;\s*Secure/i.test(cookie))
      return { ok: false, detail: 'refresh cookie missing Secure' };
    if (!data?.access_token) return { ok: false, detail: 'no access token' };
    headers.authorization = `Bearer ${data.access_token}`;
    headers.cookie = cookie.split(';')[0];
    return { ok: true, detail: 'signed in with a safe refresh cookie' };
  });
  if (!headers.authorization) return;

  await attempt('auth.admin_returns_404', async () => {
    const { status } = await ask('GET', '/admin/access');
    return { ok: status === 404, detail: `HTTP ${status}` };
  });

  let modes = null;
  await attempt('auth.setup_is_consistent', async () => {
    const { status, data } = await ask('GET', '/debates/setup');
    const isWhole = MODES.every((mode) => {
      const item = data?.modes?.[mode];
      return item && item.available === (item.reason === null);
    });
    if (status !== 200 || !isWhole) return { ok: false, detail: `HTTP ${status}, or a mode without a clear state` };
    modes = data.modes;
    return { ok: true, detail: `open: ${MODES.filter((mode) => modes[mode].available).join(', ') || 'none'}` };
  });

  let topicId = null;
  const withDraft = async (mode, use) => {
    const { config, difficulty, language } = modes[mode].defaults;
    const body = { mode, config, difficulty, language, topic: { topic_id: topicId } };
    Object.assign(body, { user_position: 'for', input_mode: 'text', keep_audio: false });
    const made = await ask('POST', '/debates', body, once());
    if (made.status !== 201) return { ok: false, detail: `${mode}: create answered ${made.status} ${made.code ?? ''}` };
    let result;
    try {
      result = await use(made.data);
    } finally {
      const removed = await ask('DELETE', `/debates/${made.data.id}`);
      if (removed.status !== 200) result = { ok: false, detail: `${mode}: delete answered ${removed.status}` };
    }
    return result;
  };
  if (modes) {
    await attempt('auth.draft_create_and_discard', async () => {
      const { status, data } = await ask('GET', '/topics?limit=1');
      topicId = data?.topics?.[0]?.id ?? null;
      if (!topicId) return { ok: false, detail: `no topics (HTTP ${status}). Were they loaded?` };
      return withDraft('solo', async ({ status: state }) => ({
        ok: state === 'draft',
        detail: `saved as ${state}, and deleted`,
      }));
    });
  }
  if (topicId) {
    await attempt('auth.closed_modes_refuse_to_start', async () => {
      const closed = MODES.filter((mode) => !modes[mode].available);
      for (const mode of closed) {
        const result = await withDraft(mode, async ({ id, version }) => {
          const { status, code } = await ask('POST', `/debates/${id}/start`, { version }, once());
          return { ok: CLOSED_CODES.includes(code), detail: `${mode}: start answered ${status} ${code ?? ''}` };
        });
        if (!result.ok) return result;
      }
      return { ok: true, detail: closed.length ? `refused: ${closed.join(', ')}` : 'every mode is open' };
    });
  }

  await attempt('auth.sse_unbuffered', async () => {
    // A new one: the first has ended by now and would arrive in one piece.
    const { data } = await ask('POST', '/skeleton/jobs', {}, once());
    if (!data?.job_id) return { ok: false, detail: 'the test job did not start' };
    const stream = await send(`${apiOrigin}/api/v1/skeleton/jobs/${data.job_id}/events`, {
      headers: { origin: webOrigin },
      signal: AbortSignal.timeout(STREAM_LIMIT_MS),
    });
    if (!stream.headers.get('content-type')?.includes('text/event-stream'))
      return { ok: false, detail: 'wrong content-type' };
    if (stream.headers.get('content-encoding')) return { ok: false, detail: 'response compressed' };
    if (!stream.headers.get('cache-control')?.includes('no-transform'))
      return { ok: false, detail: 'missing no-transform' };
    let text = '';
    let pieces = 0;
    let firstAt = 0;
    for await (const piece of stream.body.pipeThrough(new TextDecoderStream())) {
      pieces += 1;
      firstAt ||= performance.now();
      text += piece;
      if (text.includes('event: done')) break;
    }
    const spread = Math.round(performance.now() - firstAt);
    const isDone = text.includes('event: done');
    return { ok: isDone && pieces >= 2 && spread >= MIN_SPREAD_MS, detail: `${pieces} pieces over ${spread} ms` };
  });

  await attempt('auth.logout', async () => {
    const { status } = await ask('POST', '/auth/logout', {});
    return { ok: status === 200 || status === 204, detail: `HTTP ${status}` };
  });
}
