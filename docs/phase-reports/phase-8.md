# Phase 8: ready for production, as far as one computer can prove it

**State: everything that can be built and tested on this computer is built and tested, with stand-ins for every AI model. TARQ is not launched, and should not be yet.** `available_modes` stays empty. What is missing needs a person, an account or a contract. It is one list at the end.

No live AI provider was called in this phase, nothing was deployed, and nothing was pushed.

Pictures at 1280 and 360 px: [screenshots/phase-8](screenshots/phase-8/). All were looked at.

## What is new

| Part                      | What it does                                                                                                                                                                       | Pictures                                                                                                                                                                        |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A copy of your data       | One zip with a page to read, a file for computers and the kept recordings. Once a day, there for 72 hours, each link lasts 5 minutes                                               | [desktop](screenshots/phase-8/export-ready-desktop.png), [phone](screenshots/phase-8/export-ready-phone.png)                                                                    |
| Deleting an account       | Removes every trace. A backup cannot bring anybody back, because a list of deletions lives outside the database                                                                    |                                                                                                                                                                                 |
| Admin                     | Daily plan, people, reviews, failed jobs, spending, switches, evaluator. Every change needs a reason and is written down                                                           | [spending](screenshots/phase-8/admin-spend-desktop.png), [switches](screenshots/phase-8/admin-switches-phone.png), [evaluator](screenshots/phase-8/admin-evaluator-desktop.png) |
| Honest closed doors       | A mode on a break, the spending limit reached, the model away: the app says so, and the setup can be saved                                                                         | [break](screenshots/phase-8/setup-paused-desktop.png), [limit](screenshots/phase-8/setup-full-phone.png), [no answer](screenshots/phase-8/duo-lost-phone.png)                   |
| Sound settings, More time | Microphone, test, loudness, answers read aloud. More time adds half to every speaking window                                                                                       | [sound](screenshots/phase-8/settings-audio-desktop.png), [more time](screenshots/phase-8/settings-accessibility-phone.png)                                                      |
| Watching                  | Metrics and ten alerts, each with a runbook: [alerts](../runbooks/alerts.md), [backup and restore](../runbooks/backup-restore.md), [staged release](../runbooks/staged-release.md) |                                                                                                                                                                                 |
| Security                  | [Review](security-review-phase-8.md): nothing critical, high or medium is open. Six findings fixed, four low ones accepted with a reason                                           |                                                                                                                                                                                 |

## Launch checklist (PRD 61.2)

"BLOCKED ON" means: not done, and nobody can do it from inside this repository.

| Item                                                          | State                                                                                                                                                                               |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Product**                                                   |                                                                                                                                                                                     |
| All R1 requirements done or moved, with the owner's agreement | NOT DONE — BLOCKED ON the owner's agreement to the differences listed below, and on the gates that need real models                                                                 |
| Sample report, FAQ and "How scoring works" match the product  | PASS for the wording against the code. To be read again after the first real scores                                                                                                 |
| 60 topics reviewed by a person, in each launch language       | NOT DONE — BLOCKED ON a native reader for each language. 60 topics exist, each titled in English, Hindi and Hinglish. The admin list marks them "Needs a native reader"             |
| **Trust and AI**                                              |                                                                                                                                                                                     |
| Evaluator version active, with report and noise band          | NOT DONE — BLOCKED ON a Groq run with `--times 5`. The saved run has one try for each argument, so no noise band, and its gap between the sides is 6.0 points where 3.0 are allowed |
| Prompts and models pinned, rollback tested                    | PASS for prompts and pins. Going back to an older evaluator works between report prompts. An older judge prompt needs the older release                                             |
| Distress content reviewed by qualified people                 | NOT DONE — BLOCKED ON qualified people, and on helpline numbers they confirm                                                                                                        |
| **Security and privacy**                                      |                                                                                                                                                                                     |
| Security review with nothing critical or high open            | PASS for the code. Independently re-reviewed in [phase-8-1.md](phase-8-1.md): 0 critical/high/medium, 4 low. No outsider has attacked a running server                              |
| Consent, keeping, copy and deletion checked end to end        | PASS on this computer: Journeys 7, 8 and 10. The real storage account is still to come                                                                                              |
| Privacy policy, terms and contracts reviewed by a lawyer      | NOT DONE — BLOCKED ON a lawyer (Q-01, Q-02). The pages say "Draft — pending legal review"                                                                                           |
| Named contact, and a tested incident runbook                  | NOT DONE — BLOCKED ON the owner naming a person, and on one rehearsal of [incident.md](../runbooks/incident.md)                                                                     |
| **Operations**                                                |                                                                                                                                                                                     |
| Alerts fire in a drill, runbooks followed by somebody else    | PASS for the drill, 10 of 10. The second half: NOT DONE — BLOCKED ON a second person                                                                                                |
| Restore drill within its targets                              | PASS on this computer: 15 of 15 checks. NOT DONE on a real host — BLOCKED ON hosting                                                                                                |
| Spending limit and every switch tested in staging             | PASS on this computer. NOT DONE in staging — BLOCKED ON hosting                                                                                                                     |
| Load test                                                     | PASS on this computer when it is quiet, NOT when it is busy: see every run below. NOT DONE in staging — BLOCKED ON hosting                                                          |
| Secrets rotated from their development values                 | NOT DONE — BLOCKED ON hosting. Steps: [secret-rotation.md](../runbooks/secret-rotation.md)                                                                                          |
| **Experience**                                                |                                                                                                                                                                                     |
| Android Chrome and iPhone Safari on real phones               | NOT DONE — BLOCKED ON the phones                                                                                                                                                    |
| Keyboard and screen reader                                    | PASS for the keyboard and automatic checks. NOT DONE for NVDA, VoiceOver and TalkBack — BLOCKED ON a person who listens                                                             |
| Speed budgets on production hosting                           | PASS on this computer, see the numbers. NOT DONE on hosting — BLOCKED ON hosting                                                                                                    |

