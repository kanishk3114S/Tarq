import { useState } from 'react';
import { useSession } from '../../app/session-context.js';
import { Button } from '../../components/ui/Button.jsx';
import { Input, OtpInput } from '../../components/ui/Field.jsx';
import { useToast } from '../../components/ui/Toast.jsx';
import { checks, useForm } from '../../lib/form.js';
import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import { useConfirmed } from '../account/ConfirmIdentity.jsx';
import { FormError, ResendCode } from '../account/fields.jsx';

const { settings, form: words, common } = messages;
const copy = settings.account.email;

/** A code to the new address proves it is theirs, before anything changes (AUTH-13). */
export function ChangeEmail() {
  const { session } = useSession();
  const confirmed = useConfirmed();
  const toast = useToast();
  const [sent, setSent] = useState(/** @type {{email: string, wait: number} | null} */ (null));
  const send = async (email) =>
    (await confirmed(() => session.request('/users/me/email', { method: 'POST', body: { email } }))).data;

  const address = useForm({
    initial: { email: '' },
    rules: { email: checks.email },
    onSubmit: async ({ email }) => setSent({ email, wait: (await send(email)).resend_after_seconds }),
  });
  const code = useForm({
    initial: { code: '' },
    rules: { code: checks.code },
    onSubmit: async ({ code: digits }) => {
      const body = { email: sent?.email, code: digits };
      const { data } = await confirmed(() => session.request('/users/me/email/verify', { method: 'POST', body }));
      session.setUser(data);
      setSent(null);
      code.set('code', '');
      address.set('email', '');
      toast({ tone: 'good', title: copy.done });
    },
  });
  if (!sent) {
    return (
      <form {...address.form} className="flex flex-col gap-5">
        <Input
          label={copy.new}
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          {...address.field('email')}
        />
        <FormError>{address.failureText}</FormError>
        <Button
          type="submit"
          variant="secondary"
          className="self-start"
          loading={address.busy}
          loadingLabel={copy.sending}
        >
          {copy.send}
        </Button>
      </form>
    );
  }
  return (
    <form {...code.form} className="flex flex-col gap-5">
      <p role="status" className="text-16">
        {fill(copy.sent, { email: sent.email })}
      </p>
      <OtpInput
        focusFirst
        label={words.code}
        value={code.values.code}
        onChange={(digits) => code.set('code', digits)}
        error={code.problems.code}
        refused={code.failure}
      />
      <FormError>{code.failureText}</FormError>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={code.busy} loadingLabel={copy.confirming}>
          {copy.confirm}
        </Button>
        <Button variant="ghost" onClick={() => setSent(null)}>
          {common.cancel}
        </Button>
      </div>
      <ResendCode wait={sent.wait} send={() => send(sent.email)} />
    </form>
  );
}
