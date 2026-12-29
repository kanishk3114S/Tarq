# Phase 5: DUO

> **The owner has not confirmed what DUO is.** The project instructions call it "a two-participant debate" whose rules should be confirmed. PRD v2.0 says one person against one AI. It was built as the PRD says. **Please confirm before `duo` is opened.** If DUO should mean two people, the room, the recorder, the report and the replay stay useful, and the turn rules have to change.

**State: built and tested on this computer with stand-ins for every AI model. Closed for everybody (`available_modes` is empty).** The opponent has never answered with a real model.

Pictures at 1280 and 360 px: [screenshots/phase-4-5](screenshots/phase-4-5/).

## What a person can do now

Debate an AI over 3, 5 or 8 rounds, by voice or in writing, and switch at any turn. Every answer appears as it is written and is read aloud. The person can cut in, leave and come back, close early, and has the last word. Then comes a report that goes through the debate turn by turn.

| Screen                                     | Pictures                                                                                                                       |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| The opponent speaks                        | [desktop](screenshots/phase-4-5/duo-opponent-speaks-desktop.png), [phone](screenshots/phase-4-5/duo-opponent-speaks-phone.png) |
| No voice anywhere                          | [desktop](screenshots/phase-4-5/duo-no-voice-desktop.png), [phone](screenshots/phase-4-5/duo-no-voice-phone.png)               |
| You speak, the opponent thinks             | [you](screenshots/phase-4-5/duo-you-speak-desktop.png), [thinking](screenshots/phase-4-5/duo-thinking-phone.png)               |
| An answer with a missing sentence of sound | [desktop](screenshots/phase-4-5/duo-voice-missing-desktop.png)                                                                 |
| The last word                              | [desktop](screenshots/phase-4-5/duo-closing-desktop.png), [phone](screenshots/phase-4-5/duo-closing-phone.png)                 |
| The answer never came, paused              | [lost](screenshots/phase-4-5/duo-lost-phone.png), [paused](screenshots/phase-4-5/duo-paused-phone.png)                         |
| What was said, on a phone                  | [sheet](screenshots/phase-4-5/duo-transcript-sheet-phone.png)                                                                  |
| Report                                     | [desktop](screenshots/phase-4-5/duo-report-desktop.png), [phone](screenshots/phase-4-5/duo-report-phone.png)                   |

## Requirements

| Subject                                         | IDs                              | Proven by                                         |
| ----------------------------------------------- | -------------------------------- | ------------------------------------------------- |
| Rounds, opening, last word, time limit          | PRD 15                           | `duo.test.js`, Journey 4                          |
| One main move, not repeated, no invented number | DUO-01, DUO-03, DUO-05, GRAPH-02 | `test_duo.py`                                     |
| Beside the point: an offer after two            | DUO-06                           | `duo.test.js`, `duo.spec.js`                      |
| One call per answer, one report                 | JOB-04                           | Journey 4 counts six answers and one evaluation   |
| Microphone off while the opponent speaks        | DUO-13                           | `duo.spec.js`, by voice                           |
| Voice or text at any turn                       | DUO-14                           | `duo.spec.js`, by voice                           |
| Exact state after coming back                   | DUO-16, EVENT-02                 | `duo.test.js`, Journey 4 (reload and lost line)   |
| An answer that never came                       | DUO-17                           | `duo.test.js`, `duo.spec.js`                      |
| Private memory that expires                     | CKPT-01 to CKPT-03               | `test_duo.py`, Journey 4 deletes it in the middle |

## Every row of the failure table (PRD 39)

| Failure                                    | What happens                                                | Proven by                                          |
| ------------------------------------------ | ----------------------------------------------------------- | -------------------------------------------------- |
| Speech is not understood, or times out     | Only this turn fails, typing takes over, the sound stays    | `duo.test.js`, `solo.test.js`, `test_providers.py` |
| No first word from the model               | One more try, then a turn that can be tried again           | `test_duo.py`, `duo.spec.js`                       |
| The model stops in the middle              | From 15 words the answer stands, below it fails             | `test_duo.py`                                      |
| One sentence gets no voice                 | Text only, no second answer is bought                       | `duo.test.js`, `test_duo.py`, `duo.spec.js`        |
| No voice at all                            | The room says so, and the answers are there to read         | Web test and pictures                              |
| A provider keeps failing                   | The breaker opens after 20 calls and tests again after 30 s | `test_units.py`, `test_providers.py`               |
| The opponent's memory is deleted           | It goes on from what the server knows                       | `test_duo.py`, Journey 4                           |
| A broken ledger, a number without a source | Repaired or dropped, never shown                            | `test_duo.py`                                      |
| The worker dies during a turn              | The sweeper closes the turn                                 | `duo.test.js`, `resilience.spec.js`                |
| The report fails                           | Honest message, automatic and manual retry                  | `solo.test.js`                                     |
| Storage fails                              | The recording stays on the device and is sent again         | `solo.spec.js`                                     |

