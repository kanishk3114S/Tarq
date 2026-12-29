import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Popover } from 'radix-ui';
import { useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { useSession } from '../../app/session-context.js';
import { Sheet } from '../../components/ui/overlays.jsx';
import { useToast } from '../../components/ui/Toast.jsx';
import { errorText } from '../../lib/errors.js';
import { dayAndTime, fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import publicMessages from '../../messages/en.json';
import { Loaded } from '../settings/parts.jsx';

const { inbox: copy } = messages;
const wide = globalThis.matchMedia?.('(min-width: 48rem)');
const watchWidth = (notify) => {
  wide?.addEventListener('change', notify);
  return () => wide?.removeEventListener('change', notify);
};
const useIsWide = () => useSyncExternalStore(watchWidth, () => wide?.matches ?? true);

const PLACES = {
  report_ready: ({ debate_id: id }) => `/app/debate/${id}/report`,
  report_not_scored: ({ debate_id: id }) => `/app/debate/${id}`,
  report_failed: ({ debate_id: id }) => `/app/debate/${id}/report`,
  streak_reminder: () => '/app/daily',
  weekly_progress: () => '/app/progress',
  export_ready: () => '/app/settings/privacy',
};
const placeOf = (row) => (PLACES[row.type] ?? (() => '/app/settings/security'))(row);

/** Read here first and on the server a moment later. When that fails, the old state comes back. */
function useMarkRead() {
  const { session } = useSession();
  const queries = useQueryClient();
  const toast = useToast();
  const key = ['notifications'];
  return useMutation({
    mutationFn: async (body) => (await session.request('/notifications/read', { method: 'POST', body })).data,
    onMutate: async ({ ids, all }) => {
      await queries.cancelQueries({ queryKey: key });
      const before = queries.getQueryData(key);
      if (before) {
        const rows = before.notifications.map((row) => (all || ids.includes(row.id) ? { ...row, read: true } : row));
        const changed = before.notifications.filter((row, index) => row.read !== rows[index].read).length;
        queries.setQueryData(key, { unread: all ? 0 : Math.max(0, before.unread - changed), notifications: rows });
      }
      return { before };
    },
    onSuccess: (data) => queries.setQueryData(key, data),
    onError: (error, _body, context) => {
      if (context?.before) queries.setQueryData(key, context.before);
      toast({ tone: 'bad', title: copy.failed, text: errorText(error) });
    },
  });
}

function Message({ row, onOpen }) {
  const { title, one, text } = copy.types[row.type];
  return (
    <li>
      <Link
        to={placeOf(row)}
        onClick={() => onOpen(row)}
        className="motion-press grid grid-cols-[0.5rem_minmax(0,1fr)] gap-x-3 rounded-inner px-3 py-3 hover:bg-lit"
      >
        <span aria-hidden="true" className={`mt-2 size-2 rounded-full ${row.read ? '' : 'bg-text'}`} />
        <span className="min-w-0">
          <span className={`block text-16 ${row.read ? 'text-muted' : 'font-medium'}`}>
            {fill(row.count === 1 && one ? one : title, { count: row.count ?? 0 })}
            {!row.read && <span className="sr-only">, {copy.unread}</span>}
          </span>
          {(row.title || text) && (
            <span className="mt-1 line-clamp-2 block break-words text-14 text-muted">{row.title ?? text}</span>
          )}
          <time dateTime={row.created_at} className="mt-1 block text-12 text-muted">
            {dayAndTime(row.created_at)}
          </time>
        </span>
      </Link>
    </li>
  );
}

function List({ query, onDone }) {
  const read = useMarkRead();
  const open = (row) => {
    if (!row.read) read.mutate({ ids: [row.id] });
    onDone();
  };
  return (
    <Loaded query={query}>
      {({ notifications: rows, unread }) =>
        rows.length === 0 ? (
          <div className="px-3 pb-4 pt-2">
            <p className="text-16">{copy.empty}</p>
            <p className="mt-1 text-14 text-muted">{copy.emptyText}</p>
          </div>
        ) : (
          <>
            <ul className="flex flex-col">
              {rows.map((row) => (
                <Message key={row.id} row={row} onOpen={open} />
              ))}
            </ul>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => read.mutate({ all: true })}
                className="link mx-3 inline-flex min-h-touch items-center text-14"
              >
                {copy.readAll}
              </button>
            )}
          </>
        )
      }
    </Loaded>
  );
}

const Settings = ({ onDone }) => (
  <Link
    to="/app/settings/notifications"
    onClick={onDone}
    className="link inline-flex min-h-touch items-center text-14 text-muted"
  >
    {copy.settings}
  </Link>
);

/** Beside the bell where there is room, and a sheet from the bottom on a phone. */
export default function Inbox({ open, onOpenChange, button, query }) {
  const isWide = useIsWide();
  const done = () => onOpenChange(false);
  if (!isWide) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange} title={copy.title} closeLabel={publicMessages.common.close}>
        <div className="-mx-3 mt-4">
          <List query={query} onDone={done} />
        </div>
        <Settings onDone={done} />
      </Sheet>
    );
  }
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Anchor virtualRef={button} />
      <Popover.Portal>
        <Popover.Content
          aria-label={copy.title}
          align="end"
          sideOffset={8}
          collisionPadding={16}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            button.current?.focus();
          }}
          // The bell closes it by itself. Closing it here as well would open it again.
          onInteractOutside={(event) => {
            if (button.current?.contains(/** @type {Node} */ (event.target))) event.preventDefault();
          }}
          className="enter-fade z-dialog flex max-h-(--radix-popover-content-available-height) w-turn flex-col rounded-panel border border-rim bg-raised shadow-float outline-none"
        >
          <div className="flex items-center justify-between gap-4 px-5 pt-4">
            <h2 className="display text-20">{copy.title}</h2>
            <Settings onDone={done} />
          </div>
          <div className="min-h-0 grow overflow-y-auto overscroll-contain p-2">
            <List query={query} onDone={done} />
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
