# ADR-0023: Hosting

Status: **proposed, waiting for the owner.** Nothing has been created, deployed or paid for.

Last checked against official documentation: **30 December 2026**.

## What the host must do (PRD 57)

Live connections that stay open, private networking between Node and Python, workers that never sleep, a region near India, and app and API under one parent domain.

## Proposal

| Part                         | Where                                                                                                                                                                                                                                                                                         |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| web, api, ai, worker         | [Render](https://render.com/docs/regions), **Singapore** (`singapore`). `web` and `api` are web services; [`ai` is a private service (`pserv`)](https://render.com/docs/private-services); [`worker` is a background worker](https://render.com/docs/background-workers)                      |
| Redis for queues and streams | [Render Key Value](https://render.com/docs/key-value) (new instances run **Valkey 8**, Redis-compatible), paid `256mb` plan, `maxmemoryPolicy: noeviction`, `persistenceMode: journal-snapshot`, `ipAllowList: []` (internal only). A second paid instance for caches (`allkeys-lru`, JOB-07) |
| MongoDB                      | [MongoDB Atlas](https://www.mongodb.com/pricing), Singapore (`ap-southeast-1`), replica set (`M0` free only for early smoke tests with no backups; `M10` dedicated for real users/backups)                                                                                                    |
| Audio                        | [Cloudflare R2](https://developers.cloudflare.com/r2/pricing/) (zero egress, S3-compatible) or [AWS S3 Singapore](https://aws.amazon.com/s3/pricing/), private bucket, versioning **off**, CORS limited to `app.` origin                                                                      |
| Email                        | [Resend](https://resend.com/pricing) SMTP (free up to 3,000 emails/month, 100/day) or equivalent with SPF, DKIM and DMARC                                                                                                                                                                     |
| Domains                      | `app.` and `api.` of one parent domain, so strict cookies work (`SameSite=Lax`/`Strict` over HTTPS)                                                                                                                                                                                           |

Render has no region in India. Singapore is the nearest it lists.

## Facts confirmed from official docs (30 December 2026)

1. **Regions & private network:** Render supports Singapore (`singapore`). Each region has an isolated private network; services in different regions cannot talk privately ([regions](https://render.com/docs/regions)). Keep `web`, `api`, `worker`, `ai`, and both Key Value instances in `singapore`.
2. **Private services & workers:** `type: pserv` (`ai`) gets no public `onrender.com` URL and only accepts internal network traffic ([private services](https://render.com/docs/private-services)). `type: worker` accepts no inbound traffic ([background workers](https://render.com/docs/background-workers)).
3. **Graceful shutdown:** Render's **default** wait after `SIGTERM` is **30 seconds**, not 65 ([deploys / shutdown](https://render.com/docs/deploys)). Set `maxShutdownDelaySeconds: 70` (allowed up to 300 s) on `api`, `worker`, and `ai` in [staging.yaml](../../infra/render/staging.yaml).
4. **Live connections (SSE) & timeouts:** Render supports SSE and allows HTTP responses up to **100 minutes** ([SSE/streaming docs](https://render.com/docs/web-services)). Free web services sleep after **15 minutes** idle; paid tiers stay always-on. Response buffering must still be verified with `X-Accel-Buffering: no` on the real domain ([runbook](../runbooks/sse-unbuffered-check.md)).
5. **Key Value (Redis):** New Render Key Value instances run **Valkey 8** (not Redis 6) ([Key Value](https://render.com/docs/key-value)). Default eviction is `allkeys-lru`, which can drop queued jobs. Both `maxmemoryPolicy` and `persistenceMode` can now be set directly in Blueprint YAML (`databases:` block, `type: keyvalue`) ([Blueprint spec](https://render.com/docs/blueprint-spec)). Free Key Value has 25 MB RAM, 50 connections, **no persistence**, and clears on restart — unsuitable for queues.
6. **Traffic splitting / canary:** Render does **not** natively split percentages of traffic (5% / 25%) on a single service. It does zero-downtime replacement (old + new overlap until health check passes). For staged rollouts (PRD 59), either gate by registration/mode switches (`registrations`, `available_modes`, as noted in [staged-release.md](../runbooks/staged-release.md)) or add a routing layer such as Cloudflare Workers in front of two services.
7. **Plan IDs:** Render is introducing spec-based plan names (`0.5c-512mb`, `1c-2g`) alongside legacy names (`starter`, `standard`, `pro`). Verify the accepted value when creating the Blueprint ([pricing](https://render.com/pricing)).

## Estimated monthly cost (official list prices, 30 December 2026)

All prices are USD/month, before taxes. **Items marked "(estimate)" depend on usage.** Free AI (`config/providers.groq.json`) is \$0 while within Groq's free limits; paid AI, domain, and legal review are not included.

| Part                        | Small staging (always-on, low traffic)      | 50 beta users (SOLO first, paid backups)      | Source                                                             |
| --------------------------- | ------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------ |
| Render workspace            | \$0 (Hobby)                                 | \$0 (Hobby) or \$25 (Pro, team/extra BW)      | [render.com/pricing](https://render.com/pricing)                   |
| `web` (static server)       | \$7 (`starter` / `0.5c-512mb`)              | \$7 (`starter` / `0.5c-512mb`)                | [render.com/pricing](https://render.com/pricing)                   |
| `api`                       | \$7 (`starter` / `0.5c-512mb`)              | \$25 (`standard` / `1c-2g`)                   | [render.com/pricing](https://render.com/pricing)                   |
| `worker`                    | \$7 (`starter` / `0.5c-512mb`)              | \$25 (`standard` / `1c-2g`)                   | [render.com/pricing](https://render.com/pricing)                   |
| `ai` (private, runs ffmpeg) | \$7 (`starter`) — may need 2 GB for ffmpeg  | \$25 (`standard` / `1c-2g`)                   | [render.com/pricing](https://render.com/pricing)                   |
| Key Value — queues          | \$10 (`256mb`, `noeviction`, persisted)     | \$10 (`256mb`, `noeviction`, persisted)       | [render.com/pricing](https://render.com/pricing)                   |
| Key Value — cache           | \$0 (`free`, 25 MB, ephemeral)              | \$10 (`256mb`, 200 conn, persisted)           | [render.com/pricing](https://render.com/pricing)                   |
| MongoDB Atlas (Singapore)   | \$0 (`M0`, no backups) or \$8–\$30 (`Flex`) | ~\$57–\$58 (`M10`, 2 GB, 10 GB SSD) + backup  | [mongodb.com/pricing](https://www.mongodb.com/pricing)             |
| Object storage (audio)      | ~\$0–\$1 (R2, estimate: <10 GB)             | ~\$1–\$5 (R2, estimate: ~50 GB, \$0 egress)   | [cloudflare.com R2](https://developers.cloudflare.com/r2/pricing/) |
| Email (Resend SMTP)         | \$0 (free: 3,000/mo, 100/day)               | \$0 (free: 3,000/mo, 100/day)                 | [resend.com/pricing](https://resend.com/pricing)                   |
| **Subtotal (excl. AI/tax)** | **~\$38–\$39/mo** (`M0`) or **~\$46–\$69**  | **~\$160–\$190/mo** (Hobby \$160 / Pro \$185) | estimate; excludes domain, paid AI, extra Atlas backup GB          |

Notes on estimates:

- AWS S3 Singapore (`ap-southeast-1`) is **\$0.025/GB-month** plus **~\$0.12/GB** egress, so R2 (\$0.0185/GB-month standard, \$0 egress) is much cheaper for audio replay.
- MongoDB Atlas `M10` extra storage is ~\$0.10/GB-month and backup storage ~\$0.20/GB-month. Atlas `M0` has no automated backups and pauses after 30 days idle — acceptable only for smoke-testing staging, not for real users.
- Outbound bandwidth on Render over plan allowances is ~\$0.15/GB (estimate if audio accidentally routed through API; recordings bypass the API).
- Note on `ai` RAM: `ffmpeg` transcoding concurrent uploads may exceed 512 MB on `starter`; test with real recordings on staging before finalizing the tier.

## What else was looked at (28 December 2026)

- **Fly.io.** On 10 December 2026 it [announced](https://fly.io/changelog/2027-region-consolidation/) that it is going from 17 regions to 6. Singapore stays, Mumbai is not among them, and machines move until the end of March 2027. Not a good moment to start there.
- **AWS (ECS Fargate).** The choice if data has to stay in India. More parts to run and secure for one person. The containers need no change to move there.
- **Railway.** Singapore too, no region in India. No advantage found over the proposal.

## Still to verify on staging before paying for beta

1. Events arrive one by one through the real domain and any CDN in front: [runbook](../runbooks/sse-unbuffered-check.md).
2. Exact idle disconnect time for a 5-minute SSE stream with 15 s heartbeats.
3. A real deploy/stop while a job runs confirms `maxShutdownDelaySeconds: 70` lets the worker finish cleanly.
4. `ai` memory usage with real `ffmpeg` audio conversion on `starter` (512 MB) vs `standard` (2 GB).
5. Whether keeping data in Singapore is acceptable under Indian privacy law (Q-02).

## Consequences

The project depends on Docker images, environment variables and the S3 protocol, not on a host. Changing the choice costs configuration, not code.