## Numbers

Run on this computer on 2026-12-29, part by part and not as one single `ci:local`.

| Check                                                                                    | Result                                                                                                                                     |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| API tests, 3 workers                                                                     | 872 passed, 1 skipped (nginx, needs Docker)                                                                                                |
| AI service tests                                                                         | 709 passed, scoring covered 100%                                                                                                           |
| Web unit tests                                                                           | 117 passed                                                                                                                                 |
| Browser tests: desktop, phone, Safari's engine                                           | 179 passed, 18 skipped, 1 failed. The failure was the test's own search for a text that is there twice; corrected, it passes on both sizes |
| Worker killed in the middle                                                              | Passed, run separately after that correction                                                                                               |
| Contracts, lint, types, contrast, classes, project rules, known vulnerabilities, secrets | Pass                                                                                                                                       |
| Landing JavaScript                                                                       | 113.1 KB of 150                                                                                                                            |
| Signed-in home JavaScript                                                                | 163.7 KB of 220. The room is a file of its own and loads later                                                                             |
| Largest paint, layout shift                                                              | 0.76 s of 2.5, 0.000 of 0.1                                                                                                                |
| Slowest reaction to a tap, phone slowed four times                                       | 64 ms of 200                                                                                                                               |
| The same on a desktop, in the section with the example chart                             | 80 to 152 ms in five loads, before 240 to 960                                                                                              |

**From the last word to the first sound (PRD 54.2):** eight spoken turns, half of them faster than 335 ms, the slowest 540 ms. This is only our own part (upload, queue, checks, delivery, play), where 950 ms are allowed. The stand-in models answer at once, so what real ones add is not in it. Repeat it with `LATENCY=1 npx playwright test --project=latency` in `e2e`.

**GitHub's checks** had been failing on `main` since before this phase: the job that starts everything in Docker asked the api before it was ready. The api, the ai service and the website now say when they are ready. The ai image also gets ffmpeg, which it was missing.

## Bugs the browser tests found, all fixed

- **The room could stand still for ever.** When the answer was ready but the one request for it failed, nobody asked again while the live line stayed up. It now asks until it succeeds.
- "Close the debate" gave **no way back and no way to skip** the last word. Both are there now.
- The voice of the device started by itself and **blocked the text field**. It now speaks only when switched on, and writing may cut in.
- One failure of the memory database would have crashed on a **missing import** in the ai service.

## NOT DONE

- **DUO confirmed by the owner**: NOT DONE — BLOCKED ON the owner. GROUP too.
- **The opponent with a real model**: NOT DONE — BLOCKED ON a run with a Groq key, which is free. [first-debate.md](../runbooks/first-debate.md) has the steps. The configuration was only started, not used.
- **Do scores repeat within 3 points**: NOT DONE — BLOCKED ON four more free Groq runs, about two days.
- **Are both sides judged alike**: FAILED on one Groq run, 6 points where 3 are allowed. Needs those runs, then perhaps a new prompt.
- **Do scores agree with people (Q-05)**: NOT DONE — BLOCKED ON two human raters.
- **Which speech recognition is best**: NOT DONE — BLOCKED ON recordings with consent.
- **TARQ's own voices**: `config/voices.json` is empty, so the device reads aloud. NOT DONE — BLOCKED ON a choice and a provider.
- **Speed with real models**: only our own part is measured. NOT DONE — BLOCKED ON the same Groq run.
- **Real Android phone, iPhone, screen readers**: NOT DONE — BLOCKED ON devices and people.
- **The words shown to somebody in danger, and the helpline numbers**: NOT DONE — BLOCKED ON a person who knows this field.
