# Alerts (PRD 55)

The worker measures every rule once a minute. The limits are in `config/alerts.json` and are the PRD's. An alert is written to the log as `alert.open`, and goes to `ALERT_EMAIL` when that is set. It is told once, again after an hour ("now") or a day ("same day") while it lasts, and once more when it is over (`alert.over`).

`npm run alerts:drill` fires every rule with made-up numbers and sends nothing. Run it after changing a limit or a rule.

**What this cannot tell you.** If the worker, Redis or MongoDB is down, nobody measures. Let the host, or any free uptime service, call `GET /api/v1/health/ready` every minute as well. "Codes not delivered" counts what the email provider refused to take. Bounces are only in the provider's own dashboard.

Each one starts the same way: note the time, look at what was deployed last, and **undo that deploy first** if the times match.

| Alert                                               | Fires when                  | Too few to say    | Act      |
| --------------------------------------------------- | --------------------------- | ----------------- | -------- |
| [core_api_failing](#core_api_failing)               | 5xx above 2% for 5 min      | under 20 requests | Now      |
| [turns_failing](#turns_failing)                     | above 5% for 10 min         | under 5 turns     | Now      |
| [turn_queue_is_late](#turn_queue_is_late)           | oldest `turn` job over 15 s |                   | Now      |
| [evaluations_failing](#evaluations_failing)         | above 5% for 30 min         | under 3 reports   | Now      |
| [codes_not_delivered](#codes_not_delivered)         | under 95% taken for 10 min  | under 3 codes     | Now      |
| [spend_is_high](#spend_is_high)                     | over 70% of the daily limit |                   | Same day |
| [spend_is_nearly_used_up](#spend_is_nearly_used_up) | over 90% of the daily limit |                   | Now      |
| [token_reuse](#token_reuse)                         | 5 or more in 10 min         |                   | Now      |
| [calibration_drift](#calibration_drift)             | mean moves over 3 points    |                   | Same day |
| [deletion_stuck](#deletion_stuck)                   | over 48 h                   |                   | Same day |

## Metrics

Set `METRICS_PORT` to a free port and `METRICS_HOST` to a private address, and a monitoring tool can read `http://METRICS_HOST:METRICS_PORT/metrics` from api and worker. It is a port of its own, so the public API has no such address. **Never let a proxy lead to it.** Requests, errors and times, jobs, queues, providers, stages of a turn, open event streams, reports, safety rules, spending and open alerts are there. No id, address or word of anybody is.

## core_api_failing

1. `GET /api/v1/health/ready` names what is down: MongoDB or Redis. Logs: `health.not_ready`, `redis.error`.
2. Both up? Group `http.error` by route and error code, and follow one `request_id`.
3. Process gone? `process.start_failed` lists the settings that are wrong. `process.uncaught_exception` has the cause.

## turns_failing

1. `job.finished` with an error code shows which step fails.
2. `auth.signature_refused` in the ai logs: keys differ ([secret rotation](secret-rotation.md)) or a clock is off by more than 60 s.
3. A provider is failing: the circuit breaker opens and the fallback takes over. If there is none, offer text. Never raise retry limits.

## turn_queue_is_late

1. Is a worker running? Look for `job.started`. If there is none, start one: jobs are kept, and repeating them is safe.
2. `outbox.relay_failed`: rows wait in MongoDB and are sent once Redis is back.
3. Workers busy: add a worker. Do not raise the limit per worker beyond what the provider allows.
4. Redis full? The policy must be `noeviction`. Any other one loses jobs.

## evaluations_failing

1. Refused by the schema: the model or prompt changed. Go back to the last evaluator version.
2. `job.exhausted`: jobs stay for 14 days. After the fix, run them again under Admin, Failed jobs.
3. Never show a partial score, and never save one by hand.

## codes_not_delivered

1. The provider's status page, then bounces and blocks for our domain.
2. Check the `email` queue, SPF, DKIM and DMARC.
3. Do not raise the limit on codes. A sudden rise in requests can be abuse.

## spend_is_high

Over 70% of the daily limit (Admin, Spending). Compare with the number of debates. More debates is fine, more cost per debate is not.

## spend_is_nearly_used_up

1. From 90% on, GROUP is silent and DUO starts in writing. At 100% nobody can start anything new. What runs always finishes, and people see an honest note.
2. Admin, Spending shows the provider and the mode that cost most. Turn that one off under Admin, Switches, or lower its quota in `config/quotas.json`.
3. The limit is not raised to make the alert stop. That is the owner's decision.

## token_reuse

A refresh token used twice means theft or a bug. The session family ends by itself (Phase 2). Many people at once: [incident](incident.md). Right after a deploy: undo it.

## calibration_drift

1. Did the provider change the model? Compare the version stored with the scores.
2. The alert compares the last two results saved with `npm run calibration:import` for the version in use, over the same set. Outside the gate: go back to an earlier version under Admin, Evaluator, or turn the modes off.
3. A new evaluator starts a new line in the progress chart. Scores before and after are not compared.

## deletion_stuck

1. Find the job and its last error. Storage and database are deleted separately, so check both.
2. Repeat it, it is safe to repeat. Then confirm that nothing is left.
3. Past the promised time, tell the owner. It may be a legal matter.
