import { startMail } from '../../../infra/scripts/local-mail.mjs';
import { startStorage } from '../../../infra/scripts/local-storage.mjs';
import { startApi } from '../src/api-runtime.js';
import { startWorker } from '../src/worker-runtime.js';
import { createContext, until } from './helpers.js';

const ORIGIN = 'http://localhost:5173';
export const PASSWORD = 'a long enough phrase';
export const CHROME = 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140.0 Safari/537.36';
export const PHONE = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';
let people = 0;

/** The api and the worker with a mailbox and storage. Limits that would only slow tests down can be raised. */
export async function startAccounts(
  redisIndex,
  { limits = {}, lifecycle = {}, daily = {}, voices = [], env = {} } = {},
) {
  const [mail, storage] = await Promise.all([startMail(), startStorage()]);
  const context = await createContext(
    redisIndex,
    { EMAIL_SMTP_URL: mail.smtpUrl, OBJECT_STORAGE_ENDPOINT: storage.url, ...env },
    { requestsPerMinute: 100_000 },
  );
  const { product } = context;
  context.product = {
    ...product,
    limits: {
      ...product.limits,
      auth: { ...product.limits.auth, ...limits },
      lifecycle: { ...product.limits.lifecycle, ...lifecycle },
    },
    voices: { ...product.voices, voices: [...product.voices.voices, ...voices.map((key) => ({ key }))] },
    quotas: { ...product.quotas, daily: { ...product.quotas.daily, ...daily } },
  };
  const [api, worker] = await Promise.all([startApi(context), startWorker(context)]);
  const base = `http://127.0.0.1:${api.server.address().port}/api/v1`;

  /** One browser: keeps its cookie and its access token. */
  function browser(userAgent = CHROME) {
    const state = { cookie: null, token: null };
    const send = async (method, path, body, { headers = {}, raw } = {}) => {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: {
          origin: ORIGIN,
          'x-tarq-client': 'web',
          'user-agent': userAgent,
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(state.cookie && path.startsWith('/auth') ? { cookie: `tarq_refresh=${state.cookie}` } : {}),
          ...(state.token ? { authorization: `Bearer ${state.token}` } : {}),
          ...headers,
        },
        body: raw ?? (body ? JSON.stringify(body) : undefined),
      });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) state.cookie = /tarq_refresh=([^;]*)/.exec(setCookie)[1] || null;
      const isJson = response.headers.get('content-type')?.includes('json');
      const json = isJson ? await response.json() : null;
      if (json?.data?.access_token) state.token = json.data.access_token;
      return {
        status: response.status,
        data: json?.data,
        error: json?.error,
        json,
        setCookie,
        headers: response.headers,
        response,
      };
    };
    return {
      state,
      send,
      get: (path, options) => send('GET', path, undefined, options),
      post: (path, body = {}, options) => send('POST', path, body, options),
      patch: (path, body, options) => send('PATCH', path, body, options),
      del: (path, options) => send('DELETE', path, undefined, options),
    };
  }

  const newEmail = () => `person${(people += 1)}@example.com`;
  const mailTo = (email, match = /./, after = 0) =>
    until(() => mail.messages.slice(after).findLast((item) => item.to.includes(email) && match.test(item.subject)));
  const codeFor = async (email, match = /code/, after = 0) =>
    /^\d{6}/.exec((await mailTo(email, match, after)).subject)[0];
  const form = (email) => ({
    name: 'Asha Rao',
    email,
    password: PASSWORD,
    adult_confirmed: true,
    terms_version: context.product.limits.account.terms_version,
    privacy_version: context.product.limits.account.privacy_version,
  });
  /** Somebody who has finished registering. */
  async function person(email = newEmail(), userAgent = CHROME) {
    const own = browser(userAgent);
    const { data } = await own.post('/auth/register', form(email));
    const answer = await own.post('/auth/verify-email', {
      registration_id: data.registration_id,
      code: await codeFor(email),
    });
    if (answer.status !== 200) throw new Error(`Registration failed: ${JSON.stringify(answer.json)}`);
    return { ...own, email, id: answer.data.user.id, user: answer.data.user };
  }
  return {
    base,
    api,
    worker,
    context,
    mail,
    storage,
    browser,
    person,
    form,
    newEmail,
    mailTo,
    codeFor,
    db: api.container.db,
    redis: api.container.redis,
    async stop() {
      await worker.stop();
      await api.stop();
      await Promise.all([mail.stop(), storage.stop()]);
    },
  };
}
