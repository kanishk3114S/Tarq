import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSession } from '../../app/session-context.js';
import { Button } from '../../components/ui/Button.jsx';
import { Badge } from '../../components/ui/display.jsx';
import { ConfirmDestructive } from '../../components/ui/overlays.jsx';
import { useToast } from '../../components/ui/Toast.jsx';
import { errorText } from '../../lib/errors.js';
import { checks, useForm } from '../../lib/form.js';
import { dayAndTime, fill } from '../../lib/format.js';
import { countryName } from '../../lib/places.js';
import messages from '../../messages/app.en.json';
import { useConfirmed } from '../account/ConfirmIdentity.jsx';
import { FormError, NewPassword, UsernameHint } from '../account/fields.jsx';
import { Group, Loaded } from './parts.jsx';

const { settings, form: words, common } = messages;
const copy = settings.security;

function ChangePassword() {
  const { user, session } = useSession();
  const queries = useQueryClient();
  const confirmed = useConfirmed();
  const toast = useToast();
  const form = useForm({
    initial: { password: '' },
    rules: { password: checks.password },
    onSubmit: async ({ password }) => {
      await confirmed(() => session.request('/users/me/password', { method: 'POST', body: { password } }));
      form.set('password', '');
      toast({ tone: 'good', title: copy.changed });
      void queries.invalidateQueries({ queryKey: ['sessions'] });
    },
  });
  return (
    <form {...form.form} className="flex flex-col gap-5">
      <UsernameHint email={user.email} />
      <NewPassword label={words.newPassword} {...form.field('password')} />
      <FormError>{form.failureText}</FormError>
      <Button type="submit" variant="secondary" className="self-start" loading={form.busy} loadingLabel={copy.changing}>
        {copy.change}
      </Button>
    </form>
  );
}

function Devices() {
  const { session } = useSession();
  const queries = useQueryClient();
  const toast = useToast();
  const query = useQuery({
    queryKey: ['sessions'],
    queryFn: async ({ signal }) => (await session.request('/users/me/sessions', { signal })).data,
  });
  const end = useMutation({
    mutationFn: (id) => session.request(`/users/me/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => toast({ tone: 'good', title: copy.ended }),
    // Already over, for example ended from another device: the list will say so.
    onError: (error) =>
      /** @type {any} */ (error).code !== 'NOT_FOUND' && toast({ tone: 'bad', title: errorText(error) }),
    onSettled: () => queries.invalidateQueries({ queryKey: ['sessions'] }),
  });
  return (
    <Loaded query={query}>
      {(sessions) => (
        <ul className="flex flex-col gap-3">
          {sessions.map(({ id, device, country, current, last_used_at: used }) => (
            <li
              key={id}
              className="well lift flex min-h-touch flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3"
            >
              <div className="min-w-0">
                <p className="text-16">{device}</p>
                <p className="text-14 text-muted">{country ? countryName(country) : copy.nowhere}</p>
                <p className="text-14 text-muted">{fill(copy.lastUsed, { time: dayAndTime(used) })}</p>
              </div>
              {current ? (
                <Badge tone="good">{copy.current}</Badge>
              ) : (
                <Button
                  variant="ghost"
                  aria-label={fill(copy.endLabel, { device })}
                  loading={end.isPending && end.variables === id}
                  loadingLabel={copy.ending}
                  onClick={() => end.mutate(id)}
                >
                  {copy.end}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Loaded>
  );
}

function SignOutEverywhere() {
  const { session } = useSession();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const signOut = async () => {
    setBusy(true);
    try {
      await session.signOut({ everywhere: true });
    } catch (error) {
      setBusy(false);
      setAsking(false);
      toast({ tone: 'bad', title: errorText(error) });
    }
  };
  return (
    <>
      <Button variant="destructive" className="self-start" onClick={() => setAsking(true)}>
        {copy.everywhere}
      </Button>
      <ConfirmDestructive
        open={asking}
        onOpenChange={setAsking}
        title={copy.everywhereTitle}
        description={copy.everywhereText}
        confirmLabel={copy.everywhere}
        cancelLabel={common.cancel}
        loading={busy}
        loadingLabel={copy.signingOut}
        onConfirm={signOut}
      />
    </>
  );
}

export const SecuritySettings = () => (
  <>
    <Group title={copy.password} text={copy.passwordText}>
      <ChangePassword />
    </Group>
    <Group title={copy.sessions} text={copy.sessionsText}>
      <Devices />
      <SignOutEverywhere />
    </Group>
  </>
);
