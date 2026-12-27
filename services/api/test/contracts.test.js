import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { assertContract, checkContract, contractNames } from '../src/platform/contracts.js';
import { AppError, ERROR_STATUS } from '../src/platform/errors.js';
import { CONTRACTS_DIR } from '../src/platform/paths.js';

// The same fixtures run in services/ai/tests/test_contracts.py.
const directory = new URL('fixtures/', CONTRACTS_DIR);
const fixtures = readdirSync(directory).map((file) => JSON.parse(readFileSync(new URL(file, directory), 'utf8')));

describe.each(fixtures)('contract $schema', ({ schema, valid, invalid }) => {
  test.each(valid)('accepts $name', ({ payload }) =>
    expect(checkContract(schema, payload)).toEqual({ valid: true, issues: [] }),
  );
  test.each(invalid)('refuses $name', ({ payload }) => expect(checkContract(schema, payload).valid).toBe(false));
});

test('every payload contract has fixtures', () => {
  const covered = fixtures.map(({ schema }) => schema);
  expect(contractNames.filter((name) => !name.startsWith('config/')).sort()).toEqual(covered.sort());
});

test('issues name the field and never repeat the value', () => {
  const { issues } = checkContract('skeleton-create-request', { pace: 'my secret argument', extra: 1 });
  expect(issues.map(({ field }) => field).sort()).toEqual(['extra', 'pace']);
  expect(JSON.stringify(issues)).not.toContain('my secret argument');
});

test('assertContract throws on our own bad data', () => {
  expect(() => assertContract('job-payload', { transcript: 'x' })).toThrow('job-payload');
});

test('unknown contracts and error codes are programming errors', () => {
  expect(() => checkContract('nope', {})).toThrow(TypeError);
  expect(() => new AppError('NOPE', 'x')).toThrow(TypeError);
  expect(ERROR_STATUS.IDEMPOTENCY_MISMATCH).toBe(422);
});
