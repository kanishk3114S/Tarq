# Overnight state

Branch `feat/overnight-0b-2-3`. The code and git decide when this file disagrees with them.
`ALLOW_LIVE_PROVIDERS=false`. Nothing is pushed, deployed or bought.

| Slice                                     | State | Checked by                                                                                  |
| ----------------------------------------- | ----- | ------------------------------------------------------------------------------------------- |
| Phase 1.5 redesign                        | DONE  | web 60, browser 90 passed 13 skipped, speed: LCP 0.76 s, INP 112 ms                         |
| 0B providers, graph, scoring              | DONE  | ai 317 passed, scoring 100% of branches, contracts js and py                                |
| 0B tools, dataset, report                 | DONE  | tools run end to end with stand-ins, no known vulnerabilities                               |
| 2.1 contracts, models, email              | DONE  | contracts js 191, py 204, api suite                                                         |
| 2.2 one-time codes, registration          | DONE  | accounts.test.js, otp.test.js                                                               |
| 2.3 sign-in, sessions, reset              | DONE  | accounts.test.js                                                                            |
| 2.4 profile, settings, consents, deletion | DONE  | profile.test.js: no leftovers after a deletion                                              |
| 2.5 auth screens, phase 2 gate            | DONE  | web 79, api 313 passed 1 skipped, 24 account journeys in browsers                           |
| 3.1 topics                                | DONE  | ai 518, topics.test.js 23, contracts on both sides                                          |
| 3.2 debate lifecycle, quotas              | DONE  | api 683 passed 1 skipped: 100 state changes, Journey 11, races                              |
| 3.3 dashboard, setup, history, admin      | DONE  | web 79, debates.spec.js 10 journeys in two sizes, axe, layout                               |
| 3.4 phase 3 gate, reports                 | DONE  | `ci:local` passes: web 79, api 720 passed 1 skipped, ai 527, browsers 146 passed 17 skipped |

**COMPLETE.** Next: Phase 4 (SOLO), after the live checks of Phase 0B. Report: [phase-3.md](phase-3.md).

## To check again

- Interaction delay on the landing page: 96 and 104 ms in the last two runs (limit 200), 224 to 296 ms earlier with other programs using the processor.
- `surfaces.spec.js`, front sheet of an open folder: failed once in a full run, cause not proven. The test now names what covers the text.

- The api suite is close to its time limits when other suites run beside it. `ci:local` now runs them one after another.

## Blocked on the owner

- Live speech and model comparison: keys and a budget (Q-03).
- Agreement with people: two raters (Q-05). Hindi decision (Q-04) needs both.
- Before public launch: lawyer (Q-01, Q-02), name and domain (Q-06), email provider, staging host, GitHub repository, real phones and screen readers.
- Topics: a reader for balance, and one fluent in Hindi and Hinglish. A qualified reviewer for the safety words.
- DUO and GROUP rules, before Phase 5.

Updated 2026-12-28, morning.
