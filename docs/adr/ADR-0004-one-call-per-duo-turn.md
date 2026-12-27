# ADR-0004: One AI call per Duo turn

Status: accepted (PRD section 6, D-04)

## Decision

One response carries plan, reply and state update, in that order. Only the reply is streamed to the person.

## Why

Separate analyse, plan and write steps double the delay and break the cost rule.

## Where it holds

Contract `ndjson-duo.schema.json` with fixtures in both languages. The call itself is Phase 5.
