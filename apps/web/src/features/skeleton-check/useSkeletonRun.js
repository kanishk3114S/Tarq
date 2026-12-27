import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { createApi } from '../../lib/api.js';
import { readWebConfig } from '../../lib/config.js';
import { followEvents } from '../../lib/sse-client.js';

export const initialRun = {
  job: null,
  sentences: [],
  stage: null,
  events: [],
  status: 'idle',
  requestId: null,
  error: null,
  starting: false,
  done: false,
};

/** Every state the page can show comes from here, so replays and repeats cannot corrupt it. */
export function reduceRun(run, action) {
  switch (action.type) {
    case 'starting':
      return { ...initialRun, starting: true };
    case 'started':
      return { ...run, starting: false, job: action.job.job_id, requestId: action.requestId };
    case 'failed-to-start':
      return {
        ...run,
        starting: false,
        error: { code: action.error.code, message: action.error.message, start: true },
        requestId: action.error.requestId,
      };
    case 'status':
      return { ...run, status: action.status };
    case 'lost':
      return { ...run, error: { code: `HTTP ${action.status}`, lost: true }, requestId: action.requestId };
    case 'event': {
      const { id, event, data } = action.event;
      const next = {
        ...run,
        events: [
          ...run.events.slice(-49),
          {
            id,
            event,
            detail: event === 'reply.delta' ? data.text : (data.stage ?? data.code ?? data.job?.status ?? ''),
          },
        ],
      };
      if (event === 'state')
        return {
          ...next,
          sentences: data.job.sentences,
          // Someone who connects late missed the stage event, so the state has to say it.
          stage: data.job.status === 'running' ? 'generating_response' : run.stage,
          done: data.job.status === 'completed',
          error: data.job.status === 'failed' ? { code: data.job.error_code } : null,
        };
      if (event === 'turn.stage') return { ...next, stage: data.stage };
      if (event === 'reply.delta') {
        return {
          ...next,
          sentences: [
            ...run.sentences.filter(({ index }) => index !== data.index),
            { index: data.index, text: data.text },
          ].sort((a, b) => a.index - b.index),
        };
      }
      if (event === 'turn.failed') return { ...next, error: { code: data.code } };
      return { ...next, done: event === 'done' };
    }
    default:
      throw new Error(`Unknown action ${action.type}`);
  }
}

const isTerminal = ({ event, data }) =>
  event === 'done' ||
  event === 'turn.failed' ||
  (event === 'state' && ['completed', 'failed'].includes(data.job.status));

export function useSkeletonRun() {
  const { baseUrl, api } = useMemo(() => {
    const { apiBaseUrl } = readWebConfig(import.meta.env);
    return { baseUrl: apiBaseUrl, api: createApi({ baseUrl: apiBaseUrl }) };
  }, []);
  const [run, dispatch] = useReducer(reduceRun, initialRun);
  const stream = useRef(/** @type {ReturnType<typeof followEvents> | null} */ (null));
  useEffect(() => () => stream.current?.close(), []);

  const start = useCallback(
    async (pace) => {
      stream.current?.close();
      dispatch({ type: 'starting' });
      try {
        const { data: job, requestId } = await api.request('/skeleton/jobs', {
          method: 'POST',
          body: { pace },
          idempotencyKey: crypto.randomUUID(),
        });
        dispatch({ type: 'started', job, requestId });
        const path = `/skeleton/jobs/${job.job_id}`;
        stream.current = followEvents({
          url: `${baseUrl}${path}/events`,
          isTerminal,
          onEvent: (event) => dispatch({ type: 'event', event }),
          onStatus: (status) => dispatch({ type: 'status', status }),
          onFatal: (failure) => dispatch({ type: 'lost', ...failure }),
          poll: async (signal) => ({ event: 'state', data: { job: (await api.request(path, { signal })).data } }),
        });
      } catch (error) {
        dispatch({ type: 'failed-to-start', error });
      }
    },
    [api, baseUrl],
  );
  return { run, start, drop: () => stream.current?.drop() };
}
