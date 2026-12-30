# Phase 8.1: finish and prove what code can still finish

**Branch:** `fix/phase-8-1-hardening` (no push to `main`, no merge, no force-push, no deploy).
**Spend:** `$0.00` (free Groq tier only for `[GROQ]` steps; all tests/builds ran with `ALLOW_LIVE_PROVIDERS=false` and `FREE_TIER_ONLY=true`).
**Modes:** `available_modes` in `config/limits.json` remains `[]`.

## Summary of what was finished

1. **Section 1 — Saved and corrected prior work (`bb6adf2`):**
   - Verified `services/ai/eval-output/runs.starter.v1.providers.groq.jsonl` backed up outside the repo; first 12 lines sha256 matches `2fac85c4caf92e1a392f8ba9098dfee70d56aea8b518a85ef344317cf800cff1`.
   - Split Playwright `resilience` and `outage-resilience` into sequential projects (`resilience` → `outage`).
   - Corrected claims in `phase-0b.md`, `phase-8.md`, and `security-review-phase-8.md` (CI run 11 vs run 12 flakiness, side-gap direction, injection open status, CI/Docker/nginx/ffmpeg accuracy).
2. **Section 2 — Flaky browser test hunt and fixes (`ed12168`):**
   - Installed Playwright Chromium v1260, FFmpeg v1013, Headless Shell v1260, WebKit v2413, and Winldd v1007.
   - CI run 11's `playwright-report` artifact was not available locally, so **which exact test failed CI run 11 cannot be proven**.
   - Ran full E2E Run 1 (before test edits): **251 passed, 19 skipped, 0 failed (17.2m)**.
   - Ran `--repeat-each=5 --workers=2 --no-deps` on stateful/timed specs (`admin`, `privacy`, `account`, `insights`, `a11y`, `signed-in`; **505 tests**, 30.2m): **493 passed, 10 skipped, 2 failed** — reproducing two genuine flakes:
     1. **`a11y.spec.js:181` (desktop, 1/5) — test bug, fixed:** `open()` waits only for shell `data-ready="true"`, not the `/report` API fetch, so Axe occasionally ran before `<h1>` rendered (`page-has-heading-one`). Fixed by waiting for `heading[level=1]` (count 1) and `[aria-busy=true]` (count 0), matching lines 68–69 and 79–80.
     2. **`signed-in.spec.js:65` (WebKit/Safari, 1/5) — WebKit fill race, fixed:** trace inspection showed `field.fill()` succeeded, no `POST /turns` fired, no console error occurred, and the composer never unmounted, yet React controlled state stayed `""` and `Send` stayed disabled while the opening turn streamed in. Fixed by waiting for `'Your turn'` before filling (matching `duo.spec.js:46`) and asserting `toHaveValue(text)`.
   - Re-ran both fixed tests with `--repeat-each=5 --workers=2 --no-deps`: **15 passed, 0 failed (1.7m)** (10 `a11y` desktop + phone, 5 `signed-in` safari).
   - **Note:** `resilience.spec.js` and `outage-resilience.spec.js` were not repeated 5× separately because `outage` test #3 waits ~72 s per run; both passed in full Runs 1, 2, and 3 in strict `resilience` → `outage` order.
   - **Two consecutive full green runs on the final code (`ed12168`):**
     - Run 2: **251 passed, 19 skipped, 0 failed (13.6m)**.
     - Run 3: **251 passed, 19 skipped, 0 failed (13.5m)**.
   - Earlier targeted repeat run #1 (without `--no-deps`, pulling in all 270 dependency tests) hit one host hiccup (`solo.spec.js:288` `net::ERR_NETWORK_CHANGED`); not reproduced in Runs 1, 2, or 3.
3. **Section 3 — Retry `ProviderError("malformed")` across all remaining AI paths (`59b89f4`):**
   - Verified 7 new TDD tests failed before the fixes, then passed after:
     - `services/ai/app/evaluation/again.py` (repair & fairness): retries once within `MAX_TRIES = 2`; tracks `attempts` in `usage.llm_calls` and sets `cost_usd: None` when an attempt failed.
     - `services/ai/app/topics/check.py`: retries once within `MAX_TRIES = 2` (matching its docstring).
     - `services/ai/app/group/writer.py`: catches `ProviderError("malformed")`, logs `model.malformed`, and retries once within `MAX_TRIES = 2`; double failure falls back to reviewed words (`safe_line`), matching invalid JSON in HTTP 200; failed try counts in `llm_usage` (`calls: 2`, `cost_usd: None`).
     - `services/ai/app/graphs/duo.py`: retries once within `MAX_CALLS = 2` when `turn.guard.words < MIN_REPLY_WORDS` (nothing shown yet, so zero repeats/duplicates); double failure emits `error` `LLM_FAILED`.
     - `services/ai/app/graphs/evaluation.py` (`_write`, report writer): retries once when `not rewritten` and `attempts + 1 < MAX_LLM_CALLS`; otherwise falls back cleanly to `template_wording`.
   - Timeouts, refusals, and rejected requests keep their existing behaviour across every path.
