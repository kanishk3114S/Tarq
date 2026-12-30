# Audit of Phases 8.1 and 9

30 December 2026, branch `feat/phase-9-staging-ready`. Another assistant wrote both phases. This is a second reading of the code, with fixes. Nothing was deployed, no provider was called, and `available_modes` is still `[]`.

## Good as it was

- A malformed answer of a model is asked for again, inside the old limits of calls and cost. All paths are covered by tests.
- The two repaired browser tests wait for something real. No time limit was raised.
- Staging and production refuse development secrets.
- The first 12 saved Groq rows are unchanged (sha256 `2fac85c4…800cff1`). 24 of 70 new rows are there, as reported.

## Wrong, and fixed

| What                                                                                                                                                             | Fix                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `check:staging`, signed-in part: the draft it sent breaks the contract, so it could never pass. The check of closed modes said PASS whatever the server answered | Rewritten in `check-staging-account.mjs`. It really tries to start each closed mode. Tested with a real account, and against a lying proxy |
| `check:staging` could not tell buffered live events from real ones, and passed the source map check with no files found                                          | It measures the time between the pieces, and fails when there is nothing to check                                                          |
| The staging guide led to a check that always failed, because staging is built with development pages                                                             | `--dev-pages`, for staging only                                                                                                            |
| No step brought the staging database up to date                                                                                                                  | `preDeployCommand` in the blueprint                                                                                                        |
| The guide assumed the private address of the ai service and one proxy. Render's pages promise neither                                                            | Copy the address from Render. Measure `TRUST_PROXY_HOPS` once                                                                              |
| The admin's spending report could use a sum asked for earlier, and the sum of one day could count for the next                                                   | Fresh for the report, and kept per day. `spend.test.js`                                                                                    |
| A turn that vanished right after it was made would answer 500                                                                                                    | 404 again                                                                                                                                  |
| `verify-images.mjs` left a container running when it failed, stopped the worker without knowing that a job ran, and could not see buffering                      | All three. **Only GitHub CI can run it: no Docker here**                                                                                   |
| `human-raters.md`: the command to compare looked for the judge's file in a folder that does not exist                                                            | Right path, on one line, so PowerShell takes it too                                                                                        |
| `lawyer-brief.md`: wrong kinds of consent, two wrong table names                                                                                                 | Taken from the code                                                                                                                        |
| `phase-9.md`: said unknown addresses answer 401                                                                                                                  | They answer 404                                                                                                                            |

## Left open by Phase 9, now done

- The address of a spoken sentence also has to name the right debate.
- Logs hide the fields `content` and `attempt` too.
- `ROOM-07` in GROUP: reading further up is no longer interrupted, and "Jump to latest" leads back.

## Two old tests that failed by chance

- `debates.test.js`, "has room for twenty": made-up ids met a real one in about 1 of 14 runs.
- `runtime.test.js`, "a stopping api ends live streams": stopped the server before the first event had left. The product was right.

## Still open

- The blueprint has never run. Render has to show it.
- Scores: 46 of 70 Groq runs, and two human raters. `hinglish-strong` moved between 50 and 72 for the same speech, so scores are not ready for real people.
- `TTS-03` (no live voices yet) and the Beta label of `EVALS-03` (waits for Q-04).
- Real phones, a lawyer, name and domain, hosting: see [owner-decisions.md](../owner-decisions.md).

## Checks on the final code

| Check                                             | Result                                                                                                          |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| API, 3 workers, alone                             | 1,283 passed, 1 skipped                                                                                         |
| Browser, all projects                             | 253 passed, 19 skipped. The run before failed 3 GROUP tests: a mistake of this audit's own new button, repaired |
| Web                                               | 151 passed                                                                                                      |
| AI                                                | 985 passed, 97% of branches, 100% of the scoring                                                                |
| Lint, size budgets, security audit                | passed                                                                                                          |
| Speed (Lighthouse), alerts, restore and load test | not run again                                                                                                   |
| Docker images                                     | passed in GitHub CI, run 13                                                                                     |

## What GitHub found (runs 13 and 14)

- `test`: the test of `check:staging` needs the finished website, which only existed on the laptop. CI builds it first now.
- `audit`: gitleaks took two made-up secrets in `config.test.js` for real ones. They match nothing in use. Those two lines of that one commit are listed in `.gitleaksignore`, and the test makes random values now.
