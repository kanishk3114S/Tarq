# Phase 9: ready for staging (nothing is deployed)

STATUS: COMPLETE (Groq 5-run calibration at 24/70 and Docker CI job remain external/CI steps)

Branch: `feat/phase-9-staging-ready` (created from `fix/phase-8-1-hardening` at `81f5a3b`). Never push to `main`, never merge, never force-push, never deploy. `$0` only.

| Section | Slice                                                                             | State                                                                 |
| ------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1       | Finish/verify Phase 8.1, check Groq JSONL, branch from 8.1                        | DONE (`24/70` `w2` rows saved; stopped cleanly on Groq rolling limit) |
| 2       | Update ADR-0023, `infra/render/staging.yaml`, static check, pricing               | DONE (`b18a08d`)                                                      |
| 3       | CI `images` prod checks, config-refusal tests, migration tests                    | DONE (`c95fef9`; Docker checks await GitHub CI)                       |
| 4       | `npm run check:staging -- --url=https://...` and broken-setting proof             | DONE (`e6901dd`; 7 broken configs caught)                             |
| 5       | CPU profile & safe hot-path fixes on API bursts, 3x before/after, `--apis=2`      | DONE (`bccea46` + `duo.test.js` state-return fix)                     |
| 6       | Owner runbooks (`first-staging`, `private-beta`, `owner-decisions`, lawyer brief) | DONE (`03f24a3`)                                                      |
| 7       | Full checks, strict self-review, `phase-9.md`, push branch                        | DONE. Audited afterwards: [phase-9-audit.md](phase-9-audit.md)        |
