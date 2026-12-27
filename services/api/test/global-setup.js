import { startLocalInfra } from '../../../infra/scripts/local-infra.mjs';

/** Tests use real MongoDB and Redis. CI provides containers; anywhere else this starts local servers. */
export default async function setup(project) {
  if (process.env.TEST_MONGODB_URI && process.env.TEST_REDIS_URL) {
    project.provide('stores', { mongodbUri: process.env.TEST_MONGODB_URI, redisUrl: process.env.TEST_REDIS_URL });
    return undefined;
  }
  const infra = await startLocalInfra();
  project.provide('stores', { mongodbUri: infra.mongodbUri, redisUrl: infra.redisUrl });
  return infra.stop;
}
