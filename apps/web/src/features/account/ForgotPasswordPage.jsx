import { Link, useLocation, useNavigate } from 'react-router';
import { useSession } from '../../app/session-context.js';
import { Button } from '../../components/ui/Button.jsx';
import { Input } from '../../components/ui/Field.jsx';
import { checks, useForm } from '../../lib/form.js';
import messages from '../../messages/app.en.json';
import { AuthPage } from './AuthPage.jsx';
import { FormError } from './fields.jsx';

const { auth, form: words } = messages;
const copy = auth.forgot;

export default function ForgotPasswordPage() {
  const { session } = useSession();
  const navigate = useNavigate();
  const { state } = useLocation();
  const form = useForm({
    initial: { email: state?.email ?? '' },
    rules: { email: checks.email },
    onSubmit: async ({ email }) => {
      const sent = await session.ask('/password/forgot', { email });
      navigate('/reset-password', { state: { email, wait: sent.resend_after_seconds } });
    },
  });
  return (
    <AuthPage title={copy.title} text={copy.text}>
      <form {...form.form} className="flex flex-col gap-5">
        <Input
          label={words.email}
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          {...form.field('email')}
        />
        <FormError>{form.failureText}</FormError>
        <Button type="submit" loading={form.busy} loadingLabel={copy.submitting}>
          {copy.submit}
        </Button>
        <Link to="/login" className="link inline-flex min-h-touch items-center self-start text-14 text-muted">
          {copy.back}
        </Link>
      </form>
    </AuthPage>
  );
}
