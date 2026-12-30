# Private beta plan (50 people, SOLO first)

The PRD recommends starting with **50 invited people** and **SOLO mode first** (Q-07), once every gate on the owner's launch checklist is cleared ([phase-8.md](../phase-reports/phase-8.md)).

**State: plan only. Nothing is launched.**

Use only features that TARQ already has: `available_modes` in `config/limits.json`, **Admin → Switches**, **Admin → Spending**, **Admin → Failed jobs**, **Admin → Reviews**, **Admin → Evaluator**, and the 10 alerts in [alerts.md](alerts.md).

## 1. Prerequisites before inviting anyone

1. Privacy policy, terms, 18+ gate, and retention periods reviewed by a lawyer (Q-01, Q-02).
2. Incident lead named in [incident.md](incident.md) and one rehearsal done.
3. Evaluator passed `--times 5` and agreed with two human raters (Q-05), or Hindi explicitly held back / marked per Q-04.
4. Staging checks passed ([first-staging.md](first-staging.md)), load test run on the real host with `--apis=2`, restore drill run on Atlas, and all 10 alerts tested with `ALERT_EMAIL`.
5. `available_modes` in `config/limits.json` set to `["solo"]` (not `duo` or `group` yet).
6. Daily spend cap set under **Admin → Spending** (without a cap, the 70% and 90% alerts never fire).

## 2. Who to invite (50 people)

1. Group 1 (week 1): **10 people** you can message directly (mix of desktop and Android/iPhone users, at least 3 who speak Hinglish).
2. Group 2 (week 2, only if week 1 is clean): **40 more people** — students, debate club members, and working professionals, all confirmed 18+.
3. Keep **Admin → Switches → `registrations`** turned **on** only while inviting a batch, then turn it **off** so uninvited links cannot fill your daily cap.

## 3. What to tell testers

Send this in plain words when inviting them:

- What works: **SOLO** mode (by voice or writing), reports with quotes, repair, replay, history, progress, data export, and account deletion.
- What is still closed: DUO and GROUP come later once SOLO is proven.
- Recording privacy: "Keep my recording" is off by default; turn it on only if you want replay.
- Rough edges to report: wrong speech transcripts (especially Hinglish), confusing feedback, slow reports, or any error screen (ask for the `request_id` shown on error screens).
- Where to report unfair scores: press **"This wasn't fair"** on the report (shows up in **Admin → Reviews**).
- Note on scores: feedback quotes your words; scores are being calibrated during the beta.

## 4. What to watch every day (15 minutes)

1. **Email / alerts:** check `ALERT_EMAIL` and your external `/api/v1/health/ready` uptime monitor.
2. **Admin → Spending:** check today's cost vs the daily cap, and average cost per debate (watch for jumps above 2× normal).
3. **Admin → Failed jobs:** check for any exhausted `transcription`, `evaluation`, or `deletion` jobs.
4. **Admin → Reviews:** read every report flagged "not fair" (only the shared part is visible).
5. **Logs:** scan for `auth.refresh_reused`, `health.not_ready`, and `database.migration_needed`.

## 5. When to stop or pause immediately

Follow [staged-release.md](staged-release.md) and [incident.md](incident.md) right away if any of these happen:

| Trigger                                                     | Immediate action                                                            |
| ----------------------------------------------------------- | --------------------------------------------------------------------------- |
| Someone sees another person's debate, report or recording   | Turn off `registrations` and affected mode; run [incident.md](incident.md)  |
| Alert `core_api_failing` (> 2% 5xx for 5 min)               | Roll back the last deploy (Vercel Promote or Render Rollback)               |
| Alert `evaluations_failing` (> 5% for 30 min)               | Pause `solo` under **Admin → Switches** or revert evaluator version         |
| Alert `spend_is_nearly_used_up` (> 90% of daily cap)        | Check **Admin → Spending**; pause mode or close `registrations`             |
| Alert `token_reuse` (>= 5 in 10 min)                        | Roll back if right after a deploy; otherwise run [incident.md](incident.md) |
| A recording is kept when consent was off, or deletion fails | Pause uploads/modes and investigate before resuming                         |

Do not open `duo` or `group` until SOLO finishes at least 7 clean days with 50 people and 200+ completed debates.