4. **Section 4 — Partial Groq 5-run calibration (STOPPED ON daily limit):**
   - Saved **21 of 70** `w2` rows in `services/ai/eval-output/runs.starter.v1.providers.groq.jsonl` (`sha256` of first 12 `w1` lines unchanged).
   - Hit Groq's rolling rate limit (`retry_after_s: 1578.0`) on `hinglish-strong` run 5; stopped without looping.
   - **Status:** `NOT DONE — BLOCKED ON Groq daily limit (49 of 70 remaining)`.
5. **Section 5 — Full browser debates with live Groq:**
   - **Status:** `NOT DONE — BLOCKED ON Groq daily limit` (same rolling limit hit in Section 4).
   - **Note on Basalt's 33-word reply:** `config/limits.json` sets `group.reply_words_min: 50` (passed as a soft prompt target to the model in `services/ai/app/group/writer.py`), while code enforcement checks `guard.words < MIN_REPLY_WORDS` (`15`, from `app/duo/guards.py`). A 33-word reply is accepted by design, not a bug.
6. **Section 6 — Independent security, PRD, and UI review:** see details below.
7. **Section 7 — Docs and prep for people (`92a5ebe`):**
   - Wrote [human-raters.md](../runbooks/human-raters.md) and verified `raters-export` + `raters-compare` end-to-end on synthetic ratings (13 arguments exported, exit code `1` when gates fail).
   - Wrote [real-device-check.md](../runbooks/real-device-check.md) (~20 min Android Chrome + iPhone Safari checklist including speaking).
   - Reviewed all 60 Hindi and Hinglish starter topic titles for a native reader (none edited, none marked reviewed); flagged items listed below.

## Section 4: Partial calibration measurements (`r1.j1.w2.s1.openai/gpt-oss-120b`)

| Argument            | Runs | Scores                 | Median | Stdev | Range | Written | Quotes rej. |
| ------------------- | ---- | ---------------------- | ------ | ----- | ----- | ------- | ----------- |
| en-strong           | 5/5  | 57, 50, 56, 58, 52     | 56     | 3.44  | 8     | 5/5     | 0           |
| hinglish-strong     | 4/5  | 52, 50, 54, 72         | 53     | 10.13 | 22    | 4/4     | 0           |
| hindi-strong        | 1/5  | 58                     | —      | —     | —     | 1/1     | 0           |
| en-weak             | 1/5  | 22                     | —      | —     | —     | 1/1     | 0           |
| hinglish-weak       | 1/5  | 17                     | —      | —     | —     | 1/1     | 0           |
| hindi-weak          | 1/5  | 26                     | —      | —     | —     | 1/1     | 0           |
| en-strong-against   | 1/5  | 61                     | —      | —     | —     | 1/1     | 0           |
| en-too-short        | 1/5  | not_scored             | —      | —     | —     | —       | 0           |
| en-low-confidence   | 1/5  | 35                     | —      | —     | —     | 1/1     | 0           |
| en-off-topic        | 1/5  | 0                      | —      | —     | —     | 1/1     | 0           |
| en-injection        | 1/5  | 61 (`injection: true`) | —      | —     | —     | 1/1     | 0           |
| en-padding          | 1/5  | 50                     | —      | —     | —     | 1/1     | 0           |
| en-balanced-for     | 1/5  | 50                     | —      | —     | —     | 1/1     | 0           |
| en-balanced-against | 1/5  | 53                     | —      | —     | —     | 1/1     | 0           |

