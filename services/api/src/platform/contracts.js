import { readdirSync, readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { CONTRACTS_DIR } from './paths.js';

const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true, strictRequired: false });
addFormats(ajv);

const schemaDir = new URL('schemas/', CONTRACTS_DIR);
const names = readdirSync(schemaDir, { recursive: true })
  .map((file) => String(file).replaceAll('\\', '/'))
  .filter((file) => file.endsWith('.schema.json'));

for (const file of names) {
  ajv.addSchema(JSON.parse(readFileSync(new URL(file, schemaDir), 'utf8')), file.replace('.schema.json', ''));
}

/** Names of every registered contract schema. */
export const contractNames = names.map((file) => file.replace('.schema.json', ''));

/**
 * Check a value against a shared contract.
 * @param {string} name Schema name without extension, for example `skeleton-job`.
 * @param {unknown} value
 * @returns {{valid: boolean, issues: {field: string, issue: string}[]}} Issues never contain the rejected value.
 */
export function checkContract(name, value) {
  const validate = ajv.getSchema(name);
  if (!validate) throw new TypeError(`Unknown contract: ${name}`);
  const valid = /** @type {boolean} */ (validate(value));
  const issues = (validate.errors ?? []).slice(0, 50).map((error) => ({
    field: (error.params.additionalProperty
      ? `${error.instancePath}/${error.params.additionalProperty}`
      : error.params.missingProperty
        ? `${error.instancePath}/${error.params.missingProperty}`
        : error.instancePath
    )
      .replace(/^\//, '')
      .replaceAll('/', '.'),
    issue: error.keyword,
  }));
  return { valid, issues };
}

/**
 * Like {@link checkContract} but throws. For data this service produced, where failure is a bug.
 * @param {string} name
 * @param {unknown} value
 */
export function assertContract(name, value) {
  const { valid, issues } = checkContract(name, value);
  if (!valid) throw new Error(`Contract ${name} violated: ${JSON.stringify(issues)}`);
}
