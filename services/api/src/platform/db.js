import mongoose from 'mongoose';

const TIMEOUT_MS = 5000;

mongoose.set('strictQuery', 'throw');
mongoose.set('sanitizeFilter', true);

/**
 * Open the application database. Transactions need a replica set, so a standalone server is refused.
 * @param {string} uri
 */
export async function connectDatabase(uri, { maxPoolSize = 10 } = {}) {
  const connection = await mongoose
    .createConnection(uri, { serverSelectionTimeoutMS: TIMEOUT_MS, autoIndex: false, maxPoolSize })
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

/**
 * Run `work` in one transaction and return its result. It may run again after a conflict, so it must only write here.
 * @template T
 * @param {import('mongoose').Connection} connection
 * @param {(session: import('mongoose').ClientSession) => Promise<T>} work
 * @returns {Promise<T>}
 */
export async function inTransaction(connection, work) {
  const session = await connection.startSession();
  try {
    return await session.withTransaction(() => work(session));
  } finally {
    await session.endSession();
  }
}

/** @param {any} error @param {string} index Name of the unique index. */
export const isDuplicate = (error, index) =>
  error?.code === 11000 && String(error.message ?? '').includes(`index: ${index} `);
