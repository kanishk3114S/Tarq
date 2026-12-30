# Setting up your first staging copy of TARQ

This page takes you from zero accounts to a running test copy of TARQ (staging). Nothing deploys until you open the accounts and click deploy yourself.

**State: ready to follow. Nothing has been created, deployed or paid for yet.**

Cost for a small always-on staging copy (prices checked 30 December 2026; see [ADR-0023](../adr/ADR-0023-hosting.md)): about **\$38–\$39/month** with MongoDB Atlas free tier `M0` (no backups), or **\$46–\$69/month** with `Flex` (with daily snapshots), plus optional domain cost.

## 1. Before you start

1. Make sure Phase 8.1 and Phase 9 are merged into `main` and GitHub CI is green.
   - You should see green checkmarks on all 5 CI jobs (`lint`, `test`, `audit`, `images`, `browser`).
2. Have a domain you own (for example `tarq.example`) so you can create `app.staging.<domain>` and `api.staging.<domain>`.
   - You should be able to edit DNS records (`CNAME` / `TXT`) for that domain.
3. Have a free Groq account with **no payment card** and **Zero Data Retention** switched on if you want live AI on staging (see [groq-free.md](groq-free.md)).
   - You should have one Groq API key ready in your password manager (never paste it into git or chat).

## 2. Open the accounts, in this order

1. **MongoDB Atlas** (`mongodb.com`) — create a cluster in **AWS Singapore (`ap-southeast-1`)**.
   - Choose `M0` (\$0, no automated backups, staging smoke tests only) or `Flex` (\$8–\$30/month, daily snapshots).
   - Create two databases inside it: `tarq` and `tarq_checkpoints`.
   - Create a database user with a strong random password, and allow network access from Render.
   - You should see a connection string starting with `mongodb+srv://`. Save it as `MONGODB_URI` (ending in `/tarq`) and `CHECKPOINT_MONGODB_URI` (ending in `/tarq_checkpoints`).
2. **Cloudflare R2** (`dash.cloudflare.com`) — create one **private** bucket named `tarq-staging-audio` (~\$0–\$1/month estimate, \$0 egress).
   - Follow [object-storage.md](object-storage.md): turn encryption on, keep versioning **off**, set CORS to `https://app.staging.<domain>` only, and create a bucket-scoped API token.
   - You should have: endpoint (`https://...r2.cloudflarestorage.com`), region (`auto`), bucket name, access key, and secret key.
3. **Resend** (`resend.com`) — free plan (\$0/month, 3,000 emails/month, 100/day).
   - Add your domain and verify the SPF, DKIM, and DMARC DNS records it shows.
   - Create an SMTP API key.
   - You should see your domain marked **Verified** and an SMTP URL of the form `smtps://resend:<key>@smtp.resend.com:465`.
4. **Render** (`render.com`) — sign up on the **Hobby** workspace (\$0/month workspace fee; services billed per second).
   - Connect your GitHub repository.
   - You should see your repository listed under Render.

## 3. Generate new secrets (never reuse local `.env` values)

Run this once per secret on your own computer and paste each output directly into your password manager and Render:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Make **6 completely different values**:

1. `JWT_ACCESS_SECRET`
2. `OTP_PEPPER`
3. `USER_REF_SECRET` (save forever — restores need this exact value)
4. `MEDIA_TOKEN_SECRET`
5. `JOB_PAYLOAD_KEY`
6. `AI_SERVICE_HMAC_KEY` (enter the exact same value as `HMAC_KEY` on `tarq-staging-ai`)

You should see 6 different strings, each 43 characters long. Never commit them.

## 4. Create the services from the blueprint

1. In Render, choose **New → Blueprint** and point it at **`infra/render/staging.yaml`** (do **not** move it to the repo root).
   - You should see 6 resources in region `singapore`:
     - `tarq-staging-redis-queue` (`256mb`, \$10/mo, `noeviction`, `journal-snapshot`)
     - `tarq-staging-redis-cache` (`free`, \$0/mo, `allkeys-lru`)
     - `tarq-staging-ai` (private service, `starter`, \$7/mo, no public URL)
     - `tarq-staging-api` (web service, `starter`, \$7/mo, `/api/v1/health/ready`)
     - `tarq-staging-worker` (background worker, `starter`, \$7/mo)
     - `tarq-staging-web` (web service, `starter`, \$7/mo, `/healthz`)
