# Phase 10: ready for Vercel

**Branch:** `feat/phase-10-vercel-ready` (created from `main` at `e50ec7f`). **Nothing was pushed, deployed, merged, or bought.**
**Spend:** `$0.00`. All tests ran with `ALLOW_LIVE_PROVIDERS=false` and `FREE_TIER_ONLY=true`. No live AI service was called.
**Invariants:** `available_modes` in `config/limits.json` is `[]`. `.env` was not opened or changed. `services/ai/eval-output/runs.starter.v1.providers.groq.jsonl` is unchanged (**36 lines**, SHA-256 `6E084F1B3898DB885439A82307C466973B3D338E7EEB7EF9076A46C8D6310BBC`).

## 1. What works now that did not before

- **Production can start with free Groq (`a3b41c8`):** added honest `tts.provider: "none"` (`NoneTTSProvider`) in `config/providers.groq.json`, refused when `config/voices.json` lists voices, while keeping `FakeLLMProvider`, `FakeSTTProvider`, and `FakeTTSProvider` refused in production. DUO and GROUP complete text turns cleanly even if a request asks for a voice (`audio.unavailable`).
- **One Vercel configuration (`fa1b315`):** root `vercel.json` declares `web`, `api`, private `ai` (no rewrite!), and `worker` daemon (`terminationGracePeriodSeconds: 70`, 1 GB, Mumbai `bom1`), with automatic branch/preview deploys disabled (`git.deploymentEnabled: false`).
- **Container & platform hardening (`fa1b315`):** process-level secret filtering (`filter-env.js`, `filter_env.py`), binding URL path-prefix HMAC signing (`ai-client.js`), SSE `max_stream_seconds: 240` (< 300 s Hobby limit), `avatar_mb: 4` (< 4.5 MB body limit), MongoDB `maxPoolSize: 10`, API 25 s stop limit (< 30 s container limit), `worker:alive` heartbeat + `/api/v1/health/worker`, and safe `migrate.js` (`--dry-run`, refuses local/unencrypted unless `--allow-local`).
- **Beginner env & service tools (`c23888f`):** `npm run env:new -- --for=staging`, `npm run check:env -- --file=...`, and `npm run check:services -- --file=...` (live MongoDB, Redis queue+cache, SMTP, S3 checks with secret scrubbing).
- **Beginner launch guide (`4ba0c57`):** [vercel-launch.md](../runbooks/vercel-launch.md) (PowerShell, step-by-step, full variable table, 10 likeliest mistakes) + updated runbooks + same-origin `check:staging` test.
- **`EVALS-03` & paid-cap safety (`47d3bdd`):** `scoring.beta_languages` in `config/limits.json` excludes Beta languages from progress, averages, skills, achievements, and comparisons (`"Beta: scores not shown in progress"`), permanently persisted per evaluation so removing a language later never mixes old and new scores. Starting with `paid_providers: true` and `global_daily_cap_inr: null` is now refused.

## 2. Parts 0 to 9 status

| Part                                          | Status           | Evidence                                                                                          |
| --------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------- |
| 0. Clean branch & baseline                    | DONE             | `feat/phase-10-vercel-ready` from `e50ec7f`; baseline: web 151, AI 985, API 1,283/1 skipped       |
| 1. `tts.provider: "none"`                     | DONE (`a3b41c8`) | `NoneTTSProvider`, schema, `providers.groq.json`, `test_tts_none.py`, 585 contracts               |
| 2. Vercel config & runtime                    | DONE (`fa1b315`) | `vercel.json`, `ADR-0032-vercel.md`, `vercel-config.test.js`, `test_filter_env.py`, `sse.test.js` |
| 3. `env:new`, `check:env`, `check:services`   | DONE (`c23888f`) | All 3 scripts + `env-tools.test.js` (4/4; secret scrub fix passed `audit:secrets`)                |
| 4. Launch guide & same-origin check           | DONE (`4ba0c57`) | `vercel-launch.md`, updated runbooks, `.env.example`, `check-staging.test.js` (7/7)               |
| 5. `EVALS-03`, 40 IDs, cap, Groq math, JOB-03 | DONE (`47d3bdd`) | `evals-beta.test.js` (2/2), `config.test.js` (21/21), Groq stats + JOB-03 note below              |
| 6. Attacker self-review                       | DONE             | 0 critical/high/medium; `api`/`ai` Dockerfiles have 0 `ARG`s; `web` has only public `VITE_*`      |
| 7. Full verification suite                    | DONE (local)     | See exact numbers below; Docker `verify-images.mjs` awaits GitHub CI (`no Docker here`)           |
| 8–9. Report, docs, local commit               | DONE             | `phase-10.md`, `phase-10-state.md`, `AGENTS.md`, `owner-decisions.md`                             |

