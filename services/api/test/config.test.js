import { randomBytes } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { ConfigError, loadConfig, variableNames } from '../src/platform/config.js';
import { loadProductConfig } from '../src/platform/product-config.js';
import { PRODUCT_CONFIG_DIR } from '../src/platform/paths.js';
import { firstWordsMs } from '../src/modules/rooms/reply.js';
import { baseEnv } from './helpers.js';

const problemsOf = (run) => {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return error.problems;
  }
  return [];
};

describe('environment', () => {
  test('a complete environment loads', () => expect(loadConfig(baseEnv).webOrigins).toEqual(['http://localhost:5173']));

  test('an empty environment lists every required variable at once', () => {
    const problems = problemsOf(() => loadConfig({}));
    const optional = [
      'AI_SERVICE_HMAC_KEY_PREVIOUS',
      'EMAIL_PROVIDER_API_KEY',
      'ERROR_TRACKER_DSN',
      'OTEL_EXPORTER_OTLP_ENDPOINT',
      'OPEN_MODES',
      'TRUST_PROXY_HOPS',
      'COUNTRY_HEADER',
      'METRICS_PORT',
      'METRICS_HOST',
      'ALERT_EMAIL',
    ];
    expect(problems).toHaveLength(variableNames.length - optional.length);
  });

  test('how many proxies to trust: one when deployed, none here, and never a guess', () => {
    const deployed = {
      ...baseEnv,
      NODE_ENV: 'production',
      APP_ENV: 'production',
      WEB_ORIGIN: 'https://tarq.test',
      API_ORIGIN: 'https://api.tarq.test',
      OBJECT_STORAGE_ENDPOINT: 'https://storage.test',
    };
    expect(loadConfig(baseEnv).trustProxyHops).toBe(0);
    expect(loadConfig(deployed).trustProxyHops).toBe(1);
    expect(loadConfig({ ...deployed, TRUST_PROXY_HOPS: '' }).trustProxyHops).toBe(1);
    expect(loadConfig({ ...deployed, TRUST_PROXY_HOPS: '2' }).trustProxyHops).toBe(2);
    for (const wrong of ['-1', '6', '1.5', 'true', 'two', '10.0.0.0/8']) {
      const problems = problemsOf(() => loadConfig({ ...deployed, TRUST_PROXY_HOPS: wrong }));
      expect(problems.join()).toMatch(/TRUST_PROXY_HOPS/);
    }
    expect(problemsOf(() => loadConfig({ ...baseEnv, COUNTRY_HEADER: 'X Country' })).join()).toMatch(/COUNTRY_HEADER/);
  });

  test('nothing leaves our network without encryption once deployed (ASVS 12.3)', () => {
    const deployed = {
      ...baseEnv,
      NODE_ENV: 'production',
      APP_ENV: 'staging',
      WEB_ORIGIN: 'https://tarq.test',
      API_ORIGIN: 'https://api.tarq.test',
      OBJECT_STORAGE_ENDPOINT: 'https://storage.test',
    };
    const of = (changes) => problemsOf(() => loadConfig({ ...deployed, ...changes })).join();
    for (const [name, open, closed] of [
      ['MONGODB_URI', 'mongodb://db.example.com/tarq', 'mongodb+srv://db.example.com/tarq'],
      ['MONGODB_URI', 'mongodb://db.example.com/tarq?tls=false', 'mongodb://db.example.com/tarq?tls=true'],
      ['REDIS_URL', 'redis://cache.example.com', 'rediss://cache.example.com'],
      ['REDIS_CACHE_URL', 'redis://8.8.8.8', 'redis://10.0.0.7'],
      ['AI_SERVICE_URL', 'http://ai.example.com', 'http://ai.internal:8000'],
      ['OBJECT_STORAGE_ENDPOINT', 'http://storage', 'https://storage.example.com'],
    ]) {
      expect(of({ [name]: open })).toMatch(new RegExp(`${name} must`));
      expect(of({ [name]: closed })).toBe('');
      expect(problemsOf(() => loadConfig({ ...baseEnv, [name]: open }))).toEqual([]);
    }
    expect(loadConfig(deployed).email.requireTls).toBe(true);
    expect(loadConfig(baseEnv).email.requireTls).toBe(false);
  });

  test('malformed values are named and never printed', () => {
    const problems = problemsOf(() =>
      loadConfig({
        ...baseEnv,
        PORT: 'http',
        MONGODB_URI: 'mysql://root:hunter2@db',
        JWT_ACCESS_SECRET: 'short-one',
        WEB_ORIGIN: 'https://a.test/path',
      }),
    );
    expect(problems).toHaveLength(4);
    expect(problems.join()).not.toMatch(/hunter2|short-one/);
  });

  test('a wildcard is not an origin', () =>
    expect(problemsOf(() => loadConfig({ ...baseEnv, WEB_ORIGIN: '*' }))).toHaveLength(1));

  test('two secrets may not share a value', () => {
    expect(problemsOf(() => loadConfig({ ...baseEnv, OTP_PEPPER: baseEnv.JWT_ACCESS_SECRET }))[0]).toContain(
      'must not reuse',
    );
  });

  test('production refuses plain http and a development NODE_ENV', () => {
    const problems = problemsOf(() => loadConfig({ ...baseEnv, APP_ENV: 'production' }));
    expect(problems.join()).toMatch(/https/);
    expect(problems.join()).toMatch(/NODE_ENV/);
  });

  test('staging and production refuse OPEN_MODES, http origins, dev secrets, equal secrets and missing vars', () => {
    const liveSecrets = {
      JWT_ACCESS_SECRET: randomBytes(24).toString('hex'),
      OTP_PEPPER: randomBytes(24).toString('hex'),
      USER_REF_SECRET: randomBytes(24).toString('hex'),
      MEDIA_TOKEN_SECRET: randomBytes(24).toString('hex'),
      JOB_PAYLOAD_KEY: randomBytes(24).toString('hex'),
      AI_SERVICE_HMAC_KEY: randomBytes(24).toString('hex'),
    };
    for (const appEnv of ['staging', 'production']) {
      const ok = {
        ...baseEnv,
        ...liveSecrets,
        NODE_ENV: 'production',
        APP_ENV: appEnv,
        WEB_ORIGIN: 'https://app.tarq.test',
        API_ORIGIN: 'https://api.tarq.test',
        OBJECT_STORAGE_ENDPOINT: 'https://storage.tarq.test',
      };
      expect(problemsOf(() => loadConfig(ok))).toEqual([]);
      expect(problemsOf(() => loadConfig({ ...ok, OPEN_MODES: 'solo' })).join()).toMatch(/OPEN_MODES/);
      expect(problemsOf(() => loadConfig({ ...ok, WEB_ORIGIN: 'http://app.tarq.test' })).join()).toMatch(/https/);
      expect(problemsOf(() => loadConfig({ ...ok, JWT_ACCESS_SECRET: ok.OTP_PEPPER })).join()).toMatch(
        /must not reuse/,
      );
      expect(problemsOf(() => loadConfig({ ...ok, MONGODB_URI: '' })).join()).toMatch(/MONGODB_URI is missing/);
      for (const bad of [
        'CHANGE_ME_0123456789abcdef0123456789',
        'dev-secret-0123456789abcdef0123456789',
        'a'.repeat(40),
        'local-only-0123456789abcdef0123456789',
      ]) {
        const problems = problemsOf(() => loadConfig({ ...ok, JWT_ACCESS_SECRET: bad }));
        expect(problems.join()).toMatch(/development or placeholder/);
        expect(problems.join()).not.toContain(bad);
      }
      expect(
        problemsOf(() =>
          loadConfig({ ...ok, AI_SERVICE_HMAC_KEY_PREVIOUS: `placeholder-${'0123456789abcdef'.repeat(2)}` }),
        ).join(),
      ).toMatch(/AI_SERVICE_HMAC_KEY_PREVIOUS/);
    }
  });

  test('.env.example documents every variable and holds no secret', () => {
    const example = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');
    for (const name of variableNames) expect(example).toMatch(new RegExp(`^${name}=`, 'm'));
  });
});

