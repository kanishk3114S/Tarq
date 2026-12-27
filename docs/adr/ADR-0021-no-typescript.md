# ADR-0021: No TypeScript

Status: accepted (PRD section 6, D-21)

## Decision

Contracts are JSON Schema files, checked while running on both sides. Exports have JSDoc.

## Why

Keeps the owner's constraint and still catches mismatches.

## Where it holds

`packages/contracts`, ESLint rule `tarq/documented-exports`, static check for `.ts` files.
