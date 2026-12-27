import * as maintenance from './maintenance.js';
import * as turn from './turn.js';

/**
 * Queues this worker consumes. The other five queues of PRD 37 are configured but nothing produces for them yet:
 * `email` and `account` arrive in Phase 2, `transcription`, `evaluation` and `media` in Phase 4.
 */
export const workers = { turn, maintenance };
