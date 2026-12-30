# Launching TARQ on Vercel (beginner guide)

This guide takes you from zero accounts to a running test copy of TARQ on **Vercel** (Mumbai `bom1`), with **MongoDB Atlas** (`ap-south-1`), **Redis Cloud Essentials** (`ap-south-1`), **AWS S3** (`ap-south-1`), **Resend** SMTP, and free **Groq** AI (`config/providers.groq.json`, no voice provider yet — `tts: "none"`).

All commands are for **PowerShell** on Windows. Nothing here deploys until you click Deploy yourself.

> **Before real users or commercial use:** see [owner-decisions.md](../owner-decisions.md) and [ADR-0032](../adr/ADR-0032-vercel.md). Vercel's Hobby plan is strictly for personal, non-commercial use and stops a 1 GB worker daemon after **420 GB-hours/month (~17.5 days)** until the next calendar month.

## 1. What you need, cost, time, and how to stop paying

- **Time:** about 45–60 minutes the first time.
- **Cost (prices checked 30 December 2026; see [ADR-0032](../adr/ADR-0032-vercel.md)):**
  - **Friends test (non-commercial, <= 17.5 days/month daemon):** **~\$5–\$6/month** (Vercel Hobby \$0 + Atlas `M0` \$0 + Redis Cloud 250 MB \$5 + S3 ~\$0–\$1 + Resend \$0 + Groq free \$0).
  - **50 beta users (always-on, backups):** **~\$83–\$95/month** (Vercel Pro \$20 + compute credit + Atlas `M10` ~\$57 + Redis Cloud 250 MB × 2 ~\$5–\$10 + S3 ~\$1–\$3 + Resend \$0).
- **How to stop paying:** delete the Vercel project, terminate the Atlas cluster, delete the Redis Cloud database, empty & delete the S3 bucket, revoke the Resend key, and remove any custom DNS records.

## 2. MongoDB Atlas (Mumbai `ap-south-1`)

1. Sign up at `cloud.mongodb.com` and click **Create → Cluster**.
   - Choose **AWS → Mumbai (`ap-south-1`)**.
   - Pick **`M0` Free** (friends test, **no backups**) or **`M10`** (real users, automated backups).
   - You should see your cluster finish creating in ~2–3 minutes.
