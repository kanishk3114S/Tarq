import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useRead } from '../../app/useRead.js';
import { useSession } from '../../app/session-context.js';
import { SpinnerIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { errorText } from '../../lib/errors.js';
import { dayAndTime, fileSize, fill } from '../../lib/format.js';
import { createKeys } from '../../lib/once.js';
import messages from '../../messages/app.en.json';
import { useConfirmed } from '../account/ConfirmIdentity.jsx';
import { FormError } from '../account/fields.jsx';
import { Group, Loaded } from './parts.jsx';

const copy = messages.settings.export;
const KEY = ['export'];
const LOOK_AGAIN_MS = 4000;

/** What the newest copy is like now, in words. */
function State({ latest }) {
  if (latest?.status === 'preparing')
    return (
      <p className="flex items-center gap-3">
        <SpinnerIcon className="size-5 shrink-0 spin-slow text-accent" />
        {copy.preparing}
      </p>
    );
  if (latest?.status === 'ready')
    return (
      <>
        <p className="font-medium">
          {fill(copy.ready, { size: fileSize(latest.size_bytes), until: dayAndTime(latest.expires_at) })}
        </p>
        {latest.recordings_left_out > 0 && (
          <p className="mt-1 text-14 text-muted">{fill(copy.leftOut, { count: latest.recordings_left_out })}</p>
        )}
      </>
    );
  if (latest?.status === 'failed') return <p>{copy.failed}</p>;
  if (latest?.status === 'expired') return <p className="text-muted">{copy.expired}</p>;
  return null;
}

/** A copy of everything: asked for here, made in the background, downloaded here (PRD 53.4). */
export function ExportData() {
  const { session } = useSession();
  const queries = useQueryClient();
  const confirmed = useConfirmed();
  const [keys] = useState(createKeys);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const query = useRead(KEY, '/users/me/export', {
    refetchInterval: ({ state }) => (state.data?.latest?.status === 'preparing' ? LOOK_AGAIN_MS : false),
    refetchOnWindowFocus: true,
  });

  const run = async (work) => {
    setBusy(true);
    setProblem('');
    try {
      await confirmed(work);
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
      await queries.invalidateQueries({ queryKey: KEY });
    }
  };
  const ask = () =>
    run(async () => {
      const last = query.data?.latest?.id ?? '';
      await session.request('/users/me/export', { method: 'POST', idempotencyKey: keys.for([last]) });
    });
  const download = (id) =>
    run(async () => {
      const { data } = await session.request(`/users/me/export/${id}/download`);
      // The storage answers with a file to save, so this page stays where it is.
      window.location.assign(data.url);
    });

  return (
    <Group title={copy.title} text={copy.text}>
      <Loaded query={query}>
        {({ latest, next_at: nextAt }) => (
          <div className="flex flex-col items-start gap-5">
            <div role="status" className="empty:hidden">
              <State latest={latest} />
            </div>
            <FormError>{problem}</FormError>
            {latest?.status === 'ready' && (
              <Button
                variant="secondary"
                loading={busy}
                loadingLabel={copy.opening}
                onClick={() => download(latest.id)}
              >
                {copy.download}
              </Button>
            )}
            {latest?.status !== 'preparing' && !nextAt && (
              <Button variant="secondary" loading={busy} loadingLabel={copy.asking} onClick={ask}>
                {latest ? copy.again : copy.ask}
              </Button>
            )}
            {latest?.status !== 'preparing' && nextAt && (
              <p className="text-14 text-muted">{fill(copy.next, { at: dayAndTime(nextAt) })}</p>
            )}
          </div>
        )}
      </Loaded>
    </Group>
  );
}
