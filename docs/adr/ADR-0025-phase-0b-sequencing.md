# ADR-0025: Phase 0B comes after Phase 1

Status: accepted, by instruction of the owner

## Decision

The PRD puts the evaluator and speech proof (Phase 0B, D-19) between Phase 0 and Phase 1. The owner asked for Phase 0 and Phase 1 first.

**Phase 0B stays mandatory. It MUST be finished before any screen that shows a real evaluation: before Phase 2 work that depends on evaluator output, and in any case before Phase 4.**

## Why this is safe

Phase 1 needs no evaluator. The report and the progress chart on `/` are fixed examples, written by hand and labelled "Example". The example score is recomputed from the published weights by a test.

## What must not happen until then

- No endpoint that pretends to evaluate.
- No score, report or chart without the label "Example".
- No claim about how accurate the scoring is.

## Needed from the owner

Q-03 (budget), Q-04 (Hindi) and Q-05 (two people who score examples by hand).
