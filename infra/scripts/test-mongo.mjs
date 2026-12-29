/** A real MongoDB for the Python tests. Prints its address and stops when its input closes. */
import { startMongo } from './local-infra.mjs';

const mongo = await startMongo();
process.stdout.write(`${mongo.getUri('tarq_checkpoints')}\n`);
process.stdin.resume();
process.stdin.on('end', () => mongo.stop().then(() => process.exit(0)));
