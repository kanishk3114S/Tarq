import { useState, useSyncExternalStore } from 'react';
import { AlertIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { PasswordInput } from '../../components/ui/Field.jsx';
import { errorText } from '../../lib/errors.js';
import { clock, fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';

const { auth, form } = messages;

export const Password = (props) => (
  <PasswordInput
    showLabel={form.showPassword}
    hideLabel={form.hidePassword}
    showText={form.show}
    hideText={form.hide}
    {...props}
  />
);

/** Tells password managers whose password this is, on forms where the address is already known. */
export const UsernameHint = ({ email }) => (
  <input
    type="text"
    name="username"
    autoComplete="username"
    value={email}
    readOnly
    tabIndex={-1}
    aria-hidden="true"
    className="sr-only"
  />
);

/** Why sending failed, above the button that failed. Always mounted, so screen readers hear the change. */
export const FormError = ({ children }) => (
  <div role="alert">
    {children && (
      <p className="flex items-start gap-3 rounded-inner border border-bad/45 px-4 py-3 text-14">
        <AlertIcon className="mt-1 size-4 shrink-0 text-bad" />
        <span>{children}</span>
      </p>
    )}
  </div>
);

const everySecond = (notify) => {
  const timer = setInterval(notify, 500);
  return () => clearInterval(timer);
};
/** Whole seconds until `until`. */
const useCountdown = (until) =>
  useSyncExternalStore(everySecond, () => Math.max(0, Math.ceil((until - Date.now()) / 1000)));

/**
 * Ask for another code, with the waiting time the server gave (AUTH-03).
 * @param {{wait: number, send: () => Promise<{resend_after_seconds: number}>, onSent?: () => void}} props `wait` in seconds, from now.
 */
export function ResendCode({ wait, send, onSent }) {
  const [until, setUntil] = useState(() => Date.now() + wait * 1000);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const left = useCountdown(until);
  const resend = async () => {
    setBusy(true);
    setNote('');
    try {
      const { resend_after_seconds: seconds } = await send();
      setUntil(Date.now() + seconds * 1000);
      setNote(auth.verify.resent);
      onSent?.();
    } catch (error) {
      if (error.retryAfter) setUntil(Date.now() + error.retryAfter * 1000);
      setNote(errorText(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        variant="ghost"
        className="-ml-5"
        disabled={left > 0}
        loading={busy}
        loadingLabel={auth.verify.resending}
        onClick={resend}
      >
        {left > 0 ? fill(auth.verify.resendIn, { time: clock(left) }) : auth.verify.resend}
      </Button>
      <p role="status" className="text-14 text-muted">
        {note}
      </p>
    </div>
  );
}