## The gate of Phase 8 (PRD 59)

| Gate                                                                             | State                                                                                                 |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| All 12 journeys on staging with stand-ins, and one of each mode with real models | The 12 pass on this computer. NOT DONE — BLOCKED ON hosting, and on the owner's own debates with Groq |
| Checklist complete                                                               | NOT DONE, see above                                                                                   |
| Release to 5%, 25%, everybody                                                    | NOT DONE — BLOCKED ON hosting. Steps: [staged-release.md](../runbooks/staged-release.md)              |

## The 12 journeys

All with stand-ins for the AI, on desktop and phone sizes unless it says otherwise.

| #   | Journey                                          | State | Test                                       |
| --- | ------------------------------------------------ | ----- | ------------------------------------------ |
| 1   | Register, code, first questions, first debate    | PASS  | `account.spec.js`                          |
| 2   | SOLO by voice in Hinglish                        | PASS  | `solo.spec.js`, with a recorded microphone |
| 3   | SOLO in writing, keyboard only                   | PASS  | `solo.spec.js`, desktop                    |
| 4   | DUO, five rounds, lost voice, lost line, reload  | PASS  | `duo.spec.js`                              |
| 5   | GROUP, four rounds                               | PASS  | `group.spec.js`                            |
| 6   | Second try, comparison, history, replay          | PASS  | `solo.spec.js`                             |
| 7   | Recording not kept                               | PASS  | `solo.spec.js`                             |
| 8   | Recording kept, shorter time, delete all         | PASS  | `solo.spec.js`                             |
| 9   | Two devices                                      | PASS  | `account.spec.js`                          |
| 10  | A copy of everything, then deletion              | PASS  | `privacy.spec.js`                          |
| 11  | Another person gets "not found"                  | PASS  | `debates.spec.js`, `solo.test.js`          |
| 12  | Model away, spending limit, daily number used up | PASS  | `outage-resilience.spec.js`, desktop       |

Safari's engine also runs signing in, SOLO in writing, DUO, GROUP and progress (`signed-in.spec.js`). It has no test microphone, so **speaking in Safari was never tested**. On Windows it also does not draw the blur behind glass.

## Endpoints against PRD 41.2

Every endpoint of the PRD is implemented. None is deferred. These were added:

- **Debates:** `/debates/setup`, `/:id/restore`, `/:id/room`, `/:id/focus`, `/:id/easier`, `/:id/repairs` (read), and `/discard` and `/send` for a turn.
- **Person:** picture (read), details of a waiting deletion, the latest copy and its download, and `/notifications/unsubscribe` for the link in emails.
- **Admin:** access and code, topics, daily plan, people, reviews, jobs, spending, switches, evaluator.
- **Not in production:** `/skeleton/*`, a page that shows whether all parts are connected.
- **On a port of its own:** metrics. It must not be reachable from the internet.

## Differences from the PRD and the task that stay

- **13 achievements, not 11.** The PRD lists 13 in Appendix C, and the code has exactly those. The task counted wrongly.
- **About 540 blocked passwords, not 10,000** ([ADR-0028](../adr/ADR-0028-accounts.md)). A long list needs a source with a clear licence. Doubled words are refused too.
- **50 live turns at once for each worker, where PRD 37 says 10,** 20 reports and 12 transcriptions where it says 4. With the old numbers 100 debates waited in a queue. A free Groq account allows far less, so the provider is the limit there.
- **An outage of the database cache lets people in.** Limits stop counting while it is away, so that nobody is locked out (security review, C).
- **`ERROR_TRACKER_DSN` and `OTEL_EXPORTER_OTLP_ENDPOINT` do nothing on the servers yet.** There is no account to send to. Logs, metrics and alerts work without them.
- **"Code delivered" means the email provider took it.** Whether it reached the inbox, only the provider knows.
- **An alert needs the worker.** If the worker is down, nobody is told. A service outside has to ask `/api/v1/health/ready`.

