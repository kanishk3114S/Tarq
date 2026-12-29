/**
 * What a browser test cannot wait for: five minutes until a code runs out, or an hour until this computer may ask for
 * more codes. Only part of the test stack. It changes stored state and never the rules themselves.
 */
import { createServer } from 'node:http';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { setRole } from '../services/api/src/commands/set-role.js';
import { connectDatabase } from '../services/api/src/platform/db.js';
import { hmac, seal } from '../services/api/src/platform/crypto.js';
import { addPractice, addSpeech } from './practice.mjs';

/** @param {{port: number, redisUrl: string, cacheUrl: string, pepper: string, secret: string, mongodbUri: string, checkpointUri: string,
 *   storage: {objects: Map<string, any>}}} options */
export async function startControl(options) {
  const { port, redisUrl, cacheUrl, pepper, secret, mongodbUri, checkpointUri, storage } = options;
  const redis = new Redis(redisUrl);
  const cache = new Redis(cacheUrl);
  const maintenance = new Queue('maintenance', { connection: { url: redisUrl } });
  const db = await connectDatabase(mongodbUri);
  const checkpoints = db.useDb(new URL(checkpointUri).pathname.slice(1));
  const remove = async (pattern, store = redis) => {
    const keys = await store.keys(pattern);
    if (keys.length) await store.del(keys);
  };
  const newestOf = async (email) => {
    const user = await db.collection('users').findOne({ email });
    return db.collection('debates').findOne({ user_id: user._id }, { sort: { created_at: -1 } });
  };
  const actions = {
    /** The newest code to this address has run out, and a new one may be asked for. */
    '/expire-codes': (email) => remove(`otp:*:${hmac(pepper, 'subject', email)}`),
    /** This computer sent nothing yet. Every test comes from the same address, and people do not. */
    '/forget-address': async () => {
      await remove('otp:ip:*');
      await remove('rate:general:ip:*', cache);
    },
    /** Somebody is an editor now, as `npm run role` would make them. */
    '/make-editor': (email) => setRole(db, email, 'content_editor'),
    '/make-admin': (email) => setRole(db, email, 'admin'),
    /** A job that gives up at once, because nobody knows its name (JOB-05). */
    '/fail-job': async (_email, params) => {
      const id = params.get('id');
      await maintenance.add('nobody-knows-this', { resource_id: id }, { jobId: id, attempts: 1 });
    },
    /** The newest debate of this person speaks with the stand-in voice. No real one was reviewed yet (TTS-04). */
    '/give-voice': async (email) => {
      const newest = await newestOf(email);
      await db.collection('debates').updateOne({ _id: newest._id }, { $set: { 'config.voice': 'fake-voice' } });
    },
    /** The opponent's short memory is gone, as after a crash (CKPT-03). */
    '/forget-memory': async (email) => {
      const newest = await newestOf(email);
      const thread = { thread_id: `duo:${newest._id}` };
      const found = await Promise.all(
        ['checkpoints', 'checkpoint_writes'].map((name) => checkpoints.collection(name).deleteMany(thread)),
      );
      return { deleted: found.reduce((sum, { deletedCount }) => sum + deletedCount, 0) };
    },
    /** How many answers of the model this person's newest debate has used (COST-01). */
    '/usage': async (email) => {
      const newest = await newestOf(email);
      const rows = await db.collection('usage_events').find({ debate_id: newest._id }).toArray();
      // Only what called a model. An answer that was too short to judge calls nobody.
      return { purposes: rows.filter(({ calls }) => calls > 0).map(({ purpose }) => purpose) };
    },
    /** The newest debate of this person, and eight days of practice before it. */
    '/add-practice': async (email) => {
      const newest = await newestOf(email);
      await addPractice(db, newest.user_id, newest);
    },
    /** Every finished debate of this person was spoken, too. */
    '/add-speech': async (email) => {
      const user = await db.collection('users').findOne({ email });
      await addSpeech(db, user._id);
    },
    /** A judge that found something missing. The stand-in never does. */
    '/add-missing': async (email) => {
      const newest = await newestOf(email);
      const missing = {
        'result.report.missing_perspectives': ['What parents who work early shifts think of it.'],
        'result.report.missed_counterarguments': ['Buses would have to run twice, and that costs money.'],
      };
      await db.collection('debate_evaluations').updateOne({ debate_id: newest._id }, { $set: missing });
    },
    /** What the link at the end of an email holds. The email itself waits for the morning (NOTIF-01). */
    '/unsubscribe-token': async (email) => {
      const user = await db.collection('users').findOne({ email });
      return { token: seal({ user: String(user._id), stop: 'weekly_progress' }, secret) };
    },
    /** Seven days pass, and then the minute in which the worker looks for accounts to delete (PRD 53.5). */
    '/end-grace': async (email) => {
      const user = await db.collection('users').findOne({ email });
      await db
        .collection('data_requests')
        .updateOne({ user_id: user._id, type: 'deletion' }, { $set: { run_after: new Date(0) } });
      await maintenance.add('sweep', {});
    },
    /** Every id and word that leads to this person, to look for after everything is deleted. */
    '/marks': async (email) => {
      const user = await db.collection('users').findOne({ email });
      const own = async (name) =>
        (await db.collection(name).find({ user_id: user._id }).toArray()).map(({ _id: id }) => String(id));
      const ids = await Promise.all(
        ['debates', 'debate_turns', 'debate_evaluations', 'repairs', 'recordings', 'data_requests'].map(own),
      );
      const files = await db.collection('recordings').find({ user_id: user._id }).toArray();
      return { marks: [email, String(user._id), ...ids.flat(), ...files.map(({ object_key: key }) => key)] };
    },
    /** Where any of these marks is still found: database, memory of the model and storage. Counts per place. */
    '/leftovers': async (_email, params) => {
      const marks = JSON.parse(params.get('marks'));
      const has = (text) => marks.some((mark) => text.includes(mark));
      const found = {};
      const count = (place) => (found[place] = (found[place] ?? 0) + 1);
      for (const store of [db, checkpoints])
        for (const { name } of await store.db.listCollections().toArray())
          for await (const row of store.collection(name).find()) if (has(JSON.stringify(row))) count(name);
      for (const key of storage.objects.keys()) if (has(key)) count('storage');
      return { found };
    },
    /** Is this file still in the storage? */
    '/stored': async (_email, params) => ({ stored: storage.objects.has(params.get('key')) }),
    /** The newest debate of this person runs, whatever its mode is. */
    '/run-debate': async (email) => {
      const newest = await newestOf(email);
      await db
        .collection('debates')
        .updateOne({ _id: newest._id }, { $set: { status: 'active', started_at: new Date() }, $inc: { version: 1 } });
    },
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const action = req.method === 'POST' && actions[url.pathname];
    const answer = action && (await action(url.searchParams.get('email'), url.searchParams));
    if (!answer) res.writeHead(action ? 204 : 404).end();
    else res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
  });
  await new Promise((done) => server.listen(port, '127.0.0.1', () => done(undefined)));
  return {
    async stop() {
      server.close();
      await maintenance.close();
      redis.disconnect();
      cache.disconnect();
      await db.close();
    },
  };
}
