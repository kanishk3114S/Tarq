import { useState, useSyncExternalStore } from 'react';
import { AlertIcon, CheckIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { PasswordInput } from '../../components/ui/Field.jsx';
import { cx } from '../../lib/cx.js';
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

const CHECKS = [
  [form.passwordChecks.length, (value) => value.length >= 10 && value.length <= 128],
  [form.passwordChecks.words, (value) => /\S\s+\S/.test(value)],
];
/** What a new password needs, ticked while somebody types. Only the length is a rule: no symbols are asked for (AUTH-07). */
const PasswordChecks = ({ value }) =>
  CHECKS.map(([label, passes]) => {
    const done = passes(value);
    return (
      <span key={label} className="flex items-center gap-2 py-1">
        <span
          aria-hidden="true"
          className={cx(
            'motion-press inline-flex size-5 shrink-0 items-center justify-center rounded-full border',
            done ? 'border-good text-good' : 'border-line-strong text-transparent',
          )}
        >
          {done && <CheckIcon className="enter-pop size-3" />}
        </span>
        <span className={cx('motion-press', done && 'text-text')}>{label}</span>
        <span className="sr-only">{done ? form.passwordChecks.done : ''}</span>
      </span>
    );
  });

/** A password that is being chosen. */
export const NewPassword = (props) => (
  <Password autoComplete="new-password" helper={<PasswordChecks value={props.value} />} {...props} />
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
  // Always there, so a screen reader hears what appears in it. Empty, it takes no room between the fields.
  <div role="alert" className="empty:absolute">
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
  const [whole, setWhole] = useState(wait);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const left = useCountdown(until);
  const resend = async () => {
    setBusy(true);
    setNote('');
    try {
      const { resend_after_seconds: seconds } = await send();
      setUntil(Date.now() + seconds * 1000);
      setWhole(seconds);
      setNote(auth.verify.resent);
      onSent?.();
    } catch (error) {
      if (error.retryAfter) {
        setUntil(Date.now() + error.retryAfter * 1000);
        setWhole(error.retryAfter);
      }
      setNote(errorText(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col items-start gap-1">
      {left > 0 && (
        <span aria-hidden="true" className="block h-1 w-full max-w-narrow overflow-hidden rounded-full bg-hairline">
          <span
            className="bar bar-tick block h-full rounded-full bg-text"
            style={{ '--part': Math.min(1, left / Math.max(1, whole)) }}
          />
        </span>
      )}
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
