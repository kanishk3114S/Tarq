# Do live events arrive one by one?

A proxy or CDN that collects a response before passing it on breaks every live debate, and everything still looks healthy. Check each new host, and again after changing its proxy, compression or domain.

**State: not done for staging. BLOCKED ON a hosting account and a domain ([ADR-0023](../adr/ADR-0023-hosting.md) / [ADR-0032](../adr/ADR-0032-vercel.md)).** Locally it is tested through a passing proxy and through one that buffers on purpose (`services/api/test/processes.test.js`), and through nginx in CI.

## Set up

The skeleton routes exist only when `APP_ENV` is not `production`. Deploy with `APP_ENV=staging`, `NODE_ENV=production`, and the real domains, TLS and CDN.

## Check

Bash:

```bash
API=https://api.staging.example.com
WEB=https://app.staging.example.com
ID=$(curl -fsS -X POST "$API/api/v1/skeleton/jobs" -H 'Content-Type: application/json' -H "Origin: $WEB" \
  -H "Idempotency-Key: $(uuidgen)" -d '{}' | sed -E 's/.*"job_id":"([^"]+)".*/\1/')
curl -N -sS "$API/api/v1/skeleton/jobs/$ID/events" -H "Origin: $WEB" |
  node -e 'process.stdin.on("data", (part) => console.log(new Date().toISOString().slice(11, 23), JSON.stringify(String(part))))'
```

Each line of output is one piece as it arrived.

**Pass:** the sentences come as separate pieces, about 0.4 s apart, as they do locally. **Fail:** one large piece, or all pieces at the same time at the end.

Then:

1. Open `/dev/skeleton` on staging from a build with development pages, press "Cut the connection", and see every sentence once.
2. Leave a stream open for five minutes. A `heartbeat` keeps coming. Write down when the host cuts it.
3. Restart the worker during a run. It must finish with nothing missing and nothing twice.
4. `curl -sSI` on the events address shows `Content-Type: text/event-stream`, `Cache-Control` with `no-transform`, and no `Content-Encoding`.

## When it fails

- nginx: the api already sends `X-Accel-Buffering: no`. See that nothing strips it. Working settings: `infra/nginx/dev-proxy.conf`.
- CDN: no cache and no compression for the events path, or let `api.` go past the CDN.
- Still failing: the host does not fit. Do not work around it with polling. Change ADR-0023 / ADR-0032.

Write date, host, times and result into the phase report.
