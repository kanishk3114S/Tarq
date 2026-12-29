import { useState } from 'react';
import { Link } from 'react-router';
import { useSession } from '../../app/session-context.js';
import { useRead } from '../../app/useRead.js';
import { Button } from '../../components/ui/Button.jsx';
import { Badge, EmptyState } from '../../components/ui/display.jsx';
import { Input } from '../../components/ui/Field.jsx';
import { Surface } from '../../components/ui/InteractiveSurface.jsx';
import { useToast } from '../../components/ui/Toast.jsx';
import { errorText } from '../../lib/errors.js';
import { useForm } from '../../lib/form.js';
import copy from '../../messages/admin.en.json';
import { Loaded } from '../settings/parts.jsx';
import { AdminPage } from './AdminPage.jsx';

const { users } = copy;
const TONES = { active: 'good', suspended: 'warn', deleting: 'bad' };
export const UserStatus = ({ status }) => (
  <span key={status} className="enter-pop inline-flex">
    <Badge tone={TONES[status]}>{users.status[status]}</Badge>
  </span>
);

/** Somebody who registered and never entered the code (AUTH-05). */
function Waiting({ email }) {
  const { session } = useSession();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await session.request('/admin/users/resend', { method: 'POST', body: { email } });
      toast({ tone: 'good', title: users.resent });
    } catch (error) {
      toast({ tone: 'bad', title: errorText(error) });
    }
    setBusy(false);
  };
  return (
    <EmptyState
      title={users.waiting}
      text={users.waitingText}
      action={
        <Button loading={busy} loadingLabel={users.sending} onClick={send}>
          {users.resend}
        </Button>
      }
    />
  );
}

function Results({ asked }) {
  const { session } = useSession();
  // Sent as a body, because an email address must never be part of an address.
  const query = useRead(['admin', 'users', 'search', asked], '', {
    queryFn: async ({ signal }) =>
      (await session.request('/admin/users/search', { method: 'POST', body: { q: asked }, signal })).data,
  });
  return (
    <Loaded query={query}>
      {({ users: found, waiting_for_code: waiting }) => {
        if (waiting) return <Waiting email={asked} />;
        if (!found.length) return <EmptyState title={users.empty} text={users.emptyText} />;
        return (
          <ul className="flex flex-col gap-3">
            {found.map((user) => (
              <Surface as="li" key={user.id} className="lift flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4">
                <div className="min-w-0 grow">
                  <Link
                    to={`/admin/users/${user.id}`}
                    className="text-18 font-medium break-words before:absolute before:inset-0 before:rounded-panel"
                  >
                    {user.username}
                  </Link>
                  <p className="text-14 break-words text-muted">{user.email}</p>
                </div>
                <UserStatus status={user.status} />
              </Surface>
            ))}
          </ul>
        );
      }}
    </Loaded>
  );
}

function Search() {
  const [asked, setAsked] = useState('');
  const { busy, field, form } = useForm({
    initial: { q: '' },
    rules: { q: (value) => (value.trim().length < 3 ? users.short : undefined) },
    onSubmit: async ({ q }) => setAsked(q.trim()),
  });
  return (
    <>
      <form
        {...form}
        role="search"
        className="glass rim grid items-end gap-4 rounded-panel p-5 shadow-panel sm:grid-cols-[minmax(0,1fr)_auto] sm:p-6"
      >
        <Input {...field('q')} label={users.search} type="search" maxLength={254} autoComplete="off" />
        <Button type="submit" variant="secondary" loading={busy}>
          {users.find}
        </Button>
      </form>
      {asked && (
        <div aria-live="polite" className="mt-6">
          <Results key={asked} asked={asked} />
        </div>
      )}
    </>
  );
}

export default function UsersPage() {
  return (
    <AdminPage area="users" title={users.title} text={users.text} narrow>
      {() => <Search />}
    </AdminPage>
  );
}