2. Open **Database Access → Add New Database User**.
   - Create a user (for example `tarq_app`) with a long random password (avoid `#`, `?`, `@` so you don't need URL percent-encoding).
   - Role: **Read and write to any database**.
   - You should see the user listed.
3. Open **Network Access → Add IP Address**.
   - Vercel does not give containers a fixed IP without a paid static IP add-on, so click **Allow Access from Anywhere (`0.0.0.0/0`)** for a friends test (**owner decision** — see [owner-decisions.md](../owner-decisions.md)). What still protects the DB: TLS encryption and your strong random password.
   - You should see `0.0.0.0/0` marked **Active**.
4. Click **Connect → Drivers → Node.js** and copy the `mongodb+srv://...` string.
   - Replace `<password>` with your database user's password.
   - Make **two** strings from it:
     - `MONGODB_URI`: ends with `/tarq?retryWrites=true&w=majority`
     - `CHECKPOINT_MONGODB_URI`: ends with `/tarq_checkpoints?retryWrites=true&w=majority`

## 3. Redis Cloud Essentials (Mumbai `ap-south-1`)

> **Why not Upstash?** `assertNoEviction` checks `maxmemory_policy` in `INFO memory`. Upstash omits that field, so TARQ refuses to start on it. Use a standard Redis/Valkey service that exposes `INFO memory` and supports `noeviction`.

1. Sign up at `app.redislabs.com` and click **New Database**.
   - Choose **AWS → Mumbai (`ap-south-1`)**, **Essentials 250 MB** (\$5/month, 256 connections).
   - Enable **TLS** and set **Data Eviction Policy** to **`noeviction`**.
   - You should see your database marked **Active** with a TLS endpoint and password.
2. Copy the connection string as `rediss://default:<password>@<host>:<port>/0` for **`REDIS_URL`**.
3. For **`REDIS_CACHE_URL`**, either create a second small Redis Cloud database (`allkeys-lru` allowed) or use `/1` on a plan that supports multiple databases. Note: Redis Cloud Essentials single-DB plans only allow `/0`, so two small databases is cleaner for production (JOB-07).

## 4. AWS S3 Bucket (Mumbai `ap-south-1`)

1. Open AWS Console → **S3 → Create bucket**.
   - Region: **Asia Pacific (Mumbai) `ap-south-1`**.
   - Name: e.g. `tarq-staging-audio-<unique>`.
   - **Block all public access:** leave **ON** (checked).
   - **Bucket Versioning:** leave **OFF** (disabled — deleting a recording must really delete it).
   - **Encryption:** SSE-S3 enabled (default).
   - You should see the bucket listed with **Objects can be public: No**.
2. Open the bucket → **Permissions → Cross-origin resource sharing (CORS) → Edit**, and paste (replace with your real Vercel URL):

   ```json
   [
     {
       "AllowedOrigins": ["https://your-project.vercel.app"],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag", "Content-Length", "Content-Range"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

   - You should see the CORS JSON saved.

3. Open **IAM → Users → Create user** (e.g. `tarq-s3-staging`) with access limited strictly to that bucket (`s3:GetObject`, `s3:PutObject`, `s3:DeleteObject`, `s3:ListBucket` on the bucket and `/*`). Create an access key.
   - Save `OBJECT_STORAGE_ACCESS_KEY` and `OBJECT_STORAGE_SECRET_KEY`.
   - `OBJECT_STORAGE_ENDPOINT` and `STORAGE_ORIGIN`: `https://s3.ap-south-1.amazonaws.com`
   - `OBJECT_STORAGE_REGION`: `ap-south-1`

## 5. Email (Resend SMTP)

- **Without a domain (testing with yourself only):**
  - Sign up at `resend.com` (free: 3,000 emails/month, 100/day).
  - Create an API key (Sending access).
  - `EMAIL_SMTP_URL`: `smtps://resend:<api-key>@smtp.resend.com:465`
  - `EMAIL_FROM`: `TARQ <onboarding@resend.dev>`
  - **Limitation:** Resend only delivers `onboarding@resend.dev` emails to **your own account email**. Other friends cannot register until you add a domain (or use another SMTP inbox that allows verified sender addresses).
- **With a domain (needed for friends):**
  - Add your domain in Resend → **Domains**, add the SPF, DKIM, and DMARC DNS records it shows, wait for **Verified**.
  - Set `EMAIL_FROM` to `TARQ <hello@your-domain>`.

## 6. Generate and check your environment file

1. Create `.env.staging.local` (never committed, fresh random secrets):

   ```powershell
   npm run env:new -- --for=staging
   ```

   - You should see: `Created .env.staging.local with ... variables (values hidden)`.

2. Open `.env.staging.local` in your editor and fill in the blank owner values from Steps 2–5 (plus `LLM_PRIMARY_API_KEY` from `console.groq.com` with Zero Data Retention ON and no payment card).
   - **Leave `AI_SERVICE_URL` blank on Vercel** — the binding fills it automatically.
   - **Leave `ERROR_TRACKER_DSN` and `OTEL_EXPORTER_OTLP_ENDPOINT` blank** — server wiring is not active yet.
3. Validate the file:

   ```powershell
   npm run check:env -- --file=.env.staging.local
   ```

   - You should see: `PASS check:env: ... looks valid (no values printed).`

4. Test live connections to MongoDB, Redis, SMTP, and S3:

   ```powershell
   npm run check:services -- --file=.env.staging.local --send-to=you@example.com
   ```

   - You should see `PASS` for `mongodb`, `redis.queue`, `redis.cache`, `email.smtp`, and `storage.bucket`, and receive one test email.

## 7. Run database migrations (before first deploy and every release)

Vercel Daemons have no `preDeployCommand`. Run migrations safely from your computer (supports `--dry-run` first):

```powershell
$env:MONGODB_URI="<your atlas tarq uri>"
# preview only:
node infra/scripts/command.mjs migrate --dry-run
# apply:
node infra/scripts/command.mjs migrate
```

- You should see `Pending (dry run): ...` and then `Done: ...` (or `Nothing to do.`). Starting the server never migrates by itself.

## 8. Deploy on Vercel

1. Go to `vercel.com/new` → import your GitHub repository.
2. Keep **Root Directory** as the **repository root (`.`)** — Daemons require the repo root.
3. Vercel reads **`vercel.json`** automatically (`web`, `api`, private `ai`, `worker` daemon, Mumbai `bom1`, automatic branch/preview deploys disabled).
4. Open **Project Settings → Environment Variables** and paste every variable from `.env.staging.local` (except `AI_SERVICE_URL`, which the binding provides).

| Variable                           | Where it comes from                       | Kind   | Needed   | Example shape                            |
| ---------------------------------- | ----------------------------------------- | ------ | -------- | ---------------------------------------- |
| `NODE_ENV`                         | Fixed                                     | Public | Required | `production`                             |
| `APP_ENV` / `VITE_APP_ENV`         | Fixed                                     | Public | Required | `staging` or `production`                |
| `PORT`                             | Fixed (shared across containers)          | Public | Required | `8080`                                   |
| `LOG_LEVEL` / `AI_LOG_LEVEL`       | Fixed                                     | Public | Required | `info`                                   |
| `RELEASE` / `VITE_RELEASE`         | Git commit SHA                            | Public | Required | `e50ec7f`                                |
| `WEB_ORIGIN` / `API_ORIGIN`        | Your Vercel URL (same host!)              | Public | Required | `https://your-project.vercel.app`        |
| `VITE_API_BASE_URL`                | `<WEB_ORIGIN>/api/v1`                     | Public | Required | `https://your-project.vercel.app/api/v1` |
| `TRUST_PROXY_HOPS`                 | Measure after deploy (Step 9)             | Public | Required | `1`                                      |
| `COUNTRY_HEADER`                   | Vercel edge header                        | Public | Optional | `x-vercel-ip-country`                    |
| `MONGODB_URI`                      | Atlas (`tarq`)                            | Secret | Required | `mongodb+srv://...`                      |
| `CHECKPOINT_MONGODB_URI`           | Atlas (`tarq_checkpoints`)                | Secret | Required | `mongodb+srv://...`                      |
| `CHECKPOINT_TTL_SECONDS`           | Fixed                                     | Public | Required | `604800`                                 |
| `REDIS_URL`                        | Redis Cloud (queue, `noeviction`)         | Secret | Required | `rediss://...`                           |
| `REDIS_CACHE_URL`                  | Redis Cloud (cache)                       | Secret | Required | `rediss://...`                           |
| `JWT_ACCESS_SECRET`                | `env:new`                                 | Secret | Required | 43-char random base64url                 |
| `OTP_PEPPER`                       | `env:new`                                 | Secret | Required | 43-char random base64url                 |
| `USER_REF_SECRET`                  | `env:new` (**keep forever for restores**) | Secret | Required | 43-char random base64url                 |
| `MEDIA_TOKEN_SECRET`               | `env:new`                                 | Secret | Required | 43-char random base64url                 |
| `JOB_PAYLOAD_KEY`                  | `env:new`                                 | Secret | Required | 43-char random base64url                 |
| `AI_SERVICE_HMAC_KEY` / `HMAC_KEY` | `env:new` (**identical pair**)            | Secret | Required | 43-char random base64url                 |
| `EMAIL_PROVIDER`                   | Fixed                                     | Public | Required | `smtp`                                   |
| `EMAIL_SMTP_URL`                   | Resend SMTP                               | Secret | Required | `smtps://resend:...@smtp.resend.com:465` |
| `EMAIL_FROM`                       | Resend sender                             | Public | Required | `TARQ <hello@your-domain>`               |
| `OBJECT_STORAGE_ENDPOINT`          | AWS S3 Mumbai                             | Public | Required | `https://s3.ap-south-1.amazonaws.com`    |
| `STORAGE_ORIGIN`                   | Same as endpoint (for CSP)                | Public | Required | `https://s3.ap-south-1.amazonaws.com`    |
| `OBJECT_STORAGE_REGION`            | AWS region                                | Public | Required | `ap-south-1`                             |
| `OBJECT_STORAGE_BUCKET`            | Your bucket name                          | Public | Required | `tarq-staging-audio-...`                 |
| `OBJECT_STORAGE_ACCESS_KEY`        | IAM key                                   | Secret | Required | `AKIA...`                                |
| `OBJECT_STORAGE_SECRET_KEY`        | IAM secret                                | Secret | Required | random IAM secret                        |
| `PROVIDER_CONFIG_PATH`             | Free Groq (uses `tts: none`)              | Public | Required | `config/providers.groq.json`             |
| `ALLOW_LIVE_PROVIDERS`             | `true` for live Groq, `false` otherwise   | Public | Required | `true`                                   |
| `LLM_PRIMARY_API_KEY`              | Groq (`console.groq.com`, ZDR ON)         | Secret | Required | `gsk_...`                                |
| `ALERT_EMAIL`                      | Your email for worker alerts              | Public | Optional | `you@example.com`                        |
| `ERROR_TRACKER_DSN` / `OTEL_...`   | **Leave blank** (not wired on server yet) | —      | Unused   | —                                        |

5. Click **Deploy**.
   - You should see `web`, `api`, `ai`, and daemon `worker` build and turn **Ready**.

## 9. Checks after deployment

1. Run the read-only checker (same URL for web and API):

   ```powershell
   npm run check:staging -- --url=https://your-project.vercel.app --api=https://your-project.vercel.app
   ```

   - You should see `PASS` on every line.

2. Add external uptime monitors (for example UptimeRobot, every 1 minute) for:
   - `https://your-project.vercel.app/api/v1/health/ready` (API + MongoDB + Redis)
   - `https://your-project.vercel.app/api/v1/health/worker` (Daemon alive heartbeat)
3. Check live events arrive one by one: [sse-unbuffered-check.md](sse-unbuffered-check.md).
4. Check `TRUST_PROXY_HOPS`: sign in from a phone on mobile data (no Wi-Fi) and open **Settings → Devices**. Country should match, and two devices on different networks must not share a rate limit.
5. Do one real registration, one SOLO debate, one recording with "Keep recording" off (confirm it disappears from S3), and one account deletion.

## 10. Make yourself admin, set daily limit, open `solo` for friends

1. Grant yourself the `admin` role:

   ```powershell
   npm run role -- you@example.com admin
   ```

2. Open `/admin`, enter your email code, go to **Admin → Spending**, and set **`global_daily_cap_inr`** (for example `100` for testing — without a cap, the 70%/90% alerts never fire).
3. **Free Groq capacity note:** `config/providers.groq.json` enforces **8,000 tokens/minute** per key. One SOLO report uses ~7,000–7,500 tokens (judge + report writer), so free Groq can evaluate roughly **1 SOLO report per minute** (about **1–2 friends simultaneously** comfortably; DUO/GROUP turns share the same 8,000 TPM budget). Anyone hitting the rate limit sees a clear retry message and loses nothing.
4. To open SOLO for friends: edit `config/limits.json` → `"available_modes": ["solo"]`, commit, push/deploy. To close it again: change back to `[]` or flip **Admin → Switches**.

## 11. Going back (rollback)

1. In Vercel → **Deployments**, open the last good deployment → **`...` → Promote to Production**.
2. Do **not** undo database migrations; all shipped migrations remain compatible with the previous release.
3. For a single broken mode or provider, use **Admin → Switches** first.

## 12. Ten likeliest mistakes

| Symptom                                     | Likely cause                                    | Fix                                                                     |
| ------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------- |
| `Redis maxmemory-policy must be noeviction` | Upstash used, or Redis eviction set to LRU      | Switch to Redis Cloud Essentials with `noeviction`                      |
| `FakeTTSProvider is a test double`          | Older `providers.groq.json` or `providers.json` | Set `PROVIDER_CONFIG_PATH=config/providers.groq.json` (`tts: none`)     |
| `OPEN_MODES is for local use only`          | `OPEN_MODES` pasted from local `.env`           | Delete `OPEN_MODES` in Vercel env vars                                  |
| `Refused to connect` when uploading audio   | `STORAGE_ORIGIN` missing or wrong               | Match `STORAGE_ORIGIN` to `OBJECT_STORAGE_ENDPOINT` and redeploy        |
| CORS error uploading audio to S3            | S3 CORS doesn't list exact Vercel URL           | Update S3 CORS `AllowedOrigins` with exact `https://...vercel.app`      |
| Friends never receive sign-up codes         | Using `onboarding@resend.dev` without a domain  | Verify your own domain in Resend and update `EMAIL_FROM`                |
| `auth.signature_refused` in `ai` logs       | `HMAC_KEY` ≠ `AI_SERVICE_HMAC_KEY`              | Make both identical in Vercel env vars and redeploy                     |
| First DUO/GROUP turn times out after idle   | `ai` container was sleeping (5 min idle)        | Retry once (wakes `ai`); check `bom1` cold-start logs                   |
| Worker stops late in the month              | Hobby 420 GB-h/mo quota hit (~17.5 days)        | Upgrade to Vercel Pro or switch to Render (`infra/render/staging.yaml`) |
| `MONGODB_URI` auth failure on startup       | Unencoded special chars or missing `/tarq` DB   | Run `npm run check:env` and fix percent-encoding / DB name              |
