# Phase 6: GROUP

> **Decided by the owner on 2026-12-29: GROUP follows PRD v2.0, section 16.** You, Agent A (For), Agent B (Against) and a moderator made of plain code. There is no AI facilitator.

**State: built and tested on this computer with stand-ins for every AI model. Closed for everybody (`available_modes` is empty).** The two agents have never answered with a real model.

Pictures at 1280 and 360 px: [screenshots/phase-6](screenshots/phase-6/).

## What a person can do now

Discuss a topic with two AI agents over 3, 4 or 6 rounds. Axiom argues for it, Basalt against it, and the person takes a side or explores. After at most two agent messages the person gets a window: speak, write, answer a certain sentence, name an agent, or let it pass. Raising a hand puts the person next. Spoken words are shown for five seconds before they go out. If nobody is there for three minutes, everything pauses and nothing is asked of a model. The report scores only the person, and shows how the discussion moved because of them.

| Screen                               | Pictures                                                                                                                    |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| An agent answers                     | [desktop](screenshots/phase-6/group-answering-desktop.png), [phone](screenshots/phase-6/group-answering-phone.png)          |
| Your window                          | [desktop](screenshots/phase-6/group-your-turn-desktop.png), [phone](screenshots/phase-6/group-your-turn-phone.png)          |
| A raised hand                        | [desktop](screenshots/phase-6/group-hand-raised-desktop.png), [phone](screenshots/phase-6/group-hand-raised-phone.png)      |
| You speak, then check what was heard | [speaking](screenshots/phase-6/group-you-speak-desktop.png), [checking](screenshots/phase-6/group-confirm-heard-phone.png)  |
| Without a side                       | [desktop](screenshots/phase-6/group-explore-desktop.png), [phone](screenshots/phase-6/group-explore-phone.png)              |
| A message that never came            | [desktop](screenshots/phase-6/group-lost-desktop.png), [phone](screenshots/phase-6/group-lost-phone.png)                    |
| The moderator's summary              | [desktop](screenshots/phase-6/group-summary-desktop.png), [phone](screenshots/phase-6/group-summary-phone.png)              |
| Report, and too little for a score   | [report](screenshots/phase-6/group-report-desktop.png), [too little](screenshots/phase-6/group-too-little-desktop.png)      |
| DUO after its clean-up               | [speaking](screenshots/phase-6/duo-opponent-speaks-desktop.png), [phone](screenshots/phase-6/duo-opponent-speaks-phone.png) |

## Requirements

| Subject                                                          | IDs                | Proven by                                                             |
| ---------------------------------------------------------------- | ------------------ | --------------------------------------------------------------------- |
| Every claim or question is owed an answer within two messages    | GROUP-01           | `test_group.py`, `test_group_speaker.py`                              |
| Never more than two agent messages in a row, hand goes first     | GROUP-02           | 10,000 random discussions in `test_group_speaker.py`, `group.test.js` |
| An agent never changes sides, and does not repeat itself         | GROUP-03, GROUP-04 | `test_group.py`: writes again once, then a reviewed line or silence   |
| Answer, quote or name one message, checked against what was said | GROUP-05           | `group.test.js`, Journey 5                                            |
| Five seconds to check spoken words, sent once                    | GROUP-06           | `group.test.js`, `group.spec.js` by voice                             |
| Second pass in a row: one question from the moderator, no model  | GROUP-07           | `group.test.js`, Journey 5                                            |
| Three quiet minutes pause everything and cost nothing            | GROUP-08           | `group.test.js` counts the calls: none after the pause                |
| Typing state only while a model writes                           | GROUP-09           | `group.spec.js`                                                       |
| Agent voices off by default, two different ones, counted         | GROUP-10           | `group.test.js`, `test_group.py`                                      |
| Only the person is scored, "How the discussion moved"            | GROUP-11           | `test_evaluation.py`, `group.test.js`, Journey 5                      |
| Agreeing or talking more earns nothing by itself                 | GSCORE-01, -02     | `test_evaluation.py`, `test_scoring.py`                               |
| A quote from an agent is refused as evidence for the person      | GSCORE-03          | `test_evaluation.py`                                                  |
| Fewer than two contributions: no score, an honest summary        | PRD 16             | `group.test.js`, `group.spec.js`                                      |
| Exact state after a reload, a lost line, a second tab            | EVENT-02, JOB-04   | `group.test.js`, Journey 5                                            |
| Memory holds none of the person's words after a finished step    | CKPT-01 to CKPT-04 | `test_group.py`, `group.test.js`                                      |
| Somebody else's discussion is a 404: hand, pass, turns, report   | PRD 40, SEC        | `group.test.js`                                                       |

## Numbers

Run on this computer on 2026-12-29, part by part and not as one single `ci:local`.

| Check                                                                                    | Result                                                                                                         |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| API tests, 3 workers                                                                     | 942 passed, 2 failed, 1 skipped (nginx, needs Docker). See below                                               |
| AI service tests                                                                         | 800 passed, 97% covered, scoring 100%                                                                          |
| Web unit tests                                                                           | 143 passed                                                                                                     |
| Browser tests, desktop and phone                                                         | 176 passed, 18 skipped because they belong to the other screen size. Safari's engine was not run in this phase |
| Worker killed in the middle                                                              | Passed, run alone as always                                                                                    |
| Contracts, lint, types, contrast, classes, project rules, known vulnerabilities, secrets | Pass                                                                                                           |
| Landing JavaScript                                                                       | 113.4 KB of 150                                                                                                |
| Signed-in home JavaScript                                                                | 164.1 KB of 220. The GROUP room loads with the room                                                            |
| Largest paint, layout shift                                                              | 0.77 s of 2.5, 0.000 of 0.1                                                                                    |
| Slowest reaction to a click                                                              | 112 ms of 200, five loads from 80 to 160                                                                       |

**The two API failures** were `config.test.js` (a program that has to exit within 12 s) and `processes.test.js` (a worker that is killed and started again). Both start whole programs while three test workers and the browser tests were using all of this computer. Run again alone without any change, both files pass (19 passed, 1 skipped). No limit was raised.

## Bugs found and fixed

- Two Groq tests failed after the clean-up commit `592c9f8`. That was my mistake, and `788f3e8` fixes it.
- On a phone the hand, the text field and "What was said" did not fit together. They now share one row.

- After the phase: `config/providers.groq.json` still named the stand-in for the two agents, so somebody with a Groq key met real models in SOLO and DUO and a stand-in in GROUP. The setup now names Groq, and a test refuses a stand-in there.

## Clean-up before the phase

DUO's voice switch and speed stand in one row, the person's own ring is warm white in every room, and a calibration run now saves how many quotes were refused and which level each criterion got. The calibration set has a second balanced pair with swapped sides.

## NOT DONE

- **A discussion with real models.** NOT DONE — BLOCKED ON a Groq run by the owner. Whether two agents stay on their sides over six rounds is only shown for stand-ins and by the checks in code.
- **Scores for the new balanced pair.** NOT DONE — BLOCKED ON the owner running `npm run evals:free`. It asks only for the two new samples and keeps the twelve saved ones.
- **Agreement with human raters for GROUP.** NOT DONE — BLOCKED ON human raters (PRD 21).
- **Real phones and real voices.** NOT DONE — BLOCKED ON a phone and a key for a voice provider.
- **Opening the mode.** `available_modes` stays empty until the gate for real models is passed.
