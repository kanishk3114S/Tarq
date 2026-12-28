# Phase 3.5: The landing page's light, in the whole app

**State: built and tested on this computer.** Every page now has the material, light and movement of the landing page. No feature was added, no API changed, and SOLO, DUO and GROUP still say "Coming soon".

Decisions: [ADR-0031](../adr/ADR-0031-light-in-the-app.md). Pictures at 1280 and 360 px: [before](screenshots/before-app-polish/) and [after](screenshots/after-app-polish/).

## Page by page

| Page            | What changed                                                                                                                                                 | Before                                                                 | After                                                                                                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Everywhere      | Floating glass navigation with one sliding marker, a dock on phones, two far lights that follow the mouse, pages that fade in, controls that answer to a tap |                                                                        |                                                                                                                                                                                                                |
| Sign in         | Glass card, voices and an example beside it that can be paused, code in six cells that shakes when wrong, bar until the next code, password rules that tick  | [login](screenshots/before-app-polish/login-desktop.png)               | [login](screenshots/after-app-polish/login-desktop.png), [code](screenshots/after-app-polish/verify-desktop.png)                                                                                               |
| First questions | Four-part progress line, choices as cards, steps slide forward and back, a suggestion card at the end                                                        | [goals](screenshots/before-app-polish/onboarding-goals-desktop.png)    | [goals](screenshots/after-app-polish/onboarding-goals-desktop.png)                                                                                                                                             |
| Home            | One large next step in the light of its side, three small folders, skills and scores beside it                                                               | [home](screenshots/before-app-polish/home-desktop.png)                 | [home](screenshots/after-app-polish/home-desktop.png), [empty](screenshots/after-app-polish/home-empty-desktop.png)                                                                                            |
| Setup           | Topic as a card, a summary that stays in view and changes its light with the side                                                                            |                                                                        | [For](screenshots/after-app-polish/setup-solo-for-desktop.png), [Against](screenshots/after-app-polish/setup-solo-against-desktop.png), [Explore](screenshots/after-app-polish/setup-solo-explore-desktop.png) |
| History         | Glass filter bar, more filters fold open, one chip per filter in use, Undo shows the time left                                                               | [history](screenshots/before-app-polish/history-desktop.png)           | [history](screenshots/after-app-polish/history-desktop.png), [filters](screenshots/after-app-polish/history-filters-desktop.png)                                                                               |
| Progress        | What will be shown later, as three cards, and an example that can be switched on and is labelled as made up                                                  | [progress](screenshots/before-app-polish/progress-empty-desktop.png)   | [progress](screenshots/after-app-polish/progress-empty-desktop.png), [example](screenshots/after-app-polish/progress-example-desktop.png)                                                                      |
| Settings        | Sliding marker, one card per subject, "Saving" becomes "Saved" beside the title, devices as cards                                                            | [settings](screenshots/before-app-polish/settings-account-desktop.png) | [settings](screenshots/after-app-polish/settings-account-desktop.png)                                                                                                                                          |
| Debate          | The state and its actions in the light of the side, the facts beside it                                                                                      | [debate](screenshots/before-app-polish/debate-running-desktop.png)     | [debate](screenshots/after-app-polish/debate-running-desktop.png)                                                                                                                                              |
| Topic editor    | Same cards and badges, the code step as a glass card. Still a separate file that only admins load                                                            | [topics](screenshots/before-app-polish/admin-topics-desktop.png)       | [topics](screenshots/after-app-polish/admin-topics-desktop.png)                                                                                                                                                |
| Scoring, 404    | The weights drawn as bars, voices on the 404 page                                                                                                            | [scoring](screenshots/after-v2/scoring-desktop.png)                    | [scoring](screenshots/after-app-polish/scoring-desktop.png), [404](screenshots/after-app-polish/not-found-desktop.png)                                                                                         |

Two places differ from the request, on purpose: the topic editor's code step is a page and not a dialog, because there is nothing behind it to return to, and the settings links do not slide on a phone, because they fold into rows there.

## Numbers, 29 December 2026

| Check                      | Result                                                                                                    |
| -------------------------- | --------------------------------------------------------------------------------------------------------- |
| `npm run ci:local`         | Passed once in one go. The later run did not, see below                                                   |
| Web                        | 79 passed                                                                                                 |
| Api                        | 720 passed, 1 skipped                                                                                     |
| Ai                         | 559 passed, scoring code 100% covered                                                                     |
| Browsers                   | 154 passed, 17 skipped because they belong to the other screen size or need real graphics                 |
| Contrast                   | 110 pairs pass, the new surfaces included                                                                 |
| Landing JavaScript         | 111.2 KB, limit 150 (was 109.6)                                                                           |
| Signed-in home             | 161.6 KB, limit 220 (was 158.1)                                                                           |
| Landing CSS                | 12.0 KB, limit 30 (was 10.4)                                                                              |
| Largest paint, `/`         | 0.80 and 1.10 s in two runs, limit 2.5                                                                    |
| Layout shift, public pages | 0                                                                                                         |
| Interaction delay, `/`     | 160 and 176 ms in two runs, limit 200. The middle of five loads each time, the slowest single one was 216 |

