# Security review, Phase 8

December 2026. Against OWASP ASVS level 2 for sign-in, sessions, access and files, and the OWASP Top 10 for LLM applications (PRD SEC-09).

**Result: no open critical, high or medium finding in the code that was read.** Five medium findings were found and fixed. Four low ones are accepted, each with a reason, below.

**What this review is not.** The one who wrote the code also reviewed it. Nobody attacked a running server from outside, and there is no server yet. Before the public launch a second person should look, at least at sign-in, access and the deletion of accounts.

## How it was done

By reading, with an attacker in mind: sign-in, codes, tokens, sessions, middleware, every route file, recordings, exports, deletion, the admin console, the event stream, the signed calls between api and ai, uploads and ffmpeg, prompts and output checks, logging, the web server, Dockerfiles and CI. Then by tests for each thing that was changed. The dependency audits of npm and Python, the secret scan of the files, and a search of the whole git history for Groq keys found nothing.

## Found and fixed

| #   | Severity | What was wrong                                                                                                                                                        | What happens now                                                                                                                 | Proof                              |
| --- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| 1   | Medium   | The live line of a debate was checked once, when it opened. After "sign out everywhere", or a suspension, a line that was already open went on sending what was said. | Every 15 seconds the line asks whether the sign-in is still good, and ends if not.                                               | `sse.test.js`                      |
| 2   | Medium   | One person could open all 500 live lines of a server, and nobody else got one.                                                                                        | At most 8 per person (`connections_per_person`). A browser that leaves while the line is still opening gives its place back too. | `sse.test.js`                      |
| 3   | Medium   | A deployed server would have used a database, cache or ai service over the internet without encryption, and email without STARTTLS, and said nothing.                 | It refuses to start and names the setting. Email insists on encryption.                                                          | `config.test.js`, `test_config.py` |
| 4   | Medium   | `LANGSMITH_TRACING=true` in production would have sent whole debates to another company, against PRD 53.7.                                                            | The ai service refuses to start in production with it, also under the older names of the setting.                                | `test_config.py`                   |
| 5   | Medium   | Many wrong passwords sent at the same moment were all looked at before the first was counted.                                                                         | A try is counted before the password is looked at.                                                                               | `accounts.test.js`, 20 at once     |
| 6   | Low      | The session cookie had a plain name, which a page without https could try to overwrite.                                                                               | Over https it is `__Secure-tarq_refresh`.                                                                                        | `secure-cookie.test.js`            |

Found and fixed earlier in this phase, and part of the same picture: a restored backup brought deleted people back (now a ledger outside the database); an id stayed in the usage table after deletion; the most a debate may cost was written down and never enforced.

## Accepted, with a reason

| #   | Severity | What                                                                                                                              | Why it stays                                                                                                                        | Who decides      |
| --- | -------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| A   | Low      | The list of common passwords has about 540 entries. ASVS asks for the 3,000 most common ones.                                     | Most of those are shorter than our minimum of 10 characters. A real breach list means downloading a file or asking another service. | Owner (ADR-0028) |
| B   | Low      | No second factor for people. Admins confirm with a code by email, every 12 hours. ASVS level 2 expects more for admins.           | There is no authenticator or passkey support in the PRD. Until then: very few admins, and a second factor on their mailboxes.       | Owner            |
| C   | Low      | When the cache is away, the general limit of requests lets everybody through. Limits for codes and passwords do not depend on it. | Decided in PRD 39: a broken cache must not close the product.                                                                       | Decided          |
| D   | Low      | `style-src` allows inline styles. Scripts do not.                                                                                 | The motion of the page needs it (ADR-0024). It cannot run code.                                                                     | Decided          |

Two limits to know when there is more than one server: the ai service remembers used signatures per process, so a call could be repeated against another process within the time a signature is valid (ADR-0002, private network only). And the 8 lines per person are counted per process.

## ASVS level 2, by area

