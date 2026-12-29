# Phase 7: progress, repair, streaks, speech and the map

**State: built and tested on this computer with stand-ins for every AI model. The debate modes stay closed (`available_modes` is empty).** No real model has judged a repair or an earlier argument yet.

Pictures at 1280 and 360 px: [screenshots/phase-7](screenshots/phase-7/).

## What a person can do now

See how each skill moves over time, and how they speak on a separate tab. Make a weak argument again and hear whether it got better. Argue the other side of the same topic, and see how fairly they treated their own earlier arguments. Take the topic of the day, keep a streak, and reach thirteen achievements. Get messages in the app and, if they want, by email. Open a map of their argument.

| Screen                     | Pictures                                                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Progress, reasoning        | [desktop](screenshots/phase-7/progress-reasoning-desktop.png), [phone](screenshots/phase-7/progress-reasoning-phone.png)                                                  |
| Progress, speech           | [desktop](screenshots/phase-7/progress-speech-desktop.png), [phone](screenshots/phase-7/progress-speech-phone.png), [empty](screenshots/phase-7/speech-empty-desktop.png) |
| Daily challenge and streak | [open](screenshots/phase-7/daily-open-phone.png), [done](screenshots/phase-7/daily-done-desktop.png)                                                                      |
| Make this argument again   | [write](screenshots/phase-7/repair-write-desktop.png), [speak](screenshots/phase-7/repair-speak-phone.png), [result](screenshots/phase-7/repair-done-desktop.png)         |
| The other side             | [setup](screenshots/phase-7/setup-other-side-desktop.png), [report](screenshots/phase-7/report-other-side-desktop.png)                                                    |
| Messages                   | [desktop](screenshots/phase-7/inbox-desktop.png), [phone](screenshots/phase-7/inbox-phone.png), [settings](screenshots/phase-7/settings-messages-phone.png)               |
| Map of the argument        | [map](screenshots/phase-7/argument-map-desktop.png), [outline](screenshots/phase-7/argument-outline-phone.png)                                                            |

## Gate of the PRD

| Gate                                                                     | Result                                                                                                          |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Rebuilding all statistics from evaluations gives identical numbers       | Passed: `insights.test.js` wipes them, works them out again and compares                                        |
| Streaks: time zones, midnight, daylight saving, late evaluation, freezes | Passed: `practice.test.js` and `insights.test.js`                                                               |
| Reasoning and speech never mix, in data or on screen                     | Passed: separate tab and endpoint, contracts that refuse speech fields, and a project rule that stops the build |

## Requirements

| Subject                                                                  | IDs                  | Proven by                                                        |
| ------------------------------------------------------------------------ | -------------------- | ---------------------------------------------------------------- |
| Only comparable results count, every number can be rebuilt               | ANA-01, -03, DATA-03 | `insights.test.js`, nightly check that reports and never repairs |
| Every chart also as words and a table                                    | ANA-02, A11Y-05      | `insights.spec.js`, `a11y.spec.js`                               |
| The home screen shows stored numbers only                                | DASH-01 to -03       | `dashboard.test.js`: 95 of 100 answers within 59 ms of 300       |
| A day counts when the person finished, freezes, neutral words            | STREAK-01 to -04     | `practice.test.js`, `insights.test.js`                           |
| One topic a day for everybody                                            | PRD 24               | `insights.test.js`, `insights.spec.js`                           |
| Messages once, quiet hours, one click to stop emails, no words or scores | NOTIF-01 to -03      | `insights.test.js`                                               |
| Repair one argument, own words first, the score never moves              | REPAIR-01 to -04     | `repairs.test.js`, `repair.spec.js`                              |
| The other side, and what to work on from last time                       | SOLO-04, SETUP-01    | `repairs.test.js`, `repair.spec.js`                              |
| Pace, fillers, pauses, repeated words, never in a score                  | SPEECH-01 to -03     | `insights.test.js`, `check:static`, `test_scoring.py`            |
| A map that is always valid, linked to the words, dashed when added       | MAP-01 to -04        | `maps.test.js`, `map.spec.js`                                    |

## Numbers

`npm run ci:local` with 3 API workers passed from start to end on 2026-12-29. Counts, sizes and speed come from that run or a repeat of the same commands.

| Check                                                                                    | Result                                                              |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| API tests                                                                                | 1106 passed, 1 skipped (nginx, needs Docker)                        |
| AI service tests                                                                         | 882 passed, 97% covered, scoring 100%                               |
| Web unit tests                                                                           | 144 passed                                                          |
| Browser tests: desktop, phone, Safari's engine on public pages, worker killed            | 219 passed, 18 skipped because they belong to the other screen size |
| Contracts, lint, types, contrast, classes, project rules, known vulnerabilities, secrets | Pass                                                                |
| Landing JavaScript                                                                       | 113.9 KB of 150                                                     |
| Signed-in home JavaScript                                                                | 170.2 KB of 220. Progress, daily, repair and map load when opened   |
| Largest paint, layout shift                                                              | 0.85 s of 2.5, 0.000 of 0.1                                         |
| Slowest reaction to a click                                                              | 80 ms of 200                                                        |

## Bugs found and fixed

- **The first full run failed with 18 API tests.** Two test files used the same Redis database and took each other's jobs when they ran at once. It was a mistake in the tests, not in the product. Two more pairs shared one too. Every file now has its own, and `check:static` refuses a second owner.
- A map with many points put the position in the middle, below the first screen. It now starts at the top, with what the person left out at the end.

## How some things behave

- Deleting a debate takes it out of every number, and its streak day with it. Achievements stay.
- Fillers show "Not available" when the transcription cleans them away. Groq and Sarvam do that. Pauses need the time of each word.
- Reports from before this phase may have no map. The page says so.
- Achievements send no message. The PRD lists no such type.

## NOT DONE

- **Repair and fairness with a real model.** NOT DONE — BLOCKED ON a Groq run by the owner.
- **Scores for the new balanced pair.** NOT DONE — BLOCKED ON the owner running `npm run evals:free`. It asks only for the two new samples.
- **Agreement with human raters.** NOT DONE — BLOCKED ON human raters (PRD 21).
- **Real phones, real voices, real emails.** NOT DONE — BLOCKED ON a phone, a key for a voice provider and a mail account.
- **Safari inside the app.** Its engine is tested on public pages only. The debate rooms were not tried in it.
- **A screen to plan the daily topics.** The server can do it. Without a plan a topic is picked by itself.
- **Download my data.** It belongs to Phase 8.
