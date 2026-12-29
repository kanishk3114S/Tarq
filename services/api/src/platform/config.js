const MIN_SECRET = 32;
const DEV_SECRET = /change[_-]?me|replace[_-]?me|placeholder|local[-_]only|dev[-_]secret|^(.)\1+$/i;

const url = (protocols) => (value) => {
  try {
    return protocols.includes(new URL(value).protocol) ? null : `must use ${protocols.join(' or ')}`;
  } catch {
    return 'is not a valid URL';
  }
};
const oneOf = (values) => (value) => (values.includes(value) ? null : `must be one of ${values.join(', ')}`);
const secret = (value) => (value.length >= MIN_SECRET ? null : `must be at least ${MIN_SECRET} characters`);
const port = (value) => (/^\d+$/.test(value) && +value > 0 && +value < 65536 ? null : 'must be a port number');
const any = () => null;
const hops = (value) => (/^[0-5]$/.test(value) ? null : 'must be a whole number from 0 to 5');
const host = (value) => (/^[a-z0-9.:-]{1,253}$/i.test(value) ? null : 'must be an address of this computer');
const address = (value) => (/^[^@\s<>]+@[^@\s<>]+$/.test(value) ? null : 'must be an email address');
/** Inside our own private network: a name without dots, or an address nobody outside can reach. */
const isPrivate = (name) =>
  !name.includes('.') ||
  /\.(internal|local|localhost)$/.test(name) ||
  /^(127|10)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(name);
/** Does this address leave our network without encryption? */
const isOpen = (value) => {
  const { protocol, hostname, searchParams } = new URL(value);
  const encrypted =
    ['https:', 'rediss:', 'smtps:', 'mongodb+srv:'].includes(protocol) ||
    searchParams.get('tls') === 'true' ||
    searchParams.get('ssl') === 'true';
  return !encrypted && !isPrivate(hostname);
};
const headerName = (value) => (/^[a-z][a-z0-9-]{1,60}$/.test(value) ? null : 'must be a header name in small letters');
const origin = (value) => {
  const issue = url(['http:', 'https:'])(value);
  if (issue) return issue;
  return new URL(value).origin === value ? null : 'must be an origin with no path or trailing slash';
};
const origins = (value) => {
  for (const item of value.split(',')) {
    const issue = origin(item.trim());
    if (issue) return issue;
  }
  return null;
};

const modes = (value) =>
  value.split(',').every((mode) => ['solo', 'duo', 'group'].includes(mode.trim()))
    ? null
    : 'must name solo, duo or group';

