# ADR-0029: Debates, quotas and topics

Status: accepted

## Decisions

- **One function changes a debate's state** (`debates/lifecycle.js`). It checks state and version in the same database update and writes the event in the same transaction (LIFE-01, LIFE-06). Clients send the version they were looking at.
- **One running debate is a unique index**, not a count, so two starts at the same moment cannot both win. The cap of three paused debates is checked when a debate starts, so the sweeper can always pause a running one (LIFE-03).
- **Start is one transaction**: key, state and quota happen together or not at all (COST-01).
- **The quota day is the UTC day for everybody.** The PRD does not say which day. With local days, changing the time zone would buy a second quota. The interface shows the reset time in local time.
- **Modes open one by one** through `lifecycle.available_modes` in `config/limits.json`, empty until Phase 4. A mode that is closed can be set up and saved, and start answers `MODE_DISABLED`.
- **Ending without an evaluator** finishes the debate without a score and says why (`nothing_said`, `not_evaluated`). Phase 4 replaces that step.
- **Deleting hides at once** and removes about 10 to 70 seconds later in the worker. The PRD asks for an undo, and waiting in the browser instead would lose the deletion when the tab closes. New address: `POST /debates/:id/restore`.
- **New address `GET /debates/setup`**: what setup starts with in each mode (SETUP-01). Recording always follows the saved preference, never the last debate.
- **A topic somebody wrote travels as a sealed token** from the check to the draft. It belongs to one person, lasts a day and cannot be changed, so an unchecked topic cannot be saved.
- **Alternatives after a refusal come from our catalogue**, not from the model.
- **The unique index on `(debate_id, idempotency_key)` is partial.** The PRD says sparse, but a sparse index on two fields still holds turns without a key, because `debate_id` is always there.
- **The topic editor** (ADMIN-01 to 03) answers 404 to anybody without the role. With it, an emailed code opens it for 12 hours in that session. Every change and its audit entry are one transaction. New words put a topic back to draft, because they need a new review.
- **Roles are given by a command**, `npm run role -- <email> <role>`, never over the network. Audit entries keep the id of who did it for 400 days, also after that account is gone.
- **The dashboard is one answer made of blocks**. A block that fails says so and leaves the others alone (DASH-03).
- At most 20 drafts per person, because every collection needs a limit.

## Limits to know

- The 60 starter topics come from Appendix D. Their background, starter arguments and all Hindi and Hinglish titles were **written by a program and read by nobody**. They carry `needs_native_review: true` and no reviewer. In production they are added as drafts.
- The topic check runs on a stand-in that looks for keywords. The real classifier is unproven until there is a model key.
