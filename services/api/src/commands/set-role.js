/**
 * ADMIN-03: the first admin is made here, by somebody who can already reach the database. Never over the network.
 * Usage: npm run role -- person@example.com content_editor
 */
import { createAuditRepository } from '../modules/audit/repository.js';
import { ROLES } from '../modules/users/model.js';
import { createUserRepository } from '../modules/users/repository.js';
import { loadConfig } from '../platform/config.js';
import { connectDatabase, inTransaction } from '../platform/db.js';
import { newRequestId } from '../platform/ids.js';

/**
 * @param {import('mongoose').Connection} db
 * @param {string} email
 * @param {string} role
 * @returns {Promise<{from: string, to: string} | null>} Null when nobody has that address.
 */
export async function setRole(db, email, role) {
  if (!ROLES.includes(role)) throw new Error(`Choose one of these roles: ${ROLES.join(', ')}.`);
  const users = createUserRepository(db);
  const audit = createAuditRepository(db);
  const user = await users.findByEmail(email.trim().toLowerCase());
  if (!user) return null;
  await audit.model.createCollection();
  await inTransaction(db, async (session) => {
    await users.update(user._id, { role }, session);
    await audit.add(
      {
        actor_id: user._id,
        action: 'user.role_by_command',
        target_type: 'user',
        target_id: String(user._id),
        before: { role: user.role },
        after: { role },
        request_id: newRequestId(),
      },
      session,
    );
  });
  return { from: user.role, to: role };
}

if (process.argv[1]?.endsWith('set-role.js')) {
  const [email, role] = process.argv.slice(2);
  if (!email || !role) {
    process.stderr.write(`Usage: npm run role -- person@example.com <${ROLES.join(' | ')}>\n`);
    process.exit(1);
  }
  const config = loadConfig(process.env);
  const db = await connectDatabase(config.mongodbUri);
  try {
    const changed = await setRole(db, email, role);
    process.stdout.write(changed ? `Changed from ${changed.from} to ${changed.to}.\n` : 'Nobody has that address.\n');
    process.exitCode = changed ? 0 : 1;
  } finally {
    await db.close();
  }
}
