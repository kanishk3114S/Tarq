import { trusted } from 'mongoose';
import { QUEUE_NAMES } from '../../platform/queues.js';

const RECENT_MS = 5 * 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const STATES = ['waiting', 'prioritized', 'delayed', 'active', 'failed'];

/**
 * What is true right now, asked for when somebody reads `/metrics` (OBS-03): queues, providers, reports and safety. Sums
 * over everybody, never one person.
 * @param {{db: import('mongoose').Connection, queues: any, spend: any, alerts: any, now?: () => number}} dependencies
 */
export function createGauges({ db, queues, spend, alerts, now = Date.now }) {
  const since = (ms) => ({ $match: { created_at: trusted({ $gte: new Date(now() - ms) }) } });

  async function queueGauges() {
    const all = await Promise.all(
      QUEUE_NAMES.map(async (queue) => {
        const [counts, [oldest]] = await Promise.all([
          queues[queue].getJobCounts(...STATES),
          queues[queue].getJobs(['waiting', 'prioritized'], 0, 0, true),
        ]);
        return [
          ...STATES.map((state) => ({ name: 'queue_jobs', labels: { queue, state }, value: counts[state] ?? 0 })),
          {
            name: 'queue_oldest_seconds',
            labels: { queue },
            value: oldest ? Math.max(0, Math.round((now() - oldest.timestamp) / 1000)) : 0,
          },
        ];
      }),
    );
    return all.flat();
  }

  async function providerGauges() {
    const rows = await db
      .collection('usage_events')
      .aggregate([
        since(RECENT_MS),
        {
          $group: {
            _id: { provider: '$provider', purpose: '$purpose' },
            calls: { $sum: 1 },
            failed: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } },
            latency: { $avg: '$latency_ms' },
            micros: { $sum: '$cost_micros' },
          },
        },
      ])
      .toArray();
    return rows.flatMap(({ _id: { provider, purpose }, calls, failed, latency, micros }) => {
      // A call that failed never said who made it.
      const labels = { provider: provider ?? 'unknown', purpose };
      return [
        { name: 'provider_calls_5m', labels, value: calls },
        { name: 'provider_failed_5m', labels, value: failed },
        { name: 'provider_latency_mean_ms_5m', labels, value: Math.round(latency ?? 0) },
        { name: 'provider_cost_usd_5m', labels, value: micros / 1e6 },
      ];
    });
  }

  async function outcomeGauges() {
    const [reports, safety] = await Promise.all([
      db
        .collection('debate_evaluations')
        .aggregate([since(DAY_MS), { $group: { _id: '$status', count: { $sum: 1 } } }])
        .toArray(),
      db
        .collection('debate_turns')
        .aggregate([
          since(DAY_MS),
          { $match: { 'safety_flags.0': { $exists: true } } },
          { $unwind: '$safety_flags' },
          { $group: { _id: '$safety_flags', count: { $sum: 1 } } },
        ])
        .toArray(),
    ]);
    return [
      ...reports.map(({ _id: status, count }) => ({ name: 'reports_1d', labels: { status }, value: count })),
      ...safety.map(({ _id: rule, count }) => ({ name: 'safety_triggers_1d', labels: { rule }, value: count })),
    ];
  }

  return async () => {
    const [queued, providers, outcomes, { spent, ratio }, open] = await Promise.all([
      queueGauges(),
      providerGauges(),
      outcomeGauges(),
      spend.today(),
      alerts.open(),
    ]);
    return [
      ...queued,
      ...providers,
      ...outcomes,
      { name: 'spend_today_inr', value: spent },
      { name: 'spend_today_ratio', value: Math.round(ratio * 1000) / 1000 },
      ...open.map((alert) => ({ name: 'alert_open', labels: { alert }, value: 1 })),
    ];
  };
}
