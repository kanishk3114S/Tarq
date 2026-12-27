import mongoose from 'mongoose';

const TIMEOUT_MS = 5000;

mongoose.set('strictQuery', 'throw');
mongoose.set('sanitizeFilter', true);

/**
 * Open the application database. Transactions need a replica set, so a standalone server is refused.
 * @param {string} uri
 */
export async function connectDatabase(uri) {
  const connection = await mongoose
    .createConnection(uri, { serverSelectionTimeoutMS: TIMEOUT_MS, autoIndex: false })
    .asPromise();
  const hello = await connection.db.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid') {
    await connection.close();
    throw new Error('MongoDB must run as a replica set, because the outbox needs transactions (JOB-06).');
  }
  return connection;
}

/** @param {import('mongoose').Connection} connection */
export async function pingDatabase(connection) {
  await connection.db.admin().command({ ping: 1 }, { timeoutMS: 2000 });
}
