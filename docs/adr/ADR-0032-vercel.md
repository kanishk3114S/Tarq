# ADR-0032: Hosting TARQ on Vercel (Services + Container Runtime + Daemons)

Status: **Vercel chosen by the owner on 30 December 2026, for a free demo without a payment card.** Nothing has been created, deployed or paid for.

Last checked against official documentation: **30 December 2026**.

## The owner's choice: free, without a card

TARQ is a student project, so the demo uses Vercel Hobby, Atlas Free, **Aiven for Valkey** instead of Redis Cloud, **Neon Object Storage** instead of AWS S3, and **Gmail** instead of Resend. Steps: [vercel-launch.md](../runbooks/vercel-launch.md). Where the rest of this document names the paid services, it describes the later, paid setup.

- **Why these:** the free Redis Cloud plan has no TLS. Aiven has TLS and `noeviction` by default. Resend without a domain reaches only its owner.
- **Neon for recordings:** the owner has no free Supabase project left. Neon gives 5 GB in each of 100 free projects, documents everything the app uses (signed uploads and downloads, batch delete, CORS), and its nearest region is Singapore. It does not run lifecycle rules, and it calls its delete a soft delete without saying when the data is gone. That is acceptable for a demo, not for strangers' voices.
- **The worker does not run all month.** Idle, it used 1.74% of a processor on a laptop over 35 seconds. Hobby's 5 CPU hours would then last about 12 days, less than the 17.5 days its memory allows. The owner switches it off between demos.
- **Queue and cache share one Valkey server.** It never evicts, which the queue needs (JOB-07). The cache only holds short-lived counters.
- **Merges into `main` deploy.** Other branches do not, and there are no previews.
- **Corrected after the first version:** Vercel's schema refuses `memory` on a daemon, so it is now `resources.requests.memory`. `migrate` and `role` take `--file=`, because they read only the local `.env` before.

## Context

[ADR-0023](ADR-0023-hosting.md) proposed Render in Singapore (`singapore`) because Render has no region in India. Vercel now offers Mumbai (`bom1`), Services (multi-service routing + private bindings), Container Runtime (Dockerfiles), and Daemons (always-on background workers).

## Options compared

| Factor                       | All on Vercel (`vercel.json`)                                              | Web on Vercel, rest on Render                                | All on Render (`infra/render/staging.yaml`)                  |
| ---------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------ |
| Same-origin cookies          | **Yes** (`/api/v1/*` and `/` share one host; `SameSite=Strict` stays)      | Needs custom `app.` + `api.` subdomains on one parent domain | Needs custom `app.` + `api.` subdomains on one parent domain |
| Region                       | **Mumbai (`bom1`)** (closest to India)                                     | Web global, backend Singapore                                | Singapore (`singapore`)                                      |
| Maturity                     | **3 parts in Beta** (Services, Container Runtime, Daemons)                 | Web GA, Render GA                                            | **All GA**                                                   |
| Per-service secret isolation | **No** (all project env vars shared; mitigated in-process by `filter-env`) | Yes (isolated per service)                                   | Yes (isolated per service)                                   |
| Pre-deploy migrations        | **No** (owner runs `npm run migrate` from local computer)                  | Yes (`preDeployCommand`)                                     | Yes (`preDeployCommand`)                                     |
| Cold starts                  | Containers stop after 5 min idle (30 s SIGTERM)                            | Paid tiers stay always-on                                    | Paid tiers stay always-on                                    |
| Request body limit           | **4.5 MB** (`avatar_mb` lowered to `4` MB; audio bypasses API)             | Higher                                                       | Higher                                                       |
| Stream lifetime              | **300 s Hobby / 800 s Pro** (capped cleanly at `240 s` via config)         | Up to 100 min                                                | Up to 100 min                                                |
| Cost (small friends test)    | Hobby \$0 (non-commercial, ~17 days daemon!) + DB/Redis/email              | Web \$0 + Render ~\$38–\$69                                  | ~\$38–\$69/mo                                                |
| Cost (50 beta users)         | **Pro \$20/mo + compute** (see calculation below)                          | Pro \$20 + Render ~\$160                                     | ~\$160–\$190/mo                                              |

## What three Beta features mean

Vercel **Services** (beta), **Container Runtime** (beta), and **Daemons** (public beta) can change configuration syntax or have platform hiccups. Keep `infra/render/staging.yaml` in the repository as the GA fallback. Because TARQ depends only on Docker images, environment variables, and S3, moving back to Render requires no app rewrite.

## Shared environment variables (`SEC-06`) — owner decision

Vercel shares project environment variables across all services in a project. Both Node (`services/api/src/platform/filter-env.js`) and Python (`services/ai/app/core/filter_env.py`) delete other services' secrets from `process.env` / `os.environ` at startup before loading config.

- **What this protects from:** accidental reads, dependency bugs, or logging dumps inside the wrong runtime after startup.
- **What this does NOT protect from:** Vercel still injects every variable into every container at start (and build args during Docker builds). A compromised container entrypoint or malicious build step could still read them. Only separate projects or Render provide hard platform isolation.

## Running `web` from `infra/docker/Dockerfile.web`

Static hosting alone cannot read the owner's runtime `STORAGE_ORIGIN` into the `Content-Security-Policy` header without drift or rebuilding on every bucket change. Running `web` as a container from `infra/docker/Dockerfile.web` reuses `infra/web-server/server.mjs` identically (CSP, HSTS, COOP, CORP, cache rules, `/404.html`, `/app/*`, `/admin/*`, and `/dev` removal).

## Timers, caches, and frozen containers in `api`

