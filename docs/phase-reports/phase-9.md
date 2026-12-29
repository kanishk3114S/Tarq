# Phase 9: ready for staging (nothing is deployed)

**Branch:** `feat/phase-9-staging-ready` (created from `fix/phase-8-1-hardening` at `81f5a3b`; **merge Phase 8.1 first**).
**Spend:** `$0.00`. Nothing was created, deployed, merged, pushed to `main`, or force-pushed.
**Modes:** `available_modes` in `config/limits.json` remains `[]`. `OPEN_MODES` is refused in staging and production.

## What is new

1. **Section 1 — Phase 8.1 verified & Groq calibration resumed once:**
   - Verified `services/ai/eval-output/runs.starter.v1.providers.groq.jsonl` directly: **33 total lines** (`12` `w1` + `21` `w2`: `en-strong` 5, `hinglish-strong` 4, remaining 12 items 1 each).
   - First single `[GROQ]` continuation reached **23 of 70** `w2` rows saved before hitting Groq's rolling limit (`rate_limit_exceeded`, `retry_after_s: 685.0`). Notably, `hindi-strong` hit `json_validate_failed` live and exercised the Phase 8.1 `report_writer` retry cleanly.
   - Final single `[GROQ]` attempt at the end of Phase 9 saved 1 more row (**24 of 70** total `w2` rows saved) before hitting `rate_limit_exceeded` (`retry_after_s: 1160.0`); stopped cleanly without looping. First 12 `w1` lines remain untouched (`sha256: 2fac85c4caf92e1a392f8ba9098dfee70d56aea8b518a85ef344317cf800cff1`).
2. **Section 2 — One description of the host (`b18a08d`):**
   - Updated [ADR-0023](../adr/ADR-0023-hosting.md) (still `proposed`, checked 30 December 2026) with official Render, MongoDB Atlas, Cloudflare R2, AWS S3 Singapore, and Resend facts and pricing:
     - Render Key Value now runs **Valkey 8** (not Redis 6); `maxmemoryPolicy` and `persistenceMode` are supported directly in Blueprint YAML (`services:` block, `type: keyvalue`).
     - Render's default graceful shutdown wait is **30 s** (not 65 s); set `maxShutdownDelaySeconds: 70` on `api`, `worker`, and `ai`.
     - Render does **not** natively split percentages of traffic (5%/25%); staged rollouts use feature/registration switches or an edge router.
     - Estimated monthly totals (excl. AI/tax): **~\$38–\$39/mo** (`M0`, no backups) or **~\$46–\$69/mo** (`Flex`) for small staging; **~\$160–\$190/mo** for 50 beta users (SOLO first, paid backups).
   - Wrote [infra/render/staging.yaml](../../infra/render/staging.yaml) (NOT in repo root so nothing deploys by accident) + validator test `services/api/test/staging-blueprint.test.js` (6/6 passed: all required env vars named, zero secret values, `ai` is `type: pserv`, `APP_ENV=staging`, `OPEN_MODES` absent, `healthCheckPath` on web services, `maxShutdownDelaySeconds: 70`, Key Value `noeviction` + `journal-snapshot` + `ipAllowList: []`, no provider keys outside `ai`).
3. **Section 3 — Production build checks without a host (`c95fef9`):**
   - Extended `.github/workflows/ci.yml` `images` job via [infra/scripts/verify-images.mjs](../../infra/scripts/verify-images.mjs) to check: non-root users (`api`, `worker`, `web`, `ai`), no `.env` or `.map` files in images, all 8 web security headers, `/dev` pages returning `404` on a production web build, `ai` and `metrics` unreachable externally, incremental SSE streaming through nginx, and clean `SIGTERM` stop losing no running job. (**Note:** Docker is not installed on this laptop, so CI must verify `verify-images.mjs` on the PR.)
   - Config guards (`services/api/src/platform/config.js` + `test/config.test.js`, 20/20 passed): added refusal of development/placeholder secrets (`CHANGE_ME`, `dev-secret`, `local-only`, `placeholder`, repeated single characters) in `staging` and `production` (including `AI_SERVICE_HMAC_KEY_PREVIOUS`), and tested `OPEN_MODES`, `http` origin, equal secrets, and missing variables across both `staging` and `production`.
   - Migrations (`services/api/test/migrations.test.js`, 3/3 passed): tested empty DB (`warnAboutMigrations`), Phase 7 DB upgrade, double-run idempotency, and concurrent two-process migration. All 4 shipped migrations keep existing fields (`debate_id`, `completed_at`, `ended_at`, `debate_id: null`), so the **previous release still works during zero-downtime rollout**.
