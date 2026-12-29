import { Button } from '../../components/ui/Button.jsx';
import { Textarea } from '../../components/ui/Field.jsx';
import { Dialog } from '../../components/ui/overlays.jsx';
import { useForm } from '../../lib/form.js';
import copy from '../../messages/admin.en.json';
import publicMessages from '../../messages/en.json';
import { FormError } from '../account/fields.jsx';

const { common } = copy;
const MIN = 5;
const MAX = 300;
const rule = (value) =>
  value.trim().length < MIN ? common.reasonShort : value.length > MAX ? common.reasonLong : undefined;

/** Every change an admin makes needs a reason, which stays in the log with their name (ADMIN-01). */
function Form({ label, action, destructive, onClose, onSend }) {
  const { busy, field, form, failure, failureText } = useForm({
    initial: { reason: '' },
    rules: { reason: rule },
    onSubmit: ({ reason }) => onSend(reason.trim()),
  });
  return (
    <form {...form} className="mt-6 flex flex-col gap-5">
      <Textarea
        {...field('reason')}
        label={label}
        helper={common.reasonHelp}
        rows={3}
        maxLength={MAX}
        overLimit={common.reasonLong}
      />
      <FormError>{failure && failureText}</FormError>
      <div className="flex flex-col gap-3 sm:flex-row-reverse sm:justify-start">
        <Button
          type="submit"
          variant={destructive ? 'destructive' : 'primary'}
          loading={busy}
          loadingLabel={common.saving}
        >
          {action}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {common.cancel}
        </Button>
      </div>
    </form>
  );
}

/**
 * @param {{open: boolean, title: string, text?: string, action: string, label?: string, destructive?: boolean,
 *   onClose: () => void, onSend: (reason: string) => Promise<unknown>}} props `onSend` closes it when it worked.
 */
export function AskReason({ open, title, text, action, label = common.reason, destructive = false, onClose, onSend }) {
  return (
    <Dialog
      open={open}
      onOpenChange={onClose}
      title={title}
      description={text}
      closeLabel={publicMessages.common.close}
    >
      <Form label={label} action={action} destructive={destructive} onClose={onClose} onSend={onSend} />
    </Dialog>
  );
}