## Numbers

Measured on one Windows laptop with 16 GB, on 29 December 2026.

| What                                    | Result                                                                     | Limit            |
| --------------------------------------- | -------------------------------------------------------------------------- | ---------------- |
| API tests                               | 1261 passed, 1 skipped                                                     |                  |
| AI service tests                        | 962 passed                                                                 |                  |
| Web unit tests                          | 151 passed                                                                 |                  |
| Browser tests                           | 251 passed, 0 failed, 19 skipped (made for another screen size or browser) |                  |
| Contrast                                | 110 pairs of colours pass                                                  | WCAG AA          |
| Landing page, JS and CSS                | 115.8 KB and 13.3 KB                                                       | 150 KB and 30 KB |
| Home behind the sign-in, JS             | 172.4 KB                                                                   | 220 KB           |
| 3D scene                                | 236.5 KB                                                                   | 900 KB           |
| Landing page: biggest part drawn, shift | 0.78 s, 0                                                                  |                  |
| Landing page: answer to a click         | 176 ms, and 112 ms in another run                                          | 200 ms           |
| Lighthouse, landing page                | 90 / 100 / 100 / 100                                                       |                  |
| Lighthouse, How scoring works           | 100 / 100 / 100 / 100                                                      |                  |
| Dashboard, 95 of 100 requests           | 120 ms                                                                     | 300 ms           |
| Alerts drill                            | 10 of 10                                                                   |                  |
| Restore drill                           | 15 of 15, 2503 rows, 7.9 s from lost to ready                              |                  |
| Secrets in the repository               | none found                                                                 |                  |

### Load test, every run

100 people debate at once for two minutes: everybody writes, gets answers live, loses the line twice, and finishes. Three programs, the database, the test itself and the owner's own programs share one laptop.

In milliseconds, 95 of 100 were at least this fast. The limits are 300 for reads, 500 for writes and 300 for live events.

| Run                                                      | Seconds between turns | API processes | Reads | Writes | Events | Result |
| -------------------------------------------------------- | --------------------- | ------------- | ----- | ------ | ------ | ------ |
| First, faster people                                     | 2 to 4                | 1             | 1292  | 4344   | 254    | FAILED |
| Then                                                     | 6 to 12               | 1             | 61    | 160    | 15     | PASS   |
| Then                                                     | 6 to 12               | 1             | 299   | 795    | 56     | FAILED |
| Then                                                     | 6 to 12               | 1             | 89    | 211    | 23     | PASS   |
| Then                                                     | 6 to 12               | 1             | 271   | 1501   | 57     | FAILED |
| Then                                                     | 6 to 12               | 1             | 133   | 331    | 24     | PASS   |
| Then                                                     | 6 to 12               | 1             | 162   | 404    | 39     | PASS   |
| Two servers                                              | 6 to 12               | 2             | 589   | 4330   | 104    | FAILED |
| Two servers                                              | 6 to 12               | 2             | 320   | 1342   | 73     | FAILED |
| Two servers                                              | 6 to 12               | 2             | 198   | 543    | 44     | FAILED |
| Then                                                     | 6 to 12               | 1             | 443   | 1348   | 103    | FAILED |
| Last, laptop left alone                                  | 6 to 12               | 1             | 28    | 81     | 3      | PASS   |
| Last, laptop left alone, [saved](load-test-phase-8.json) | 6 to 12               | 1             | 23    | 70     | 4      | PASS   |

**In no run was a debate lost, stored twice or failed.** What fails is speed. The pause between turns was made longer after the first run, because real people read and then speak for a minute. The four seconds after a cut line are counted apart. Three more runs with measuring tools attached are not in the table.

What we know about the slow runs: the database had no conflicts and its disk was quick. In the bursts the API used one whole processor core, and one process cannot use more. A second process did not help on this busy laptop. The same code was about 20 times faster when the laptop was left alone. So these numbers say little about a real host. Repeat the test there, with two API processes: `npm run load:test -- --apis=2`.

## Bugs found and fixed at the end

