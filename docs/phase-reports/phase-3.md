# Phase 3: Dashboard and debate foundation

**State: built and tested on this computer.** Everything around a debate works. The debate itself comes in Phases 4 to 6, so every mode says "Coming soon" and none can be started.

## Gate (PRD 59, Phase 3)

| Item                                                      | State                                                                                                                       |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| All three modes can be configured and create valid drafts | Passes: api tests for each mode, and setup in a real browser. The server refuses to start a closed mode (`MODE_DISABLED`)   |
| Every allowed and forbidden state change is tested        | Passes: all 100 pairs of states                                                                                             |
| Journey 11, for all routes so far                         | Passes: pause, continue and end in a browser, somebody else's debate answers 404. The running debate is set in the database |
| 60 reviewed topics                                        | 60 topics exist. The review is NOT DONE — BLOCKED ON people who read them, one fluent in Hindi and Hinglish                 |

## What works

- **Topics** (TOPIC-01 to 08): suggestions that do not repeat, a list with search, and an own topic after a check.
- **Setup** (SETUP-01 to 05): starts with what a person used last. On a phone the rarely used choices are folded away.
- **Debates** (LIFE-01 to 06, COST-01): one function changes a state, quotas are counted in the same transaction, two starts at once cannot both win.
- **Home** (DASH-01 to 03): the next action first. A block that fails leaves the others alone. 95 of 100 answers within 65 to 77 ms with 500 debates, over three runs.
- **History** (HIST-01 to 04): filters live in the address. A deleted debate can be brought back for some seconds.
- **Topic editor** (ADMIN-01 to 03): hidden from everybody else, opened with an emailed code, every change recorded.

Decisions are in [ADR-0029](../adr/ADR-0029-debates-and-topics.md). Pictures are in [screenshots/phase-2-3](screenshots/phase-2-3/), at desktop size and 360 px.

## Numbers, 28 December 2026

| Check                | Result                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------- |
| `npm run ci:local`   | Passes, third run. See below for the first two                                            |
| Web                  | 79 passed                                                                                 |
| Api                  | 720 passed, 1 skipped                                                                     |
| Ai                   | 527 passed, scoring code 100% covered                                                     |
| Contracts            | 293 passed in JavaScript, 309 in Python (part of the suites above)                        |
| Browsers             | 146 passed, 17 skipped because they belong to the other screen size or need real graphics |
| Landing JavaScript   | 109.6 KB, limit 150                                                                       |
| Signed-in home       | 158.1 KB, limit 220                                                                       |
| Landing CSS          | 10.4 KB, limit 30                                                                         |
| 3D, loaded later     | 236.5 KB, limit 900                                                                       |
| Largest paint, `/`   | 0.78 s, limit 2.5                                                                         |
| Layout shift         | 0, limit 0.1                                                                              |
| Interaction delay    | 104 ms, limit 200                                                                         |
| Secrets, known holes | None found                                                                                |

Speed is measured on this computer with a simulated slow phone, not on a real one.

## What failed on the way

- **First full run**: one web and one api test ran out of time, because the script ran every suite at once. `ci:local` now runs the suites one after another. No time limit was changed.
- **Second full run**: "the text on the front sheet of an open folder is not covered" failed once on phone size. It passed 12 of 12 repeats, 8 of 8 on a browser slowed 12 times, and in the third run. **The cause is not proven.** The test now waits until the folder rests instead of a fixed 600 ms, and names what covers the text if it happens again.
- **Interaction delay** was 224 to 296 ms in four earlier runs while the computer was busy, 96 and 104 ms in the last two.

## Not done

- Starting any debate: Phase 4 for SOLO. Phase 4 waits for the live checks of [Phase 0B](phase-0b.md).
- DUO and GROUP rules: NOT DONE — BLOCKED ON the owner's confirmation before Phase 5.
- Real check of own topics: NOT DONE — BLOCKED ON a model API key and Q-03. A stand-in looks for keywords.
- Real phones and screen readers: NOT DONE — BLOCKED ON devices and people.
- Containers, nginx and CI on GitHub: NOT DONE — BLOCKED ON Docker and a repository.
