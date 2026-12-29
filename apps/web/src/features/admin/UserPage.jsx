import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useSession } from '../../app/session-context.js';
import { useRead } from '../../app/useRead.js';
import { Button } from '../../components/ui/Button.jsx';
import { counted, dayAndTime, fill, longDate } from '../../lib/format.js';
import copy from '../../messages/admin.en.json';
import messages from '../../messages/app.en.json';
import { Group, Loaded } from '../settings/parts.jsx';
import { AdminPage } from './AdminPage.jsx';
import { AskReason } from './AskReason.jsx';
import { UserStatus } from './UsersPage.jsx';
import { rupees } from './money.js';
import { useChange } from './useAdmin.js';

const { users, common } = copy;
const { fields } = users;

const Fact = ({ label, children }) => (
  <div className="grid gap-x-6 gap-y-1 sm:grid-cols-[12rem_minmax(0,1fr)]">
    <dt className="text-14 text-muted">{label}</dt>
    <dd className="text-16 break-words">{children}</dd>
  </div>
);
const yesNo = (value) => (value ? users.yes : users.no);

function Actions({ user }) {
  const change = useChange(['admin', 'users', user.id]);
  const [asking, setAsking] = useState(/** @type {'suspend' | 'unsuspend' | 'delete' | null} */ (null));
  const { user: me } = useSession();
  const possible = { active: ['suspend', 'delete'], suspended: ['unsuspend'], deleting: [] }[user.status];
  if (user.role === 'admin' || user.id === me.id) return <p className="text-14 text-muted">{users.unavailable}</p>;
  if (!possible.length) return <p className="text-14 text-muted">{users.ask.delete.text}</p>;
  return (
    <div className="flex flex-wrap gap-3">
      {possible.map((name) => (
        <Button key={name} variant={name === 'delete' ? 'destructive' : 'secondary'} onClick={() => setAsking(name)}>
          {users[name]}
        </Button>
      ))}
      {asking && (
        <AskReason
          open
          title={users.ask[asking].title}
          text={users.ask[asking].text}
          action={users[asking]}
          destructive={asking !== 'unsuspend'}
          onClose={() => setAsking(null)}
          onSend={async (reason) => {
            await change('POST', `/admin/users/${user.id}/action`, { action: asking, reason }, users.done[asking]);
            setAsking(null);
          }}
        />
      )}
    </div>
  );
}

const stateOf = ({ status, run_after: due }) =>
  fill(users.states[status] ?? users.states.other, { time: due ? dayAndTime(due) : '' });

function Person({ user }) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-4">
        <p className="display min-w-0 text-24 break-words">{user.username}</p>
        <UserStatus status={user.status} />
      </div>
      <Group title={users.account}>
        <dl className="flex flex-col gap-4">
          <Fact label={fields.email}>{user.email}</Fact>
          <Fact label={fields.id}>
            <code className="tabular text-14 select-all">{user.id}</code>
          </Fact>
          <Fact label={fields.role}>{users.roles[user.role]}</Fact>
          <Fact label={fields.joined}>{longDate(user.created_at)}</Fact>
          <Fact label={fields.verified}>{yesNo(user.email_verified)}</Fact>
          <Fact label={fields.active}>{user.last_active_at ? dayAndTime(user.last_active_at) : common.never}</Fact>
          <Fact label={fields.sessions}>{user.sessions}</Fact>
        </dl>
      </Group>
      <Group title={fill(users.recent, { days: user.recent_days })}>
        <dl className="flex flex-col gap-4">
          <Fact label={users.debates}>
            {Object.entries(user.debates)
              .map(([mode, count]) => `${messages.modes[mode]} ${count}`)
              .join(', ')}
          </Fact>
          <Fact label={users.failedReports}>{user.health.failed_reports}</Fact>
          {user.usage.map(({ purpose, cost_inr: cost, calls, unpriced }) => (
            <Fact key={purpose} label={users.purposes[purpose]}>
              {rupees(cost)}
              <span className="block text-14 text-muted">
                {counted(users.calls, calls)}
                {unpriced > 0 && `. ${fill(common.unpriced, { count: unpriced })}`}
              </span>
            </Fact>
          ))}
        </dl>
        {!user.usage.length && <p className="text-14 text-muted">{users.noUsage}</p>}
      </Group>
      <Group title={users.requests}>
        {user.health.requests.length ? (
          <ul className="flex flex-col divide-y divide-hairline">
            {user.health.requests.map((item) => (
              <li
                key={`${item.type}${item.requested_at}`}
                className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-3"
              >
                <span className="text-16">
                  {users.types[item.type]}
                  <time dateTime={item.requested_at} className="block text-14 text-muted">
                    {dayAndTime(item.requested_at)}
                  </time>
                </span>
                <span className="text-14 text-muted">{stateOf(item)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-14 text-muted">{users.noRequests}</p>
        )}
      </Group>
      <Group title={users.actions}>
        <Actions user={user} />
      </Group>
    </div>
  );
}

function Found() {
  const { id = '' } = useParams();
  const query = useRead(['admin', 'users', id], `/admin/users/${encodeURIComponent(id)}`);
  return (
    <>
      <Link to="/admin/users" className="link -mt-3 mb-5 inline-flex min-h-touch items-center text-14">
        {users.back}
      </Link>
      <Loaded query={query}>{(user) => <Person user={user} />}</Loaded>
    </>
  );
}

export default function UserPage() {
  return (
    <AdminPage area="users" title={users.title} narrow>
      {() => <Found />}
    </AdminPage>
  );
}
