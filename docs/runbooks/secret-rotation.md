# Changing secrets

New value: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. Put it straight into the host's secret store. Never into a chat, a ticket or the repository.

All secrets are different from each other and at least 32 characters, or the api refuses to start.

## Key between Node and Python, without downtime

The ai service accepts two keys, so nothing fails in between.

1. **ai**: `HMAC_KEY` = new, `HMAC_KEY_PREVIOUS` = old. Restart. It now accepts both.
2. **api and worker**: `AI_SERVICE_HMAC_KEY` = new. Restart both.
3. Check that no `auth.signature_refused` appears in the ai logs and that a job finishes.
4. **ai**: empty `HMAC_KEY_PREVIOUS`. Restart.

If the old key leaked, do all steps right away and look for requests the worker did not send.

Locally: set `AI_SERVICE_HMAC_KEY` in `.env` and restart. The start script passes it to both sides.

## The others

| Secret                                 | What changing it does                                                                                                                                      |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `JWT_ACCESS_SECRET`                    | Everyone is signed out, because refresh tokens carry a stamp made with it                                                                                  |
| `OTP_PEPPER`                           | Codes already sent stop working                                                                                                                            |
| `MEDIA_TOKEN_SECRET`                   | Open media links stop working                                                                                                                              |
| `JOB_PAYLOAD_KEY`                      | Waiting email jobs, sign-ups in progress and the last email of waiting deletions cannot be read. Let the `email` queue empty first                         |
| `USER_REF_SECRET`                      | Every pseudonym changes, so older AI records no longer match a person, and older deletions cannot be applied again to a restored backup. Only after a leak |
| Storage and email                      | Make the new key, change it, restart, test, then delete the old key                                                                                        |
| Provider keys (`LLM_`, `STT_`, `TTS_`) | Same, on the ai service only                                                                                                                               |

## A secret was committed

It counts as leaked, even in a private repository and even if the commit is gone. Change it first. Then clean the history and find out why `npm run audit:secrets` did not stop it.