### Free Groq capacity math (Part 5.5, from 23 scored `w2` rows)

- **Measured from `runs.starter.v1.providers.groq.jsonl`:** avg input **3,561** + avg output **4,302** = **7,864 tokens/report** (min **4,876**, max **11,005**); avg latency **44.3 s** (min **6.3 s**, max **104.9 s**).
- **Capacity at 8,000 TPM:** roughly **1 SOLO report/minute** (~1–2 friends simultaneously); DUO and GROUP turns share the same 8,000 TPM key. Rate-limited requests return a clear retry message and lose nothing.

### `JOB-03` flake diagnosis (Part 5.7)

- `services/api/src/worker-runtime.js` uses `LOCK_MS = 10_000`, `STALLED_CHECK_MS = 5000`, `MAX_STALLS = 3`.
- After `SIGKILL`, BullMQ lock expiry + stalled check + worker restart + AI run takes ~15–20 s normally, and can approach/exceed `processes.test.js`'s 40 s wait when a laptop is CPU-busy.
- On Vercel Daemons, `terminationGracePeriodSeconds: 70` lets `SIGTERM` finish cleanly without triggering `SIGKILL` stall recovery.

### `TTS-03` note (Part 5.3)

Nothing to build while `config/voices.json` is empty and `tts.provider` is `"none"`.

### Part 6 low finding

- `api` and `worker` share `filterNodeEnv()`, so `api` still holds `EMAIL_SMTP_URL` in memory because `loadConfig()` requires it on both processes. Accepted as Low (the API only enqueues email jobs; it never opens SMTP).
- **Clean-copy check:** `NOT DONE — BLOCKED ON running a separate full npm ci clone on a 16 GB laptop`; CI checks clean clones on push (note `fix/ci-after-phase-9` already fixed the prior `dist-production` build-order bug in `.github/workflows/ci.yml`).
- **Manual 360/1280 px eye inspection of `Beta` report badge:** not re-captured in a browser because no layout/style CSS changed — existing `Limits` badge component renders `labelTexts.beta_language` using design tokens (verified by unit test + full E2E green).

## 3. Audit of the 40 PRD requirement IDs (Part 5.2)

