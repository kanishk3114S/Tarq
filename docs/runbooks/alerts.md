# Alerts (PRD 55)

Not connected yet. Thresholds are the PRD's. Each one starts the same way: note the time, look at what was deployed last, and **undo that deploy first** if the times match.

| Alert                                       | Fires when                   | Act              |
| ------------------------------------------- | ---------------------------- | ---------------- |
| [Core API failing](#core-api-failing)       | 5xx above 2% for 5 min       | Now              |
| [Turns failing](#turns-failing)             | above 5% for 10 min          | Now              |
| [Turn queue is late](#turn-queue-is-late)   | oldest `turn` job over 15 s  | Now              |
| [Evaluations failing](#evaluations-failing) | above 5% for 30 min          | Now              |
| [Codes not delivered](#codes-not-delivered) | under 95% for 10 min         | Now              |
| [Spend](#spend)                             | 90% of the daily cap, or 70% | Now, or same day |
| [Token reuse](#token-reuse)                 | unusual spike                | Now              |
| [Calibration drift](#calibration-drift)     | mean moves over 3 points     | Same day         |
| [Deletion stuck](#deletion-stuck)           | over 48 h                    | Same day         |

## Core API failing

1. `GET /api/v1/health/ready` names what is down: MongoDB or Redis. Logs: `health.not_ready`, `redis.error`.
2. Both up? Group `http.error` by route and error code, and follow one `request_id`.
3. Process gone? `process.start_failed` lists the settings that are wrong. `process.uncaught_exception` has the cause.

## Turns failing

1. `job.finished` with an error code shows which step fails.
2. `auth.signature_refused` in the ai logs: keys differ ([secret rotation](secret-rotation.md)) or a clock is off by more than 60 s.
3. A provider is failing: the circuit breaker opens and the fallback takes over. If there is none, offer text. Never raise retry limits.

## Turn queue is late

1. Is a worker running? Look for `job.started`. If there is none, start one: jobs are kept, and repeating them is safe.
2. `outbox.relay_failed`: rows wait in MongoDB and are sent once Redis is back.
3. Workers busy: add a worker. Do not raise the limit per worker beyond what the provider allows.
4. Redis full? The policy must be `noeviction`. Any other one loses jobs.

## Evaluations failing

1. Refused by the schema: the model or prompt changed. Go back to the last evaluator version.
2. `job.exhausted`: jobs stay for 14 days and can be repeated after the fix.
3. Never show a partial score, and never save one by hand.

## Codes not delivered

1. The provider's status page, then bounces and blocks for our domain.
2. Check the `email` queue, SPF, DKIM and DMARC.
3. Do not raise the limit on codes. A sudden rise in requests can be abuse.

## Spend

1. At 70%: compare with the number of debates. More debates is fine, more cost per debate is not.
2. At 90%: find the account or feature that causes it, and lower its quota in `config/quotas.json`. Running debates finish, new ones wait.
3. The cap is not raised to make the alert stop. That is the owner's decision.

## Token reuse

A refresh token used twice means theft or a bug. The session family ends by itself (Phase 2). Many people at once: [incident](incident.md). Right after a deploy: undo it.

## Calibration drift

1. Did the provider change the model? Compare the version stored with the scores.
2. Run the calibration set again (Phase 0B). Outside the gate: go back to the pinned evaluator, or stop showing scores.
3. A new evaluator starts a new line in the progress chart. Scores before and after are not compared.

## Deletion stuck

1. Find the job and its last error. Storage and database are deleted separately, so check both.
2. Repeat it, it is safe to repeat. Then confirm that nothing is left.
3. Past the promised time, tell the owner. It may be a legal matter.
