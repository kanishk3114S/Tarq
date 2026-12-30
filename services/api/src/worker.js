import { filterNodeEnv } from './platform/filter-env.js';
import { runProcess } from './process.js';
import { startWorker } from './worker-runtime.js';

filterNodeEnv();
await runProcess('worker', startWorker);
