import * as account from './account.js';
import * as email from './email.js';
import * as evaluation from './evaluation.js';
import * as maintenance from './maintenance.js';
import * as media from './media.js';
import * as transcription from './transcription.js';
import * as turn from './turn.js';

/** Queues this worker consumes, all of config/queues.json. */
export const workers = { turn, transcription, evaluation, media, email, account, maintenance };
