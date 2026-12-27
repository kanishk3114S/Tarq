# ADR-0005: The model picks levels, code computes numbers

Status: accepted (PRD section 6, D-05)

## Decision

The judge returns a level from 0 to 5 and a placement. A pure function turns that into 0 to 96.

## Why

Asking a model for 0 to 100 gives false precision and unstable results.

## Where it holds

`services/ai/app/scoring`, property tests, and startup refuses rubric weights that do not add up to 100.