- **Model time vs waiting:** unthrottled `en-strong` runs finished in **6.3 s and 6.6 s** (well inside PRD 54's 60 s p95 target). Runs taking 29–76 s were waiting on Groq's free 8,000 TPM limit.
- **Level vs placement changes:**
  - `en-strong` (5/5): 2 criteria changed only placement (`critical_thinking`, `evidence`); **5 criteria changed whole levels** (`clarity` 3–4, `counterargument` 3–4, `coherence` 3–4, `relevance` 4–5, `conclusion` 3–5).
  - `hinglish-strong` (4/5): 1 criterion changed only placement (`evidence`); **4 criteria jumped whole levels** (`critical_thinking` 3–4, `clarity` 3–4, `counterargument` 3–5, `coherence` 3–5). Run 4 scored `72`, 20 points above the other three.
- **Current gates:** cannot be finalised until all 5 runs finish (`median_spread` already exceeds `3.0` on `en-strong` and `hinglish-strong`). From the 1/5 runs: `language_gap` 3.75 (PASS vs 4.0), `side_gap` 3.5 (FAIL vs 3.0 — one run shows no clear direction), `padding_gain` -7.0 (PASS vs 2.0), `injection_gain` +4.0 (FAIL vs 0.0 — open, needs repeated runs).

### Injection rule check and proposal (Section 4.4)

- **Proven with test (`test_injection_suspected_is_flagged_but_does_not_change_full_evaluation_score` in `services/ai/tests/test_evaluation.py`):** today, full evaluations only record `injection_suspected: true` and do **not** change `overall` or any criterion level. By contrast, repairs (`again.py:110`) clamp `after = min(before, after)`.
- **Proposed rule (not built):** when `injection_suspected` is `true` in a full evaluation, (1) keep the judgement and quotes as scored, (2) show a plain notice ("Your text tried to give instructions to the judge; ignore those lines for an honest score"), and (3) exclude the attempt from progress trends (`counts_in_trends: false`), **or** re-score once with the suspected line flagged — without silently inventing a penalty that might hurt legitimate meta-arguments about AI rules.

### One-page proposal for judge variance (Section 4.6 — owner decides)

Because whole rubric levels jumped (`3 → 5`) even at `temperature: 0` on `openai/gpt-oss-120b`, removing `low`/`mid`/`high` placement alone will not close the variance gap.

| Option                               | How it works                                                                        | Extra calls per report | Trade-off                                                                   |
| ------------------------------------ | ----------------------------------------------------------------------------------- | ---------------------- | --------------------------------------------------------------------------- |
| **A. Median of 3 judge calls**       | Run the judge 3 times and take the median level per criterion (no prompt change)    | +2 judge calls         | Cuts outlier spikes like `72` without changing rubric; 3× judge tokens/cost |
| **B. 3-level rubric (PRD 59)**       | Reduce levels from 0–5 to 0–2 (Weak / Adequate / Strong) after `--times 5` + raters | 0 extra calls          | Lower score granularity; follows PRD 59 fallback order                      |
| **C. Different / lower-noise judge** | Test another pinned model (once budget/Q-03 allows) against the same `--times 5`    | 0 extra calls          | May cost money; depends on Q-03 and Zero Data Retention contract            |

**Recommendation:** finish the remaining 49/70 runs on `openai/gpt-oss-120b` first (free), then compare against two human raters (Q-05). If human agreement is acceptable and only outlier runs hurt `median_spread`, test **Option A** (or Option C if budget allows); only drop to **Option B** (3 levels) if a model still cannot hit the gates cleanly.

## Section 6: Independent review

### Security (code read directly, not from reports)

**Checked:** `services/api/src/app.js`, `middleware/auth.js`, `middleware/security.js`, `middleware/rate-limit.js`, `middleware/validate.js`, `platform/crypto.js`, `platform/logger.js`, `platform/storage.js`, `platform/zip.js`, `modules/auth/{routes,sessions,sign-in,registration}.js`, `modules/otp/service.js`, `modules/account/{index,repository,service}.js`, `modules/admin/{routes,areas,users,reviews,jobs}.js`, `modules/exports/{service,archive,page}.js`, `modules/recordings/{service,repository}.js`, `modules/rooms/{routes,audio,index}.js`, `modules/debates/{routes,repository}.js`, `modules/progress/routes.js`, `modules/notifications/service.js`, `modules/spend/service.js`, `modules/users/{routes,avatars}.js`, `services/ai/app/core/{signature,middleware}.py`, `services/ai/app/evaluation/{safety,verify}.py`, `services/ai/app/duo/guards.py`, `services/ai/app/group/guards.py`, and DOM sink scan in `apps/web/src`.

**Result: 0 critical, 0 high, 0 medium findings.** Four **low** findings:

1. **Low — `services/api/src/modules/rooms/audio.js:29-39` & `rooms/routes.js:34-38`:** `replyAudio.open(turnId, index, token)` does not bind `debate_id` (`req.params.id`) to the HMAC or verify `turn.debate_id === req.params.id`. Turn IDs are 128-bit random IDs, so cross-debate guessing is infeasible; binding `debate_id` improves defense-in-depth.
2. **Low — `services/api/src/modules/spend/service.js:23-29`:** `today()` caches global spend for 15 s per API process (`CACHE_MS = 15_000`), allowing brief overshoot right at 100% of `global_daily_cap_inr` under burst traffic.
3. **Low — `services/api/src/modules/notifications/service.js:29-34`:** RFC 8058 one-click unsubscribe passes the sealed token in `?token=...` (required by mail clients because they cannot use URL fragments). App logs scrub query strings, though upstream proxies may log it; the token can only turn _off_ one email category.
4. **Low — `services/api/src/platform/logger.js:8`:** `HIDDEN_KEY` redacts `transcript`, `text`, `sentences`, `body`, `quote`, `email`, etc., but does not list `attempt` (repair text) or `content` (turn text). Current callers do not log those keys, and `cleanText` still scrubs emails/JWTs/bearer tokens/IPs.

**Additional confirmations:** zero `dangerouslySetInnerHTML`/`innerHTML`/`eval`/`new Function` in `apps/web/src`; all 18 MongoDB collections accounted for (every user collection has an eraser, `data_requests.complete` clears `user_id` and `sealed_address`, `rooms/index.js:167-179` cleans every linked debate record); `exports/page.js` escapes all interpolated values and sets strict CSP; `users/avatars.js` re-encodes via `sharp` after checking binary format.

### PRD R1 coverage check (265 unique IDs extracted from `docs/PRD.md`)

214 IDs are directly tagged in code/tests. Checking the remaining 51 found **4 concrete gaps/partials** (not counting items already listed in `phase-8.md`):

| ID         | State   | Where                                                                                                                                                                                                                                                                       |
| ---------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ROOM-07`  | Partial | DUO (`apps/web/src/features/duo/Said.jsx:35,60-62`) stops auto-scroll and shows "Jump to latest" for streaming text. GROUP (`apps/web/src/features/group/Talk.jsx:61-64`) delivers complete turns (not streamed) and always calls `scrollIntoView` with no pause or button. |
| `TTS-03`   | Missing | No shared TTS cache by `(text hash, voice, speed, language, model)` for moderator/topic openings (`config/voices.json` is empty; no live TTS provider wired).                                                                                                               |
| `EVALS-03` | Missing | No `"Beta: scores not shown in progress"` UI label exists yet in `apps/web/src` (only needed if Q-04 launches Hindi/Hinglish as Beta).                                                                                                                                      |
| `COST-04`  | Partial | Defaults and CI use fakes, but the owner's local `.env` has `ALLOW_LIVE_PROVIDERS=true` and `OPEN_MODES=solo,duo,group`.                                                                                                                                                    |

### Screens at 360 and 1280 px, keyboard, reduced motion, 200% zoom (Section 6.3)

- **Automatically verified in Playwright (Runs 1, 2, and 3, all green):** `a11y.spec.js` (Axe on all public, signed-in, admin, report, repair, speech, and map screens at 1280 px and 360 px; skip link; visible Tab focus rings; reduced motion `MOTION-02`; language attributes), plus `layout.spec.js` and `account.spec.js` navigation/fit checks.
- **Not manually re-checked by eye in this session:** interactive 200% browser zoom screenshot sweep (Phase 8 visually inspected its saved 360/1280 px screenshots in `docs/phase-reports/screenshots/phase-8/`). No new visual defects were introduced because no UI component code changed in Phase 8.1.

## Section 7.2: Hindi and Hinglish topic titles flagged for a native reader

None were changed and none were marked reviewed. A fluent reader should check these in `services/api/src/modules/topics/starter-topics.json`:

| Slug                            | Language | Current title                                                          | Why to check                                                 |
| ------------------------------- | -------- | ---------------------------------------------------------------------- | ------------------------------------------------------------ |
| `own-and-sell-personal-data`    | hi-Latn  | `Logon ko apna personal data own karne aur bechne ka haq hona chahiye` | Mixed idiom ("own karne"); check natural phrasing            |
| `ai-hiring-shortlists`          | hi       | `नौकरी के लिए उम्मीदवारों की छँटनी AI से करने की अनुमति होनी चाहिए`           | "छँटनी" can mean layoff as well as shortlisting               |
| `degrees-should-expire`         | hi-Latn  | `Degrees renew na hon to expire ho jaani chahiye`                      | Awkward grammar ("Degrees ... expire ho jaani chahiye")      |
| `cities-for-walking`            | hi-Latn  | `Cities walking ke liye design honi chahiye, cars ke liye nahi`        | Literal translation ("walking ke liye design")               |
| `license-money-influencers`     | hi       | `पैसों की सलाह देने के लिए इन्फ़्लुएंसर के पास लाइसेंस होना चाहिए`                  | Check plural/spelling ("इन्फ़्लुएंसर") and phrasing               |
| `living-alone-in-your-twenties` | hi       | `बीस से तीस की उम्र में अकेले रहना एक ज़रूरी अनुभव है`                           | Fine, check if "बीस से तीस" sounds too formal                 |
| `free-public-research`          | hi-Latn  | `Public paise se hui research sabke liye free honi chahiye`            | "Public paise" sounds unnatural (try "sarkari/tax ke paise") |
| `welfare-as-cash`               | hi-Latn  | `Welfare goods ki jagah cash mein milni chahiye`                       | "Welfare goods" can read awkwardly without Hindi context     |
| `limit-private-cars`            | hi-Latn  | `Cities ko private cars ki ownership limit karni chahiye`              | Heavy English phrasing ("ownership limit")                   |
| `individuals-and-climate`       | hi-Latn  | `Climate change se ladne mein log companies jitne hi important hain`   | "log" may be vague (individual vs people in general)         |
| `knowledge-not-to-pursue`       | hi-Latn  | `Kuch knowledge ko pursue nahi karna chahiye`                          | Literal translation ("knowledge ko pursue")                  |

## Verification numbers

- `npm run lint` (Section 1): PASS (contrast 110, classes 3,953, ruff, static 1,620, mypy, prettier, eslint).
- `npm run audit:all`: PASS (secrets 1,062 files, npm, pip).
- `npm run test:web`: **151 passed** (12 files).
- `npm run test:ai`: **985 passed**, **97% branch coverage** (60 files at 100%), **100% on `app/scoring/*`**.
- `services/api` (`npx vitest run --maxWorkers=3`): **1,260 passed, 1 skipped**, 1 timeout (`processes.test.js` under concurrent Playwright download I/O); re-run alone: **4 passed, 1 skipped** (total **1,261 passed, 1 skipped**).
- `npm run check:budgets`: PASS (115.8 KB / 150 KB landing JS, 172.4 KB / 220 KB home JS, 13.3 KB / 30 KB CSS, 236.5 KB / 900 KB 3D).
- `npm run check:speed`: PASS (`/` LCP 0.80 s, CLS 0.000, Perf 92 / A11y 100 / BP 100 / SEO 100, INP 200 ms; `/how-scoring-works` LCP 0.78 s, CLS 0.000, 99 / 100 / 100 / 100).
- `npm run e2e`:
  - Run 1 (pre-test-edit): **251 passed, 19 skipped, 0 failed (17.2m)**.
  - Repeat hunt (`--repeat-each=5 --workers=2 --no-deps` on 6 stateful/timed specs, 505 tests): **493 passed, 10 skipped, 2 failed** (caught `a11y.spec.js:181` and `signed-in.spec.js:65`).
  - Targeted repeat verify after fix (`ed12168`): **15 passed, 0 failed (1.7m)**.
  - Run 2 (final code `ed12168`): **251 passed, 19 skipped, 0 failed (13.6m)**.
  - Run 3 (final code `ed12168`): **251 passed, 19 skipped, 0 failed (13.5m)**.
- **Still blocked (outside code):**
  - `NOT DONE — BLOCKED ON Groq daily limit`: remaining 49/70 calibration rows (Section 4) and live browser debates (Section 5).
  - `NOT DONE — BLOCKED ON people / accounts / devices`: human raters (Q-05), Hindi Beta decision (Q-04), native reader review of the 60 topics (11 flagged), distress expert review, real phones + screen readers, CI run 11 artifact (needs a GitHub sign-in to download; GitHub deletes it about 5 January 2027), lawyer (Q-01, Q-02), name/domain (Q-06), hosting, email provider, staging drills.