| File                                           | Timer / cache                    | What happens when container freezes/stops                                                     |
| ---------------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------- |
| `services/api/src/modules/alerts/signals.js`   | 5 s `setInterval` flush to Redis | Flushes explicitly inside `stop()` on `SIGTERM`; up to 5 s of counters lost only on `SIGKILL` |
| `services/api/src/modules/spend/service.js`    | 15 s in-memory spend cache       | Safe: cold start reads fresh sum from MongoDB                                                 |
| `services/api/src/modules/health/routes.js`    | 1 s readiness check cache        | Safe: cold start re-pings MongoDB and Redis                                                   |
| `services/api/src/modules/switches/service.js` | Short in-memory switch cache     | Safe: cold start reads fresh switches from MongoDB                                            |
| `services/api/src/platform/sse.js`             | 15 s heartbeat + 240 s `maxAge`  | Clean `res.end()` at 240 s; browser reconnects seamlessly via `Last-Event-ID`                 |

## Connection counts (MongoDB pool `maxPoolSize: 10`)

| API containers | MongoDB (`api` + `worker` + `ai`)      | Redis connections (approx: 3/api + 10/worker) |
| -------------- | -------------------------------------- | --------------------------------------------- |
| 1              | 10 + 10 + 5 = **25** (Atlas M0: 500)   | ~13 (Redis Cloud 250 MB: 256)                 |
| 5              | 50 + 10 + 5 = **65** (Atlas M0: 500)   | ~25 (Redis Cloud 250 MB: 256)                 |
| 10             | 100 + 10 + 5 = **115** (Atlas M0: 500) | ~40 (Redis Cloud 250 MB: 256)                 |

## Monthly cost estimates (official prices checked 30 December 2026)

Vercel Mumbai (`bom1`) Fluid Compute rates ([pricing](https://vercel.com/pricing), [limits](https://vercel.com/docs/daemons/limits)):

- Active CPU: **\$0.14 / hour**
- Provisioned Memory: **\$0.0116 / GB-hour**
- Hobby Daemon quota: **420 GB-hours/month** and **5 CPU-hours/month** (1 GB worker runs `420 / 24 = 17.5 days`, then stops until next month!).
- **Hobby commercial rule:** Hobby is strictly for personal, non-commercial use ([Vercel Fair Use](https://vercel.com/docs/limits/fair-use-guidelines)). Any real product / paid users require **Pro (\$20/mo seat)**.

| Item (USD/mo, excl. AI & tax)         | Friends test (Hobby, non-commercial, <=17 days/mo)                                                 | 50 beta users (Pro, always-on, Mumbai)                          |
| ------------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Vercel plan                           | \$0 (Hobby)                                                                                        | \$20 (Pro; includes \$20 usage credit)                          |
| Worker daemon (1 GB × 730 h)          | \$0 until 420 GB-h (~17.5 days), then stopped                                                      | `730 × 0.0116` = **\$8.47** memory + ~\$0.70 CPU (est. 5 CPU-h) |
| `api` + `web` + `ai` containers       | \$0 within Hobby limits                                                                            | est. **\$4–\$12** (est. 100–300 GB-h active + 5 min idle tail)  |
| MongoDB Atlas (`ap-south-1`)          | \$0 (`M0`, no backups)                                                                             | ~\$57 (`M10`, 2 GB, backups)                                    |
| Redis Cloud Essentials (`ap-south-1`) | **\$0** (30 MB free? No — 30 conn limit too tight) / **\$5** (250 MB, 256 conn, TLS, `noeviction`) | **\$5–\$10** (250 MB × 2 DBs: queue + cache)                    |
| Object storage (AWS S3 `ap-south-1`)  | ~\$0–\$1 (`\$0.025/GB-mo`, first 100 GB egress free)                                               | ~\$1–\$3 (est. 20–50 GB audio, \$0.09–\$0.109/GB over free)     |
| Email (Resend)                        | \$0 (free: 3,000/mo, 100/day)                                                                      | \$0 (free: 3,000/mo, 100/day)                                   |
| **Total (estimate)**                  | **~\$5–\$6/mo** (stops daemon at day 17.5)                                                         | **~\$83–\$95/mo** (Pro credit covers most compute)              |

## Region: Mumbai (`bom1` / `ap-south-1`)

All four providers exist in Mumbai (`bom1` on Vercel; `ap-south-1` on MongoDB Atlas, Redis Cloud Essentials, and AWS S3). Putting all data in one region avoids cross-region latency. **Whether this satisfies Indian law is question Q-02 for a lawyer — not claimed here.**

## Recommendation

For a **first non-commercial friends test** with low cost, Vercel (`vercel.json`) in `bom1` + Atlas `M0` + Redis Cloud 250 MB + AWS S3 `ap-south-1` + Resend is the simplest single-URL setup (`~USD 5/mo`), accepting the 17.5-day Hobby daemon cap and Beta status. Before **strangers or commercial use**, upgrade to **Vercel Pro** + **Atlas `M10`** (backups) — or switch to **`infra/render/staging.yaml`** if any Vercel Beta issue, cold-start delay, or shared-env-var risk becomes unacceptable.

## What still must be verified on real Vercel

1. Exact `X-Forwarded-For` hops inside a Vercel container (`TRUST_PROXY_HOPS`).
2. Whether Vercel's `AI_SERVICE_URL` binding includes a path prefix (tested in `ai-client.js` either way).
3. Whether `bom1` cold start of `ai` fits inside `ai-client.js`'s 8 s first-byte timeout + retries (measured Python cold import on this laptop: **3.55 s**).
4. That `web` container headers and SSE streaming pass `npm run check:staging` on the real `*.vercel.app` URL.
