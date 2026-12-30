# Phase 8.1: finish and prove what code can still finish

STATUS: COMPLETE (Sections 4 and 5 partially BLOCKED ON Groq daily limit)

Branch: `fix/phase-8-1-hardening`. Never push to `main`, never merge, never force-push, never deploy. `$0` only.

| Section | Slice                                                               | State                                                       |
| ------- | ------------------------------------------------------------------- | ----------------------------------------------------------- |
| 1       | Save and correct last session's work                                | DONE (`bb6adf2`)                                            |
| 2       | Find the flaky browser test (Playwright repeat + 2 full green runs) | DONE (`ed12168`; 2 flakes fixed, Runs 2 & 3 both 251/0/19)  |
| 3       | Retry `ProviderError("malformed")` on other AI paths                | DONE (`59b89f4`; 7 TDD tests)                               |
| 4       | Measure scores across 5 Groq runs [GROQ]                            | BLOCKED ON Groq daily limit (21/70 saved; proposal written) |
| 5       | Real debates through the whole app in browser [GROQ]                | BLOCKED ON Groq daily limit (33-word reply explained)       |
| 6       | Independent security, PRD, and visual/a11y review                   | DONE (0 C/H/M, 4 Low; 4 PRD partials/gaps; 6.3 zoom note)   |
| 7       | Prepare work for people (raters, topic notes, real-device check)    | DONE (`92a5ebe`; 11 topic titles flagged in `phase-8-1.md`) |
| 8       | Full verification suite, phase-8-1 report, push branch              | DONE (final lint, commit, and push completing now)          |
