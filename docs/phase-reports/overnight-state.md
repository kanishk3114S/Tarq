# Overnight state

Branch `feat/overnight-0b-2-3`. The code and git decide when this file disagrees with them.
`ALLOW_LIVE_PROVIDERS=false`. Nothing is pushed, deployed or bought.

| Slice                                     | State   | Checked by                                                          |
| ----------------------------------------- | ------- | ------------------------------------------------------------------- |
| Phase 1.5 redesign                        | DONE    | web 60, browser 90 passed 13 skipped, speed: LCP 0.76 s, INP 112 ms |
| 0B providers, graph, scoring              | DONE    | ai 317 passed, scoring 100% of branches, contracts js and py        |
| 0B tools, dataset, report                 | DONE    | tools run end to end with stand-ins, no known vulnerabilities       |
| 2.1 contracts, models, email              | DONE    | contracts js 191, py 204, api suite                                 |
| 2.2 one-time codes, registration          | DONE    | accounts.test.js, otp.test.js                                       |
| 2.3 sign-in, sessions, reset              | DONE    | accounts.test.js                                                    |
| 2.4 profile, settings, consents, deletion | DONE    | profile.test.js: no leftovers after a deletion                      |
| 2.5 auth screens, phase 2 gate            | DONE    | web 79, api 313 passed 1 skipped, 24 account journeys in browsers   |
| 3.1 topics                                | DONE    | ai 518, topics.test.js 23, contracts on both sides                  |
| 3.2 debate lifecycle, quotas              | DONE    | api 683 passed 1 skipped: 100 state changes, Journey 11, races      |
| 3.3 dashboard, setup, history, admin      | PENDING |                                                                     |
| 3.4 phase 3 gate, reports                 | PENDING |                                                                     |

**Next:** 3.3, dashboard endpoint, topic editor endpoints, then the screens.

## To check again

- Interaction delay on the landing page: 224 to 296 ms on 28 December with other programs using the processor, 112 ms the day before on the same controls. Measure on a quiet computer (limit 200).

- The api suite is close to its time limits when linting runs beside it (4 failures once, none alone). Run it alone.

## Blocked on the owner

- Live speech and model comparison: keys and a budget (Q-03).
- Agreement with people: two raters (Q-05). Hindi decision (Q-04) needs both.

Updated 2026-12-28.
