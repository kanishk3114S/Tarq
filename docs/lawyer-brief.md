# Brief for legal review (facts from the code)

**Prepared:** 30 December 2026. **No legal conclusions are made here.** This lists what TARQ stores, where, for how long, and which external services receive data, with the exact source files so a lawyer can verify every line.

## 1. What data TARQ collects and where it lives

| Data category                                                                                                      | MongoDB collection / store                                  | Main source file                                                                        | Notes                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Account profile (email, name, username, password hash, 18+ confirmation timestamp, role, status, settings, avatar) | `users`                                                     | `services/api/src/modules/users/model.js`                                               | `adult_confirmed_at` records 18+ confirmation. Avatar re-encoded via `sharp` (`users/avatars.js`).                       |
| Active sign-in sessions (device name, IP prefix, country code, hashed refresh token)                               | `refresh_sessions`                                          | `services/api/src/modules/auth/session-model.js`                                        | Raw IP is truncated to a prefix (`auth/device.js`). Country comes only from `COUNTRY_HEADER` if configured.              |
| Consent records (terms, privacy, keeping recordings, use for improvement)                                          | `consents`                                                  | `services/api/src/modules/consents/repository.js`                                       | Purposes in code: `terms`, `privacy`, `audio_retention`, `improvement`. Keeping recordings is off by default (`REC-02`). |
| Pending sign-up/OTP/rate counters                                                                                  | Redis (cache/queue)                                         | `services/api/src/modules/otp/service.js`                                               | Short-lived; emails encrypted in jobs with `JOB_PAYLOAD_KEY`.                                                            |
| Debates, turns, lifecycle events                                                                                   | `debates`, `debate_turns`, `debate_events`                  | `services/api/src/modules/debates/model.js`                                             | Holds user text arguments, topic, side, scores summary.                                                                  |
| Speech transcripts                                                                                                 | `transcripts`                                               | `services/api/src/modules/transcripts/repository.js`                                    | Includes STT text and user-edited text.                                                                                  |
| Evaluations, fairness reviews, maps                                                                                | `debate_evaluations`                                        | `services/api/src/modules/evaluations/model.js`                                         | Model-picked levels, quotes of user words, computed scores.                                                              |
| Argument repairs                                                                                                   | `repairs`                                                   | `services/api/src/modules/repairs/model.js`                                             | Repair text, before/after levels and quotes.                                                                             |
| Recordings (metadata + audio bytes)                                                                                | `recordings` + private S3 bucket                            | `services/api/src/modules/recordings/repository.js`, `platform/storage.js`              | Audio bytes never pass through the API; direct presigned upload/download.                                                |
| AI conversation memory (DUO/GROUP)                                                                                 | `tarq_checkpoints` MongoDB DB                               | `services/ai/app/duo/memory.py`                                                         | Separate DB; holds thread state so opponent remembers context.                                                           |
| Notifications & email outbox                                                                                       | `notifications`, `outbox`                                   | `services/api/src/modules/notifications/model.js`, `outbox/model.js`                    | Email payloads encrypted with `JOB_PAYLOAD_KEY` (`platform/crypto.js`).                                                  |
| Data requests (export/deletion) & deletion ledger                                                                  | `data_requests` + bucket `ledger/`                          | `services/api/src/modules/account/repository.js`, `modules/exports/service.js`          | Ledger stores HMAC pseudonym (`USER_REF_SECRET`) + dates, no name/email/user ID (`docs/runbooks/backup-restore.md`).     |
| Usage, cost & quota counters                                                                                       | `usage_events`, `quota_counters`                            | `services/api/src/modules/usage/repository.js`, `quotas/repository.js`                  | Uses HMAC pseudonym `user_ref` rather than direct user ID.                                                               |
| Statistics, achievements, daily streak                                                                             | `user_statistics`                                           | `services/api/src/modules/statistics/model.js`                                          | Derived from completed scored debates.                                                                                   |
| Audit log, switches, topics, idempotency                                                                           | `audit_logs`, `feature_flags`, `topics`, `idempotency_keys` | `audit/repository.js`, `switches/service.js`, `topics/model.js`, `idempotency/model.js` | Admin actions require a reason and are logged.                                                                           |

## 2. How long data is kept (exact code values)

Source: `config/limits.json`, `services/api/src/modules/account/`, and `services/ai/app/core/config.py`.

