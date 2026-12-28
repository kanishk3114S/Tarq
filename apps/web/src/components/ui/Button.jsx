import { cx } from '../../lib/cx.js';
import { SpinnerIcon } from '../icons.jsx';

const LOOKS = {
  primary: 'bg-for text-canvas shadow-button hover:bg-for-bright',
  secondary: 'rim bg-raised/70 text-text shadow-rim hover:bg-raised',
  ghost: 'text-muted hover:bg-raised hover:text-text',
  destructive: 'bg-transparent text-bad border border-bad hover:bg-bad hover:text-canvas',
};

/**
 * Classes for a button, or for a link that looks like one. Add `data-follow` to a link to let it answer to the mouse.
 * @param {{variant?: keyof typeof LOOKS, className?: string}} [options]
 */
export const buttonClass = ({ variant = 'primary', className } = {}) =>
  cx(
    'motion-press pull relative inline-flex min-h-touch items-center justify-center gap-2 rounded-full px-5 py-2 text-center text-16 font-medium select-none',
    'active:scale-97 disabled:active:scale-100 disabled:border-transparent disabled:bg-surface disabled:text-muted disabled:shadow-none',
    LOOKS[variant],
    className,
  );

/**
 * @param {{variant?: 'primary' | 'secondary' | 'ghost' | 'destructive', loading?: boolean, loadingLabel?: string}
 *   & import('react').ComponentProps<'button'>} props `loadingLabel` says what is happening, such as "Saving".
 */
export function Button({
  variant,
  loading = false,
  loadingLabel,
  disabled,
  className,
  children,
  type = 'button',
  onClick,
  ...rest
}) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled}
      data-follow={disabled ? undefined : ''}
      // A loading button keeps focus, so it is marked busy instead of being disabled.
      aria-disabled={loading || undefined}
      aria-busy={loading || undefined}
      onClick={loading ? (event) => event.preventDefault() : onClick}
      className={buttonClass({ variant, className })}
    >
      {loading ? (
        <span className="enter-fade inline-flex items-center gap-2">
          <SpinnerIcon className="size-4 spin-slow" />
          {loadingLabel ?? children}
        </span>
      ) : (
        children
      )}
    </button>
  );
}

/** A square button with an icon. `label` is required because there is no text to read. */
export function IconButton({ label, children, className, type = 'button', ...rest }) {
  return (
    <button
      {...rest}
      type={type}
      aria-label={label}
      className={cx(
        'motion-press inline-flex size-touch shrink-0 items-center justify-center rounded-full text-muted hover:bg-raised hover:text-text active:scale-97 disabled:text-line-strong disabled:hover:bg-transparent',
        className,
      )}
    >
      {children}
    </button>
  );
}
