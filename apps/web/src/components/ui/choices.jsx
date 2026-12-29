import { useId } from 'react';
import { cx } from '../../lib/cx.js';
import { CheckIcon } from '../icons.jsx';

/**
 * Pick one of a few. Built on radio buttons, so arrow keys, forms and screen readers work without extra code. Segments
 * have equal widths, and with more than three they fold into two columns where there is no room.
 * @param {{label: string, options: {value: string, label: string, icon?: import('react').ReactNode, disabled?: boolean}[],
 *   value: string, onChange: (value: string) => void, hideLabel?: boolean, compact?: boolean}} props `compact` is for a
 *   toolbar: segments as narrow as a finger allows.
 */
export function SegmentedControl({ label, options, value, onChange, hideLabel = false, compact = false }) {
  const name = useId();
  const index = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const many = options.length > 3;
  return (
    <fieldset className={cx('min-w-0', many && '@container w-full')}>
      <legend className={hideLabel ? 'sr-only' : 'mb-2 text-14 font-medium'}>{label}</legend>
      <div
        className={cx('segments-box max-w-full border border-line-strong bg-well p-1', many ? 'block' : 'inline-block')}
      >
        <div
          className={cx('segments', many && 'segments-many')}
          style={{
            '--count': options.length,
            '--index': index,
            '--rows': Math.ceil(options.length / 2),
            '--column': index % 2,
            '--row': Math.floor(index / 2),
          }}
        >
          <span aria-hidden="true" className="segments-marker rounded-full bg-text shadow-button" />
          {options.map((option) => (
            <label
              key={option.value}
              className={cx(
                'motion-press relative inline-flex min-h-touch items-center justify-center gap-2 rounded-full text-center text-14 font-medium',
                compact ? 'min-w-touch px-1' : 'px-4',
                'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-text',
                option.disabled
                  ? 'cursor-not-allowed text-line-strong'
                  : value === option.value
                    ? 'text-canvas'
                    : 'text-muted hover:text-text',
              )}
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={value === option.value}
                disabled={option.disabled}
                onChange={() => onChange(option.value)}
                // Fills the label, so focusing it scrolls the whole choice into view.
                className="absolute inset-0 size-full cursor-[inherit] appearance-none rounded-full opacity-0"
              />
              {option.icon}
              {option.label}
            </label>
          ))}
        </div>
      </div>
    </fieldset>
  );
}

/** A box to tick, for consent and for picking several. `children` may hold links. */
export function Checkbox({ checked, onChange, error, helper, children, name }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-3">
        <span className="group relative inline-flex size-touch shrink-0 items-center justify-center">
          <input
            id={id}
            name={name}
            type="checkbox"
            checked={checked}
            aria-invalid={error ? true : undefined}
            aria-describedby={cx(error && `${id}-error`, helper && `${id}-helper`) || undefined}
            onChange={(event) => onChange(event.target.checked)}
            className="peer absolute inset-0 size-full cursor-pointer appearance-none rounded-control"
          />
          <span
            aria-hidden="true"
            className="motion-press pointer-events-none flex size-6 items-center justify-center rounded-check border border-line-strong bg-well text-transparent peer-checked:border-for peer-checked:bg-for peer-checked:text-canvas peer-aria-invalid:border-bad"
          >
            <CheckIcon className="motion-spring size-4 scale-50 group-has-checked:scale-100" />
          </span>
        </span>
        <label htmlFor={id} className="py-2 text-16">
          {children}
          {helper && (
            <span id={`${id}-helper`} className="block text-14 text-muted">
              {helper}
            </span>
          )}
        </label>
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="ml-touch pl-3 text-14 text-bad">
          {error}
        </p>
      )}
    </div>
  );
}

/** On or off, effective at once. `description` explains what changes. `compact` is for a toolbar. */
export function Switch({ label, description, checked, onChange, disabled, compact = false }) {
  const id = useId();
  return (
    <div className={cx('flex items-start justify-between', compact ? 'gap-3' : 'gap-6')}>
      <div className="flex flex-col">
        <label
          htmlFor={id}
          className={cx('flex min-h-touch items-center font-medium', compact ? 'whitespace-nowrap text-14' : 'text-16')}
        >
          {label}
        </label>
        {description && (
          <p id={`${id}-text`} key={description} className="enter-fade text-14 text-muted">
            {description}
          </p>
        )}
      </div>
      <span className="relative inline-flex h-touch w-12 shrink-0 items-center">
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          aria-describedby={description ? `${id}-text` : undefined}
          onChange={(event) => onChange(event.target.checked)}
          className="peer absolute inset-0 size-full cursor-pointer appearance-none rounded-full"
        />
        <span
          aria-hidden="true"
          className="motion-press pointer-events-none h-7 w-12 rounded-full border border-line-strong bg-well peer-checked:border-for peer-checked:bg-for peer-disabled:border-hairline peer-disabled:bg-surface"
        />
        <span
          aria-hidden="true"
          className="motion-spring pointer-events-none absolute left-1 size-5 rounded-full bg-text shadow-button peer-checked:translate-x-5 peer-checked:bg-canvas peer-active:scale-x-115 peer-disabled:bg-line-strong"
        />
      </span>
    </div>
  );
}

/** A number on a range. `format` turns it into words for the eye and for screen readers. */
export function Slider({ label, value, onChange, min, max, step, format = String, disabled }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor={id} className="text-14 font-medium">
          {label}
        </label>
        <output htmlFor={id} className="tabular text-14 text-muted">
          {format(value)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={format(value)}
        onChange={(event) => onChange(Number(event.target.value))}
        className="slider h-touch w-full"
        style={{ '--fill': (value - min) / (max - min) }}
      />
    </div>
  );
}
