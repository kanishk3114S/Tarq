import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSession } from '../../app/session-context.js';
import { useToast } from '../../components/ui/Toast.jsx';
import { errorText } from '../../lib/errors.js';
import { createKeys } from '../../lib/once.js';
import { markStarted, unlockDeviceVoice } from '../../lib/reply-player.js';
import messages from '../../messages/app.en.json';
import { useRefreshDebates } from './useSetup.js';

const { debate: copy } = messages;

/** Start, pause, go on, end and discard one debate. The page shows the state the server answered with. */
export function useDebateActions(debate) {
  const { session } = useSession();
  const queries = useQueryClient();
  const refresh = useRefreshDebates();
  const [busy, setBusy] = useState('');
  const [failure, setFailure] = useState(/** @type {any} */ (null));
  const [keys] = useState(createKeys);
  const run = async (name, work) => {
    if (busy) return null;
    setBusy(name);
    setFailure(null);
    try {
      return await work();
    } catch (error) {
      setFailure(error);
      return null;
    } finally {
      setBusy('');
    }
  };
  const keyed = async (action, body) => {
    const idempotencyKey = keys.for([debate.id, action, body]);
    const path = `/debates/${debate.id}/${action}`;
    const { data } = await session.request(path, { method: 'POST', body, idempotencyKey });
    keys.done();
    return data;
  };
  return {
    busy,
    failure,
    /** @param {'start' | 'pause' | 'resume' | 'end' | 'cancel'} action */
    act: (action) => {
      if (action === 'start') {
        // In the tap itself, because the opponent speaks before there is another one (DUO-15).
        unlockDeviceVoice();
        markStarted(debate.id);
      }
      return run(action, async () => {
        const data = await keyed(action, { version: debate.version });
        queries.setQueryData(['debates', debate.id], data);
        await refresh();
        return data;
      });
    },
    /** A new setup like this one. @param {boolean} other From the other side. */
    repeat: (other) =>
      run(other ? 'other' : 'again', async () => {
        const data = await keyed('repeat', { switch_side: other });
        await refresh();
        return data;
      }),
  };
}

/** Delete a debate and offer to take it back for ten seconds (HIST-04). */
export function useDeleteDebate() {
  const { session } = useSession();
  const queries = useQueryClient();
  const refresh = useRefreshDebates();
  const toast = useToast();
  return async (id) => {
    const { data } = await session.request(`/debates/${id}`, { method: 'DELETE' });
    queries.removeQueries({ queryKey: ['debates', id] });
    await refresh();
    const undo = async () => {
      try {
        await session.request(`/debates/${id}/restore`, { method: 'POST' });
        await refresh();
        toast({ tone: 'good', title: copy.restored });
      } catch (error) {
        const late = /** @type {any} */ (error).code === 'NOT_FOUND';
        toast({ tone: 'bad', title: late ? copy.tooLate : errorText(error) });
      }
    };
    toast({
      title: copy.deleted,
      seconds: Math.max(5, Math.round((new Date(data.undo_until).getTime() - Date.now()) / 1000)),
      action: { label: copy.undo, hint: copy.undoHint, run: undo },
    });
  };
}
