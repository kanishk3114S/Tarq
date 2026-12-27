import { runProcess } from './process.js';
import { startWorker } from './worker-runtime.js';

await runProcess('worker', startWorker);
