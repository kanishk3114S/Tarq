# Phase 10: ready for Vercel

STATUS: COMPLETE (no push, no deploy, no live AI calls)

Branch: `feat/phase-10-vercel-ready` (from `main` at `e50ec7f`).

Groq JSONL (`services/ai/eval-output/runs.starter.v1.providers.groq.jsonl`): **36 lines**, SHA-256 `6E084F1B3898DB885439A82307C466973B3D338E7EEB7EF9076A46C8D6310BBC` (unchanged).

| Part | Slice                                                                              | State            |
| ---- | ---------------------------------------------------------------------------------- | ---------------- |
| 0    | Clean branch, read docs, baseline checks, state file                               | DONE             |
| 1    | `tts.provider: "none"` for production Groq, audit all `production` paths           | DONE (`a3b41c8`) |
| 2    | `vercel.json`, shared `PORT`, bindings, secrets filter, SSE cap, headers, ADR-0032 | DONE (`fa1b315`) |
| 3    | `env:new`, `check:env`, `check:services`, Redis/Atlas/Email verification           | DONE (`c23888f`) |
| 4    | `docs/runbooks/vercel-launch.md`, update runbooks, same-origin check               | DONE (`4ba0c57`) |
| 5    | `EVALS-03`, 40 PRD IDs audit, `paid_providers` cap, Groq math, JOB-03              | DONE (`47d3bdd`) |
| 6    | Attacker self-review and fixes                                                     | DONE             |
| 7    | Run all suites sequentially (E2E 253/0/19, API 1,297/1, AI 990, web 151)           | DONE             |
| 8-9  | `docs/phase-reports/phase-10.md`, update AGENTS/owner-decisions, final commit      | DONE             |
