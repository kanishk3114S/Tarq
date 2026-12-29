import { useRead } from '../../app/useRead.js';

/** Everything a report or a replay stands on. Turns that were written have no transcript of their own. @param {string} id */
export function useReport(id) {
  const base = `/debates/${encodeURIComponent(id)}`;
  const debate = useRead(['debates', id], base);
  const over = Boolean(debate.data?.ended_at);
  const evaluation = useRead(['debates', id, 'evaluation'], `${base}/evaluation`, {
    enabled: over,
    // The comparison with the other side comes a little after the report.
    refetchInterval: ({ state }) => (state.data?.fairness?.status === 'running' ? 2000 : false),
  });
  const turns = useRead(['debates', id, 'turns'], `${base}/turns`, { enabled: over });
  const spoken =
    debate.data?.mode === 'solo' &&
    turns.data?.turns.findLast(({ participant, state }) => participant === 'user' && state !== 'cancelled')
      ?.input_type === 'voice';
  const transcript = useRead(['debates', id, 'transcript'], `${base}/transcript`, { enabled: spoken });
  const needed = [debate, evaluation, turns, ...(spoken ? [transcript] : [])];
  const failed = needed.find(({ isError }) => isError);
  return {
    /** The shape `Loaded` understands. */
    query: {
      data: needed.every(({ data }) => data !== undefined)
        ? {
            debate: debate.data,
            evaluation: evaluation.data,
            turns: turns.data.turns,
            transcript: spoken ? transcript.data : null,
          }
        : undefined,
      isError: Boolean(failed),
      error: failed?.error,
      isFetching: needed.some(({ isFetching }) => isFetching),
      refetch: () => needed.forEach((query) => query.isError && void query.refetch()),
    },
    debate,
  };
}