| Item                                    | Duration / rule                                 | Where configured / enforced                                                   |
| --------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------- |
| Unkept audio recording                  | Deleted after report / `24 hours` after end     | `config/limits.json` (`audio.after_end_hours: 24`)                            |
| Unsubmitted audio upload                | `24 hours`                                      | `config/limits.json` (`audio.unsubmitted_hours: 24`)                          |
| Data export ZIP in private bucket       | `72 hours`, signed download link valid `5 min`  | `config/limits.json` (`account.export_hours: 72`, `audio.token_seconds: 300`) |
| Account deletion grace period           | `7 days` (signing in cancels deletion)          | `config/limits.json` (`account.deletion_grace_days: 7`)                       |
| Deletion ledger entries (`ledger/`)     | `45 days` (longer than 30-day DB backup window) | `docs/runbooks/backup-restore.md`                                             |
| Database backups (proposed host)        | `30 days` max                                   | `docs/runbooks/backup-restore.md` (host setting to confirm)                   |
| AI conversation checkpoints (DUO/GROUP) | `7 days` (`604800 s` default TTL)               | `.env.example` (`CHECKPOINT_TTL_SECONDS=604800`)                              |
| Live event streams (Redis)              | `1 hour` (`3600 s`)                             | `config/limits.json` (`events.retention_seconds: 3600`)                       |
| Refresh sessions                        | `30 days` sliding, `90 days` max                | `config/limits.json` (`auth.refresh_days`, `refresh_max_days`)                |
| OTP verification codes                  | `5 minutes` (`300 s`)                           | `config/limits.json` (`auth.otp_seconds: 300`)                                |
| Idempotency keys                        | `24 hours`                                      | `config/limits.json` (`api.idempotency_hours: 24`)                            |
| Soft-deleted debate undo window         | `10 seconds`, then removed by sweeper           | `config/limits.json` (`lifecycle.undo_seconds: 10`)                           |
| Terms / privacy version strings         | `2026-12-28`                                    | `config/limits.json` (`account.terms_version`, `privacy_version`)             |

Note on logs: `services/api/src/platform/logger.js` scrubs emails, bearer tokens, JWTs, IPs, transcripts, quotes, and message bodies before writing logs.

## 3. Who receives data (proposed external processors)

All AI providers are **fakes by default** in git (`config/providers.json`). Live calls happen only when explicitly configured (`services/ai/app/providers/`).

| Service / processor                            | Data received                                          | Region / setting note                                                                             |
| ---------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| **Render** (proposed)                          | Web traffic, API requests, logs, Redis queues/cache    | Singapore (`infra/render/staging.yaml`, [ADR-0023](adr/ADR-0023-hosting.md))                      |
| **MongoDB Atlas** (proposed)                   | All collections above + `tarq_checkpoints`             | AWS Singapore `ap-southeast-1` (encrypted TLS required)                                           |
| **Cloudflare R2** or AWS S3 (proposed)         | Audio recordings, export ZIPs, `ledger/` entries       | Private bucket, versioning OFF (`docs/runbooks/object-storage.md`)                                |
| **Email provider** (e.g. Resend, proposed)     | Recipient email, OTP codes, notice emails              | TLS/STARTTLS enforced in staging/production (`config.js`)                                         |
| **Groq** (free testing config only)            | Made-up eval text / user text & audio when switched on | `config/providers.groq.json`; runbook requires Zero Data Retention (`docs/runbooks/groq-free.md`) |
| **LangSmith** (optional, off in prod)          | Full debate traces if enabled                          | **Refused at startup in `production`** (`services/ai/app/core/config.py:92`)                      |
| **Error tracker** (optional Sentry-compatible) | JS/API error stacks when `ERROR_TRACKER_DSN` is set    | Empty/off by default; no account exists yet                                                       |

## 4. Open questions for the lawyer

1. Does processing and storing data in **Singapore** (Render + Atlas `ap-southeast-1`) comply with applicable Indian data-transfer rules (Q-02)?
2. Are the retention periods above (especially `7 days` deletion grace, `45 days` pseudonymised deletion ledger, `30 days` DB backups, `7 days` AI checkpoints) acceptable and accurately reflected in `/privacy` and `/terms`?
3. Is `18+` self-confirmation (`adult_confirmed_at`) sufficient for launch (Q-01), and what notice/grievance-officer details are required on `/privacy`?
4. Which Data Processing Agreements (DPAs) / Zero Data Retention terms must be signed with Render, MongoDB Atlas, Cloudflare R2, Resend, and any live AI/STT/TTS provider before inviting external users?
5. What breach-notification timeline and wording should be placed into `docs/runbooks/incident.md`?