4. **Section 4 — One command to check a running TARQ (`e6901dd`):**
   - Added `npm run check:staging -- --url=https://...` ([infra/scripts/check-staging.mjs](../../infra/scripts/check-staging.mjs)) with Part 1 (read-only, zero secrets: health, 8 headers, strict CSP, TLS validity/days, trailing-slash redirect, cookies, evil CORS rejection, `/dev` absent, no source maps, admin hidden, metrics/ai unreachable) and optional Part 2 (env vars `STAGING_TEST_EMAIL` / `STAGING_TEST_PASSWORD` only; refuses CLI credentials and refuses to run when `/api/v1/skeleton` is absent in production).
   - Proved in `services/api/test/check-staging.test.js` (4/4 passed) against the real local `apps/web/dist-production` build + production API, refusing Part 2 on production, and failing on **7 broken configurations** (missing CSP, missing HSTS, `/dev/skeleton` 200, `.js.map` 200, evil CORS echoed, `/metrics` 200, `/admin/access` 200).
5. **Section 5 — API CPU profile and load tests (`bccea46` + fix after `test/duo.test.js`):**
   - **CPU profile (`N=40` concurrent burst, startup excluded):** top CPU time was BSON serialization / MongoDB driver wire calls (`writeBuffer`, `serializeInto`, `assignValue`, `deserializeObject`, `executeOperationWithRetries`, `sendCommand`), driven by redundant queries:
     - `start:debates.findOne`: **4.00/req** (`160`)
     - `turns:debates.findOne`: **3.00/req** (`120`)
     - `turns:debate_turns.findOne`: **2.00/req** (`80`)
     - `create:debates.findOne`: **1.00/req** (`40`)
     - `start:usage_events.aggregate`: **0.70/req** (`28`)
   - **Bug caught and reverted:** returning pre-hook docs in `debates.start()` and pre-`mode.words()` turns in `turns.create()` broke `test/duo.test.js` (DUO closing turn transitions `state` from `analyzing` to `completed` inside `mode.words()`, and `duo.started()`/`group.started()` update `live_state`). Fixed by reverting `debates.start()` to `return own(user._id, id)` and reading back the fresh turn row (`turns.find(...)`) while still skipping the duplicate `own()` read on non-replayed turns.
   - **Kept safe optimizations:** (1) `addDraft()` returns the freshly inserted draft (nothing mutates it after insert), (2) `turns.create()` skips the duplicate `own()` debate read on non-replayed turns, and (3) `spend.today()` coalesces concurrent in-flight `usage_events.aggregate` calls.
   - **Honest verdict on speed:** end-to-end `load:test` latency (26–28 req/s on one quiet laptop) showed **no clear speedup** (mean writes p95: 91 ms baseline vs 101 ms after; storm p95 improved 108 ms → 68 ms, within laptop free-RAM variance). The kept fixes strictly reduce redundant DB queries with zero security, ownership, transaction, or validation checks removed.
   - **Two API processes (`--apis=2`):** **100/100 finished, 0 lost, 0 twice, 0 out-of-order, 0 missing/duplicate turns, 0 paid twice** (reads p95 24 ms, writes p95 81 ms, events p95 5 ms). Speed with two processes must still be measured on staging.
6. **Section 6 — Pages for the owner (`03f24a3`):**
   - [first-staging.md](../runbooks/first-staging.md) — newbie step-by-step staging setup, costs, secrets, `check:staging`, rollback, and teardown.
   - [private-beta.md](../runbooks/private-beta.md) — 50-person SOLO-first beta plan using existing app features and alerts.
   - [owner-decisions.md](../owner-decisions.md) — Q-01 to Q-07 plus the Phase 8.1 variance proposal, nothing decided for the owner.
   - [lawyer-brief.md](../lawyer-brief.md) — data categories, exact retention rules, external recipients, and open legal questions with source file names (no legal conclusions).

## Load test runs (all runs, quiet Windows laptop, 16 cores / 16 GB RAM)

| Run        | APIs | Reads p50/p95 | Writes p50/p95 | Storm p95 | Events p95 | Peak MB (ai/api/worker) | Lost/Twice | Result |
| ---------- | ---- | ------------- | -------------- | --------- | ---------- | ----------------------- | ---------- | ------ |
| Baseline 1 | 1    | 11 / 33 ms    | 41 / 79 ms     | 164 ms    | 3 ms       | 126 / 200 / 232         | 0 / 0      | PASS   |
| Baseline 2 | 1    | 10 / 29 ms    | 36 / 79 ms     | 75 ms     | 7 ms       | 125 / 259 / 220         | 0 / 0      | PASS   |
| Baseline 3 | 1    | 11 / 42 ms    | 40 / 116 ms    | 86 ms     | 10 ms      | 125 / 254 / 229         | 0 / 0      | PASS   |
| After 1    | 1    | 13 / 50 ms    | 45 / 121 ms    | 85 ms     | 11 ms      | 126 / 216 / 216         | 0 / 0      | PASS   |
| After 2    | 1    | 11 / 31 ms    | 36 / 77 ms     | 54 ms     | 7 ms       | 125 / 257 / 215         | 0 / 0      | PASS   |
| After 3    | 1    | 11 / 45 ms    | 41 / 106 ms    | 64 ms     | 5 ms       | 127 / 205 / 212         | 0 / 0      | PASS   |
| `--apis=2` | 2    | 11 / 24 ms    | 38 / 81 ms     | 66 ms     | 5 ms       | 126 / 246+246 / 171     | 0 / 0      | PASS   |

