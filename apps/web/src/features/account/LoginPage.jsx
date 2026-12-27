import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useSession } from '../../app/session-context.js';
import { Button } from '../../components/ui/Button.jsx';
import { Input } from '../../components/ui/Field.jsx';
import { errorText, waitText } from '../../lib/errors.js';
import { checks, useForm } from '../../lib/form.js';
import { fill, longDate } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import { AuthPage } from './AuthPage.jsx';
import { FormError, Password } from './fields.jsx';

const { auth, form: words } = messages;
const copy = auth.login;

/** After several wrong passwords the server slows this account down and suggests a code (AUTH-08). */
const passwordProblem = (error) =>
  error?.code === 'RATE_LIMITED' ? fill(copy.slowed, { wait: waitText(error.retryAfter) }) : error && errorText(error);

export default function LoginPage() {
  const { session, deletedOn } = useSession();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [sending, setSending] = useState(false);
  const [codeProblem, setCodeProblem] = useState(/** @type {string | null} */ (null));
  const [emailProblem, setEmailProblem] = useState(/** @type {string | undefined} */ (undefined));
  const form = useForm({
    initial: { email: state?.email ?? '', password: '' },
    rules: { email: checks.email, password: checks.filled },
    onSubmit: ({ email, password }) => {
      setCodeProblem(null);
      return session.signIn('/login', { email, password });
    },
  });
  const { email } = form.values;

  const sendCode = async () => {
    const problem = checks.email(email);
    setEmailProblem(problem);
    setCodeProblem(null);
    if (problem) return;
    setSending(true);
    try {
      const sent = await session.ask('/otp/send', { email });
      navigate('/verify', {
        state: { purpose: 'login', email, wait: sent.resend_after_seconds, from: state?.from },
      });
    } catch (error) {
      setCodeProblem(errorText(error));
      setSending(false);
    }
  };
  const emailField = form.field('email');
  const note = state?.reset ? copy.reset : deletedOn && fill(copy.deleted, { date: longDate(deletedOn) });
  return (
    <AuthPage
      title={copy.title}
      text={copy.text}
      aside={
        note && (
          <p role="status" className="mt-6 border-l-2 border-good pl-4 text-16">
            {note}
          </p>
        )
      }
    >
      <form {...form.form} className="flex flex-col gap-5">
        <Input
          label={words.email}
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          {...emailField}
          error={emailField.error ?? emailProblem}
          onChange={(event) => {
            setEmailProblem(undefined);
            emailField.onChange(event);
          }}
        />
        <Password label={words.password} autoComplete="current-password" {...form.field('password')} />
        <FormError>{codeProblem ?? passwordProblem(form.failure)}</FormError>
        <Button type="submit" loading={form.busy} loadingLabel={copy.submitting}>
          {copy.submit}
        </Button>
        <Button variant="secondary" loading={sending} loadingLabel={copy.codeSending} onClick={sendCode}>
          {copy.code}
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-14 text-muted">
          <p>
            {copy.new}{' '}
            <Link to="/register" className="link text-text">
              {copy.register}
            </Link>
          </p>
          <Link to="/forgot-password" state={{ email }} className="link inline-flex min-h-touch items-center">
            {copy.forgot}
          </Link>
        </div>
      </form>
    </AuthPage>
  );
}
