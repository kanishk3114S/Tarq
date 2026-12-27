# Phase 1: Design system and landing page

**State: complete on this computer. Checks that need a person or a real phone are open.**

## Gate

| Item                                   | State              | Evidence                                                                 |
| -------------------------------------- | ------------------ | ------------------------------------------------------------------------ |
| Budgets on a mid-range phone profile   | Done in simulation | [Audit](ui-audit-phase-1.md#speed). Not measured on a real phone         |
| No dead buttons, no invented claims    | Done               | Browser tests follow every link. Examples are labelled                   |
| Reduced motion, 200% zoom and keyboard | Done               | `a11y.spec.js`, `layout.spec.js`                                         |
| 3D can be switched off without a gap   | Done               | `hero.spec.js`: same box, no layout shift, falls back when graphics fail |

| Size, compressed                  | gzip     | brotli   | Budget |
| --------------------------------- | -------- | -------- | ------ |
| Landing page JavaScript before 3D | 104.2 KB | 97.5 KB  | 150 KB |
| App shell JavaScript              | 92.0 KB  | 85.8 KB  | 220 KB |
| 3D hero, only where it is used    | 236.5 KB | 213.1 KB | 900 KB |

## Done

- **Design system** (DS-01 to 03, D-18): tokens, fonts for both scripts, components with all states on `/dev/components`, which is not in the production build.
- **Pages** (LAND-01 to 03): landing page, `/how-scoring-works`, `/about`, `/privacy`, `/terms`, 404. Readable without JavaScript.
- **3D hero** (3D-01 to 03, MOTION-01 to 03): 88 bars in a few draw calls, draws only when something changes.
- **[Audit](ui-audit-phase-1.md)** of looks, wording, accessibility and speed.

- **Phase 1.5, the redesign** (ADR-0026): tokens and type, glass materials, reactive surfaces, folders, the bento of scoring, language, privacy and progress, and every info page. No new dependency.

## Checks

On the redesign, 28 December 2026: 60 web tests, 90 browser tests passed and 13 skipped because they belong to another device, contrast of 74 colour pairs, class names, project rules, sizes above, largest paint 0.76 s, no layout shift, slowest tap 112 ms. API and AI code did not change in the redesign.

## Not done

- **Screen reader pass (A11Y-09): NOT DONE. BLOCKED ON a person** with NVDA or VoiceOver, and TalkBack. A person's keyboard pass too.
- **Real devices:** no phone, no Safari on a Mac or iPhone. WebKit was tested through Playwright.
- **Legal text:** `/privacy` and `/terms` are marked as drafts. They need a lawyer (Q-01, Q-02).
- **Name and domain (Q-06):** nobody has searched trademarks yet. Do it before the site is public.
- **Phase 0B:** still **mandatory before any screen backed by the evaluator** ([ADR-0025](../adr/ADR-0025-phase-0b-sequencing.md)).

## Decisions

- **"Start debating" opens a dialog, not a waitlist.** LAND-02 allows a working waitlist or no button. A waitlist collects email addresses, which needs consent and legal text we do not have. The dialog says that debates are not open and leads to the sample report. The owner may prefer to remove the button until Phase 2.
- **3D only on wide screens with a mouse.** On phones it cost speed and added nothing.
- **The report and chart are examples**, written by hand. A test recomputes the example score from the published weights.

## Known issues

- React Three Fiber causes a `THREE.Clock` deprecation notice in the console. It is harmless, and only they can fix it.
- The test browser crashed once and never again. See the audit.

## Cost

Nothing was bought and no paid service was called.