| ID          | State  | Evidence / note                                                                                                            |
| ----------- | ------ | -------------------------------------------------------------------------------------------------------------------------- |
| `AUTH-10`   | Done   | `services/api/src/modules/users/routes.js` (`/email`, `/email/verify`), `account.test.js`                                  |
| `CKPT-04`   | Done   | `services/ai/app/duo/memory.py`, `CHECKPOINT_TTL_SECONDS=604800`, deleted on debate delete (`duo.test.js`)                 |
| `COST-04`   | Done   | Fakes default in git/CI/local; live needs `ALLOW_LIVE_PROVIDERS=true` + key (`test_groq.py`)                               |
| `DUO-01`    | Done   | `services/ai/app/duo/prompt.py`, `services/ai/app/graphs/duo.py`, `test_duo.py`                                            |
| `DUO-02`    | Done   | `services/ai/app/duo/prompt.py`, `test_duo.py`                                                                             |
| `DUO-04`    | Done   | `services/ai/app/duo/prompt.py` + `ledger.py`, `test_duo.py`                                                               |
| `DUO-05`    | Done   | `services/ai/app/duo/guards.py` (no invented figures), `test_duo.py`                                                       |
| `DUO-10`    | Partly | Target latency needs real STT/LLM/TTS on staging (fake/free Groq only today)                                               |
| `EVAL-05`   | Done   | `services/ai/app/graphs/evaluation.py` (`_write` receives verified levels only), `test_evaluation.py`                      |
| `EVALS-02`  | Done   | Model confidence never used as proof; pure arithmetic + quote checks (`app/scoring/`)                                      |
| `FLOW-03`   | Done   | `services/api/src/modules/turns/service.js` shared create/upload/submit flow (`solo.test.js`, `group.test.js`)             |
| `LAND-01`   | Done   | `apps/web/src/messages/en.json` — sample report explicitly labelled "Example"                                              |
| `LAND-02`   | Done   | `e2e/tests/landing.spec.js` — every button and internal link works                                                         |
| `LAND-03`   | Done   | `e2e/tests/landing.spec.js` (`without JavaScript › every public page can be read`)                                         |
| `MOTION-01` | Done   | `apps/web/src/styles/` + `e2e/tests/app-motion.spec.js` + reduced-motion `MOTION-02`                                       |
| `PROF-03`   | Done   | No public profile routes exist; only `/users/me` (`services/api/src/modules/users/routes.js`)                              |
| `PROMPT-02` | Done   | Modular prompt blocks in `services/ai/app/prompts/` and `app/duo/prompt.py`                                                |
| `PROMPT-04` | Done   | Versioned evaluator strings (`r1.j1.w2.s1...`), `phase-0b.md`, `rubrics.json`                                              |
| `PROMPT-05` | Done   | Compact rubric prompts in `services/ai/app/prompts/`                                                                       |
| `PROV-01`   | Done   | Groq ZDR required in `docs/runbooks/groq-free.md`; free-only lock in `registry.py`                                         |
| `PROV-02`   | Done   | Recorded in `ADR-0030-free-models.md`, `ADR-0023-hosting.md`, `ADR-0032-vercel.md`                                         |
| `REP-02`    | Done   | Fixed fallacy list enforced in evaluator schema (`packages/contracts/schemas/evaluation-result.schema.json`)               |
| `REP-03`    | Done   | Direct tone rules in report writer prompt (`services/ai/app/prompts/`)                                                     |
| `REP-05`    | Done   | `apps/web/src/features/report/ReportPage.jsx` (`print:hidden`, semantic `<dl>`/`<ul>` readable without charts)             |
| `REPLAY-02` | Done   | `apps/web/src/features/replay/` player controls (`solo.spec.js` Journey 6/8)                                               |
| `REPLAY-04` | Done   | Transcript-only replay when no audio kept (`solo.spec.js` Journey 7)                                                       |
| `REPLAY-05` | Partly | User data export downloads own audio + readable report; per-report PDF export not built separately                         |
| `SCORE-05`  | Done   | `services/ai/app/scoring/` pure functions, **100% branch coverage** enforced in `npm run test:ai`                          |
| `SEC-06`    | Done   | `filter-env.js`, `filter_env.py`, separate credentials per service (note Vercel shares env at platform level; `ADR-0032`)  |
| `SEC-08`    | Done   | `.github/workflows/ci.yml` `audit` job (`audit:all` + gitleaks)                                                            |
| `SEC-09`    | Done   | `docs/phase-reports/security-review-phase-8.md` + `phase-8-1.md` + Part 6 review                                           |
| `SEC-10`    | Done   | `docs/runbooks/incident.md` (owner still must fill named contact)                                                          |
| `SEC-11`    | Done   | No user-supplied URL fetcher exists in the app                                                                             |
| `SET-02`    | Done   | `solo.test.js` + `solo.spec.js` Journey 8 (shows how many recordings are deleted before confirming)                        |
| `SOLO-03`   | Done   | `services/api/src/modules/debates/` pause rules (`solo.spec.js` Journey 2)                                                 |
| `TOPIC-03`  | Done   | Topic check + starter topics (`services/ai/app/topics/check.py`, native review still pending)                              |
| `TOPIC-09`  | Done   | Side-neutrality instructions in judge prompt + calibration pair tests (`phase-0b.md`, `phase-8-1.md`)                      |
| `TTS-01`    | Done   | `services/ai/app/duo/speech.py` (`MIN_CHARACTERS = 20`, sentence-by-sentence; `NoneTTSProvider` when none)                 |
| `UPLOAD-05` | Partly | App sweeper deletes unsubmitted uploads after 24 h (`config/limits.json`); S3 bucket lifecycle rule is an owner setup step |
| `VOICE-02`  | Done   | `apps/web/src/lib/` mic capture constraints (`apps/web/test/recording.test.js`)                                            |

## 4. Test runs and exact numbers

