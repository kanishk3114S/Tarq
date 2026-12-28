import { Link, Navigate, useLocation } from 'react-router';
import { useSession } from '../../app/session-context.js';
import { Button } from '../../components/ui/Button.jsx';
import { OtpInput } from '../../components/ui/Field.jsx';
import { checks, useForm } from '../../lib/form.js';
import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import { AuthPage, homeOf } from './AuthPage.jsx';
import { FormError, ResendCode } from './fields.jsx';

const { auth, form: words } = messages;
const copy = auth.verify;

/** Finishes a registration or a sign-in by code. The address comes from the page before, never from the URL. */
export default function VerifyPage() {
  const { status, user, session } = useSession();
  const { state } = useLocation();
  const registering = state?.purpose === 'register';
  const form = useForm({
    initial: { code: '' },
    rules: { code: checks.code },
    onSubmit: async ({ code }) => {
      try {
        await (registering
          ? session.signIn('/verify-email', { registration_id: state.id, code })
          : session.signIn('/otp/verify', { email: state.email, code }));
      } catch (error) {
        form.set('code', '');
        throw error;
      }
    },
  });
  if (!state?.email) {
    return <Navigate to={status === 'in' ? homeOf(user) : '/login'} replace />;
  }
  return (
    <AuthPage title={copy.title} text={fill(copy.text, { email: state.email })}>
      <form {...form.form} className="flex flex-col gap-5">
        <OtpInput
          focusFirst
          label={words.code}
          value={form.values.code}
          onChange={(digits) => form.set('code', digits)}
          helper={copy.spam}
          error={form.problems.code}
          refused={form.failure}
        />
        <FormError>{form.failureText}</FormError>
        <Button type="submit" loading={form.busy} loadingLabel={copy.submitting}>
          {copy.submit}
        </Button>
        <ResendCode
          wait={state.wait ?? 0}
          send={() => session.ask('/otp/send', registering ? { registration_id: state.id } : { email: state.email })}
        />
        <Link
          to={registering ? '/register' : '/login'}
          className="link inline-flex min-h-touch items-center self-start text-14 text-muted"
        >
          {copy.change}
        </Link>
      </form>
    </AuthPage>
  );
}