After that run a loading placeholder and three tests changed, so every stage was run again on the final code. **They all pass, but not in one `ci:local`**: the api suite needed three workers, and one browser test had to be corrected and was then repeated alone, 24 of 24. The first bullets below say why.

`check:speed` only opens public pages. The signed-in ones were measured once by hand, in the test browser, which paints without a graphics card:

- **Layout shift**: 0 on Home, History, Progress and Settings. **Not quite 0 on Setup**: up to 0.011, limit 0.1, because topics differ in length and the placeholder cannot know.
- **Interaction delay**: at most 192 ms at normal speed, 112 to 128 ms at phone size slowed four times. **Over the limit at desktop size slowed four times**: 240 to 960 ms, the worst when the example chart opens. Our code takes 1 to 10 ms at normal speed, the rest is painting. A real slow laptop has not been tried.

Speed is measured on this computer with a simulated slow phone, not on a real one.

## What failed on the way

- **A browser test failed once**: "settings stay after a reload". It waited for a quiet network, which was already reached before the click, so the page could be reloaded before the second change was sent. It now waits for the save itself. No time limit was changed.
- **Two or three api tests that start separate programs run out of their 15 seconds** when this computer is short of memory (2.5 GB free). It stopped the second `ci:local`. With three workers all 720 pass. No api code was changed in this phase.
- **Three browser tests failed in one run** while OneDrive used two processor cores to sync this folder: two ran out of time, and in the third a tab came back signed out. That fits the rule that an old session cookie is refused after 10 seconds, but it is not proven. All three passed 18 of 18 repeats and the next full run. The rule was not loosened.
- **"Everything is visible after scrolling" failed about one time in four.** The page is right: every item appeared within 1.8 seconds in all measured runs. The test looked for movement and for faint items one after the other, and an entrance could start in between. It now looks at both at once, with the same time limit.
- **A web test failed about one run in three**: the landing page's one main heading. The first render in a simulated browser took about a second, the limit of the search. It now happens before the tests, as loading the pages already did, and the test takes 0.4 s. Six of six runs pass. No time limit was changed.
- **The folder test** that failed once in Phase 3 has passed in every full browser run since. Its cause is still not proven.
- **Three tests of the Groq retry were missing** from the commit that added it. They are written now, and an older one no longer really waits 65 seconds.
- **The first pictures showed flaws** that are fixed: cut-off dates in the phone filters, side menus and headings that sat too low, empty gaps above buttons, waves on the 404 page that could hardly be seen.
- Lint skips `.github/modernize`, which an editor extension writes on this computer. Git ignores it too.

## Groq, 12 of 12

All 12 made-up arguments were answered for $0, and all 204 quotes were found in what was said. Three languages differ by 1.75 points on average (limit 4), filler does not help, and ordering the model about gains nothing. **One check failed: the same quality on the other side got 6 points less (limit 3).** One run cannot show how much scores move. The full table is in [Phase 0B](phase-0b.md).

## Ready for Phase 4 (SOLO)?

| Needed                                          | State                                                             |
| ----------------------------------------------- | ----------------------------------------------------------------- |
| Accounts, setup, drafts, history, quotas        | Ready                                                             |
| Interface to put the debate room in             | Ready                                                             |
| Evaluator with a free model, 12 of 12 answered  | Ready to try, not proven                                          |
| Scores that move at most 3 points when repeated | NOT DONE — BLOCKED ON four more free runs, about two days         |
| Both sides judged alike                         | FAILED on one run, needs those runs and then perhaps a new prompt |
| Agreement with people                           | NOT DONE — BLOCKED ON two raters (Q-05)                           |
| Speech to text on real voices                   | NOT DONE — BLOCKED ON recordings with consent                     |
| Hindi and Hinglish wording                      | NOT DONE — BLOCKED ON a fluent reader                             |
| Real phones and screen readers                  | NOT DONE — BLOCKED ON devices and people                          |

**Not ready to open.** The room and the recording can be built now. Showing somebody a score has to wait for the rows above, so every mode stays closed in `config/limits.json`.
