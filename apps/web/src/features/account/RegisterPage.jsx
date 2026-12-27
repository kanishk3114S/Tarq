import { useRef } from 'react';
import { Link, useNavigate } from 'react-router';
import limits from '../../../../../config/limits.json';
import { useSession } from '../../app/session-context.js';
import { Button } from '../../components/ui/Button.jsx';
import { Checkbox } from '../../components/ui/choices.jsx';
import { Input } from '../../components/ui/Field.jsx';
import { checks, useForm } from '../../lib/form.js';
import messages from '../../messages/app.en.json';
import { AuthPage } from './AuthPage.jsx';
import { FormError, Password } from './fields.jsx';

const { auth, form: words } = messages;
const copy = auth.register;
const { terms_version: termsVersion, privacy_version: privacyVersion } = limits.account;

/** A sentence with links in the places of its `{slots}`. */
function Sentence({ text, slots }) {
  return text.split(/(\{\w+\})/).map((part) => {
    const slot = slots[part.slice(1, -1)];
    return slot ? (
      <Link key={part} to={slot.to} target="_blank" rel="noopener" className="link">
        {slot.label}
      </Link>
    ) : (
      part
    );
  });
}

export default function RegisterPage() {
  const { session } = useSession();
  const navigate = useNavigate();
  const timezone = useRef(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const form = useForm({
    initial: { name: '', email: '', password: '', adult_confirmed: false, terms: false },
    rules: {
      name: checks.text(60),
      email: checks.email,
      password: checks.password,
      adult_confirmed: (ticked) => (ticked ? undefined : copy.adultRequired),
      terms: (ticked) => (ticked ? undefined : copy.termsRequired),
    },
    onSubmit: async ({ name, email, password }) => {
      const sent = await session.ask('/register', {
        name: name.trim(),
        email,
        password,
        adult_confirmed: true,
        terms_version: termsVersion,
        privacy_version: privacyVersion,
        ...(timezone.current && { timezone: timezone.current }),
      });
      navigate('/verify', {
        state: { purpose: 'register', email, id: sent.registration_id, wait: sent.resend_after_seconds },
      });
    },
  });
  return (
    <AuthPage title={copy.title} text={copy.text}>
      <form {...form.form} className="flex flex-col gap-5">
        <Input label={words.name} helper={words.nameHelp} autoComplete="name" {...form.field('name')} />
        <Input
          label={words.email}
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          {...form.field('email')}
        />
        <Password
          label={words.password}
          helper={words.passwordHelp}
          autoComplete="new-password"
          {...form.field('password')}
        />
        <div className="-ml-3 flex flex-col gap-1">
          <Checkbox
            name="adult_confirmed"
            helper={copy.adultHelp}
            checked={form.values.adult_confirmed}
            onChange={(ticked) => form.set('adult_confirmed', ticked)}
            error={form.problems.adult_confirmed}
          >
            {copy.adult}
          </Checkbox>
          <Checkbox
            name="terms"
            checked={form.values.terms}
            onChange={(ticked) => form.set('terms', ticked)}
            error={form.problems.terms}
          >
            <Sentence
              text={copy.terms}
              slots={{
                terms: { to: '/terms', label: copy.termsLink },
                privacy: { to: '/privacy', label: copy.privacyLink },
              }}
            />
          </Checkbox>
        </div>
        <FormError>{form.failureText}</FormError>
        <Button type="submit" loading={form.busy} loadingLabel={copy.submitting}>
          {copy.submit}
        </Button>
        <p className="text-14 text-muted">
          {copy.have}{' '}
          <Link to="/login" className="link text-text">
            {copy.signIn}
          </Link>
        </p>
      </form>
    </AuthPage>
  );
}
