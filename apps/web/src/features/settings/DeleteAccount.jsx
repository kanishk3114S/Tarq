import { useState } from 'react';
import limits from '../../../../../config/limits.json';
import { useSession } from '../../app/session-context.js';
import { Button } from '../../components/ui/Button.jsx';
import { OtpInput } from '../../components/ui/Field.jsx';
import { Dialog } from '../../components/ui/overlays.jsx';
import { errorText } from '../../lib/errors.js';
import { checks, useForm } from '../../lib/form.js';
import { fill, longDate } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import { useConfirmed } from '../account/ConfirmIdentity.jsx';
import { FormError, ResendCode } from '../account/fields.jsx';

const { settings, form: words, common } = messages;
const copy = settings.account.delete;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Deleting needs a code from the email inbox, and leaves some days to come back (PRD 18.3). */
export function DeleteAccount() {
  const { user, session } = useSession();
  const confirmed = useConfirmed();
  const [open, setOpen] = useState(/** @type {{wait: number, date: string} | null} */ (null));
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const send = async (body = {}) =>
    (await confirmed(() => session.request('/users/me/deletion', { method: 'POST', body }))).data;

  const ask = (wait) =>
    setOpen({ wait, date: longDate(new Date(Date.now() + limits.account.deletion_grace_days * DAY_MS)) });

  const start = async () => {
    setSending(true);
    setProblem('');
    try {
      ask((await send()).resend_after_seconds);
    } catch (error) {
      // A code from a minute ago still works, so the dialog opens and shows how long to wait for a new one.
      if (error.code === 'OTP_COOLDOWN') ask(error.retryAfter);
      else setProblem(errorText(error));
    } finally {
      setSending(false);
    }
  };
  const form = useForm({
    initial: { code: '' },
    rules: { code: checks.code },
    onSubmit: async ({ code }) => {
      const { scheduled_for: deletedOn } = await send({ code });
      session.forget({ deletedOn });
    },
  });
  return (
    <>
      <FormError>{problem}</FormError>
      <Button
        variant="destructive"
        className="self-start"
        loading={sending}
        loadingLabel={copy.sending}
        onClick={start}
      >
        {copy.start}
      </Button>
      <Dialog
        open={open !== null}
        onOpenChange={(next) => !next && setOpen(null)}
        title={copy.dialogTitle}
        description={fill(copy.dialogText, { email: user.email, date: open?.date ?? '' })}
        closeLabel={common.cancel}
      >
        <form {...form.form} className="mt-6 flex flex-col gap-5">
          <OtpInput
            label={words.code}
            value={form.values.code}
            onChange={(digits) => form.set('code', digits)}
            error={form.problems.code}
            refused={form.failure}
          />
          <FormError>{form.failureText}</FormError>
          <Button type="submit" variant="destructive" loading={form.busy} loadingLabel={copy.confirming}>
            {copy.confirm}
          </Button>
          <ResendCode wait={open?.wait ?? 0} send={() => send()} />
        </form>
      </Dialog>
    </>
  );
}