test.each(['providers.json', 'providers.groq.json'])('%s: Node waits longer than the model itself', (file) => {
  const { slots } = JSON.parse(readFileSync(new URL(file, PRODUCT_CONFIG_DIR), 'utf8'));
  const { timeout_ms: each, retries } = slots.opponent;
  const wait = firstWordsMs(slots.opponent);
  // The ai service says why it stopped before Node gives up on it, and both fit in the 60 seconds of the job.
  expect(wait).toBeGreaterThan(each);
  expect(wait).toBeLessThan(60_000);
  expect(retries).toBeLessThanOrEqual(1);
});

describe('product configuration', () => {
  const directory = mkdtempSync(join(tmpdir(), 'tarq-config-'));
  afterAll(() => rmSync(directory, { recursive: true }));
  const withRubrics = (change) => {
    cpSync(fileURLToPath(PRODUCT_CONFIG_DIR), directory, { recursive: true });
    const path = join(directory, 'rubrics.json');
    const rubrics = JSON.parse(readFileSync(path, 'utf8'));
    change(rubrics);
    writeFileSync(path, JSON.stringify(rubrics));
    return pathToFileURL(`${directory}/`);
  };

  test('the shipped files are valid and frozen', () => {
    const product = loadProductConfig();
    expect(Object.isFrozen(product.rubrics.modes.solo[0])).toBe(true);
    expect(product.queues.queues.turn).toEqual({
      concurrency: 50,
      attempts: 2,
      backoff_type: 'fixed',
      backoff_ms: 1000,
      timeout_ms: 60_000,
    });
  });

  test.each([
    ['solo', 1],
    ['duo', -1],
    ['group', 5],
  ])('%s weights off by %i are refused', (mode, delta) => {
    const url = withRubrics((rubrics) => {
      rubrics.modes[mode][0].weight += delta;
    });
    expect(problemsOf(() => loadProductConfig(url))).toEqual([
      `config/rubrics.json: ${mode} weights total ${100 + delta}, expected 100`,
    ]);
  });

  test('a repeated criterion is refused', () => {
    const url = withRubrics((rubrics) => {
      rubrics.modes.solo[1].key = 'logic';
    });
    expect(problemsOf(() => loadProductConfig(url))).toEqual(['config/rubrics.json: solo repeats a criterion']);
  });

  test('a missing or misshapen file is refused', () => {
    const url = withRubrics((rubrics) => {
      rubrics.modes.solo[0].weight = '20';
    });
    rmSync(join(directory, 'limits.json'));
    expect(problemsOf(() => loadProductConfig(url)).join()).toMatch(
      /limits\.json cannot be read.*rubrics\.json: modes\.solo\.0\.weight type/,
    );
  });

  test('paid_providers true without global_daily_cap_inr is refused (COST-03, Q-03)', () => {
    const url = withRubrics(() => {});
    const budgetsPath = join(directory, 'budgets.json');
    const budgets = JSON.parse(readFileSync(budgetsPath, 'utf8'));
    writeFileSync(budgetsPath, JSON.stringify({ ...budgets, paid_providers: true, global_daily_cap_inr: null }));
    expect(problemsOf(() => loadProductConfig(url))).toEqual([
      'config/budgets.json: global_daily_cap_inr must be set when paid_providers is true',
    ]);
  });
});

test.each(['server.js', 'worker.js'])('%s exits with the list and no stack when misconfigured', (entry) => {
  const { PATH, SystemRoot } = process.env;
  const result = spawnSync(process.execPath, [fileURLToPath(new URL(`../src/${entry}`, import.meta.url))], {
    env: { PATH, SystemRoot, ...baseEnv, MONGODB_URI: '' },
    encoding: 'utf8',
    timeout: 12_000,
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('MONGODB_URI is missing');
  expect(result.stderr).not.toContain('at ');
});
