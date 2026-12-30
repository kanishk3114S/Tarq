import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSession } from '../../app/session-context.js';
import { createKeys } from '../../lib/once.js';
import { markStarted, unlockDeviceVoice } from '../../lib/reply-player.js';

/** What the lists show is old after any change to a debate. */
export function useRefreshDebates() {
  const queries = useQueryClient();
  return () =>
    Promise.all(
      [['debates'], ['dashboard'], ['quota'], ['setup']].map((queryKey) => queries.invalidateQueries({ queryKey })),
    );
}

/** The choices of each mode are kept apart, so looking at another mode loses nothing. */
export function useChoices(defaults) {
  const [edits, setEdits] = useState(/** @type {Record<string, any>} */ ({}));
  return {
    of(mode) {
      const { config, ...rest } = edits[mode] ?? {};
      return { ...defaults[mode], ...rest, config: { ...defaults[mode].config, ...config } };
    },
    change: (mode, { config, ...rest }) =>
      setEdits((all) => ({
        ...all,
        [mode]: { ...all[mode], ...rest, config: { ...all[mode]?.config, ...config } },
      })),
  };
}

/** Save a new setup, or change one that has not started, and start it when its mode is open. */
export function useSaveSetup() {
  const { session } = useSession();
  const refresh = useRefreshDebates();
  const [keys] = useState(createKeys);
  const [starts] = useState(createKeys);
  return async ({ draft, body, start }) => {
    // The opponent speaks first, before there is another tap.
    if (start) unlockDeviceVoice();
    const changes = { ...body };
    delete changes.mode;
    const { data: saved } = draft
      ? await session.request(`/debates/${draft.id}`, { method: 'PATCH', body: { version: draft.version, ...changes } })
      : await session.request('/debates', { method: 'POST', body, idempotencyKey: keys.for(body) });
    if (start && saved.status === 'draft') {
      const asked = { version: saved.version };
      markStarted(saved.id);
      await session.request(`/debates/${saved.id}/start`, {
        method: 'POST',
        body: asked,
        idempotencyKey: starts.for([saved.id, asked]),
      });
      starts.done();
    }
    keys.done();
    await refresh();
    return saved.id;
  };
}
