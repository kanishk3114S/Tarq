# Phase 0B: Evaluator and speech proof

**State: built and tested with stand-ins. The proof itself is NOT DONE, because it needs keys, money and people.** No screen may show an evaluation until it is.

## Gate

| Item (PRD 47.3, 68)                               | State                                                                   |
| ------------------------------------------------- | ----------------------------------------------------------------------- |
| Audio or text in, report as JSON and Markdown out | Done with stand-ins                                                     |
| Every number comes from code, never a model       | Done. Scoring has 100% branch coverage                                  |
| No invented quotes in the report                  | Done in code. Rate with a real model: not measured                      |
| Same speech five times, spread at most 3          | NOT DONE — BLOCKED ON a Groq API key                                    |
| Same argument in three languages, gap at most 4   | NOT DONE — BLOCKED ON a Groq API key                                    |
| Agreement with people, kappa at least 0.60        | NOT DONE — BLOCKED ON Q-05 (two trained raters)                         |
| Comparison of speech providers                    | NOT DONE — BLOCKED ON Sarvam and Deepgram keys, recordings with consent |
| Hindi in the first release                        | NOT DONE — BLOCKED ON Q-04, which needs the four rows above             |
| Hindi and Hinglish wording reviewed               | NOT DONE — BLOCKED ON a fluent speaker                                  |
| Words that stop a debate for safety reviewed      | NOT DONE — BLOCKED ON a qualified reviewer                              |

## Done

- **Evaluation** (EVAL-01 to 08, SCORE-01 to 06, REP-01 to 03): [ADR-0027](../adr/ADR-0027-evaluator.md). At most four model calls. The worked example of PRD A.2 gives 43.
- **Providers** (FAIL-01, D-21): stand-ins by default, live adapters only with a switch and a key. Groq for free, everything that costs money locked: [ADR-0030](../adr/ADR-0030-free-models.md).
- **Tools**: `npm run evals -- --help`.
- **Starter set**: 12 arguments written by an AI, marked as such.

## Checks

28 December 2026: 317 tests of the ai service, Ruff and mypy clean, contracts on both sides, no known vulnerability in 51 locked packages. The calibration tool ran 60 evaluations with stand-ins. Its numbers say nothing about a real model.

After Groq was added, the same day: 552 tests of the ai service, contracts on both sides, static and secret checks clean. 25 of them cover Groq against a scripted network. **Nothing has run against Groq itself: NOT DONE — BLOCKED ON a Groq API key.** Two api tests that start a separate program failed on the owner's PC while it was short of memory, with and without this change, and passed with three test workers instead of the default.

## When you have keys

The free way is one key and one command: [groq-free.md](../runbooks/groq-free.md). The steps below are for other providers, which also need `paid_providers: true` in `config/budgets.json`.

1. Put them in `.env`. Never in chat, never in git. Set `ALLOW_LIVE_PROVIDERS=true`.
2. Name the models in `config/providers.json`.
3. `npm run evals -- calibrate` scores the starter set five times and prints each gate, the noise band and the cost.
4. `npm run evals -- raters-export` makes the blind sheet for two people. `raters-compare` reads both back.
5. `npm run evals -- bakeoff --manifest clips.jsonl --provider sarvam --provider deepgram` compares speech.

The real gate needs 90 arguments from people who agreed, 30 per language.

## Cost

Nothing was bought and no paid service was called.
