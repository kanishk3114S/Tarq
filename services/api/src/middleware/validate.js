import { checkContract } from '../platform/contracts.js';
import { AppError } from '../platform/errors.js';

/**
 * SEC-04. Checks the body against a contract. Objects where strings belong and unknown fields are both refused.
 * @param {string} contract
 * @returns {import('express').RequestHandler}
 */
export const validateBody = (contract) => (req, _res, next) => {
  const { valid, issues } = checkContract(contract, req.body);
  next(valid ? undefined : new AppError('VALIDATION_ERROR', 'Check the highlighted fields.', { details: issues }));
};
