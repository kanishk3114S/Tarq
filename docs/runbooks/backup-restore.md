# Backup and restore

The aim (PRD 54.3): at most **24 hours** of data lost, and the app back within **4 hours**.

## What is backed up

| Store          | Backup                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| MongoDB        | The backups of the database host: every day at least, encrypted, kept **30 days and no longer**        |
| Object storage | None. Recordings are deleted for good when a person deletes them, so there is no second copy           |
| Redis          | None. It holds queues, codes and counters. The outbox and the sweeper queue again what was on its way  |
| Secrets        | In the secret store of the host. Without `USER_REF_SECRET` the deletions below cannot be applied again |

If the bucket is lost, recordings are lost. Text, reports and scores are not.

## Why a restore needs one more step

A backup is older than some deletions. Restored as it is, it brings back people who were deleted since. So each deletion is
also written into the bucket, under `ledger/`, within a minute. An entry holds a reference made with `USER_REF_SECRET`, a
random id and times: no name, no email, no user id. Entries go after 45 days, when no backup is that old.

`npm run deletions:reapply` reads them and

1. deletes again every account that was deleted,
2. schedules again the deletions that were waiting, for the same day as before,
3. cancels the ones where the person had changed their mind,
4. deletes again each debate that was deleted,
5. marks recordings as deleted when their file is gone.

It can run twice. It stops when the bucket has no recording at all, because that usually means the wrong bucket.

## Restoring

1. **Stop** the api and the worker, so that nobody writes. The web app then says by itself that it cannot reach the server.
2. Note the time. Look in the list of backups for the newest one from before the damage.
3. Restore it into a **new** database. Leave the damaged one as it is until the end.
4. Point `MONGODB_URI` to the new database. Leave the bucket and all secrets as they are.
5. Give Redis a new, empty database number, or empty the old one. Old jobs point to things that may be gone.
6. Run the command `migrate`, in case the backup is older than the last release.
7. Run `reapply-deletions`. **Do not start the api before it has finished without an error.**
8. Run `rebuild-statistics`.
9. Start the worker, then the api. Look at `/api/v1/health/ready`.
10. Sign in, open an old debate, play a recording, start a debate.
11. Tell people which hours are missing, if any. If personal data was seen by others, go on with [incident.md](incident.md).
12. Delete the damaged database once nobody needs it for the investigation. It holds personal data too.

In a deployment the commands are `node services/api/src/commands/<name>.js` with the settings of the api. On your own computer
they are `npm run migrate`, `npm run deletions:reapply` and `npm run rebuild:statistics`.

## The drill

```powershell
npm run restore:drill
```

It starts stores of its own, never touches your data and takes under a minute. It fills a database, makes a backup, deletes
accounts and debates, loses the database and Redis, restores, applies the deletions again and checks 15 things. The last
saved run is in [restore-drill-phase-8.json](../phase-reports/restore-drill-phase-8.json).

What it does **not** show: how long the backup of the real host takes to come back. Do that once before the launch, with a
copy of the real size, and then every three months. Write down the date, the size and the minutes here:

| Date | Host | Size | Backup was from | Back after | Who |
| ---- | ---- | ---- | --------------- | ---------- | --- |
