# Your first debate on your own computer

SOLO, DUO and GROUP are closed for everybody else (`available_modes` in `config/limits.json` is empty). These steps open them on this computer only. Staging and production refuse to start with the switch.

## With stand-ins: nothing leaves the computer, no key

1. Open the file `.env` in the project folder. Find the line `OPEN_MODES=` and make it:

   ```
   OPEN_MODES=solo,duo,group
   ```

   If the line is not there, add it at the end.

2. Stop `npm run dev` with Ctrl + C and start it again:

   ```
   npm run dev
   ```

3. Open http://localhost:5173, sign up, and take the code from http://127.0.0.1:8025.
4. Choose Debate, then SOLO, DUO or GROUP, then Start debate.

Every screen is real, but the answers are not: the stand-in for speech always writes the same sentences, whatever you say, and the opponent says that it is a stand-in. This is for looking at the app.

## With real, free AI from Groq

Do [groq-free.md](groq-free.md) first: an account without a payment card, Zero Data Retention switched on, the key in `.env`. Then change one more line in `.env` and restart:

```
PROVIDER_CONFIG_PATH=config/providers.groq.json
```

Now your voice goes to Groq, is written down, and a real model argues back and scores you. What to know:

- **Only for yourself.** Do not let others record on your key before the privacy work is done.
- **The free plan is slow and small.** When it says that something was not possible, wait a minute. The limit of a day ends after some debates.
- **In GROUP the second speaker can take up to a minute.** Both share the free limit of one minute.
- **The opponent is read aloud by a voice of your computer.** Switch on "Read aloud". TARQ has no voice of its own yet.
- **Scores are not proven.** One check of fairness between the two sides failed. Look at the feedback, not at the number.

To go back to stand-ins, change the line back to `PROVIDER_CONFIG_PATH=config/providers.json` and restart.

## When something is wrong

| You see                            | Do this                                                                                   |
| ---------------------------------- | ----------------------------------------------------------------------------------------- |
| "SOLO is coming soon"              | `OPEN_MODES` is missing in `.env`, or `npm run dev` was not restarted                     |
| "Microphone blocked"               | Click the icon left of the address in the browser, allow the microphone, reload           |
| The opponent never answers         | Groq's limit is used up, or the key is wrong. The terminal with `npm run dev` says which  |
| Everything is gone after a restart | That is how `npm run dev` works: accounts, debates and recordings live only while it runs |
