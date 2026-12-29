import { useState } from 'react';
import { ChevronDownIcon } from '../../components/icons.jsx';

/** Something to open. Where there is room for it, it is open from the start (PRD 13: one screen on a phone). */
export function Fold({ title, note, className = '', closed = false, children }) {
  const [open, setOpen] = useState(() => !closed && window.matchMedia('(min-width: 60rem)').matches);
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className={`group ${className}`}>
      <summary className="flex min-h-touch list-none items-center justify-between gap-4 rounded-control py-2 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block text-16 font-medium">{title}</span>
          {note && <span className="block text-14 text-muted">{note}</span>}
        </span>
        <ChevronDownIcon className="motion-press size-5 shrink-0 text-muted group-open:rotate-180" />
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}
