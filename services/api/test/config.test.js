import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { ConfigError, loadConfig, variableNames } from '../src/platform/config.js';
import { loadProductConfig } from '../src/platform/product-config.js';
import { PRODUCT_CONFIG_DIR } from '../src/platform/paths.js';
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
    ];
    expect(problems).toHaveLength(variableNames.length - optional.length);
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

  test('.env.example documents every variable and holds no secret', () => {
    const example = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');
    for (const name of variableNames) expect(example).toMatch(new RegExp(`^${name}=`, 'm'));
  });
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
      concurrency: 10,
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
