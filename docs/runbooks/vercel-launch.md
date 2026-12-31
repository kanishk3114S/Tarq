# Launching TARQ on Vercel for free (beginner guide)

This puts a **student demo** of TARQ online with free accounts only. No service here needs a payment card. Nobody has done these steps on real accounts yet, so some buttons may have other names. Commands are for **PowerShell**, in the project folder.

| Part               | Service              | Free limit that matters                                            |
| ------------------ | -------------------- | ------------------------------------------------------------------ |
| Website, api, ai   | Vercel Hobby         | Personal, non-commercial use only. Sleeps when nobody is there     |
| Background worker  | Vercel Daemon        | 5 CPU hours and 420 GB hours a month: about **12 days** of running |
| Database           | MongoDB Atlas (Free) | 512 MB, no backups, pauses after 30 days without connections       |
| Queue and cache    | Aiven for Valkey     | 1 GB server, switched off when nobody uses it                      |
| Recordings         | Neon Object Storage  | 5 GB, and 5 GB of downloads a month                                |
| Email              | Gmail                | A daily sending limit, far above what a demo needs                 |
| AI, speech to text | Groq                 | 8,000 tokens a minute: about 1 SOLO report a minute                |

**The 12 days** are an estimate: an idle worker used 1.74% of a processor on a laptop. So switch the worker **on** to show TARQ and **off** afterwards (step 10). While it is off, no login codes, AI answers or reports arrive.

Never paste a password or key into a chat, a screenshot or a file that git knows. Everything goes into `.env.staging.local`, which git ignores.

## 1. Make the env file and choose a name

1. Choose a project name for Vercel, for example `tarq-debate`. Your address will be `https://tarq-debate.vercel.app` if nobody else has it.
2. Run:

   ```powershell
   npm run env:new -- --for=staging
   ```

   You should see: `Created .env.staging.local`. All random secrets are already in it.

3. Open the file and fill in:
   - `WEB_ORIGIN` and `API_ORIGIN`: `https://tarq-debate.vercel.app` (both the same, no slash at the end)
   - `VITE_API_BASE_URL`: `https://tarq-debate.vercel.app/api/v1`

## 2. MongoDB Atlas

1. Sign up at `cloud.mongodb.com` and create a cluster: **Free**, AWS, **Mumbai (ap-south-1)**.
2. **Database Access**: add a user with a long password made of letters and numbers only. Role: read and write to any database.
3. **Network Access**: allow `0.0.0.0/0`. Vercel has no fixed address on the free plan, so the password is the lock. Make it long.
4. **Connect → Drivers** shows an address that starts with `mongodb+srv://`. Put your password in, and use it twice with different endings:
   - `MONGODB_URI`: `...mongodb.net/tarq?retryWrites=true&w=majority`
   - `CHECKPOINT_MONGODB_URI`: `...mongodb.net/tarq_checkpoints?retryWrites=true&w=majority`

## 3. Aiven for Valkey (this is our Redis)

1. Sign up at `aiven.io` and create a service: **Valkey**, **Free** plan. Take the region nearest to India if it lets you choose.
2. Wait until it says **Running** and copy the **Service URI**. It starts with `rediss://`, with two s. If it starts with `valkeys://`, change only that word to `rediss://`.
3. Put the same address into `REDIS_URL` and `REDIS_CACHE_URL`.

Do not use Upstash or the free Redis Cloud plan. TARQ refuses to start on the first, and the second has no encryption.

## 4. Neon Object Storage

1. Sign up at `neon.com` on the **Free** plan and create a project in **AWS Asia Pacific (Singapore)**. India is not offered, and only some regions have storage. The free plan allows 100 projects, and we use only the storage of this one.
2. Open **Object storage → Create bucket**: name `tarq-audio`, visibility **Private**. This cannot be changed later.
3. Click **Connect**, open the **Storage** tab, and choose **Parameters only** and **Reveal credential**. Copy the four values:

   | Neon shows              | Put it into                                                                         |
   | ----------------------- | ----------------------------------------------------------------------------------- |
   | `AWS_ENDPOINT_URL_S3`   | `OBJECT_STORAGE_ENDPOINT` and also `STORAGE_ORIGIN` (the same, no slash at the end) |
   | `AWS_REGION`            | `OBJECT_STORAGE_REGION`                                                             |
   | `AWS_ACCESS_KEY_ID`     | `OBJECT_STORAGE_ACCESS_KEY`                                                         |
   | `AWS_SECRET_ACCESS_KEY` | `OBJECT_STORAGE_SECRET_KEY`                                                         |

4. `OBJECT_STORAGE_BUCKET` is `tarq-audio`.

## 5. Gmail

TARQ sends its mail with Nodemailer. Nodemailer is only the postman: it needs a mailbox to send from, and this is it.

1. Make a separate Gmail account for TARQ. Everybody who registers sees this address.
2. In the Google account, switch on **2-Step Verification**. Then search for **App passwords** and create one called TARQ. You get 16 letters.
3. Fill in, for the address `tarq.demo@gmail.com`:
   - `EMAIL_SMTP_URL`: `smtps://tarq.demo%40gmail.com:<app-password>@smtp.gmail.com:465` (put the 16 letters in place of `<app-password>`, without spaces and without `<` `>`; `%40` stands for `@`)
   - `EMAIL_FROM`: `TARQ <tarq.demo@gmail.com>`
   - `ALERT_EMAIL`: your own address, if you want warnings

