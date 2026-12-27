import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { useSession } from '../../app/session-context.js';
import { Button } from '../../components/ui/Button.jsx';
import { OtpInput } from '../../components/ui/Field.jsx';
import { checks, useForm } from '../../lib/form.js';
import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import { AuthPage } from './AuthPage.jsx';
import { FormError, Password, ResendCode, UsernameHint } from './fields.jsx';

const { auth, form: words } = messages;
const copy = auth.reset;

export default function ResetPasswordPage() {
  const { session } = useSession();
  const navigate = useNavigate();
  const { state } = useLocation();
  const email = state?.email;
  const form = useForm({
    initial: { code: '', password: '' },
    rules: { code: checks.code, password: checks.password },
    onSubmit: async ({ code, password }) => {
      await session.ask('/password/reset', { email, code, password });
      navigate('/login', { replace: true, state: { email, reset: true } });
    },
  });
  if (!email) return <Navigate to="/forgot-password" replace />;
  return (
    <AuthPage title={copy.title} text={fill(copy.text, { email })}>
      <form {...form.form} className="flex flex-col gap-5">
        <UsernameHint email={email} />
        <OtpInput
          label={words.code}
          value={form.values.code}
          onChange={(digits) => form.set('code', digits)}
          error={form.problems.code}
        />
        <Password
          label={words.newPassword}
          helper={words.passwordHelp}
          autoComplete="new-password"
          {...form.field('password')}
        />
        <p className="text-14 text-muted">{copy.note}</p>
        <FormError>{form.failureText}</FormError>
        <Button type="submit" loading={form.busy} loadingLabel={copy.submitting}>
          {copy.submit}
        </Button>
        <ResendCode wait={state.wait ?? 0} send={() => session.ask('/password/forgot', { email })} />
        <Link to="/login" className="link inline-flex min-h-touch items-center self-start text-14 text-muted">
          {auth.forgot.back}
        </Link>
      </form>
    </AuthPage>
  );
}