2. Fill in every variable marked `sync: false` (the list below shows **names only**):
   - **`tarq-staging-ai`:** `RELEASE` (git commit SHA), `HMAC_KEY`, `CHECKPOINT_MONGODB_URI`, and optionally `LLM_PRIMARY_API_KEY` (leave `ALLOW_LIVE_PROVIDERS=false` first to verify with stand-ins).
   - **`tarq-staging-api` and `tarq-staging-worker` (identical values):** `RELEASE`, `WEB_ORIGIN` (`https://app.staging.<domain>`), `API_ORIGIN` (`https://api.staging.<domain>`), `MONGODB_URI`, the 5 secrets above, `AI_SERVICE_URL` (`http://` plus the internal address shown under **Connect** on `tarq-staging-ai`, for example `http://tarq-staging-ai-ab12:8000`; Render may add an ending to the name, so copy it), `AI_SERVICE_HMAC_KEY`, `EMAIL_SMTP_URL`, `EMAIL_FROM`, `OBJECT_STORAGE_ENDPOINT`, `OBJECT_STORAGE_REGION`, `OBJECT_STORAGE_BUCKET`, `OBJECT_STORAGE_ACCESS_KEY`, `OBJECT_STORAGE_SECRET_KEY`, and optionally `ALERT_EMAIL`.
   - **`tarq-staging-web`:** `API_ORIGIN` (`https://api.staging.<domain>`), `STORAGE_ORIGIN` (`https://<r2-endpoint>`), `VITE_API_BASE_URL` (`https://api.staging.<domain>/api/v1`), `VITE_RELEASE` (git commit SHA).
   - Note: `REDIS_URL` and `REDIS_CACHE_URL` are wired automatically from the two Key Value services. Leave `OPEN_MODES` **unset** (staging refuses to start if it is set).
3. Add custom domains in Render:
   - `app.staging.<domain>` → `tarq-staging-web`
   - `api.staging.<domain>` → `tarq-staging-api`
   - Add the `CNAME` records Render shows to your DNS.
   - You should see HTTPS certificates issued on both custom domains.
4. Click **Deploy** on `tarq-staging-ai`, then `tarq-staging-worker`, then `tarq-staging-api`, then `tarq-staging-web`.
   - The api brings the database up to date before each start (`preDeployCommand`). If the api log says `database.migration_needed`, that step did not run: open the api's **Shell** in Render and run `node src/commands/migrate.js`.
   - You should see `tarq-staging-api` pass `/api/v1/health/ready` and `tarq-staging-web` pass `/healthz`.

## 5. Check that staging works

1. Run the read-only checker from your computer:

   ```bash
   npm run check:staging -- --url=https://app.staging.<domain> --api=https://api.staging.<domain> --dev-pages
   ```

   - You should see `PASS` on every line. `--dev-pages` is for staging only: it is built with the `/dev` test pages for the next step. Never use it for production.

2. Confirm live events arrive one by one (do not skip this): follow [sse-unbuffered-check.md](sse-unbuffered-check.md).
   - You should see separate chunks arrive ~0.4 s apart, with `Content-Type: text/event-stream` and no `Content-Encoding`.
3. Create one test user account on `https://app.staging.<domain>` (confirm your email code arrives).
   - Then run the optional write check using environment variables (never on the command line):
     - PowerShell: `$env:STAGING_TEST_EMAIL='...'; $env:STAGING_TEST_PASSWORD='...'; npm run check:staging -- --url=https://app.staging.<domain> --api=https://api.staging.<domain> --dev-pages`
   - You should see every line that starts with `auth.` print `PASS`. While no mode is open, `auth.closed_modes_refuse_to_start` says `refused: solo, duo, group`. That is right.
   - Then look at that sign-in in Atlas, collection `refresh_sessions`, field `ip_prefix`. It must be the start of your own address (search "what is my IP"). If it is not, raise `TRUST_PROXY_HOPS` on the api by one, sign in again and look again. Do not skip this: with a wrong number all visitors share one rate limit, or somebody can fake their address.
   - To get the admin pages, open the api's **Shell** in Render and run `node src/commands/set-role.js <your email> super_admin`.
4. Check recordings: follow [object-storage.md](object-storage.md) ("Checking it").
   - You should see a non-kept recording disappear from R2 after the report, and a kept recording play and then delete cleanly.
5. Check uptime outside TARQ: add `https://api.staging.<domain>/api/v1/health/ready` to a free uptime monitor (for example Better Stack or UptimeRobot) checking every minute.
   - You should see it report **Up**.

## 6. How to roll back

1. In Render, open the broken service → **Deploys** → click **Rollback to this deploy** on the previous green build.
   - You should see traffic switch back without errors.
2. Do **not** undo database migrations; all shipped migrations stay compatible with the previous version.
3. If only one mode or provider broke, use **Admin → Switches** to pause it faster than a rollback.

## 7. How to delete everything and stop paying

1. In Render, delete all 6 services (`web`, `api`, `worker`, `ai`, `redis-queue`, `redis-cache`).
   - You should see zero active services on the Render billing page.
2. In MongoDB Atlas, terminate the staging cluster (and delete backups if you no longer need them).
   - You should see zero clusters listed.
3. In Cloudflare R2, empty and delete the `tarq-staging-audio` bucket and revoke its API token.
   - You should see zero buckets listed.
4. In Resend, revoke the staging API key.
5. Remove the `app.staging.` and `api.staging.` DNS records.
6. Confirm all monthly bills return to \$0 at the end of the billing cycle.
