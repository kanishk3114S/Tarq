/**
 * Fires every alert once with made-up numbers and lets it end again, without a database and without sending anything.
 * It proves that each rule opens above its limit, stays quiet at it, is told once, and has a runbook to follow.
 * Usage: npm run alerts:drill
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createAlerts } from '../../services/api/src/modules/alerts/service.js';
import { renderEmail } from '../../services/api/src/modules/email/templates.js';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/** @returns {Promise<{key: string, over: number, tried: number, urgency: string, subject: string | null, problems: string[]}[]>} */
export async function drill() {
  const rules = JSON.parse(read('config/alerts.json'));
  const runbook = read('docs/runbooks/alerts.md');
  const open = new Map();
  const redis = {
    hgetall: async () => Object.fromEntries(open),
    hset: async (_key, name, value) => open.set(name, String(value)),
    hdel: async (_key, name) => open.delete(name),
  };
  const sent = [];
  const logged = [];
  const log = (line) => logged.push(line);
  const alerts = createAlerts({
    redis,
    rules,
    to: 'oncall@example.test',
    mailer: { notify: async (message) => sent.push(message) },
    logger: { error: log, info: log },
  });
  const quiet = Object.fromEntries(rules.rules.map(({ key }) => [key, 0]));
  const rows = [];
  for (const { key, over, urgency } of rules.rules) {
    const problems = [];
    const expect = (is, problem) => is || problems.push(problem);
    const tried = Math.round((over + (over < 1 ? 0.01 : 1)) * 100) / 100;
    sent.length = 0;
    logged.length = 0;
    await alerts.check('req_drill', { ...quiet, [key]: over });
    expect(sent.length === 0, 'fired at its limit');
    await alerts.check('req_drill', { ...quiet, [key]: tried });
    await alerts.check('req_drill', { ...quiet, [key]: tried });
    expect(sent.length === 1 && sent[0].data.alert === key, `told ${sent.length} times instead of once`);
    const subject = sent[0] ? renderEmail(sent[0]).subject : null;
    await alerts.check('req_drill', quiet);
    expect(sent.at(-1)?.data.state === 'over', 'did not say that it is over');
    expect(logged.length === 2, 'is not in the log');
    expect(runbook.includes(`\n## ${key}\n`), 'has no runbook in docs/runbooks/alerts.md');
    rows.push({ key, over, tried, urgency, subject, problems });
  }
  return rows;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const rows = await drill();
  for (const { key, over, tried, urgency, problems } of rows) {
    const result = problems.length ? `FAILED: ${problems.join(', ')}` : 'ok';
    process.stdout.write(
      `${key.padEnd(26)} limit ${String(over).padEnd(6)} tried ${String(tried).padEnd(6)} ${urgency.padEnd(9)} ${result}\n`,
    );
  }
  const failed = rows.filter(({ problems }) => problems.length).length;
  process.stdout.write(`Alert drill: ${rows.length - failed} of ${rows.length} work. Nothing was sent.\n`);
  process.exitCode = failed ? 1 : 0;
}
