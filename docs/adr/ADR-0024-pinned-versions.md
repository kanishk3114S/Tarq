# ADR-0024: Pinned versions and packages

Status: accepted. Versions checked against the registries in December 2026.

Every version is exact. `package-lock.json` and `services/ai/requirements.lock` (with hashes) pin the rest. Install scripts are off (`.npmrc`). MIT unless noted.

## web, sent to the browser

Compressed sizes come from the production build. Before 3D the landing page loads **98.3 KB gzip (91.9 KB brotli)** of the 150 KB allowed, and the shell of the app 90.3 KB of 220 KB.

| Package               | Version | Why                                                                                                          |
| --------------------- | ------- | ------------------------------------------------------------------------------------------------------------ |
| react, react-dom      | 19.3.1  | Owner's stack. Almost all of the shell                                                                       |
| react-router          | 7.18.8  | Routes. Version 8 needs Node 22.22 or newer                                                                  |
| @tanstack/react-query | 5.109.0 | Data of the signed-in screens: one request per question, refresh, undo. MIT, 13 KB, never on public pages    |
| radix-ui              | 1.10.1  | Focus, keyboard and screen reader behaviour of dialogs, menus and tabs (DS-03). Loaded with the first dialog |
| three                 | 0.188.0 | 3D hero. With fiber 235.7 KB gzip of 900 KB, only on wide screens with a mouse, after the page has painted   |
| @react-three/fiber    | 9.8.2   | Named by 3D-01                                                                                               |

Fonts (OFL-1.1) are cut to the letters we use and served by us: Anek Latin and Anek Devanagari for headings, IBM Plex Sans in both scripts for text, IBM Plex Mono for times. Licences are in `apps/web/public/fonts`.

## web, only while building

vite 8.4.6, @vitejs/plugin-react 6.4.0, tailwindcss and @tailwindcss/vite 4.3.5, subset-font 2.10.0 (BSD-3-Clause), five `@fontsource` packages (OFL-1.1), vitest 5.1.2, jsdom 29.1.1, @testing-library react 16.3.3, jest-dom 8.0.0 and user-event 14.6.15.

## api and worker

| Package                                  | Version                               | Why                                                                                             |
| ---------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------- |
| express                                  | 5.3.0                                 | Owner's stack                                                                                   |
| mongoose                                 | 9.13.6                                | The one database library allowed                                                                |
| bullmq                                   | 6.9.3                                 | Queues (D-03)                                                                                   |
| ioredis                                  | 6.2.0                                 | Needed by BullMQ, also used for streams                                                         |
| ajv, ajv-formats                         | 8.21.0, 3.0.1                         | Contracts at runtime (D-21)                                                                     |
| helmet                                   | 9.0.0                                 | Security headers                                                                                |
| express-rate-limit, rate-limit-redis     | 8.7.6, 6.0.2                          | Limits shared by every api process                                                              |
| pino                                     | 10.4.0                                | JSON logs with redaction                                                                        |
| nodemailer                               | 11.4.1 (MIT-0)                        | Email through SMTP. Used from Phase 2, connected and tested now                                 |
| argon2                                   | 0.45.3                                | Argon2id for passwords (AUTH-07). Node has no stable one. 1 MB                                  |
| jose                                     | 6.3.1                                 | Signs and checks access tokens, no dependencies of its own. 0.4 MB                              |
| sharp                                    | 0.35.6 (Apache-2.0, libvips LGPL-3.0) | Draws avatars again, which drops hidden data (PROF-02). About 28 MB for one system, server only |
| @aws-sdk/client-s3, s3-request-presigner | 3.1197.0 (Apache-2.0)                 | Signed storage addresses. Used from Phase 3, connected and tested now                           |
| supertest                                | 7.3.2                                 | Tests                                                                                           |

## ai

fastapi 0.169.0, pydantic 2.14.4, pydantic-settings 2.16.4, uvicorn 0.58.0 (BSD-3-Clause), jsonschema 4.26.0, referencing 0.37.0, httpx 0.29.0 (BSD-3-Clause, calls the speech and model providers), langgraph 1.3.6 (MIT, runs the evaluation graph). For development: pytest 9.2.0, pytest-asyncio 1.5.0 (Apache-2.0), pytest-cov 7.1.0, hypothesis 6.179.0 (MPL-2.0), ruff 0.17.8, mypy 2.5.0, pip-audit 2.10.1 (Apache-2.0), types-jsonschema (Apache-2.0).

langgraph brings about 27 packages, among them langsmith. It sends traces only when `LANGSMITH_TRACING` is set. We never set it with real speech, because a trace holds what the person said.

The providers have no SDK here: four small HTTP adapters share one timeout, retry and circuit breaker. langgraph-checkpoint-mongodb 0.5.1 (MIT) keeps the state of a live debate in its own MongoDB database for seven days (PRD 43.4). It brings pymongo (Apache-2.0).

## Tools for the whole repository

eslint and @eslint/js 9.39.5 (the React plugins do not support version 10 yet), eslint-plugin-react 7.37.5, react-hooks 7.1.1, jsx-a11y 6.10.2, globals 17.15.1, prettier 3.10.3, concurrently 10.1.0, lighthouse 13.9.1 (Apache-2.0), @playwright/test 1.66.1 (Apache-2.0), @axe-core/playwright 4.14.1 (MPL-2.0), mongodb-memory-server 12.1.0 and redis-memory-server 0.18.2. The last two start real servers where Docker is missing.

## Servers

MongoDB 9.0.9, Redis 8.12.2, Mailpit 1.35.1, nginx 1.31.7. For storage SeaweedFS 4.59: MinIO no longer publishes the community image the PRD had in mind, and any S3 server will do.

## Deliberately not installed

- **Motion.** CSS does everything Phase 1 needs.
- **TanStack Query.** No page reads server data yet. Phase 2 needs it.
- **Drei.** The scene uses nothing from it.

## Two exceptions

- `style-src` allows inline styles. React writes `style` attributes and Radix adds a style element while a dialog locks scrolling. Scripts have no such exception.
- Job ids use dots: `eval.{debate_id}.{attempt}.{evaluator_version}`. JOB-01 shows colons, and BullMQ refuses them. The meaning is the same.
