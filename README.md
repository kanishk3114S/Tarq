<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/banner-still.svg">
    <img src="docs/readme/banner.svg" width="880" alt="TARQ. Think. Challenge. Defend.">
  </picture>
</p>

<p align="center">
  Argue a real topic out loud, face an AI opponent that pushes back,<br>
  and get feedback that quotes your own words.
</p>

<p align="center">
  <a href="#run-it">Run it</a> &nbsp;|&nbsp;
  <a href="#where-it-stands">Where it stands</a> &nbsp;|&nbsp;
  <a href="#how-it-is-built">How it is built</a> &nbsp;|&nbsp;
  <a href="docs/PRD.md">Full plan</a>
</p>

![A sample report: the transcript on the left with underlined sentences, a score of 43 out of 96 and the three weakest arguments on the right](docs/phase-reports/screenshots/after-v2/report-english.png)

<p align="center"><sub>A sample report. We wrote this example by hand to show the format.</sub></p>

## Three ways to practise

|           | Who takes part          | What it trains                        |
| --------- | ----------------------- | ------------------------------------- |
| **SOLO**  | You, alone              | Structure, evidence, a clear ending   |
| **DUO**   | You and one AI opponent | Rebuttal, consistency, quick thinking |
| **GROUP** | You and two AI speakers | Listening, timing, adding a new angle |

Debates are planned in English, Hinglish and Hindi, by voice or by text.

## From your voice to a number you can check

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/score-still.svg">
    <img src="docs/readme/score.svg" width="880" alt="Six steps. Voice: press to talk, press to stop. Transcript: you can correct it. Levels: a model picks 0 to 5. Quotes: code checks they are real. Score: code does the arithmetic. Report: built on your own words.">
  </picture>
</p>

The model never invents the final number. It picks a level for each skill and has to quote you to justify it. Code checks the quote and computes the score.

## Where it stands

TARQ is being built in the open, one phase at a time. **SOLO, DUO and GROUP run on your own computer. They are closed for everybody else until the scores are proven.** [Try your first debate](docs/runbooks/first-debate.md).

| Phase | What                                                             | State                                                     |
| ----- | ---------------------------------------------------------------- | --------------------------------------------------------- |
| 0, 1  | Foundation, design system, public pages                          | Built                                                     |
| 0B    | The evaluator that scores an argument                            | Built with stand-ins, not yet proven with a real AI model |
| 2     | Accounts, sessions, settings                                     | Built                                                     |
| 3     | Topics, debate setup, history, home screen                       | Built                                                     |
| 4     | SOLO: record, transcript, report, replay                         | Built, closed until the scores are proven                 |
| 5     | DUO: a live debate against one AI                                | Built, closed until the scores are proven                 |
| 6     | GROUP: a discussion with two AI speakers                         | Built with stand-ins, closed until the scores are proven  |
| 7     | Progress, repair, daily challenge, streaks, speech, argument map | Built with stand-ins for the AI                           |
| 8     | Admin, data export, deletion, alerts, drills, security review    | Built, launch waits for hosting, a lawyer and real tests  |

Details and test results are in the [phase reports](docs/phase-reports/).

<table>
  <tr>
    <td width="50%"><img src="docs/phase-reports/screenshots/phase-4-5/duo-opponent-speaks-desktop.png" alt="A DUO debate: the opponent speaks, your microphone is off until you stop it and answer"></td>
    <td width="50%"><img src="docs/phase-reports/screenshots/phase-4-5/solo-recording-desktop.png" alt="A SOLO recording: time spoken, time left, your notes and what counts"></td>
  </tr>
  <tr>
    <td align="center"><sub>DUO, against an AI</sub></td>
    <td align="center"><sub>SOLO, one whole argument</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%"><img src="docs/phase-reports/screenshots/phase-2-3/home-desktop.png" alt="The home screen: go on where you stopped, start a debate, recent debates"></td>
    <td width="50%"><img src="docs/phase-reports/screenshots/phase-2-3/setup-solo-desktop.png" alt="Setting up a SOLO debate: topic, side, difficulty, length and language"></td>
  </tr>
  <tr>
    <td align="center"><sub>Home</sub></td>
    <td align="center"><sub>Setting up a debate</sub></td>
  </tr>
</table>

## Run it

You need [Node 22.19](https://nodejs.org/) and [Python 3.12](https://www.python.org/downloads/). No paid key, no Docker.

```bash
npm ci
npm run setup
npm run dev
```

The first `npm run dev` downloads MongoDB (about 950 MB) and Redis, so its time depends on your connection. After that it takes seconds. Then open:

| Address                              | Shows                                                                        |
| ------------------------------------ | ---------------------------------------------------------------------------- |
| http://localhost:5173                | TARQ                                                                         |
| http://127.0.0.1:8025                | **Your local inbox.** Sign-up codes land here, no real email is sent         |
| http://localhost:5173/dev/components | Every component in every state                                               |
| http://localhost:5173/dev/skeleton   | Browser → api → queue → worker → ai and back, live. Try "Cut the connection" |

Accounts, debates and emails are gone when you stop `npm run dev`. The `/dev` pages are not part of a production build.

<details>
<summary><b>With Docker instead</b></summary>

`npm ci`, `npm run setup -- --env-only`, `npm run dev:docker`. The inbox is on http://localhost:8025. Recording does not work this way yet: the browser cannot reach the storage inside Docker. Use `npm run dev` for that.

</details>

<details>
<summary><b>When something is wrong</b></summary>

- **"Not set up yet"**: run `npm run setup`.
- **The sign-up code does not arrive**: look in the local inbox on http://127.0.0.1:8025, not in your real one.
- **A port is in use**: change `PORT` and `API_ORIGIN`, `AI_PORT` and `AI_SERVICE_URL`, or `WEB_ORIGIN` in `.env`. Change `VITE_API_BASE_URL` together with `PORT`.
- **"Configuration is not valid"**: the message names each variable. `.env.example` explains them.

</details>

<details>
<summary><b>Run every check</b></summary>

```bash
npx playwright install chromium webkit
npm run ci:local
```

</details>

## How it is built

```mermaid
flowchart TB
  web["Browser<br/>React"] <--> api["api<br/>Node, Express"]
  api <--> db[("MongoDB")]
  api --> queue[("Redis queue")]
  queue --> worker["worker<br/>Node"]
  worker <--> db
  worker <--> ai["ai service<br/>Python, FastAPI"]
  api <--> ai
```

The ai service has no public address. It never touches users, sessions or quotas.

| Folder               | Holds                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------ |
| `apps/web`           | React app                                                                                              |
| `services/api`       | Node api and worker                                                                                    |
| `services/ai`        | Python service, private                                                                                |
| `packages/contracts` | [Schemas both sides follow](packages/contracts/README.md)                                              |
| `config`             | Limits, quotas, rubrics, prices, voices                                                                |
| `e2e`, `infra`       | Browser tests, scripts, containers                                                                     |
| `docs`               | [PRD](docs/PRD.md), [decisions](docs/adr/), [runbooks](docs/runbooks/), [reports](docs/phase-reports/) |

Working on the code? Read [AGENTS.md](AGENTS.md).
