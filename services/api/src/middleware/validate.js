import { checkContract } from '../platform/contracts.js';
import { AppError } from '../platform/errors.js';

const problemsWith = (contract, value) => {
  const { valid, issues } = checkContract(contract, value);
  return valid ? undefined : new AppError('VALIDATION_ERROR', 'Check the highlighted fields.', { details: issues });
};

/**
 * SEC-04. Checks the body against a contract. Objects where strings belong and unknown fields are both refused.
 * @param {string} contract
 * @returns {import('express').RequestHandler}
 */
export const validateBody = (contract) => (req, _res, next) => next(problemsWith(contract, req.body));

/** The same for what stands after the question mark. A repeated name arrives as a list and is refused. @param {string} contract @returns {import('express').RequestHandler} */
export const validateQuery = (contract) => (req, _res, next) => next(problemsWith(contract, { ...req.query }));