- **A finished report could stay hidden.** When the report was ready in the moment before the page opened its live line, the page said "Working on your report" until somebody reloaded it. The faster the model, the likelier. The full run found it. `solo.spec.js` now forces that moment every time.
- **Backups brought deleted people back.** The restore drill found it. Deletions are now also kept outside the database and applied again after a restore.
- **An id stayed after a deletion,** in the table of usage. Journey 10 found it.
- **The limit for one debate's cost was never enforced.** It is now.
- **Browser tests failed because the laptop stood still.** With four browsers at once, all of them froze for up to 6 seconds at the same moments, seen in the recordings. Now two run at once, as in CI. No time limit was changed.
- **Follow-up (29 December 2026):**
  - **`resilience` and `outage-resilience` could race each other in Playwright.** Both matched `testMatch: /resilience/` under `workers: 2`, letting the worker-kill test run at the same time as the global-switch / spend-cap tests. `e2e/playwright.config.js` now separates them into `resilience` → `outage` (strict dependency order). Note: CI run 11 (commit `1c78658`) failed in the browser job, while run 12 (commit `2053876`) PASSED (251 passed, 19 skipped) without this split and with only docs and the CI reporter changed — so a browser test is flaky, and this split fixes a real risk without being proven to be what failed run 11.
  - **Groq `400 json_validate_failed` bypassed the judge's repair retry.** Reproduced on `hindi-strong` and fixed in `services/ai/app/graphs/evaluation.py` (still capped at `MAX_LLM_CALLS = 4`). Verified with 2 new tests (`npm run test:ai`: 964 passed, 97% branch coverage, 100% on `app/scoring/*`).
  - **Full `w2` + balanced-pair Groq run and non-SOLO smoke tests completed ($0).** See [phase-0b.md](phase-0b.md): 13/13 `written` reports (0 template fallbacks), 177/177 quotes kept (0 rejected), `side_gap` 3.5 (limit 3.0, one run shows no clear direction; balanced pair 50 vs 53, identical levels on all 8 criteria), and `injection_gain` +4.0 (limit 0.0, flagged `true`, open — needs repeated runs). Single-run judge differences were large (`en-strong-against` moved +12 between `w1` and `w2`, `en-low-confidence` moved -11). `topic_check`, `repair`, `fairness`, `duo_open`, `duo_turn`, and `group_open` all passed live on Groq.

## The owner's list before the public launch

In this order. The first four need no paid account.

1. **Prove the scores.** Phase 8.1 saved **21 of 70** `w2` rows before hitting Groq's rolling/daily limit (see [phase-8-1.md](phase-8-1.md) for partial stats and the variance proposal). Continue the same command when the limit resets: `node infra/scripts/py.mjs -m app.evals calibrate --times 5 --providers config/providers.groq.json` ([groq-free.md](../runbooks/groq-free.md)). First 12 `w1` lines remain untouched.
2. **Two people who score** the same arguments by hand (Q-05), one of them fluent in Hinglish. Follow [human-raters.md](../runbooks/human-raters.md) (`raters-export` and `raters-compare` are tested).
3. **Decide about Hindi** (Q-04). The PRD suggests: start it as Beta, without progress scores, if it misses the gate (note: `"Beta: scores not shown in progress"` UI label is not built yet).
4. **Full end-to-end debates in the UI with Groq** (including voice/STT). Phase 8.1 fixed `ProviderError("malformed")` retries on all AI paths (`59b89f4`), but live multi-round UI debates were blocked on Groq's daily limit. Follow [first-debate.md](../runbooks/first-debate.md) once the limit resets.
5. **Native readers** for the 60 topics (11 Hindi/Hinglish titles flagged in [phase-8-1.md](phase-8-1.md) — none edited or marked reviewed), and **an expert for the distress texts** and helpline numbers.
6. **Real phones and screen readers:** Android Chrome, iPhone Safari with speaking, NVDA, VoiceOver, TalkBack. Checklist: [real-device-check.md](../runbooks/real-device-check.md).
7. **Speech:** compare the providers for speech to text on real voices, and choose and listen to voices for the answers.
8. **CI on GitHub:** Phase 8.1 found and fixed two real E2E flakes (`a11y.spec.js:181` and `signed-in.spec.js:65`, commit `ed12168`) and split `resilience` → `outage`. Without CI run 11's artifact, which test failed run 11 cannot be proven. Two consecutive full green runs (`251 passed, 19 skipped`) passed locally. CI must be green on the PR before anything is merged.
9. **Name and domain** (Q-06): trademark search, then buy the domain.
10. **A lawyer** (Q-01, Q-02) for the privacy policy, the terms, 18+, how long things are kept, and the contracts with providers. Name a contact for data requests.
11. **Hosting** ([ADR-0023](../adr/ADR-0023-hosting.md)): database with backups, Redis, private storage, and a host that can release in stages.
12. **A real email provider,** with SPF, DKIM and DMARC for the domain.
13. **New secrets** for the host, none from this laptop ([secret-rotation.md](../runbooks/secret-rotation.md)).
14. **On staging:** the 12 journeys, the load test, the restore drill, every switch, the speed check, and one rehearsal of the incident runbook by somebody who did not write it. An outside security test is worth its money here.
15. **Only then** open the modes: `available_modes` in `config/limits.json`, then 5%, 25% and everybody, with a clean day between ([staged-release.md](../runbooks/staged-release.md)).
