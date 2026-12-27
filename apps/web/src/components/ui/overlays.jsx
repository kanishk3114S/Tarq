import { useRef, useState } from 'react';
import { AlertDialog, Dialog as Radix, Tabs as RadixTabs, Tooltip as RadixTooltip } from 'radix-ui';
import { CloseIcon } from '../icons.jsx';
import { Button, IconButton } from './Button.jsx';

const backdrop = 'enter-fade fixed inset-0 z-dialog bg-canvas/80';
const panel =
  'enter-dialog fixed inset-x-4 top-1/2 z-dialog mx-auto max-h-dvh max-w-measure -translate-y-1/2 overflow-y-auto overscroll-contain rounded-panel border border-rim bg-raised p-6 shadow-float sm:p-8';

/** Our dialogs open from state, not from a Radix trigger, so we remember which control had focus and give it back. */
function useFocusReturn() {
  const opener = useRef(/** @type {Element | null} */ (null));
  return {
    onOpenAutoFocus: () => {
      opener.current = document.activeElement;
    },
    onCloseAutoFocus: (event) => {
      event.preventDefault();
      if (opener.current instanceof HTMLElement) opener.current.focus();
    },
  };
}

/**
 * A dialog that traps focus, closes with Escape and gives focus back. Radix handles that part (DS-03).
 * @param {{open: boolean, onOpenChange: (open: boolean) => void, title: string, description?: string,
 *   closeLabel: string, children?: import('react').ReactNode, side?: 'center' | 'bottom'}} props `side: 'bottom'` is the phone sheet.
 */
export function Dialog({ open, onOpenChange, title, description, closeLabel, children, side = 'center' }) {
  const sheet = side === 'bottom';
  const focusReturn = useFocusReturn();
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Overlay className={backdrop} />
        <Radix.Content
          {...focusReturn}
          {...(!description && { 'aria-describedby': undefined })}
          className={
            sheet
              ? 'enter-sheet fixed inset-x-0 bottom-0 z-dialog max-h-dvh overflow-y-auto overscroll-contain rounded-t-panel border-t border-rim bg-raised px-4 pb-8 pt-4 shadow-float'
              : panel
          }
        >
          <div className="flex items-start justify-between gap-4">
            <Radix.Title className="display text-24">{title}</Radix.Title>
            <Radix.Close asChild>
              <IconButton label={closeLabel} className="-mr-2 -mt-2">
                <CloseIcon />
              </IconButton>
            </Radix.Close>
          </div>
          {description && <Radix.Description className="mt-3 text-16 text-muted">{description}</Radix.Description>}
          {children}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

/** The phone sheet for transcripts and options. */
export const Sheet = (props) => <Dialog {...props} side="bottom" />;

/** For actions that cannot be undone. Cancel is focused first, and clicking outside does nothing. */
export function ConfirmDestructive({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  onConfirm,
  loading,
  loadingLabel,
}) {
  const focusReturn = useFocusReturn();
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={backdrop} />
        <AlertDialog.Content {...focusReturn} className={panel}>
          <AlertDialog.Title className="display text-24">{title}</AlertDialog.Title>
          <AlertDialog.Description className="mt-3 text-16 text-muted">{description}</AlertDialog.Description>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-end">
            <AlertDialog.Cancel asChild>
              <Button variant="secondary">{cancelLabel}</Button>
            </AlertDialog.Cancel>
            <Button variant="destructive" loading={loading} loadingLabel={loadingLabel} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/** Extra words for a control that already has a name. Never the only place something important is written. */
export function Tooltip({ content, children }) {
  return (
    <RadixTooltip.Provider delayDuration={400}>
      <RadixTooltip.Root>
        <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
        <RadixTooltip.Portal>
          <RadixTooltip.Content
            sideOffset={8}
            collisionPadding={16}
            className="enter-fade z-toast max-w-narrow rounded-control border border-rim bg-raised px-3 py-2 text-14 text-text shadow-float"
          >
            {content}
          </RadixTooltip.Content>
        </RadixTooltip.Portal>
      </RadixTooltip.Root>
    </RadixTooltip.Provider>
  );
}

/** @param {{label: string, tabs: {value: string, label: string, content: import('react').ReactNode, disabled?: boolean}[], defaultValue?: string}} props */
export function Tabs({ label, tabs, defaultValue = tabs[0].value }) {
  const [value, setValue] = useState(defaultValue);
  const index = tabs.findIndex((tab) => tab.value === value);
  return (
    <RadixTabs.Root value={value} onValueChange={setValue}>
      <RadixTabs.List
        aria-label={label}
        className="inline-block max-w-full rounded-full border border-line-strong bg-well p-1"
      >
        <div className="segments" style={{ '--count': tabs.length, '--index': index }}>
          <span aria-hidden="true" className="segments-marker rounded-full bg-text shadow-button" />
          {tabs.map((tab) => (
            <RadixTabs.Trigger
              key={tab.value}
              value={tab.value}
              disabled={tab.disabled}
              className="motion-press relative min-h-touch rounded-full px-4 text-14 font-medium text-muted hover:text-text disabled:text-line-strong data-[state=active]:text-canvas"
            >
              {tab.label}
            </RadixTabs.Trigger>
          ))}
        </div>
      </RadixTabs.List>
      {tabs.map((tab) => (
        <RadixTabs.Content key={tab.value} value={tab.value} className="py-6">
          {tab.content}
        </RadixTabs.Content>
      ))}
    </RadixTabs.Root>
  );
}