| Suite                                                           | Result                                                                                                                                                               |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Part 0 baseline (`e50ec7f`)                                     | web **151**, AI **985**, API **1,283 passed / 1 skipped**, lint failed only on new `phase-10-state.md` Prettier                                                      |
| Part 1 (`test_tts_none`, `test_groq`, `test_contracts`)         | **642 passed** (after fixing `voice={"id": "fake-voice", "speed": 1.0}` fixture); Node `contracts` **585 passed**                                                    |
| Part 2 (`vercel-config`, `sse`, `contracts`, `test_filter_env`) | Node **595 passed**, Python **602 passed**, static **1,649 files**                                                                                                   |
| Part 3 (`env-tools`)                                            | Initial run failed 2 (raw `#` URL password + `<email>` placeholder + local-storage anonymous GET); fixed → **4 passed (4)**                                          |
| Part 4 (`check-staging`)                                        | Initial run failed 1 (missing `requestOrigin` in test); fixed → **7 passed (7)**                                                                                     |
| Part 5 (`evals-beta`, `config`, `contracts`)                    | Node **608 passed**, Python **601 passed**                                                                                                                           |
| Part 7 Wave 1 `lint`                                            | All passed except `phase-10-state.md` Prettier (formatted before final commit; final `lint` re-run green)                                                            |
| Part 7 Wave 1 `test:web`                                        | **151 passed** (12 files)                                                                                                                                            |
| Part 7 Wave 1 `test:ai`                                         | **990 passed**, **97% branch coverage**, **100% on `app/scoring/*`**                                                                                                 |
| Part 7 Wave 1 `check:budgets`                                   | PASS (Landing JS 115.8 / 150 KB, Home JS 172.3 / 220 KB, CSS 13.3 / 30 KB, 3D 236.5 / 900 KB)                                                                        |
| Part 7 Wave 1 `test:api` (3 workers)                            | **1,297 passed, 1 skipped** (39 files)                                                                                                                               |
| Part 7 Wave 1 `contracts`                                       | PASS (JS + Python)                                                                                                                                                   |
| Part 7 Wave 1 `audit:all`                                       | `audit:js` PASS, `audit:py` PASS; `audit:secrets` flagged 3 dummy URLs in `env-tools.test.js` → fixed → **1,095 files, nothing found** + `env-tools.test.js` **4/4** |
| Part 7 Wave 1 `check:speed`                                     | PASS (`/` LCP 0.93 s, CLS 0.000, Perf 85 / A11y 100 / BP 100 / SEO 100, **INP 88 ms**; `/how-scoring-works` 100 / 100 / 100 / 100)                                   |
| Part 7 Wave 1 `alerts:drill`                                    | PASS (**10 of 10**)                                                                                                                                                  |
| Part 7 Wave 1 `restore:drill`                                   | PASS (**15 of 15**, 2,503 rows, 5.9 s)                                                                                                                               |
| Part 7 Wave 1 `load:test -- --apis=2`                           | PASS (**100/100**, reads p95 28 ms, writes p95 80 ms, events p95 3 ms, storm p95 86 ms, **0 lost/twice/paid_twice**)                                                 |
| Part 7 Wave 2 `npm run e2e`                                     | **253 passed, 19 skipped, 0 failed (13.4m)**                                                                                                                         |

## 5. VERIFY items (checked 30 December 2026)

| Item                                     | Verified answer                                                                                                    | Official source                                                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `git.deploymentEnabled`                  | `false` disables automatic deployments on all branches/previews                                                    | https://vercel.com/docs/project-configuration                                            |
| Daemons config & quotas                  | `terminationGracePeriodSeconds` (0–3600, default 30); Hobby **420 GB-h + 5 CPU-h/mo** (~17.5 days for 1 GB worker) | https://vercel.com/docs/daemons/config-reference, https://vercel.com/docs/daemons/limits |
| Services & bindings                      | `bindings` use `format: "url"` + `env`; `ai` without rewrite stays internal; `bom1` Mumbai supported               | https://vercel.com/docs/services/config-reference                                        |
| Hobby commercial use                     | Strictly personal, non-commercial only                                                                             | https://vercel.com/docs/limits/fair-use-guidelines                                       |
| Container pricing (`bom1` vs `sin1`)     | `bom1`: **\$0.14/CPU-h**, **\$0.0116/GB-h**; `sin1`: **\$0.16/CPU-h**, **\$0.0133/GB-h**                           | https://vercel.com/pricing                                                               |
| Proxy headers                            | Vercel overwrites `X-Forwarded-For`; `x-vercel-ip-country` provides 2-letter country                               | https://vercel.com/docs/headers/request-headers                                          |
| Upstash `INFO memory` `maxmemory_policy` | **Omitted / not standardly exposed** — fails `assertNoEviction`, so **do not use Upstash**                         | https://upstash.com/docs/redis/features/eviction                                         |
| Redis Cloud Essentials (`ap-south-1`)    | Standard Redis, TLS on paid tiers, `noeviction`, 250 MB **~\$5/mo** (256 conn, 1,000 ops/s)                        | https://redis.io/pricing/                                                                |
| AWS S3 Mumbai (`ap-south-1`)             | **\$0.025/GB-mo**, first 100 GB egress free, then **\$0.09–\$0.109/GB**                                            | https://aws.amazon.com/s3/pricing/                                                       |
| Resend without a domain                  | `onboarding@resend.dev` delivers **only to your own account email**; free tier 3,000/mo, 100/day                   | https://resend.com/pricing                                                               |