/** Every variable from PRD 58.2. `optional` ones may be empty. */
const VARIABLES = {
  NODE_ENV: { check: oneOf(['development', 'test', 'production']) },
  APP_ENV: { check: oneOf(['local', 'ci', 'staging', 'production']) },
  PORT: { check: port },
  WEB_ORIGIN: { check: origins },
  API_ORIGIN: { check: origin },
  TRUST_PROXY_HOPS: { check: hops, optional: true },
  COUNTRY_HEADER: { check: headerName, optional: true },
  METRICS_PORT: { check: (value) => (value === '0' ? null : port(value)), optional: true },
  METRICS_HOST: { check: host, optional: true },
  ALERT_EMAIL: { check: address, optional: true },
  LOG_LEVEL: { check: oneOf(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']) },
  RELEASE: { check: any },
  MONGODB_URI: { check: url(['mongodb:', 'mongodb+srv:']) },
  REDIS_URL: { check: url(['redis:', 'rediss:']) },
  REDIS_CACHE_URL: { check: url(['redis:', 'rediss:']) },
  JWT_ACCESS_SECRET: { check: secret, secret: true },
  OTP_PEPPER: { check: secret, secret: true },
  USER_REF_SECRET: { check: secret, secret: true },
  MEDIA_TOKEN_SECRET: { check: secret, secret: true },
  JOB_PAYLOAD_KEY: { check: secret, secret: true },
  AI_SERVICE_URL: { check: url(['http:', 'https:']) },
  AI_SERVICE_HMAC_KEY: { check: secret, secret: true },
  AI_SERVICE_HMAC_KEY_PREVIOUS: { check: secret, optional: true },
  EMAIL_PROVIDER: { check: oneOf(['smtp']) },
  EMAIL_PROVIDER_API_KEY: { check: any, optional: true },
  EMAIL_SMTP_URL: { check: url(['smtp:', 'smtps:']) },
  EMAIL_FROM: {
    check: (value) => (/^[^<>\r\n]*<?[^@\s<>]+@[^@\s<>]+>?$/.test(value) ? null : 'must be an email address'),
  },
  OBJECT_STORAGE_ENDPOINT: { check: url(['http:', 'https:']) },
  OBJECT_STORAGE_REGION: { check: any },
  OBJECT_STORAGE_BUCKET: { check: any },
  OBJECT_STORAGE_ACCESS_KEY: { check: any },
  OBJECT_STORAGE_SECRET_KEY: { check: any },
  OPEN_MODES: { check: modes, optional: true },
  ERROR_TRACKER_DSN: { check: url(['https:']), optional: true },
  OTEL_EXPORTER_OTLP_ENDPOINT: { check: url(['http:', 'https:']), optional: true },
};

/** Thrown when the environment is not usable. The message names variables and never prints their values. */
export class ConfigError extends Error {
  /** @param {string[]} problems */
  constructor(problems) {
    super(`Configuration is not valid:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

/**
 * Read and check every variable at once, so one failed start lists everything that is wrong.
 * @param {NodeJS.ProcessEnv} env
 */
export function loadConfig(env) {
  const problems = [];
  const seen = new Map();
  for (const [name, { check, optional, secret: distinct }] of Object.entries(VARIABLES)) {
    const value = env[name]?.trim() ?? '';
    if (!value) {
      if (!optional) problems.push(`${name} is missing`);
      continue;
    }
    const issue = check(value);
    if (issue) problems.push(`${name} ${issue}`);
    if (distinct) {
      if (seen.has(value)) problems.push(`${name} must not reuse the value of ${seen.get(value)}`);
      seen.set(value, name);
    }
  }
  const deployed = ['staging', 'production'].includes(env.APP_ENV ?? '');
  if (deployed && env.NODE_ENV !== 'production') problems.push('NODE_ENV must be production in staging and production');
  if (deployed && /http:/.test(`${env.WEB_ORIGIN} ${env.API_ORIGIN}`)) {
    problems.push('WEB_ORIGIN and API_ORIGIN must use https in staging and production');
  }
  // Plain smtp is allowed because the mailer then insists on STARTTLS.
  for (const name of deployed ? ['MONGODB_URI', 'REDIS_URL', 'REDIS_CACHE_URL', 'AI_SERVICE_URL'] : []) {
    if (URL.canParse(env[name] ?? '') && isOpen(env[name])) problems.push(`${name} must be encrypted (TLS)`);
  }
  // Browsers go there themselves.
  if (deployed && env.OBJECT_STORAGE_ENDPOINT?.startsWith('http:')) {
    problems.push('OBJECT_STORAGE_ENDPOINT must use https in staging and production');
  }
  if (deployed && env.OPEN_MODES?.trim()) {
    problems.push('OPEN_MODES is for local use only. Open a mode in config/limits.json instead');
  }
  if (deployed) {
    for (const [name, { secret: isSecret }] of Object.entries(VARIABLES)) {
      if (!isSecret && name !== 'AI_SERVICE_HMAC_KEY_PREVIOUS') continue;
      const value = env[name]?.trim() ?? '';
      if (value && DEV_SECRET.test(value)) problems.push(`${name} must not use a development or placeholder secret`);
    }
  }
  if (problems.length > 0) throw new ConfigError(problems);

  return Object.freeze({
    appEnv: env.APP_ENV,
    isProduction: env.APP_ENV === 'production',
    port: Number(env.PORT),
    webOrigins: env.WEB_ORIGIN.split(',').map((item) => item.trim()),
    apiOrigin: env.API_ORIGIN,
    /** How many proxies of our own stand in front. One too many and anybody can write their own address. */
    trustProxyHops: env.TRUST_PROXY_HOPS?.trim() ? Number(env.TRUST_PROXY_HOPS) : deployed ? 1 : 0,
    /** Set only where our own CDN writes this header on every request. Without it nobody's country is known. */
    countryHeader: env.COUNTRY_HEADER?.trim() || null,
    /** A port of its own for numbers about this process. No proxy may lead to it. Empty: there is none. */
    metrics: Object.freeze({
      port: env.METRICS_PORT?.trim() ? Number(env.METRICS_PORT) : null,
      host: env.METRICS_HOST?.trim() || '127.0.0.1',
    }),
    alertEmail: env.ALERT_EMAIL?.trim() || null,
    logLevel: env.LOG_LEVEL,
    release: env.RELEASE,
    mongodbUri: env.MONGODB_URI,
    redisUrl: env.REDIS_URL,
    redisCacheUrl: env.REDIS_CACHE_URL,
    userRefSecret: env.USER_REF_SECRET,
    accessSecret: env.JWT_ACCESS_SECRET,
    otpPepper: env.OTP_PEPPER,
    payloadSecret: env.JOB_PAYLOAD_KEY,
    mediaSecret: env.MEDIA_TOKEN_SECRET,
    /** Modes opened on this computer or in tests, next to what config/limits.json opens for everybody. */
    openModes: Object.freeze((env.OPEN_MODES ?? '').split(',').flatMap((mode) => mode.trim() || [])),
    /** Off only for plain http on this computer. Staging and production refuse an http address above. */
    secureCookies: env.API_ORIGIN.startsWith('https:'),
    ai: Object.freeze({ url: env.AI_SERVICE_URL.replace(/\/$/, ''), hmacKey: env.AI_SERVICE_HMAC_KEY }),
    email: Object.freeze({ smtpUrl: env.EMAIL_SMTP_URL, from: env.EMAIL_FROM, requireTls: deployed }),
    storage: Object.freeze({
      endpoint: env.OBJECT_STORAGE_ENDPOINT,
      region: env.OBJECT_STORAGE_REGION,
      bucket: env.OBJECT_STORAGE_BUCKET,
      accessKey: env.OBJECT_STORAGE_ACCESS_KEY,
      secretKey: env.OBJECT_STORAGE_SECRET_KEY,
    }),
  });
}

/** Names of all variables, for the .env.example check. */
export const variableNames = Object.keys(VARIABLES);
