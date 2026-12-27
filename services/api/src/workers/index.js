import * as account from './account.js';
import * as email from './email.js';
import * as maintenance from './maintenance.js';
import * as turn from './turn.js';

/**
 * Queues this worker consumes. Nothing produces for `transcription`, `evaluation` and `media` before Phase 4.
 */
export const workers = { turn, email, account, maintenance };
