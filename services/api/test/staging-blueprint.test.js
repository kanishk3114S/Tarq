import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { variableNames } from '../src/platform/config.js';

const ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const BLUEPRINT = resolve(ROOT, 'infra/render/staging.yaml');

/** Parse the narrow subset of Render Blueprint YAML used in infra/render/staging.yaml (no new dependency). */
function parseBlueprint(source) {
  const services = [];
  let service = null;
  let env = null;
  let inEnv = false;
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '');
    if (!line || line.trimStart().startsWith('#') || line === 'services:') continue;
    if (line.startsWith('  - type: ')) {
      service = { type: line.slice('  - type: '.length).trim(), envVars: [] };
      services.push(service);
      env = null;
      inEnv = false;
      continue;
    }
    if (!service) continue;
    if (line === '    envVars:') {
      inEnv = true;
      continue;
    }
    if (!inEnv && line.startsWith('    ') && !line.startsWith('      ')) {
      const [key, ...rest] = line.trim().split(':');
      service[key.trim()] = rest.join(':').trim();
      continue;
    }
    if (inEnv && line.startsWith('      - key: ')) {
      env = { key: line.slice('      - key: '.length).trim() };
      service.envVars.push(env);
      continue;
    }
    if (inEnv && env && line.startsWith('        ') && !line.startsWith('          ')) {
      const [key, ...rest] = line.trim().split(':');
      env[key.trim()] = rest
        .join(':')
        .trim()
        .replace(/^['"]|['"]$/g, '');
    }
  }
  return services;
}

const byName = (services, name) => services.find((item) => item.name === name);
const envMap = (service) => new Map(service.envVars.map((entry) => [entry.key, entry]));
const SECRET_KEY = /SECRET|PEPPER|HMAC_KEY|JOB_PAYLOAD_KEY|API_KEY|MONGODB_URI|SMTP_URL|ACCESS_KEY/;

describe('infra/render/staging.yaml', () => {
  const services = parseBlueprint(readFileSync(BLUEPRINT, 'utf8'));

  test('no render.yaml exists in the repo root (nothing can deploy by accident)', () => {
    expect(existsSync(resolve(ROOT, 'render.yaml'))).toBe(false);
  });

  test('declares web, api, worker, private ai, and two Key Value stores in Singapore', () => {
    const names = services.map((item) => item.name);
    expect(names).toEqual([
      'tarq-staging-redis-queue',
      'tarq-staging-redis-cache',
      'tarq-staging-ai',
      'tarq-staging-api',
      'tarq-staging-worker',
      'tarq-staging-web',
    ]);
    for (const service of services) expect(service.region).toBe('singapore');
    expect(byName(services, 'tarq-staging-ai').type).toBe('pserv');
    expect(byName(services, 'tarq-staging-worker').type).toBe('worker');
    expect(byName(services, 'tarq-staging-api').type).toBe('web');
    expect(byName(services, 'tarq-staging-web').type).toBe('web');
  });

  test('sets health checks on web services and >= 65 s shutdown delay on api, worker, ai', () => {
    expect(byName(services, 'tarq-staging-web').healthCheckPath).toBe('/healthz');
    expect(byName(services, 'tarq-staging-api').healthCheckPath).toBe('/api/v1/health/ready');
    for (const name of ['tarq-staging-api', 'tarq-staging-worker', 'tarq-staging-ai']) {
      expect(Number(byName(services, name).maxShutdownDelaySeconds)).toBeGreaterThanOrEqual(65);
    }
  });

  test('the database is brought up to date before the api starts (DATA-01)', () => {
    const command = byName(services, 'tarq-staging-api').preDeployCommand;
    expect(command).toBe('node src/commands/migrate.js');
    expect(existsSync(resolve(ROOT, 'services/api', command.split(' ')[1]))).toBe(true);
  });

  test('queue Redis uses noeviction, persistence, and no public IP allow list', () => {
    const queue = byName(services, 'tarq-staging-redis-queue');
    expect(queue.type).toBe('keyvalue');
    expect(queue.plan).toBe('256mb');
    expect(queue.maxmemoryPolicy).toBe('noeviction');
    expect(queue.persistenceMode).toBe('journal-snapshot');
    expect(queue.ipAllowList).toBe('[]');
    const cache = byName(services, 'tarq-staging-redis-cache');
    expect(cache.maxmemoryPolicy).toBe('allkeys-lru');
    expect(cache.ipAllowList).toBe('[]');
  });

  test('names every variable required by api, worker, ai, and web', () => {
    const nodeRequired = variableNames.filter((name) => name !== 'OPEN_MODES');
    for (const name of ['tarq-staging-api', 'tarq-staging-worker']) {
      const vars = envMap(byName(services, name));
      for (const required of nodeRequired) expect(vars.has(required), `${name} missing ${required}`).toBe(true);
      expect(vars.has('OPEN_MODES')).toBe(false);
      expect(vars.get('APP_ENV').value).toBe('staging');
      expect(vars.get('NODE_ENV').value).toBe('production');
    }

    const aiConfig = readFileSync(resolve(ROOT, 'services/ai/app/core/config.py'), 'utf8');
    const aiVars = envMap(byName(services, 'tarq-staging-ai'));
    const aiSettingsBlock = /class Settings[\s\S]*?@field_validator/.exec(aiConfig)[0];
    for (const [, field] of aiSettingsBlock.matchAll(/^ {4}([a-z_]+):/gm)) {
      const key = field.toUpperCase();
      expect(aiVars.has(key), `ai missing ${key}`).toBe(true);
    }
    expect(aiVars.get('APP_ENV').value).toBe('staging');
    expect(aiVars.get('ALLOW_LIVE_PROVIDERS').value).toBe('false');
    expect(aiVars.get('LANGSMITH_TRACING').value).toBe('false');

    const webVars = envMap(byName(services, 'tarq-staging-web'));
    for (const key of [
      'APP_ENV',
      'API_ORIGIN',
      'STORAGE_ORIGIN',
      'ERROR_TRACKER_ORIGIN',
      'VITE_API_BASE_URL',
      'VITE_APP_ENV',
      'VITE_ERROR_TRACKER_DSN',
      'VITE_RELEASE',
    ]) {
      expect(webVars.has(key), `web missing ${key}`).toBe(true);
    }
    expect(webVars.get('APP_ENV').value).toBe('staging');
    expect(webVars.get('VITE_APP_ENV').value).toBe('staging');
  });

  test('no secret has a value and no provider key leaks onto api/worker/web', () => {
    for (const service of services) {
      for (const entry of service.envVars) {
        if (SECRET_KEY.test(entry.key)) {
          expect(entry.value, `${service.name}:${entry.key} must not have a value`).toBeUndefined();
          expect(entry.sync, `${service.name}:${entry.key} must be sync: false`).toBe('false');
        }
        if (service.name !== 'tarq-staging-ai') {
          expect(entry.key).not.toMatch(/^(LLM|STT|TTS)_|^LANGSMITH_/);
        }
      }
    }
  });
});
