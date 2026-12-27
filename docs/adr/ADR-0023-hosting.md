# ADR-0023: Hosting

Status: **proposed, waiting for the owner.** Nothing has been created, deployed or paid for.

## What the host must do (PRD 57)

Live connections that stay open, private networking between Node and Python, workers that never sleep, a region near India, and app and API under one parent domain.

## Proposal

| Part                         | Where                                                                                                                                                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| web, api, ai, worker         | [Render](https://render.com/docs/regions), Singapore. web and api are web services, [ai is a private service](https://render.com/docs/private-services), [worker is a background worker](https://render.com/docs/background-workers) |
| Redis for queues and streams | [Render Key Value](https://render.com/docs/key-value), paid plan, eviction policy set to `noeviction` by hand (the default evicts jobs) and persistence on. A second instance for caches (JOB-07)                                    |
| MongoDB                      | MongoDB Atlas, same region, replica set with backups                                                                                                                                                                                 |
| Audio                        | S3 compatible bucket, no public access                                                                                                                                                                                               |
| Domains                      | `app.` and `api.` of one domain, so strict cookies work                                                                                                                                                                              |

Render has no region in India. Singapore is the nearest it lists.

## What else was looked at (28 December 2026)

- **Fly.io.** On 10 December 2026 it [announced](https://fly.io/changelog/2027-region-consolidation/) that it is going from 17 regions to 6. Singapore stays, Mumbai is not among them, and machines move until the end of March 2027. Not a good moment to start there.
- **AWS (ECS Fargate).** The choice if data has to stay in India. More parts to run and secure for one person. The containers need no change to move there.
- **Railway.** Singapore too, no region in India. No advantage found over the proposal.

## To check before paying

Not confirmed from documentation, so staging has to show it:

1. Events arrive one by one through the real domain and its CDN: [runbook](../runbooks/sse-unbuffered-check.md).
2. How long a live connection may stay open. The browser reconnects by itself, so a limit of some minutes is acceptable.
3. A stop signal is followed by at least 65 seconds before the worker is ended.
4. Whether keeping data in Singapore is acceptable. This belongs to the legal review (Q-02).

## Consequences

The project depends on Docker images, environment variables and the S3 protocol, not on a host. Changing the choice costs configuration, not code.
