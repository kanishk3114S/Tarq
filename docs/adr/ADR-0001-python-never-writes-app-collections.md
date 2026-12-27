# ADR-0001: Python never writes application collections

Status: accepted (PRD section 6, D-01)

## Decision

Python returns validated results and Node saves them. The only database Python may use is its own LangGraph checkpoint database.

## Why

Two writers for one record end in corrupted state.

## Where it holds

`npm run check:static` fails when `services/ai/app` imports a MongoDB driver or calls a write method. The ai service receives no application database address (`docker-compose.yml`, `infra/scripts/env.mjs`).