Note: Baseline 1–3 and After 1–3 above ran before reverting `debates.start()` and `turns.create()` stale returns (`test/duo.test.js` caught both); `duo.test.js`, `group.test.js`, `solo.test.js`, and `debates.test.js` were re-verified after the fix.

## Self-review notes

- Checked full diff for secrets, weakened checks, skipped tests, and dead code:
  - Zero secrets, zero `OPEN_MODES` in `infra/render/staging.yaml`, no root `render.yaml`, `available_modes` remains `[]`.
  - Low observation noted in `services/api/src/app.js:81`: `practiceRoutes` mounts `requireUser` at `/`, so unknown `/api/v1/*` paths (including `/api/v1/skeleton/jobs` in production) return `401 UNAUTHENTICATED` rather than `404`; `check-staging.mjs` handles both `401` and `404` when refusing Part 2 on production.
  - Low observation: `infra/scripts/verify-images.mjs` was linted and syntax-checked locally, but **cannot execute locally without Docker** — CI `images` job must verify it on the PR.
  - Low observation: in `services/api/src/modules/spend/service.js`, `today()` now coalesces concurrent `usage.total()` queries; `report()` resets `last` to `{ until: 0, micros: 0 }` and awaits a fresh read (safe).

## Verification results (`ALLOW_LIVE_PROVIDERS=false`, `FREE_TIER_ONLY=true`)

- `npm run audit:all`: PASS (secrets 1,074 files, npm audit, pip-audit).
- `npm run test:web`: **151 passed** (12 files).
- `npm run test:ai`: **985 passed, 97% branch coverage (60 files at 100%), 100% on `app/scoring/*`**.
- `npm run check:budgets`: PASS (115.8 KB / 150 KB landing JS, 172.4 KB / 220 KB home JS, 13.3 KB / 30 KB CSS, 236.5 KB / 900 KB 3D).
- `npm run check:speed`: PASS (`/` LCP 0.94 s, CLS 0.000, Perf 87 / A11y 100 / BP 100 / SEO 100, INP 160 ms; `/how-scoring-works` LCP 0.76 s, CLS 0.000, 100 / 100 / 100 / 100).
- `npm run alerts:drill`: PASS (**10 of 10** rules).
- `npm run restore:drill`: PASS (**15 of 15** checks, 2,503 rows, 5.5 s lost-to-ready).
- `services/api` (`npx vitest run --maxWorkers=3`): first run had **1 real failure** (`test/duo.test.js`, 1,274 passed, 1 skipped) — fixed immediately (see Section 5 above). Targeted re-run (`duo.test.js`, `group.test.js`, `solo.test.js`, `debates.test.js`): **193 passed (193)** in 43.8 s.
- `npm run e2e` (after the fix): **251 passed, 19 skipped, 0 failed (12.3m)**.

## PRD 61.2 launch checklist — what changed in Phase 9

| Checklist area                                                | Status after Phase 9                                                                                                                                         |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Evaluator version active, with noise band                     | Still **BLOCKED ON Groq daily limit** (**24/70** saved; 46 remaining) and **human raters (Q-05)**.                                                           |
| Hosting & staging blueprint                                   | **Ready to execute** (`infra/render/staging.yaml`, updated ADR-0023, `first-staging.md`). Still **BLOCKED ON owner account & domain (Q-06)**.                |
| Production build checks (`images` CI job)                     | **Hardened** (`verify-images.mjs`: non-root, no `.env`/`.map`, headers, no `/dev`, private ai/metrics, SSE, SIGTERM). **Not yet run on Docker / GitHub CI.** |
| Config refusal & migrations                                   | **Proven locally** (`config.test.js` 20/20 incl. dev-secret refusal, `migrations.test.js` 3/3 incl. Phase 7 & concurrent).                                   |
| External staging smoke check (`check:staging`)                | **Built & proven locally** against production build + 7 broken configs. Still **BLOCKED ON real staging URL**.                                               |
| Load test with 2 API processes                                | **Correctness proven locally** (`--apis=2`: 100/100, 0 lost/twice). Speed on real host still **BLOCKED ON staging**.                                         |
| Private beta plan, decisions, and legal brief                 | **Written** (`private-beta.md`, `owner-decisions.md`, `lawyer-brief.md`). Legal sign-off still **BLOCKED ON lawyer (Q-01, Q-02)**.                           |
| Native topic readers, distress expert, phones, screen readers | Unchanged — still **BLOCKED ON people and devices** ([phase-8-1.md](phase-8-1.md)).                                                                          |
