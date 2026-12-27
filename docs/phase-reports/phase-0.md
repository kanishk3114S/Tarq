# Phase 0: Foundation

**State: complete on this computer. Two gate items wait for something outside it.**

## Gate

| Item                                                                     | State                                                   | Evidence                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------ | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A new machine goes from clone to running skeleton in 15 min, no paid key | **Done, if the connection is fast enough**              | Install 74 s, setup 150 s, start 15 s on a clean copy of the project on this computer. The first start also downloads 950 MB of MongoDB. That was not waited for: at under 1 MB/s it would have broken the 15 minutes, and it needs about 1.5 MB/s to stay inside them |
| Killing the worker mid-job loses nothing and duplicates nothing          | Done                                                    | `processes.test.js` kills the real process, `resilience.spec.js` does it while a browser watches                                                                                                                                                                       |
| Skeleton works in staging through the real host and CDN, not buffered    | **NOT DONE. BLOCKED ON a hosting account and a domain** | [Steps](../runbooks/sse-unbuffered-check.md), [proposal](../adr/ADR-0023-hosting.md). Tested locally through a passing and a buffering proxy                                                                                                                           |
| CI is green and blocks bad merges                                        | **NOT DONE. BLOCKED ON a GitHub repository**            | The workflow exists. Its commands pass here, except the container and nginx jobs                                                                                                                                                                                       |

## Done

- **Repository** (PRD 35): layout, [AGENTS.md](../../AGENTS.md), README, Makefile, `.env.example`, containers, CI, project rules as a check.
- **Contracts** (D-20, D-21): the same examples go through Node and Python, and both must agree.
- **api and worker** (ARCH-01, JOB-01 to 06, OBS-01, OBS-02, SEC-01 to 05): checked settings, logs with redaction, error format, outbox, queues, live events with resume, limits, clean shutdown.
- **ai** (ARCH-02 to 04, D-05): signature valid for 60 s with two keys, streaming, scoring function, circuit breaker, fakes that refuse production.
- **Walking skeleton**: browser, api, queue, worker, ai and back, also after a cut connection.
- **[ADRs](../adr/)** for D-01 to D-22, hosting, versions and order. **[Runbooks](../runbooks/)** for incidents, alerts, secrets and live events.

## Checks

Run on 28 December 2026 on Windows 11, Node 22.19.0, Python 3.12.2.

| Check                                                                         | Result                                 |
| ----------------------------------------------------------------------------- | -------------------------------------- |
| api and worker, real MongoDB and Redis                                        | 152 passed, 1 skipped (nginx, CI only) |
| web                                                                           | 60 passed                              |
| ai                                                                            | 159 passed, 96% of lines               |
| Browser, whole stack, Chromium and WebKit                                     | 78 passed, 13 skipped                  |
| ESLint, Prettier, Ruff, mypy, contrast (33 pairs), class names, project rules | passed                                 |
| npm audit (high and above), pip-audit, secret scan                            | nothing found                          |
| Sizes and speed                                                               | [Phase 1](phase-1.md)                  |

The skipped browser tests belong to the other kind of device, for example 3D on a phone.

## Not done or not checked

- Docker, nginx and `make`: not installed here. Compose, the images and the nginx test have never run. The first CI run will show whether they work.
- gitleaks: runs in CI. Here a smaller scan of our own looked for secrets.
- Live latency targets (PRD 54.1, 300 ms per event): not measured on a real network.
- Alerts, error tracker and metrics export: need a deployment.
- One trusted proxy is assumed in staging and production (`trust proxy` in `services/api/src/app.js`). A CDN in front of the host makes it two. Check it on staging, or the request limit counts the CDN instead of the visitor.

## Found on the way

- BullMQ refuses `:` in job ids, so parts are joined with dots.
- The web server could be made to redirect to another site with a crafted address. Fixed and tested.
- An interrupted `npm run setup` could not be repeated. It now repairs itself.
- `npm ci` ran install scripts of packages on a new machine, although we meant to forbid it. Now off in `.npmrc`, and checked.
- MinIO no longer publishes the image we wanted, so storage is SeaweedFS locally.
- ESLint 9 no longer gets updates, and the React plugins do not support version 10 yet. It is a development tool only. Change it when they do.

## Decisions for the owner

1. **DUO and GROUP.** `CLAUDE.md` says DUO has two participants and GROUP has an AI facilitator. PRD v2.0 says one person against an AI, and one person with two AI speakers. The PRD is followed. **Confirm before Phase 5.**
2. **Hosting**: accept or change [ADR-0023](../adr/ADR-0023-hosting.md).
3. **Phase 0B** was moved behind Phase 1 by instruction. It is **mandatory and MUST run before any screen backed by the evaluator** in Phase 2 or 4 ([ADR-0025](../adr/ADR-0025-phase-0b-sequencing.md)). It needs Q-03, Q-04 and Q-05.

## Cost

Nothing was bought and no paid service was called.
