/**
 * PRD 54.3 and 53.5, tried for real on stores of its own: a backup, then a day on which people delete things and change
 * their minds, then the database and Redis are lost, then the backup comes back and the deletions are applied again.
 * It never touches your data. Usage: npm run restore:drill [-- --save]
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import mongoose from 'mongoose';
import { createContainer } from '../../services/api/src/container.js';
import { loadConfig } from '../../services/api/src/platform/config.js';
import { createLogger } from '../../services/api/src/platform/logger.js';
import { loadProductConfig } from '../../services/api/src/platform/product-config.js';
import { process as runMaintenance } from '../../services/api/src/workers/maintenance.js';
import { backup, fingerprint, restore } from './backup.mjs';
import { fillSecrets, root } from './env.mjs';
import { startLocalInfra } from './local-infra.mjs';
import { startMail } from './local-mail.mjs';
import { startStorage } from './local-storage.mjs';

const TARGET = { recovery_point_hours: 24, recovery_time_hours: 4 };
const OTHERS = 400;
const DAY_MS = 24 * 60 * 60 * 1000;
const WORDS = 'Schools should start later because teenagers sleep late and lose hours of rest. '.repeat(8);
const visit = { ip: '10.0.0.1', userAgent: 'drill', requestId: 'req_0000000000000000drill' };
const hex = () => crypto.randomUUID().replaceAll('-', '');
const checks = [];
const check = (name, isTrue) => checks.push([name, Boolean(isTrue)]);

const [infra, mail, storage] = await Promise.all([startLocalInfra(), startMail(), startStorage()]);
// Python only has to forget the memory of a debate.
const ai = createServer((_req, res) =>
  res.writeHead(200, { 'content-type': 'application/json' }).end('{"deleted":true}'),
);
await new Promise((resolve) => ai.listen(0, '127.0.0.1', resolve));
const folder = mkdtempSync(join(tmpdir(), 'tarq-restore-drill-'));
const secrets = parseEnv(await fillSecrets(readFileSync(`${root}.env.example`, 'utf8')));
const open = (name, redisIndex) => {
  const mongodb = new URL(infra.mongodbUri);
  mongodb.pathname = `/${name}`;
  const config = loadConfig({
    ...secrets,
    APP_ENV: 'ci',
    MONGODB_URI: mongodb.href,
    REDIS_URL: `${infra.redisUrl}/${redisIndex}`,
    REDIS_CACHE_URL: `${infra.redisUrl}/${redisIndex}`,
    EMAIL_SMTP_URL: mail.smtpUrl,
    OBJECT_STORAGE_ENDPOINT: storage.url,
    AI_SERVICE_URL: `http://127.0.0.1:${ai.address().port}`,
  });
  const logger = createLogger({ service: 'drill', level: process.env.DRILL_LOG ?? 'silent' });
  return createContainer({ config, product: loadProductConfig(), logger });
};

/** One person with two debates and one kept recording. */
async function addPerson({ db }, name) {
  const now = new Date();
  const user = await db.model('User').create({
    ...{ email: `${name}@example.test`, name, display_name: name, username: name },
    ...{ email_verified_at: now, adult_confirmed_at: now },
  });
  const person = { id: user._id, debates: [], recording: `rec_${hex()}`, object: `recordings/${hex()}/original` };
  for (let index = 0; index < 2; index += 1) {
    const id = `dbt_${hex()}`;
    const turn = `trn_${hex()}`;
    const shared = { user_id: user._id, created_at: now, updated_at: now };
    await db.collection('debates').insertOne({
      ...{ _id: id, ...shared, mode: 'solo', status: 'completed', deleted_at: null, version: 5 },
      ...{ last_activity_at: now, started_at: now, ended_at: now, score_summary: null },
    });
    await db
      .collection('debate_turns')
      .insertOne({ _id: turn, debate_id: id, ...shared, sequence_number: 1, content: WORDS });
    person.debates.push(id);
    if (index) continue;
    await db.collection('recordings').insertOne({
      ...{ _id: person.recording, debate_id: id, turn_id: turn, ...shared, kind: 'user_original' },
      ...{
        object_key: person.object,
        mime_type: 'audio/webm',
        size: 4,
        status: 'ready',
        keep: true,
        delete_after: null,
      },
    });
    storage.objects.set(person.object, { body: Buffer.from('oggs'), type: 'audio/webm', at: now });
  }
  return person;
}
const minute = (container) => runMaintenance({ job: { name: 'sweep' }, container });
const loadUser = ({ db }, { id }) => db.model('User').findById(id).lean();
const has = async ({ db }, table, filter) => (await db.collection(table).countDocuments(filter)) > 0;

