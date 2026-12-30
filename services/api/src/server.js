import { filterNodeEnv } from './platform/filter-env.js';
import { startApi } from './api-runtime.js';
import { runProcess } from './process.js';

filterNodeEnv();
// Vercel containers get 30 s on SIGTERM (ADR-0032); finish inside 25 s.
await runProcess('api', startApi, { shutdownLimitMs: 25_000 });
