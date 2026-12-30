# Open owner decisions

Every decision here belongs to the owner. **Nothing below has been decided or changed in code.**

Updated: **30 December 2026** (Phase 9).

## Q-01 — Minimum age (18+ vs 17-year-olds)

- **Question:** Should TARQ launch strictly 18+ or build verifiable parental consent to include under-18 students?
- **Options:**
  1. Launch 18+ only (current PRD decision D-11; age confirmation is already built).
  2. Build verifiable parental consent before launch (major product + legal work).
- **Recommendation:** Stay **18+ only** for the private beta, and revisit with a lawyer after beta (PRD Appendix D).
- **Blocked until decided:** Final terms of service and privacy policy text.

## Q-02 — Legal review, retention, and Singapore hosting

- **Question:** Who reviews TARQ's privacy policy, terms, retention periods, and Singapore data hosting (Render + Atlas Singapore) against Indian privacy law (DPDP Act)?
- **Options:**
  1. Engage an Indian privacy/startup lawyer using [lawyer-brief.md](lawyer-brief.md) before inviting external beta testers.
  2. If data must stay inside India, move hosting off Render Singapore to AWS Mumbai (`ap-south-1`, ECS Fargate).
- **Recommendation:** Share [lawyer-brief.md](lawyer-brief.md) with a lawyer **before** opening the private beta; keep Render Singapore proposed ([ADR-0023](adr/ADR-0023-hosting.md)) until they sign off.
- **Blocked until decided:** Public beta, replacing "Draft — pending legal review" on `/privacy` and `/terms`, and committing to a hosting region.

## Q-03 — Monthly AI budget and hard daily spend cap

- **Question:** What monthly AI budget and hard daily cap (`global_daily_cap_inr`, `per_debate_ceiling_inr`) will you allow once free-tier Groq is not enough?
- **Options:**
  1. Stay on **Groq free tier** (\$0) for personal testing and early calibration only (too slow/small for 50 concurrent beta users).
  2. Set a modest paid beta cap (for example ₹200–₹500/day, ~\$70–\$180/month) after measuring real per-debate token cost from the calibration/debate runs.
  3. Set a larger paid budget for public launch.
- **Recommendation:** Keep `ALLOW_LIVE_PROVIDERS=false` in CI and \$0 until you finish the free `--times 5` run; then set a hard daily cap in **Admin → Spending** before inviting 50 beta users (without a cap, the 70%/90% spend alerts never fire).
- **Blocked until decided:** Paid provider contracts with Zero Data Retention, moving beyond Groq free tier, and enabling 70%/90% spend alerts.

## Q-04 — Hindi and Hinglish at launch if gates fail

- **Question:** If Hindi or Hinglish misses the evaluator calibration gate, should it launch as Beta without progress scores or wait?
- **Options:**
  1. Ship English with progress scores; ship Hindi/Hinglish as **Beta without progress scores** (requires building the missing `"Beta: scores not shown in progress"` label noted as `EVALS-03` in [phase-8-1.md](phase-reports/phase-8-1.md)).
  2. Hold Hindi/Hinglish closed until it passes every gate.
- **Recommendation:** Wait for the remaining 46/70 `--times 5` runs and the two human raters (Q-05), then ship as **Beta without progress scores** if it only misses narrowly.
- **Blocked until decided:** Language launch scope and the `EVALS-03` UI label.

## Q-05 — Two human raters for calibration

- **Question:** Who are the two people (at least one fluent in Hinglish) who will score the same 13–14 arguments blind?
- **Options:**
  1. Two people with debate or teaching experience scoring with [human-raters.md](runbooks/human-raters.md).
  2. Delay launch until two raters are found.
- **Recommendation:** Do **not** launch scores without human agreement. Use [human-raters.md](runbooks/human-raters.md) as soon as two people can spend ~1 hour each.
- **Blocked until decided:** Proving the scores are fair and accurate (PRD 47.3 / 61.2).