## 6. Differences from the PRD

- **`account.avatar_mb` lowered from `5` to `4` MB** to stay under Vercel's 4.5 MB request body limit.
- **`tts.provider: "none"`** added so production can run with free Groq while `config/voices.json` is empty.
- **Vercel runs 3 Beta features** (Services, Container Runtime, Daemons); `infra/render/staging.yaml` remains the GA fallback.
- **Shared env vars on Vercel:** mitigated in-process (`filter-env.js`, `filter_env.py`), not isolated by platform.
- **No `preDeployCommand` on Vercel Daemons:** owner runs `node infra/scripts/command.mjs migrate` before deploying.
- **`ERROR_TRACKER_DSN` and `OTEL_EXPORTER_OTLP_ENDPOINT` are not wired on the servers yet.**

## 7. What only the owner can do (in order)

### Before friends try it

1. Review the 4 new Vercel decisions in [owner-decisions.md](../owner-decisions.md) (plan, region, shared env vars, Atlas `0.0.0.0/0`).
2. Follow [vercel-launch.md](../runbooks/vercel-launch.md): open Atlas (`M0`, Mumbai), Redis Cloud (`250 MB`, `noeviction`, TLS), AWS S3 (`ap-south-1`, private, versioning OFF, 24 h lifecycle rule for `uploads/`), and Resend (own domain if friends need codes).
3. Run `npm run env:new -- --for=staging`, fill blanks, run `check:env`, `check:services`, and `migrate --dry-run` / `migrate`.
4. Import repo root into Vercel, enter env vars, deploy, run `npm run check:staging`, verify live events (`sse-unbuffered-check.md`) and `TRUST_PROXY_HOPS`.
5. Make yourself admin (`npm run role`), set `global_daily_cap_inr`, open `solo` for 1–2 friends at a time on free Groq, and test one real debate + recording + deletion.

### Before strangers use it

1. **Finish Groq 5-run calibration:** **46 of 70** `w2` runs remain (file has **36 lines total**: `12` `w1` + `24` `w2`; note the prompt wrote "34 missing", actual remaining is **46**). `hinglish-strong` moved between **50 and 72** for the same speech — scores are **not** ready for real people.
2. **Two human raters (Q-05)** blind-scoring with [human-raters.md](../runbooks/human-raters.md) + Hindi Beta decision (Q-04).
3. **Native readers** for the 60 starter topics (11 flagged in [phase-8-1.md](phase-8-1.md)).
4. **Expert review** of distress texts and helpline numbers.
5. **Real phones and screen readers** ([real-device-check.md](../runbooks/real-device-check.md): Android Chrome, iPhone Safari speaking, NVDA, VoiceOver, TalkBack).
6. **Lawyer review (Q-01, Q-02)** using [lawyer-brief.md](../lawyer-brief.md) (privacy, terms, 18+, retention, Mumbai/Singapore hosting).
7. **Name and domain (Q-06)** trademark search before public launch.
8. **Backups + one real restore drill** on Atlas `M10` (upgrade from `M0`).
9. **Named incident contact** in [incident.md](../runbooks/incident.md).
10. **Load test on the real host** (`npm run load:test -- --apis=2`) and upgrade to **Vercel Pro** (Hobby forbids commercial use and stops the daemon at ~17.5 days/month).