| Area                   | State                 | In short                                                                                                                                                                                                              |
| ---------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Passwords and codes    | Meets, except A and B | argon2id. Codes are stored as a keyed hash, work once, and only for what they were sent for. The same answer for known and unknown addresses.                                                                         |
| Sessions               | Meets                 | Access token in memory for 10 minutes, checked against the database on every request. Refresh cookie is HttpOnly and SameSite=Strict, changes on each use, and a stolen old one ends the session.                     |
| Access control         | Meets                 | The owner is part of every query, so somebody else's debate answers 404. Checked for every debate route by a list in `debates.test.js`. Admin routes answer 404 to others, need a fresh code, and write an audit row. |
| Input                  | Meets                 | Every body and query has a contract that refuses unknown fields. Strings only where strings belong, which also stops database operators. No raw HTML in the web app.                                                  |
| Files                  | Meets by reading      | Size, type and length limits, addresses signed for one file and a few minutes, no way to name a path. ffmpeg runs with fixed arguments and no shell. **ffmpeg itself never ran on this computer.**                    |
| Secrets and encryption | Meets                 | One secret per purpose, at least 32 characters, no two the same. Email jobs are encrypted.                                                                                                                            |
| Logs                   | Meets                 | A fixed set of fields. No words, scores, codes, tokens or addresses.                                                                                                                                                  |
| Web headers            | Meets                 | CSP without inline scripts, HSTS, no frames, microphone for our own page only. **The nginx file was never run.**                                                                                                      |
| Cross-site requests    | Meets                 | Exact list of origins, a header of our own, SameSite.                                                                                                                                                                 |
| Building               | Meets by reading      | Lockfiles with hashes, pinned actions, no install scripts, containers without root. **CI and Docker never ran.**                                                                                                      |

## LLM Top 10 (2025)

| Risk                        | State               | In short                                                                                                                                                                                                                                                                               |
| --------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LLM01 Prompt injection      | Handled, not solved | What a person says goes into the model as JSON data and never into its rules. Tests prove that for DUO, GROUP, repairs, topics and the judge. Even a model that is fooled has no tools and sees one debate. How well a **real** model resists was measured only by the saved Groq run. |
| LLM02 Sensitive information | Meets               | No name, email or user id goes to a model, and not even the pseudonym the ai service knows. Traces are off (finding 4). What the provider keeps is a matter for the contract (Q-02).                                                                                                   |
| LLM03 Supply chain          | Meets               | Models are named exactly in the configuration, and the evaluator version is stored with each report.                                                                                                                                                                                   |
| LLM04 Poisoning             | Does not apply      | Nothing is trained.                                                                                                                                                                                                                                                                    |
| LLM05 Output handling       | Meets               | Every answer must match a contract. Quotes are looked up in what was really said. Shown as plain text.                                                                                                                                                                                 |
| LLM06 Too much power        | Meets               | No tools, no database, no network of its own.                                                                                                                                                                                                                                          |
| LLM07 Leaking the prompt    | Meets               | The rules hold no secret. Reading them gives nobody anything.                                                                                                                                                                                                                          |
| LLM08 Vectors               | Does not apply      | There is no search by embeddings.                                                                                                                                                                                                                                                      |
| LLM09 Wrong facts           | Handled             | Agents may not state figures or studies outside the reviewed facts. Scores are computed by code. Human raters have not looked yet (Q-05).                                                                                                                                              |
| LLM10 Running up the bill   | Meets               | Daily quotas, a ceiling per debate, a daily cap for everybody, kill switches, one running debate per person. The daily cap is **empty** until the owner sets it.                                                                                                                       |

## For the host, before the first real person

1. Set the daily spending cap in the admin console.
2. Allow the ai service, MongoDB, Redis and the metrics port on the private network only.
3. Set `TRUST_PROXY_HOPS` to the real number of proxies, and check it with a request that claims another address.
4. Keep the bucket private, with versioning off.
5. Look at the headers of the real site, and run the steps of `docs/runbooks/incident.md` once with a second person.
