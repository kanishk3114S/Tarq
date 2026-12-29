# Phase 4: SOLO

**State: built and tested on this computer with stand-ins for every AI model. Closed for everybody (`available_modes` is empty).** No real voice, no real model and no real phone was part of these tests.

Pictures at 1280 and 360 px: [screenshots/phase-4-5](screenshots/phase-4-5/). Numbers of all checks: [phase-5.md](phase-5.md#numbers).

## What a person can do now

Prepare with notes and a clock, check the microphone, record with up to five pauses, lose the page and get the recording back, listen again, correct the words, and get a report. The report leads from each quote to its place in the replay. The same can be written instead of spoken.

| Screen                | Pictures                                                                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Prepare               | [desktop](screenshots/phase-4-5/solo-prepare-desktop.png), [phone](screenshots/phase-4-5/solo-prepare-phone.png)                                                                                             |
| Record, paused        | [desktop](screenshots/phase-4-5/solo-recording-desktop.png), [phone](screenshots/phase-4-5/solo-recording-phone.png), [paused](screenshots/phase-4-5/solo-paused-phone.png)                                  |
| Recording found again | [desktop](screenshots/phase-4-5/solo-crash-recovery-desktop.png), [phone](screenshots/phase-4-5/solo-crash-recovery-phone.png)                                                                               |
| Transcript check      | [desktop](screenshots/phase-4-5/solo-transcript-check-desktop.png), [phone](screenshots/phase-4-5/solo-transcript-check-phone.png), [rewritten](screenshots/phase-4-5/solo-transcript-rewritten-desktop.png) |
| Making the report     | [desktop](screenshots/phase-4-5/solo-evaluating-desktop.png), [phone](screenshots/phase-4-5/solo-evaluating-phone.png)                                                                                       |
| Report, comparison    | [voice](screenshots/phase-4-5/solo-report-voice-desktop.png), [compared](screenshots/phase-4-5/solo-report-compared-desktop.png), [print](screenshots/phase-4-5/report-print.png)                            |
| Replay                | [desktop](screenshots/phase-4-5/solo-replay-desktop.png), [phone](screenshots/phase-4-5/solo-replay-phone.png)                                                                                               |

## The gate

| Asked for                                                                                                   | Result                                               |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Journey 2: Hinglish voice, pause, reload while recording, recover, correct a word, double click, one report | Passes, desktop and phone. One evaluation is counted |
| Journey 3: written, keyboard only                                                                           | Passes on desktop. A phone has no Tab key            |
| Journey 6: second attempt compared, history filter, replay without sound                                    | Passes, desktop and phone                            |
| Journey 7: consent off, the file is really gone from the storage                                            | Passes, desktop and phone. The test asks the storage |
| Journey 8: kept, shorter time, delete all                                                                   | Passes, desktop and phone                            |
| Connection lost during the upload                                                                           | Passes: two lost tries, then one transcript          |
| 25 words: no score, no call to the judge                                                                    | Passes: no usage of a model is recorded              |
| Somebody else's debate, report and replay                                                                   | 404 everywhere                                       |

`solo.spec.js`, `solo.test.js`, `recording.test.js` and the Python tests of evaluation and media hold these.

## Bugs the browser tests and the pictures found, all fixed

- SOLO asked people to **hold** the button for a whole speech, because the setting for live talks was used. A long speech is now always tap to start, tap to stop.
- Fast typing followed by a reload could **lose the last words**: every key was its own write to the disk. Now only the newest text waits.
- In the replay, marks for words placed after the end of the sound **stuck out of the player** and made the page wider.
- "Open the replay" was announced to screen readers as "Show the place".

## NOT DONE

- **Real voices, real accents, background noise**: NOT DONE — BLOCKED ON recordings with consent. The stand-in for speech always returns the same text.
- **Real Android phone and iPhone**: NOT DONE — BLOCKED ON devices. Phone results come from a simulated 360 px Chrome. The recorder and Safari have never met.
- **Converting with ffmpeg**: tested with a stand-in only. NOT DONE — BLOCKED ON installing ffmpeg here.
- **A real storage bucket**: NOT DONE — BLOCKED ON a hosting account. The steps are in [object-storage.md](../runbooks/object-storage.md).
- **Screen readers**: names, roles and keyboard are tested, a person with a screen reader is not. NOT DONE — BLOCKED ON people.
- **Whether scores are right**: see [phase-5.md](phase-5.md#not-done).
