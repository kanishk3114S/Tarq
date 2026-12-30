# TARQ: guide for people and agents working on this code

TARQ is a voice-first place to practise arguing.
SOLO trains one complete argument, DUO a debate against an AI opponent, GROUP a discussion with two AI speakers.
Feedback quotes the person's own words. A model picks levels, code computes scores.
Debates run in English, Hinglish and Hindi. The interface is English.
Phases 0 to 10 are built, with stand-ins for every AI model: the foundation, the design system, the public pages, accounts, topics, setup, history, the SOLO, DUO and GROUP rooms with recording, reports and replay, progress, repair, daily challenge, streaks, messages, speech and the argument map, admin, data export, deletion, alerts and drills, staging blueprint, and Vercel readiness (`vercel.json`, `tts: "none"`, `env:new`, `check:env`, `check:services`, `EVALS-03`). What still blocks a launch is in [phase-10.md](docs/phase-reports/phase-10.md) and [phase-8.md](docs/phase-reports/phase-8.md). Every mode is still closed in `config/limits.json`; `OPEN_MODES=solo,duo,group` in `.env` opens them on one computer ([first-debate.md](docs/runbooks/first-debate.md)).

## Read first

| Working on                 | Read                                                                        |
| -------------------------- | --------------------------------------------------------------------------- |
| Anything                   | [docs/PRD.md](docs/PRD.md) sections 1 to 6, and the section of your feature |
| Architecture, queues, data | PRD 34 to 41, [docs/adr/](docs/adr/)                                        |
| AI, scoring, safety        | PRD 42 to 51, [ADR-0025](docs/adr/ADR-0025-phase-0b-sequencing.md)          |
| Screens                    | PRD 28 to 33, `/dev/components` while `npm run dev` runs                    |
| Security, privacy          | PRD 52 and 53                                                               |
| What is finished           | [docs/phase-reports/](docs/phase-reports/)                                  |

When sources disagree: PRD 46 and 51 to 53 (safety, security, privacy), then PRD section 6 (decisions), then the detailed section, then summaries. Code comments, skills and templates never override the PRD.

`docs/PRD.md` is the copy to edit. The one in the root must stay identical, and a check says so when it does not.

## Who owns what

| Concern                                | Owner                                      | Never done by   |
| -------------------------------------- | ------------------------------------------ | --------------- |
| Users, sessions, permissions, quotas   | Node api                                   | Python          |
| Debate and turn state, records, scores | Node                                       | Python          |
| Choosing the next speaker              | Python graph, pure functions               | LLM             |
| STT, LLM, TTS calls, prompts, judge    | Python                                     | Node, browser   |
| Score arithmetic                       | Python pure function, Node checks it again | LLM             |
| Storage credentials and signing        | Node                                       | Python, browser |
| Email                                  | Node worker                                | Python          |
| Live events to the browser             | Node api, SSE                              | Python          |

`api` and `worker` are one codebase with two entry points. Services share `packages/contracts` and nothing else. The ai service has no public address.

## Commands

| Command                   | Does                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------- |
| `npm run setup`           | `.env` with random local secrets, Python environment                                        |
| `npm run dev`             | Everything on this computer, without Docker or paid keys                                    |
| `npm run dev:docker`      | The same in containers                                                                      |
| `npm run lint`            | ESLint, Prettier, Ruff, mypy, contrast, class names, project rules                          |
| `npm test`                | Unit and integration tests of web, api and ai                                               |
| `npm run contracts`       | The same example payloads through both services                                             |
| `npm run evals:free`      | Scores the 14 examples on Groq's free plan. Needs a key ([how](docs/runbooks/groq-free.md)) |
| `npm run evals -- --help` | One debate in, a report out. Calibration, speech comparison, sheets for raters              |
| `npm run e2e`             | Real browsers against the whole stack                                                       |
| `npm run check:budgets`   | Production build and its size                                                               |
| `npm run check:speed`     | Lighthouse and interaction delay on a slowed phone. Run after `check:budgets`               |
| `npm run env:new`         | Create `.env.<env>.local` with fresh random secrets (`-- --for=staging`)                    |
| `npm run check:env`       | Validate a deployment env file without printing values (`-- --file=...`)                    |
| `npm run check:services`  | Test live MongoDB, Redis, SMTP, and S3 connectivity (`-- --file=...`)                       |
| `npm run check:staging`   | Check a running deployment externally (`-- --url=https://...`)                              |
| `npm run role`            | Give somebody a role: `npm run role -- person@example.com content_editor`                   |
| `npm run ci:local`        | All of it, as CI does                                                                       |

