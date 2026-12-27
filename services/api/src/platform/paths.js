import { pathToFileURL } from 'node:url';

const root = process.env.TARQ_ROOT
  ? pathToFileURL(`${process.env.TARQ_ROOT}/`)
  : new URL('../../../../', import.meta.url);

/** Shared JSON Schemas and fixtures. The only thing services share (ARCH-04). */
export const CONTRACTS_DIR = new URL('packages/contracts/', root);

/** Versioned product configuration (PRD 58.3). */
export const PRODUCT_CONFIG_DIR = new URL('config/', root);
