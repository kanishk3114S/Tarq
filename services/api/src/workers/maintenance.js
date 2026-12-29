import { newRequestId } from '../platform/ids.js';

/** Runs every minute: closes work whose worker died (TURN-06), moves idle debates on (LIFE-02) and starts deletions that are due (PRD 53.5). */
export async function process({ container }) {
  await container.skeleton.sweep();
  await container.sweepRooms(newRequestId());
  await container.sweepDebates(newRequestId());
  await container.account.queueDueDeletions(newRequestId());
}