If Google does not offer you app passwords, use Brevo's free plan (300 mails a day). Confirm your sender address there, create an SMTP key, and write `smtps://LOGIN:<smtp-key>@smtp-relay.brevo.com:465`, with `%40` for the `@` in the login. Nobody has tried this one with TARQ yet, and Brevo must approve a new account before it sends.

## 6. Groq

Take your free key from `console.groq.com`, with **no card** on that account and Zero Data Retention switched on. Put it into `LLM_PRIMARY_API_KEY`. It also does speech to text.

## 7. Check everything before you deploy

```powershell
npm run check:env -- --file=.env.staging.local
```

You should see `PASS check:env`. It is fine that `AI_SERVICE_URL` is empty. Then test the real accounts, with your own address:

```powershell
npm run check:services -- --file=.env.staging.local --send-to=you@gmail.com
```

You should see `PASS` five times and get an email. Do not go on with a `FAIL`. Now prepare the database, first as a preview:

```powershell
npm run migrate -- --file=.env.staging.local --dry-run
```

```powershell
npm run migrate -- --file=.env.staging.local
```

You should see `Pending (dry run): ...` and then `Done: ...`.

## 8. Open SOLO and merge

1. SOLO and DUO are already open in the code (`"available_modes": ["solo", "duo"]` in `config/limits.json`). GROUP is closed.
2. Commit, push, open a pull request and wait for the 5 green checks. Merge it into `main`.

From now on, **every merge into `main` deploys by itself**. Other branches never do. If a change brings new migrations, run step 7's `migrate` before you merge.

## 9. Vercel

1. Sign up at `vercel.com` with GitHub, on the **Hobby** plan, and import the repository.
2. Name the project as in step 1. Leave **Root Directory** at the top of the repository.
3. **Before you click Deploy**, open **Environment Variables** and paste the content of `.env.staging.local`. Then **delete the line `AI_SERVICE_URL`** (Vercel fills it in) and every other line that is empty.
4. Click **Deploy**. You should see `web`, `api` and `ai` ready, and under **Daemons** one running `worker`.
5. If Vercel gave you another address, correct the three addresses from step 1 in **Settings → Environment Variables**, and also the one in `infra/docker/Dockerfile.webvercel`. The website is built with that one.
6. Check it:

   ```powershell
   npm run check:staging -- --url=https://tarq-debate.vercel.app --api=https://tarq-debate.vercel.app
   ```

7. Register on the site with your own address. Then make yourself admin:

   ```powershell
   npm run role -- --file=.env.staging.local you@gmail.com admin
   ```

8. Do one SOLO debate by voice, read the report, and delete a test account. Register from a phone on mobile data too. If two people in different networks block each other's sign-in, `TRUST_PROXY_HOPS` is wrong.

## 10. Switch the worker on and off

**Vercel → your project → Daemons → worker → Scale**: set Mumbai (`bom1`) to `0` for off or `1` for on, then **Scale Daemon**. This choice stays when you deploy again.

- Open `/api/v1/health/worker` to see it: 200 is on, 503 is off.
- Before an interview or a demo: switch it on, wake Aiven in its dashboard if it sleeps, and do one test debate.
- On your CV, link a short screen recording and the GitHub page next to the live address. They work on every day of the month.

## 11. When something is wrong

| What you see                                      | Likely reason                                           | What to do                                                        |
| ------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------- |
| No login code, or a report that never comes       | The worker is off or the month is used up               | Step 10. Else wait for the first of the month                     |
| `maxmemory-policy must be noeviction`             | Wrong Redis service                                     | Step 3                                                            |
| `email.smtp` fails with "Username and Password"   | Normal password instead of the app password             | Step 5                                                            |
| `storage.bucket` fails                            | Wrong key, a region without storage, or a public bucket | Step 4                                                            |
| `mongodb` fails                                   | Address not allowed, or a wrong password                | Step 2                                                            |
| `ai.unreachable` with `SELF_SIGNED_CERT_IN_CHAIN` | The caller's image has no system certificate file       | Keep `ca-certificates` in `Dockerfile.api`                        |
| `auth.signature_refused` in the log of `ai`       | `HMAC_KEY` and `AI_SERVICE_HMAC_KEY` differ             | Copy one into the other, redeploy                                 |
| The page loads but every request fails            | A wrong address in the variables                        | Step 9, number 5                                                  |
| `OPEN_MODES is for local use only`                | Copied from your local `.env`                           | Delete it in Vercel                                               |
| The first answer after a break is slow            | `ai` was asleep                                         | Try once more                                                     |
| A new version is broken                           |                                                         | **Deployments**, the last good one, **Promote**. Leave migrations |

## 12. What this demo is not

- **Scores are not proven.** The same speech got between 50 and 72. Say so when you show it.
- **No backups.** If the database is lost, it is gone.
- Neon does not run deletion rules of its own (UPLOAD-05). The app still deletes forgotten uploads, while the worker runs. Neon marks a deleted file as deleted, and does not say when the last copy is gone.
- Three Vercel features used here are in beta: Services, containers and Daemons.
- The privacy policy and terms are drafts. Show TARQ to people you know. Before strangers record their voice, do the list in [phase-10.md](../phase-reports/phase-10.md), section 7.

For a paid setup that always runs, see [ADR-0032](../adr/ADR-0032-vercel.md) and `infra/render/staging.yaml`.
