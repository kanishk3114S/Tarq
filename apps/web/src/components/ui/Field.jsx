import { useEffect, useId, useRef, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { reducedMotion } from '../../lib/motion.js';
import { AlertIcon, ChevronDownIcon } from '../icons.jsx';

const control =
  'motion-press w-full min-h-touch rounded-control border border-line-strong bg-well px-4 py-2 text-16 text-text placeholder:text-muted hover:border-muted disabled:border-hairline disabled:bg-surface disabled:text-muted aria-invalid:border-bad';

/**
 * Label, help and error around one control. The control gets the ids it needs to be announced properly.
 * @param {{label: string, helper?: string, error?: string, aside?: import('react').ReactNode,
 *   children: (attributes: {id: string, 'aria-invalid'?: true, 'aria-describedby'?: string}) => import('react').ReactNode}} props
 */
function Field({ label, helper, error, aside, children }) {
  const id = useId();
  const describedBy = cx(error && `${id}-error`, helper && `${id}-helper`) || undefined;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor={id} className="text-14 font-medium">
          {label}
        </label>
        {aside}
      </div>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
      {error && (
        <p id={`${id}-error`} role="alert" className="flex items-start gap-2 text-14 text-bad">
          <AlertIcon className="mt-1 size-4 shrink-0" />
          {error}
        </p>
      )}
      {helper && (
        <p id={`${id}-helper`} className="text-14 text-muted">
          {helper}
        </p>
      )}
    </div>
  );
}

/** One line of text. Takes every native input attribute. */
export function Input({ label, helper, error, aside, className, ...rest }) {
  return (
    <Field label={label} helper={helper} error={error} aside={aside}>
      {(attributes) => <input type="text" {...rest} {...attributes} className={cx(control, className)} />}
    </Field>
  );
}

/** A password with a way to look at it. @param {{showLabel: string, hideLabel: string, showText: string, hideText: string} & Record<string, any>} props */
export function PasswordInput({ showLabel, hideLabel, showText, hideText, ...rest }) {
  const [visible, setVisible] = useState(false);
  return (
    <Input
      {...rest}
      type={visible ? 'text' : 'password'}
      autoCapitalize="none"
      spellCheck={false}
      aside={
        <button
          type="button"
          aria-label={visible ? hideLabel : showLabel}
          onClick={() => setVisible(!visible)}
          className="link -my-3 min-h-touch px-1 text-14 text-muted hover:text-text"
        >
          {visible ? hideText : showText}
        </button>
      }
    />
  );
}

/** Long text with a live count. Typing past the limit is allowed and explained, so pasted text is never cut silently. */
export function Textarea({
  label,
  helper,
  error,
  maxLength,
  defaultValue = '',
  value,
  onChange,
  overLimit,
  rows = 5,
  ...rest
}) {
  const [own, setOwn] = useState(defaultValue);
  const text = value ?? own;
  const over = text.length > maxLength;
  return (
    <Field
      label={label}
      helper={helper}
      error={error ?? (over ? overLimit : undefined)}
      aside={
        <span className={cx('tabular text-12', over ? 'text-bad' : 'text-muted')}>
          {text.length} / {maxLength}
        </span>
      }
    >
      {(attributes) => (
        <textarea
          {...rest}
          {...attributes}
          rows={rows}
          value={text}
          onChange={(event) => {
            setOwn(event.target.value);
            onChange?.(event);
          }}
          className={cx(control, 'resize-y')}
        />
      )}
    </Field>
  );
}

/** A native select: phones show their own picker, which is easier to use than a copy of one. */
export function Select({ label, helper, error, options, ...rest }) {
  return (
    <Field label={label} helper={helper} error={error}>
      {(attributes) => (
        <div className="relative">
          <select {...rest} {...attributes} className={cx(control, 'appearance-none pr-12')}>
            {options.map((option) => (
              <option key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDownIcon className="pointer-events-none absolute inset-y-0 right-3 my-auto size-4 text-muted" />
        </div>
      )}
    </Field>
  );
}

/**
 * Six digits in one real input, drawn as six boxes. One input means paste, autofill from SMS and screen readers all work.
 * @param {{label: string, value: string, onChange: (digits: string) => void, helper?: string, error?: string, disabled?: boolean, focusFirst?: boolean, refused?: unknown}} props
 * `focusFirst` is for a step that is nothing but this field. `refused` is the last failure, whose words stand elsewhere.
 */
export function OtpInput({ label, value, onChange, helper, error, disabled, focusFirst = false, refused }) {
  const [focused, setFocused] = useState(false);
  const input = useRef(/** @type {HTMLInputElement | null} */ (null));
  useEffect(() => {
    if (focusFirst) input.current?.focus();
  }, [focusFirst]);
  const boxes = useRef(/** @type {HTMLDivElement | null} */ (null));
  const wrong = error ?? refused;
  useEffect(() => {
    if (!wrong || reducedMotion()) return;
    boxes.current?.animate?.(
      [0, -6, 5, -3, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })),
      { duration: 320, easing: 'ease-out' },
    );
  }, [wrong]);
  // Typing again is a new try, so the red goes.
  const bad = Boolean(error) || (Boolean(refused) && !value);
  const active = Math.min(value.length, 5);
  return (
    <Field label={label} helper={helper} error={error}>
      {(attributes) => (
        <div className="relative w-full max-w-narrow">
          <div ref={boxes} aria-hidden="true" className="grid grid-cols-6 gap-2">
            {Array.from({ length: 6 }, (_, index) => (
              <span
                key={index}
                className={cx(
                  'motion-press tabular flex h-12 items-center justify-center rounded-control border bg-well text-20',
                  bad
                    ? 'border-bad'
                    : focused && index === active
                      ? '-translate-y-1 border-text shadow-float ring-2 ring-rim-bright'
                      : 'border-line-strong',
                  disabled && 'border-hairline bg-surface text-muted',
                )}
              >
                {value[index] && (
                  <span key={value[index]} className="enter-pop">
                    {value[index]}
                  </span>
                )}
              </span>
            ))}
          </div>
          <input
            {...attributes}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            value={value}
            disabled={disabled}
            ref={input}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, 6))}
            className="absolute inset-0 w-full rounded-control bg-transparent text-transparent caret-transparent selection:bg-transparent selection:text-transparent"
          />
        </div>
      )}
    </Field>
  );
}
