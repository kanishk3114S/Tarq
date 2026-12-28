import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useSession } from '../../app/session-context.js';
import { Button, buttonClass } from '../../components/ui/Button.jsx';
import { Input, Select, Textarea } from '../../components/ui/Field.jsx';
import { useToast } from '../../components/ui/Toast.jsx';
import { errorText, fieldErrors } from '../../lib/errors.js';
import { checks, useForm } from '../../lib/form.js';
import { fill, longDate } from '../../lib/format.js';
import { countries, timezones } from '../../lib/places.js';
import messages from '../../messages/app.en.json';
import { UserAvatar } from '../account/UserAvatar.jsx';
import { FormError } from '../account/fields.jsx';
import { DeleteAccount } from './DeleteAccount.jsx';
import { ChangeEmail } from './ChangeEmail.jsx';
import { Group } from './parts.jsx';

const { settings, form: words, common, nav } = messages;
const copy = settings.account;
const PICTURES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;

function Picture() {
  const { user, session } = useSession();
  const queries = useQueryClient();
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const input = useRef(/** @type {HTMLInputElement | null} */ (null));

  const run = async (kind, options) => {
    setBusy(kind);
    setProblem('');
    try {
      const { data } = await session.request('/users/me/avatar', options);
      queries.removeQueries({ queryKey: ['avatar'] });
      session.setUser(data);
    } catch (error) {
      setProblem(Object.values(fieldErrors(error))[0] ?? errorText(error));
    } finally {
      setBusy('');
    }
  };
  const choose = (event) => {
    const [file] = event.target.files;
    // The same file can be chosen again after a problem.
    event.target.value = '';
    if (!file) return;
    if (!PICTURES.includes(file.type)) setProblem(messages.errors.fields.picture_format);
    else if (file.size > MAX_BYTES) setProblem(messages.errors.FILE_TOO_LARGE);
    else void run('upload', { method: 'PUT', file });
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-5">
        <span className="relative inline-flex rounded-full p-1 ring-2 ring-rim-bright">
          <UserAvatar
            key={`${user.has_avatar}-${busy}`}
            user={user}
            size={256}
            alt={copy.pictureAlt}
            className="enter-pop size-24"
            textClass="text-48"
          />
        </span>
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            accept={PICTURES.join(',')}
            aria-label={copy.choose}
            onChange={choose}
            className="hidden"
          />
          <Button
            variant="secondary"
            loading={busy === 'upload'}
            loadingLabel={copy.uploading}
            onClick={() => input.current?.click()}
          >
            {user.has_avatar ? copy.replace : copy.choose}
          </Button>
          {user.has_avatar && (
            <Button variant="ghost" loading={busy === 'remove'} onClick={() => run('remove', { method: 'DELETE' })}>
              {copy.remove}
            </Button>
          )}
        </div>
      </div>
      <FormError>{problem}</FormError>
      <p className="text-14 text-muted">{copy.pictureHelp}</p>
    </div>
  );
}

function Profile() {
  const { user, session } = useSession();
  const toast = useToast();
  const initial = {
    name: user.name,
    display_name: user.display_name,
    username: user.username,
    bio: user.bio,
    country: user.country ?? '',
    timezone: user.timezone,
  };
  const form = useForm({
    initial,
    rules: {
      name: checks.text(60),
      display_name: checks.text(60),
      username: checks.username,
      bio: (bio) => (bio.length > 160 ? copy.bioLong : undefined),
    },
    onSubmit: async (values) => {
      const wanted = {
        ...values,
        name: values.name.trim(),
        display_name: values.display_name.trim(),
        username: values.username.toLowerCase(),
        country: values.country || null,
      };
      const changed = Object.fromEntries(Object.entries(wanted).filter(([name, value]) => value !== user[name]));
      if (Object.keys(changed).length > 0) {
        try {
          session.setUser((await session.request('/users/me', { method: 'PATCH', body: changed })).data);
        } catch (error) {
          if (error.code === 'USERNAME_TAKEN') {
            form.fail('username', messages.errors.USERNAME_TAKEN);
            return;
          }
          throw error;
        }
      }
      toast({ tone: 'good', title: settings.changed });
    },
  });
  const locked = user.username_changeable_at;
  return (
    <form {...form.form} className="flex flex-col gap-5">
      <Input label={words.displayName} autoComplete="nickname" {...form.field('display_name')} />
      <Input label={words.name} helper={words.nameHelp} autoComplete="name" {...form.field('name')} />
      <Input
        label={copy.username}
        helper={locked ? fill(copy.usernameLocked, { date: longDate(locked) }) : copy.usernameHelp}
        disabled={Boolean(locked)}
        autoCapitalize="none"
        spellCheck={false}
        {...form.field('username')}
      />
      <Textarea label={copy.bio} rows={3} maxLength={160} overLimit={copy.bioLong} {...form.field('bio')} />
      <Select
        label={copy.country}
        options={[{ value: '', label: copy.noCountry }, ...countries()]}
        {...form.field('country')}
      />
      <Select label={copy.timezone} options={timezones(user.timezone)} {...form.field('timezone')} />
      <p className="text-14 text-muted">{copy.private}</p>
      <FormError>{form.failureText}</FormError>
      <Button type="submit" className="self-start" loading={form.busy} loadingLabel={common.saving}>
        {common.save}
      </Button>
    </form>
  );
}

function SignOut() {
  const { session } = useSession();
  const toast = useToast();
  const signOut = () => session.signOut().catch((error) => toast({ tone: 'bad', title: errorText(error) }));
  return (
    <button type="button" onClick={signOut} className={buttonClass({ variant: 'secondary', className: 'self-start' })}>
      {nav.signOut}
    </button>
  );
}

export function AccountSettings() {
  const { user } = useSession();
  return (
    <>
      <Group title={copy.picture}>
        <Picture />
      </Group>
      <Group title={copy.profile} text={fill(copy.joined, { date: longDate(user.joined_at) })}>
        <Profile />
      </Group>
      <Group title={copy.email.title} text={fill(copy.email.text, { email: user.email })}>
        <ChangeEmail />
      </Group>
      <Group title={nav.signOut}>
        <SignOut />
      </Group>
      <Group title={copy.delete.title} text={copy.delete.text}>
        <DeleteAccount />
      </Group>
    </>
  );
}
