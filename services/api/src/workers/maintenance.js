import { newRequestId } from '../platform/ids.js';

const JOBS = {
  /** Every minute: closes work whose worker died (TURN-06), moves idle debates on (LIFE-02), removes copies whose three days are over (PRD 53.4), starts deletions that are due (PRD 53.5) and sends emails that waited (NOTIF-01). */
  async sweep(container) {
    await container.skeleton.sweep();
    await container.sweepRooms(newRequestId());
    await container.sweepDebates(newRequestId());
    await container.exports.sweep();
    await container.ledger.note();
    await container.account.queueDueDeletions(newRequestId());
    await container.notifications.sweepEmails(newRequestId());
  },
  /** Every minute, on its own, so that work which is stuck cannot keep an alert quiet (PRD 55). */
  watch: (container) => container.alerts.check(newRequestId()),
  /** Every quarter of an hour: somewhere it has just become evening, or Monday morning (PRD 25). */
  remind: (container) => container.remind(),
  /** Every night (ANA-03). */
  'check-numbers': (container) => container.statistics.check(newRequestId()),
  /** Every Sunday night (PRD 53.5). */
  'check-orphans': async (container) => {
    await container.ledger.trim();
    await container.orphans.check(newRequestId());
  },
};

export const process = ({ job, container }) => JOBS[job.name](container);
