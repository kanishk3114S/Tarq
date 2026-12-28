import { Toast as Radix } from 'radix-ui';
import { createContext, use, useCallback, useMemo, useState } from 'react';
import { AlertIcon, CheckIcon, CloseIcon, InfoIcon } from '../icons.jsx';
import { Button, IconButton } from './Button.jsx';

const ToastContext = createContext(
  /** @type {(toast: {tone?: 'good' | 'bad' | 'info', title: string, text?: string,
   *   action?: {label: string, hint: string, run: () => void}, seconds?: number}) => void} */ (() => {}),
);
/** Show a short message that needs no answer. Errors that need an action belong next to the thing that failed. */
export const useToast = () => use(ToastContext);

const TONES = {
  good: { Icon: CheckIcon, className: 'text-good' },
  bad: { Icon: AlertIcon, className: 'text-bad' },
  info: { Icon: InfoIcon, className: 'text-muted' },
};
let nextId = 0;

/** @param {{children: import('react').ReactNode, regionLabel: string, closeLabel: string}} props */
export function ToastProvider({ children, regionLabel, closeLabel }) {
  const [toasts, setToasts] = useState([]);
  // At most three at once: older ones give way.
  const show = useCallback((toast) => setToasts((all) => [...all.slice(-2), { ...toast, id: (nextId += 1) }]), []);
  const remove = useCallback((id) => setToasts((all) => all.filter((toast) => toast.id !== id)), []);
  return (
    <ToastContext value={useMemo(() => show, [show])}>
      <Radix.Provider duration={6000} label={regionLabel}>
        {children}
        {toasts.map(({ id, tone = 'info', title, text, action, seconds }) => {
          const { Icon, className } = TONES[tone];
          return (
            <Radix.Root
              key={id}
              type="background"
              duration={seconds ? seconds * 1000 : undefined}
              onOpenChange={(open) => !open && remove(id)}
              className="enter-dialog glass rim flex items-start gap-3 overflow-hidden rounded-panel p-4 shadow-float"
            >
              <Icon className={`mt-1 size-4 shrink-0 ${className}`} />
              <div className="min-w-0 grow">
                <Radix.Title className="text-16 font-medium">{title}</Radix.Title>
                {text && <Radix.Description className="text-14 text-muted">{text}</Radix.Description>}
              </div>
              {action && (
                <Radix.Action asChild altText={action.hint}>
                  <Button variant="secondary" className="-my-1" onClick={action.run}>
                    {action.label}
                  </Button>
                </Radix.Action>
              )}
              <Radix.Close asChild>
                <IconButton label={closeLabel} className="-my-2 -mr-2">
                  <CloseIcon className="size-4" />
                </IconButton>
              </Radix.Close>
              {action && seconds && (
                <span
                  aria-hidden="true"
                  className="time-left absolute inset-x-0 bottom-0 h-1 bg-for"
                  style={{ '--time': `${seconds}s` }}
                />
              )}
            </Radix.Root>
          );
        })}
        <Radix.Viewport className="fixed bottom-24 right-4 z-toast flex w-full max-w-narrow flex-col gap-2 pl-8 md:bottom-4" />
      </Radix.Provider>
    </ToastContext>
  );
}
