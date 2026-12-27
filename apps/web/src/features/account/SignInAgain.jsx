import { useState } from 'react';
import { useSession } from '../../app/session-context.js';
import { Button } from '../../components/ui/Button.jsx';
import { OtpInput } from '../../components/ui/Field.jsx';
import { errorText } from '../../lib/errors.js';
import { checks, useForm } from '../../lib/form.js';
import messages from '../../messages/app.en.json';
import { FormError, Password, ResendCode, UsernameHint } from './fields.jsx';

const { auth, form: words } = messages;

/** Sign in as the same person, inside a dialog, with a password or a code. */
export function SignInAgain({ onDone }) {
  const { user, session } = useSession();
  const [sent, setSent] = useState(/** @type {{resend_after_seconds: number} | null} */ (null));
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const email = user?.email ?? '';
  const send = () => session.ask('/otp/send', { email });

  const password = useForm({
    initial: { password: '' },
    rules: { password: checks.filled },
    onSubmit: async (values) => {
      await session.signIn('/login', { email, password: values.password });
      onDone();
    },
  });
  const code = useForm({
    initial: { code: '' },
    rules: { code: checks.code },
    onSubmit: async (values) => {
      await session.signIn('/otp/verify', { email, code: values.code });
      onDone();
    },
  });
  const useCode = async () => {
    setSending(true);
    setProblem('');
    try {
      setSent(await send());
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    return (
      <form {...code.form} className="mt-6 flex flex-col gap-5">
        <OtpInput
          focusFirst
          label={words.code}
          value={code.values.code}
          onChange={(digits) => code.set('code', digits)}
          error={code.problems.code}
        />
        <FormError>{code.failureText}</FormError>
        <Button type="submit" loading={code.busy} loadingLabel={auth.verify.submitting}>
          {auth.verify.submit}
        </Button>
        <ResendCode wait={sent.resend_after_seconds} send={send} />
      </form>
    );
  }
  return (
    <form {...password.form} className="mt-6 flex flex-col gap-5">
      <p className="break-all text-16">{email}</p>
      <UsernameHint email={email} />
      <Password label={words.password} autoComplete="current-password" {...password.field('password')} />
      <FormError>{password.failureText ?? problem}</FormError>
      <Button type="submit" loading={password.busy} loadingLabel={auth.login.submitting}>
        {auth.login.submit}
      </Button>
      <Button variant="ghost" loading={sending} loadingLabel={auth.login.codeSending} onClick={useCode}>
        {auth.login.code}
      </Button>
    </form>
  );
}
