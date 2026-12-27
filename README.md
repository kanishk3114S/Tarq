# TARQ

A voice-first place to practise arguing: argue a topic out loud, face an AI opponent, get feedback that quotes your own words.

**State:** foundation and public pages. Accounts and debates are not built yet. See [phase reports](docs/phase-reports/).

## Start

You need [Node 22.19](https://nodejs.org/) and [Python 3.12](https://www.python.org/downloads/). No paid key, no account, no Docker.

```bash
npm ci
npm run setup
npm run dev
```

The first `npm run dev` downloads MongoDB (about 950 MB) and Redis, so its time depends on your connection. After that it takes seconds. Then open:

| Address                              | Shows                                                                        |
| ------------------------------------ | ---------------------------------------------------------------------------- |
| http://localhost:5173                | Landing page                                                                 |
| http://localhost:5173/dev/skeleton   | Browser → api → queue → worker → ai and back, live. Try "Cut the connection" |
| http://localhost:5173/dev/components | Every component in every state                                               |

The `/dev` pages are not part of a production build. Data is gone when you stop `npm run dev`.

With Docker instead: `npm ci`, `npm run setup -- --env-only`, `npm run dev:docker`. This also starts a mail catcher on http://localhost:8025 and object storage.

## Check

```bash
npx playwright install chromium webkit
npm run ci:local
```

## Find your way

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

## When something is wrong

- **"Not set up yet"**: run `npm run setup`.
- **A port is in use**: change `PORT` and `API_ORIGIN`, `AI_PORT` and `AI_SERVICE_URL`, or `WEB_ORIGIN` in `.env`. Change `VITE_API_BASE_URL` together with `PORT`.
- **"Configuration is not valid"**: the message names each variable. `.env.example` explains them.
