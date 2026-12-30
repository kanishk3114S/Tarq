# Runbooks

| When                                            | Read                                               |
| ----------------------------------------------- | -------------------------------------------------- |
| Data exposed, account taken over, key leaked    | [incident.md](incident.md)                         |
| A secret has to change                          | [secret-rotation.md](secret-rotation.md)           |
| An alert fires                                  | [alerts.md](alerts.md)                             |
| A host, proxy or CDN is new or changed          | [sse-unbuffered-check.md](sse-unbuffered-check.md) |
| TARQ should use real, free AI models            | [groq-free.md](groq-free.md)                       |
| Trying SOLO or DUO on your own computer         | [first-debate.md](first-debate.md)                 |
| Recordings need a storage bucket                | [object-storage.md](object-storage.md)             |
| The database is lost or damaged                 | [backup-restore.md](backup-restore.md)             |
| A version goes to real people                   | [staged-release.md](staged-release.md)             |
| Two people score arguments blind                | [human-raters.md](human-raters.md)                 |
| Testing on one Android phone and one iPhone     | [real-device-check.md](real-device-check.md)       |
| Setting up staging on Render for the first time | [first-staging.md](first-staging.md)               |
| Launching TARQ on Vercel for the first time     | [vercel-launch.md](vercel-launch.md)               |
| Running the 50-person SOLO private beta         | [private-beta.md](private-beta.md)                 |

Nothing is deployed yet. The alerts work and are tried out with `npm run alerts:drill`; they need `ALERT_EMAIL` and a real email
provider to reach anybody.
