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
  <a href="#run-it"><b>Run it</b></a> &nbsp;&nbsp;
  <a href="#three-ways-to-practise">Modes</a> &nbsp;&nbsp;
  <a href="#after-the-debate">Reports</a> &nbsp;&nbsp;
  <a href="#where-it-stands">Status</a> &nbsp;&nbsp;
  <a href="#how-it-is-built">Architecture</a> &nbsp;&nbsp;
  <a href="docs/PRD.md">Full plan</a>
</p>

<p align="center">
  <img src="docs/readme/lead.webp" width="880" alt="The home screen on a computer, with a finished report waiting. In front of it a phone, where an opponent is speaking in a DUO debate.">
</p>

## Three ways to practise

By voice or in writing, in English, Hinglish or Hindi.

<table>
  <tr>
    <td width="62%"><img src="docs/readme/solo.webp" alt="A SOLO recording: time spoken, time left, private notes and the skills that count"></td>
    <td>
      <h3>SOLO</h3>
      <p>One topic, one side, one whole argument.</p>
      <p><b>Trains</b> structure, evidence and a clear ending.</p>
    </td>
  </tr>
  <tr>
    <td width="62%"><img src="docs/readme/duo.webp" alt="A DUO debate: the opponent speaks, and one button stops it so that you can answer"></td>
    <td>
      <h3>DUO</h3>
      <p>You against one AI opponent, round by round. Cut in when you have heard enough.</p>
      <p><b>Trains</b> rebuttal, consistency and quick thinking.</p>
    </td>
  </tr>
  <tr>
    <td width="62%"><img src="docs/readme/group.webp" alt="A GROUP discussion: Axiom argues for, Basalt argues against, and you are writing an answer to Basalt"></td>
    <td>
      <h3>GROUP</h3>
      <p>You, two AI speakers and a moderator who keeps the turns fair.</p>
      <p><b>Trains</b> listening, timing and adding a new angle.</p>
    </td>
  </tr>
</table>

## From your voice to a number you can check

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/score-still.svg">
    <img src="docs/readme/score.svg" width="880" alt="Six steps. Voice: press to talk, press to stop. Transcript: you can correct it. Levels: a model picks 0 to 5. Quotes: code checks they are real. Score: code does the arithmetic. Report: built on your own words.">
  </picture>
</p>

The model never invents the final number. It picks a level for each skill and has to quote you to justify it. Code checks the quote and computes the score.

## After the debate

![A sample report: the transcript on the left with underlined sentences, a score of 43 out of 96 and the three weakest arguments on the right](docs/phase-reports/screenshots/after-v2/report-english.png)

<p align="center"><sub>A sample report. We wrote this example by hand to show the format.</sub></p>

<table>
  <tr>
    <td width="50%"><img src="docs/readme/repair.webp" alt="One weak argument before and after it was made again, from Weak to Adequate"><br><b>Repair.</b> Make one weak argument again and see what changed.</td>
    <td width="50%"><img src="docs/readme/map.webp" alt="A map: the position, and the claims and counterarguments connected to it"><br><b>Argument map.</b> What supports your position, and what speaks against it.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/readme/replay.webp" alt="A replay in Hinglish: the player, the marked moments and the transcript"><br><b>Replay.</b> Listen again and jump to the moments that counted.</td>
    <td width="50%"><img src="docs/readme/progress.webp" alt="A line of scores over nine debates, with a band that shows what is only chance"><br><b>Progress.</b> Your scores over time, with chance marked as chance.</td>
  </tr>
</table>

There is also a daily challenge with streaks, facts about how you speak, and a copy of everything TARQ knows about you, or its deletion, whenever you ask.

<sub>The app pictures come from our browser tests, where stand-ins play the AI. That is why some of them say so.</sub>

## Where it stands

**All three modes run on your own computer. They stay closed to the public until the scores are proven with real models and real people.** [Try your first debate](docs/runbooks/first-debate.md).

| Built and tested here                           | Still missing before a launch                      |
| ----------------------------------------------- | -------------------------------------------------- |
| SOLO, DUO and GROUP, with reports and replay    | Scores proven with the real model and human raters |
| Repair, progress, daily challenge, argument map | Topics checked by native readers                   |
| Accounts, recordings, data export and deletion  | Real phones, speaking in Safari, screen readers    |
| Admin console, alerts, backup and restore drill | Hosting, a load test there, a lawyer's review      |

Every number, every known gap and the launch checklist: [Phase 8 report](docs/phase-reports/phase-8.md).

<details>
<summary><b>All phases</b></summary>

| Phase | What                                                             |
| ----- | ---------------------------------------------------------------- |
| 0, 1  | Foundation, design system, public pages                          |
| 0B    | The evaluator that scores an argument, not yet proven            |
| 2, 3  | Accounts, topics, setup, history, home                           |
| 4, 5  | SOLO and DUO                                                     |
| 6     | GROUP                                                            |
| 7     | Progress, repair, daily challenge, streaks, speech, argument map |
| 8     | Admin, data export, deletion, alerts, drills, security review    |

Each has a [report](docs/phase-reports/) with its test results.

</details>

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
