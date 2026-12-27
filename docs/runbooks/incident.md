# Security or privacy incident (SEC-10)

**Fill in before the private beta. An empty name here is a reason not to launch.**

| Role                      | Person                           | Reach |
| ------------------------- | -------------------------------- | ----- |
| Leads the incident        | owner to name                    |       |
| Decides on breach notices | owner to name, with legal advice |       |
| Legal advice              | owner to name (Q-02)             |       |

Start a private log at once: time, what was seen, what was done, by whom. No transcripts, emails or secrets in it.

## 1. Contain

- Close the hole first: turn off the feature, take the api offline, or block the source.
- Do not delete anything. Logs and records are evidence.

## 2. Revoke

- Change every secret that may have been seen: [secret-rotation.md](secret-rotation.md).
- End the sessions of affected people (from Phase 2).
- Turn off affected provider keys in the provider's console, and check their spending.

## 3. Assess

- What data, whose, how many people, from when to when? Is it still going on?
- Follow one `request_id` through api, worker and ai logs. `debate_id` connects the rest.
- Audio and transcripts count as sensitive even without a name.

## 4. Notify

- The person named above decides, with legal advice, whether and when the authority and the affected people are told. Legal deadlines can be short, so ask on the first day.
- Tell people what happened, which data, what we did, and what they should do. No guesses.

## 5. Learn

- Within a week: what happened, why it was possible, what found it, what would have found it sooner.
- Every cause gets a fix and a test. File it in `docs/runbooks/`, without personal data.
