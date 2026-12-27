# Interface audit, Phase 1

Looked at: `/`, `/how-scoring-works`, `/about`, `/privacy`, `/terms`, the 404 page, the start dialog, `/dev/components`. At 320 to 1920 px, with keyboard, reduced motion, doubled text and without JavaScript.

## The idea

Two voices meet. The hero is one exchange: blue bars from the left, violet from the right, one line in between. Blue is always For, violet always Against. Nothing else uses these colours, except the main action, which begins the first side.

Version 2 (Phase 1.5, [ADR-0026](../adr/ADR-0026-visual-refinement-v2.md)) kept this and changed the surface: softer curves, lighter headings, smoked glass that catches light, cards that lean towards the mouse, and folders that open.

| Before, version 1                                                           | After, version 2                                                           |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| ![Eight flat rows](screenshots/before-v2/hero-3d.png)                       | ![Bars of two voices behind glass](screenshots/after-v2/hero-3d-wide.png)  |
| ![Old landing page on a desktop](screenshots/before-v2/landing-desktop.png) | ![New landing page on a desktop](screenshots/after-v2/landing-desktop.png) |
| ![Old landing page on a phone](screenshots/before-v2/landing-phone.png)     | ![New landing page on a phone](screenshots/after-v2/landing-phone.png)     |

All 32 pictures: [screenshots/after-v2](screenshots/after-v2/). The page is about as long as before. The hero with both actions fits above the fold at 1280 x 720 and 360 x 800.

## Found and fixed

| Found                                                              | Before                             | After                                                                |
| ------------------------------------------------------------------ | ---------------------------------- | -------------------------------------------------------------------- |
| Closing a dialog was slow on phones                                | Up to 344 ms on a slowed processor | 152 ms, see speed below                                              |
| 3D slowed phones                                                   | More than 0.5 s of blocked page    | Phones never download it. Its only extra is following a mouse        |
| Development build of React shipped                                 | Larger and slower                  | Production is forced, and the build fails if it happens again        |
| Two landmarks with one name, a skipped heading level, a wrong role | Confusing in a screen reader       | Corrected, checked by axe                                            |
| The ink on the folders was slow to paint (version 2)               | Tap delay up to 336 ms             | 112 ms. Same picture, repeated sums are kept instead of redone       |
| A glow widened the page by 64 px (version 2)                       | Sideways scrolling                 | Gone at 360, 768 and 1280 px, checked by a test                      |
| Hidden radio buttons lay outside their labels                      | Focus could jump the page          | They fill the label                                                  |
| Sections could look empty in full page pictures                    | Only in pictures                   | The picture script shows them. Real scrolling was checked separately |

## Signs of generated design

| Sign                                               | Result                                                                           |
| -------------------------------------------------- | -------------------------------------------------------------------------------- |
| Emoji, neon, rainbow gradients, blobs              | None. A check fails the build                                                    |
| Glass and gradients                                | On purpose, only through the materials in `glass.css`. Blue and violet never mix |
| Rows of identical cards, icon plus title plus text | None. Modes are a list, scoring is a scale, languages are set in type            |
| Invented users, logos, numbers, quotes             | None. The sample report and the chart say "Example"                              |
| "AI-powered", big promises                         | None. A check fails the build                                                    |
| Buttons without a function                         | None. Every link and button is tested                                            |
| Default fonts                                      | Anek and IBM Plex, chosen because both exist for Latin and Devanagari            |

The Hallmark lint still reports these. Each was looked at and kept:

- **Many words on one screen (sample report).** The report is the product. Shorter text would hide what is being shown.
- **Fonts and the drawn hero.** On its list of common choices. The reasons are above.
- **Equal gaps between sections, ten sections, four weights.** The gaps come from the spacing scale and the PRD asks for these sections.
- **Pure black and white.** Only in the print style.
- **A small drawing without `aria-hidden`.** Its parent has it.

## Accessibility

| Id                                  | State                                                                  | How it was checked                                                    |
| ----------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------- |
| A11Y-01 keyboard, skip link         | Done                                                                   | Browser tests: every stop is visible and marked, dialogs return focus |
| A11Y-02 announcements               | Done where something changes                                           | Skeleton page and sample report. The debate room comes later          |
| A11Y-03, 04, 08                     | Later                                                                  | Need the debate room                                                  |
| A11Y-05 not by colour alone         | Done                                                                   | Shape and word next to each colour                                    |
| A11Y-06 zoom, 320 px, 44 px targets | Done                                                                   | Browser tests, including doubled text and wide spacing                |
| A11Y-07 language marks              | Done                                                                   | Browser test for Hindi and Hinglish                                   |
| A11Y-09 automatic checks            | Done                                                                   | axe on every page and in open dialogs                                 |
| A11Y-09 manual keyboard pass        | **Not done by a person**                                               | Automated only                                                        |
| A11Y-09 screen reader pass          | **NOT DONE. BLOCKED ON a person with NVDA or VoiceOver, and TalkBack** | Steps below                                                           |

For the screen reader pass, on each page: read from the top, jump by headings and landmarks, open and close "Start debating", switch the sample report to Hinglish, follow note 1 to its line and back, open a question, open the numbers behind the chart. Write down anything that is silent, said twice or in the wrong language.

## Speed

Lighthouse with a slowed phone and network, on this laptop. A test phone may differ.

|                                                 | Budget | `/`                                                               | `/how-scoring-works` |
| ----------------------------------------------- | ------ | ----------------------------------------------------------------- | -------------------- |
| Largest paint                                   | 2.5 s  | 0.76 to 0.93 s                                                    | 0.75 s               |
| Layout shift                                    | 0.1    | 0                                                                 | 0                    |
| Performance, accessibility, best practices, SEO |        | 100 each, performance 90 in one run while other work was going on | 100 each             |

Delay after an interaction, with the processor slowed four times: **112 ms** at the 75th percentile in version 2, 64 to 120 ms across five visits. Version 1 gave 152 ms. The limit is 200 ms. These numbers depend on what else the laptop is doing.

In version 1, before its last fix, the same check gave 144 to 208 ms and failed once. Closing the dialog restyled all 329 elements of the page, because the dialog library sets an inherited value on the body. It now restyles 8. The rule is in `apps/web/src/styles/base.css`.

During one check the test browser crashed while loading the page. It did not happen again in over 100 visits, with and without the last change. Memory on the computer was short at the time, which may be the reason. It is not proven.