One test: `npm test -w @tarq/api -- test/skeleton.test.js`, `npm test -w @tarq/web -- <name>`, `node infra/scripts/py.mjs -m pytest tests/test_units.py`. `make` has the same names.

## Rules

- JavaScript only in web and api: ES modules, JSDoc on exports. No TypeScript, no Prisma, no ORM besides Mongoose. Python has type hints.
- A new dependency needs a line in [ADR-0024](docs/adr/ADR-0024-pinned-versions.md): why, licence, size. Versions are exact.
- Validate at every boundary against `packages/contracts/schemas`. Unknown fields are refused. Change the schema, a fixture and both sides together.
- Model output is untrusted: checked against a schema, shown as text, never as HTML.
- No secret in code, images, logs or `VITE_` variables. No transcript, email or token in logs or jobs.
- Every loop, retry, queue and model call has a limit. Limits live in `config/`.
- Errors are never swallowed: handle them, or log them with an event name and pass them on.
- State change and enqueue go through the outbox, in one transaction. Repeating a job must be harmless.
- Providers default to fakes, named as such. Fakes refuse to start in production.
- Tests are never weakened, skipped or given longer limits to make them pass.

## Interface rules

- Tokens only, no raw colours or sizes in components. Blue means For, violet means Against, and shape and words say it too.
- Copy lives in `apps/web/src/messages/`: `en.json` for public pages, `app.en.json` behind the sign-in. Plain words, no claims we cannot prove, never "AI-powered".
- Anything invented carries the label "Example". No button without a function.
- Each screen has all its states: loading, empty, partial, error, offline, ready.
- Keyboard, 200% zoom, 360 px width, reduced motion and both scripts work.
- Gradients and blur only through the materials in `src/styles/glass.css` (ADR-0026). Blue and violet never mix. 3D stays on the landing page.

## Names

`snake_case` in MongoDB, APIs, events and Python. `camelCase` for local JavaScript variables, `PascalCase` for components, `kebab-case` for other files. Ids carry a prefix. Job ids use dots: `eval.{debate_id}.{attempt}.{evaluator_version}`.

Modules in `services/api/src/modules/<name>`: routes parse and authorise, services hold rules, repositories touch the database. Files stay under about 300 lines.

## Errors

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Check the highlighted fields.",
    "details": [],
    "retryable": false
  },
  "meta": { "request_id": "req_..." }
}
```

Codes and their HTTP status: `packages/contracts/schemas/error-codes.json`. A message says what happened and what to do next. Someone else's record answers 404.

## Done means

1. The behaviour works, including its failure cases, and a test proves it.
2. `npm run ci:local` passes.
3. New screens were looked at in a browser at 360 px and on a desktop.
4. Requirement ids, decisions and what was not checked are in the phase report.

## Waiting for the owner

- **DUO is decided** (owner, 2026-12-29): one person against one AI, as the PRD says. This settles the "two-participant debate" line in `CLAUDE.md`.
- **GROUP is decided** (owner, 2026-12-29): PRD 16, strictly. One person, Agent A who always argues For, Agent B who always argues Against, and a moderator that is code and never a model. This replaces the "AI voice assistant as a facilitator" line in `CLAUDE.md`.
- Hosting ([ADR-0023](docs/adr/ADR-0023-hosting.md)), the name and domain (Q-06), legal review (Q-01, Q-02), Hindi in the first release and raters (Q-04, Q-05). Money (Q-03) is answered: free plans only ([ADR-0030](docs/adr/ADR-0030-free-models.md)).
