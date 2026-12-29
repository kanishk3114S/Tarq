# Free AI models on Groq

## Once

1. Make an account at `console.groq.com`. **Do not add a payment card.** Without one, nothing can be charged.
2. In the settings, under Data Controls, switch on **Zero Data Retention**.
3. Make an API key. Treat it like a password: not in chat, not in a screenshot, not in git.
4. Open the file `.env` in the project folder and change these two lines:

   ```
   LLM_PRIMARY_API_KEY=<your key>
   ALLOW_LIVE_PROVIDERS=true
   ```

`.env` is ignored by git. The website keeps using stand-ins, because `PROVIDER_CONFIG_PATH` has not changed.

## Test the judge

```
npm run evals:free
```

It scores the 14 made-up examples once. Examples that were scored before are kept, so a run after the first one only asks for what is new. The free plan is slow on purpose, so expect 10 to 30 minutes. The result is in `services/ai/eval-output/calibration.json`.

If it stops because the limit of the day is used up, run the same command the next day. Finished debates are saved.

To measure whether the same debate gets the same score, add runs. Five of each takes a few days:

```
node infra/scripts/py.mjs -m app.evals calibrate --times 5 --providers config/providers.groq.json
```

## Messages

| It says                         | Meaning                                                               |
| ------------------------------- | --------------------------------------------------------------------- |
| `ALLOW_LIVE_PROVIDERS is false` | Step 4 is missing                                                     |
| `its API key is missing`        | The key is not in `.env`, or on the wrong line                        |
| `"kind": "rate_limited"`        | The limit is used up. Try again later or tomorrow                     |
| `"kind": "rejected"`            | Groq refused the request: a wrong key, or a change in what it accepts |
| `costs money`                   | The configuration names a paid provider. The lock is doing its job    |

If the key was ever shown to somebody, delete it at Groq and make a new one.