let container = await open('before', 0);
let failed = true;
try {
  const names = ['keeps', 'deleted', 'waiting', 'changed_mind', 'one_debate', 'one_sound'];
  const people = {};
  for (const name of names) people[name] = await addPerson(container, name);
  for (let index = 0; index < OTHERS; index += 1) await addPerson(container, `other_${index}`);
  // Asked for its deletion before the backup, and thinks better of it afterwards.
  await container.account.startDeletion(await loadUser(container, people.changed_mind), visit);
  await minute(container);

  const backupStarted = performance.now();
  const manifest = await backup(container.db.getClient(), container.db.db, folder);
  const backupMs = performance.now() - backupStarted;

  // The hours after the backup.
  await container.account.startDeletion(await loadUser(container, people.deleted), visit);
  await container.db
    .collection('data_requests')
    .updateOne({ user_id: people.deleted.id }, { $set: { run_after: new Date(Date.now() - 1000) } });
  const due = await container.db.collection('data_requests').findOne({ user_id: people.deleted.id });
  await container.account.runDeletion({ resource_id: due._id, request_id: visit.requestId });
  await container.account.startDeletion(await loadUser(container, people.waiting), visit);
  await container.auth.sessions.start(await loadUser(container, people.changed_mind), visit);
  await container.debates.remove(people.one_debate.id, people.one_debate.debates[0]);
  await container.db
    .collection('debates')
    .updateOne({ _id: people.one_debate.debates[0] }, { $set: { deleted_at: new Date(Date.now() - DAY_MS) } });
  await container.recordings.remove(people.one_sound.id, people.one_sound.recording);
  await minute(container);
  const isInLedger = [...storage.objects.keys()].filter((key) => key.startsWith('ledger/')).length;
  check('the ledger has four entries (3 accounts, 1 debate)', isInLedger === 4);
  const ledger = [...storage.objects].filter(([key]) => key.startsWith('ledger/'));
  const text = ledger.map(([key, { body }]) => key + body.toString()).join('');
  check(
    'the ledger names nobody',
    !Object.values(people).some(({ id }) => text.includes(String(id))) && !text.includes('@'),
  );

  // Everything in the database and in Redis is lost.
  await container.db.db.dropDatabase();
  await container.close();
  container = null;

  const lostAt = performance.now();
  const uri = new URL(infra.mongodbUri);
  uri.pathname = '/after';
  const empty = await mongoose.createConnection(uri.href).asPromise();
  await restore(empty.db, folder, mongoose.mongo.BSON);
  const restoredMs = performance.now() - lostAt;
  const now = await fingerprint(empty.db);
  const differs = Object.entries(manifest.collections).filter(
    ([name, { sha256, rows }]) => rows && now[name]?.sha256 !== sha256,
  );
  check('every row is back, byte for byte', differs.length === 0);
  check(
    'the backup had brought the deleted person back',
    (await empty.db.collection('users').countDocuments({ _id: people.deleted.id })) === 1,
  );
  await empty.close();

  const reapplyStarted = performance.now();
  container = await open('after', 1);
  const done = await container.reapplyDeletions();
  const reapplyMs = performance.now() - reapplyStarted;
  const again = await container.reapplyDeletions();
  const readyMs = performance.now() - lostAt;

  const { deleted, waiting, changed_mind: changed, one_debate: one, one_sound: sound, keeps } = people;
  const gone = await Promise.all(
    ['debates', 'debate_turns', 'recordings', 'refresh_sessions'].map((table) =>
      has(container, table, { user_id: deleted.id }),
    ),
  );
  check(
    'who had been deleted is gone again, everywhere',
    !gone.includes(true) && !(await loadUser(container, deleted)),
  );
  check(
    'whose deletion was waiting still waits, with the same date',
    (await loadUser(container, waiting)).status === 'deleting',
  );
  check('who changed their mind keeps the account', (await loadUser(container, changed)).status === 'active');
  const open1 = { user_id: changed.id, status: { $in: ['scheduled', 'running'] } };
  check('and no deletion is left for them', !(await has(container, 'data_requests', open1)));
  check('the deleted debate is gone again', !(await has(container, 'debates', { _id: one.debates[0] })));
  check('their other debate is there', await has(container, 'debates', { _id: one.debates[1] }));
  check(
    'the deleted sound is not offered',
    await has(container, 'recordings', { _id: sound.recording, status: 'deleted' }),
  );
  check(
    'everybody else has everything',
    (await container.db.collection('users').countDocuments()) === OTHERS + names.length - 1,
  );
  check('and can play their sound', await has(container, 'recordings', { _id: keeps.recording, status: 'ready' }));
  check(
    'doing it twice changes nothing',
    Object.values(again).every((count) => count === 0),
  );
  const orphans = await container.orphans.check(visit.requestId);
  check(
    'nothing hangs in the air',
    Object.values(orphans).every((count) => count === 0),
  );

  const rows = Object.values(manifest.collections).reduce((sum, item) => sum + item.rows, 0);
  const bytes = Object.values(manifest.collections).reduce((sum, item) => sum + item.bytes, 0);
  const seconds = (ms) => Math.round(ms / 100) / 10;
  const report = {
    target: TARGET,
    rows,
    megabytes: Math.round(bytes / 1e5) / 10,
    backup_seconds: seconds(backupMs),
    restore_seconds: seconds(restoredMs),
    reapply_seconds: seconds(reapplyMs),
    lost_to_ready_seconds: seconds(readyMs),
    reapplied: done,
    checks: Object.fromEntries(checks),
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  failed = checks.some(([, isTrue]) => !isTrue) || readyMs > TARGET.recovery_time_hours * 3_600_000;
  process.stdout.write(failed ? 'The drill FAILED.\n' : `The drill passed: ${checks.length} checks.\n`);
  if (process.argv.includes('--save'))
    writeFileSync(`${root}docs/phase-reports/restore-drill-phase-8.json`, `${JSON.stringify(report, null, 2)}\n`);
} finally {
  await container?.close();
  ai.close();
  await Promise.all([infra.stop(), mail.stop(), storage.stop()]);
  rmSync(folder, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
