# Releasing in stages

For the first launch and for every version after it. Whoever releases follows it from top to bottom and signs at the end.

**State: never done, because nothing is hosted. BLOCKED ON a hosting account and a domain ([ADR-0023](../adr/ADR-0023-hosting.md) / [ADR-0032](../adr/ADR-0032-vercel.md)).**

TARQ itself cannot send "5% of the people" to a new version. The **host** does that by splitting the traffic (a canary or a
rolling release). So choose a host that can, and that keeps one browser on one version for a visit. A host that cannot split:
release at the quietest hour (early morning in India), watch for an hour as in stage 1, and keep the old version ready.

## 1. Before anything goes out

- [ ] `npm run ci:local` has passed for exactly this commit, and CI too.
- [ ] `npm run load:test`, `npm run restore:drill` and `npm run alerts:drill` have passed for this version.
- [ ] The newest backup is less than 24 hours old, and somebody has restored one on this host ([backup-restore.md](backup-restore.md)).
- [ ] The release before this one is still there and can be started again. Write down its number.
- [ ] Read the new entries in `services/api/src/platform/migrations.js`. The old version has to work with the changed
      database, because both run at the same time. If it does not, split the change over two releases.
- [ ] The same is true for jobs in the queues and for the contract between Node and Python.

## 2. Once for each host

- [ ] `APP_ENV=production`, `NODE_ENV=production`, `OPEN_MODES` empty, `RELEASE` and `VITE_RELEASE` are the commit.
- [ ] **Every secret is new.** None from a development computer. How: [secret-rotation.md](secret-rotation.md). Keep
      `USER_REF_SECRET` for good: a restore needs it.
- [ ] **`TRUST_PROXY_HOPS`** is the number of proxies between the internet and the api. Count them with the host's documentation.
      Then check: sign in from a phone without Wi-Fi and look at the session in Settings, Devices. The country has to be right,
      and two people in different places must not share a limit. Too high, and anybody can pretend to be any address. Too low,
      and all people together share the limit of one.
- [ ] **Events arrive one by one**: [sse-unbuffered-check.md](sse-unbuffered-check.md), on the real domain with the CDN on.
- [ ] The bucket is private, without versioning, and only the web app may use it ([object-storage.md](object-storage.md)).
- [ ] `ALERT_EMAIL` is set, and one alert has really arrived there. An alert needs the worker, so a service **outside** asks
      `/api/v1/health/ready` every minute and rings when it fails.
- [ ] The metrics port is not reachable from the internet.
- [ ] A daily spend cap is set under Admin, Spending. Without a cap there is nothing to be 70% of.
- [ ] Each switch under Admin, Switches has been turned off and on once, and the app said honestly what is closed.

## 3. The stages

| Stage | Who gets it      | Wait at least                     | Go on when                                                                 |
| ----- | ---------------- | --------------------------------- | -------------------------------------------------------------------------- |
| 0     | You and testers  | A whole debate in each open mode  | Report, replay, export and a deletion worked, on a computer and on a phone |
| 1     | 5% of the visits | 24 hours and 50 finished debates  | No line of the table below has happened                                    |
| 2     | 25%              | 48 hours and 200 finished debates | The same, and one evening between 19:00 and 23:00 in India is part of it   |
| 3     | 100%             | 7 days, then remove the old one   | The same, and the reports marked "not fair" have been read                 |

With few people the number of debates takes longer than the hours. Wait for both. Never go up a stage on a Friday, or when
nobody can watch for the next four hours.

**The first launch has no old version to share with.** There the stages are people, not percent: turn the switch
`registrations` on until about 50 have joined, off again, wait as long as in stage 1; then 250; then leave it on. Open one mode
at a time in `available_modes`, SOLO first.

## 4. When to go back

Go back **at once**, without looking for the reason first, when one of these is true:

| What                                                            | Where you see it                                   |
| --------------------------------------------------------------- | -------------------------------------------------- |
| More than 2% of the answers are errors for 5 minutes            | Alert `core_api_failing`                           |
| More than 5% of the turns fail for 10 minutes                   | Alert `turns_failing`                              |
| A turn waits more than 15 seconds                               | Alert `turn_queue_is_late`                         |
| More than 5% of the reports fail for 30 minutes                 | Alert `evaluations_failing`                        |
| Somebody sees something that belongs to somebody else           | Any message. Go on with [incident.md](incident.md) |
| A turn, a recording or a report is lost, or paid twice          | Any message, Admin, Failed jobs                    |
| Twice the usual cost of a debate                                | Admin, Spending                                    |
| The same new error in the browser of more than 1% of the visits | Error tracker, by `release`                        |

How:

1. Send all traffic back to the old version. That is a setting of the host, not a new build.
2. If only one part is broken, a switch is quicker: Admin, Switches closes a mode, voices, own topics or one provider.
3. **Do not undo migrations.** Step 1 made sure that the old version works with them.
4. Report wording or scores got worse: Admin, Evaluator goes back to the version before. Old reports stay as they are.
5. Look at Admin, Failed jobs and try them again with the old version.
6. Write down what happened and the test that would have found it. The next try starts again at stage 1.

## 5. Signatures

| Version | Stage | From | Until | Checked by | Goes on or back, and why |
| ------- | ----- | ---- | ----- | ---------- | ------------------------ |