## Q-06 — Domain and trademark clearance for "TARQ"

- **Question:** Is the name "TARQ" legally clear to use, and which domain will you buy?
- **Options:**
  1. Run a trademark search (India Class 9/41/42) and buy the domain for `app.` and `api.`.
  2. Pick a different name before buying hosting, email DNS, or sending beta invites.
- **Recommendation:** Search trademarks **before** buying the domain or verifying Resend DNS records.
- **Blocked until decided:** Staging custom domains (`app.staging.`, `api.staging.`), Resend SPF/DKIM/DMARC, and public launch.

## Q-07 — Private beta scope (SOLO first vs all three modes)

- **Question:** Should the first 50-person private beta open SOLO only, or SOLO + DUO + GROUP together?
- **Options:**
  1. **SOLO first** (`available_modes: ["solo"]`) as planned in [private-beta.md](runbooks/private-beta.md), then add DUO, then GROUP after clean weeks.
  2. Open all three modes together.
- **Recommendation:** Open **SOLO first** — fewer tokens per session, simpler failure surface, and directly tests recording, STT, scoring, repair, and replay first.
- **Decided (owner, 30 December 2026):** SOLO is open for the free demo. Later the same day the owner opened DUO too, with answers read aloud by the voice of the device. GROUP stays closed.

## Phase 8.1 score variance proposal (from `openai/gpt-oss-120b` runs)

- **Question:** Whole rubric levels jumped (e.g. `3 → 5`) even at `temperature: 0` across repeated runs (`en-strong` 50–58, `hinglish-strong` 50–72; `24/70` runs saved so far — see [phase-8-1.md](phase-reports/phase-8-1.md) and [phase-9.md](phase-reports/phase-9.md)). Which fix should we test after finishing `--times 5`?
- **Options:**
  1. **Option A — Median of 3 judge calls:** run the judge 3 times and take the median level per criterion (+2 judge calls/report; no prompt change; cuts outliers like `72`).
  2. **Option B — 3-level rubric (PRD 59):** reduce levels from 0–5 to 0–2 (Weak / Adequate / Strong; 0 extra calls; lower score granularity).
  3. **Option C — Different pinned judge model:** test another model once Q-03 budget allows (0 extra calls; may cost money and needs ZDR contract).
- **Recommendation:** Finish the remaining 46/70 free runs first, compare with the two human raters (Q-05), then test **Option A** (or Option C if budget allows); only drop to **Option B** if variance still misses the gates.
- **Blocked until decided:** Enabling an active calibrated evaluator version and opening `available_modes`.

## Vercel decisions (Phase 10, [ADR-0032](adr/ADR-0032-vercel.md))

- **Decided (owner, 30 December 2026):** Vercel Hobby, everything free, no payment card. The worker is switched on only for demos. Guide: [vercel-launch.md](runbooks/vercel-launch.md).
- **Vercel plan (Hobby vs Pro):** Hobby (\$0) is strictly non-commercial and stops a 1 GB worker daemon at ~17.5 days/month (420 GB-h). Pro (\$20/mo + credit) is required for always-on workers, commercial use, or real users.
- **Region (`bom1` Mumbai vs `sin1` Singapore):** Mumbai keeps Vercel, Atlas, Redis Cloud, and AWS S3 in one Indian region (`\$0.14/CPU-h`, `\$0.0116/GB-h`). Legal adequacy for DPDP stays with the lawyer (Q-02).
- **Shared environment variables (`SEC-06`):** Vercel injects all project variables into every service and build; `filter-env.js` / `filter_env.py` strip unrelated ones after start, but Render (`infra/render/staging.yaml`) gives stronger platform isolation.
- **MongoDB Atlas IP allow list (`0.0.0.0/0`):** Vercel has no fixed outbound IP without a paid add-on. Allowing `0.0.0.0/0` relies on TLS + strong random password until you buy static IPs or move to a fixed-IP host.
