import { Suspense, lazy, useState } from 'react';
import { Button } from '../../components/ui/Button.jsx';
import messages from '../../messages/en.json';

const load = () => import('./StartDialog.jsx');
const StartDialog = lazy(load);

/** The main action. Debates need accounts, which come in Phase 2, so it opens a dialog that says exactly that. */
export function StartButton({ className }) {
  const [open, setOpen] = useState(false);
  const [used, setUsed] = useState(false);
  const start = async () => {
    try {
      await load();
      setUsed(true);
      setOpen(true);
    } catch {
      // The dialog could not be fetched. The same information is on the About page, so the button still works.
      window.location.assign('/about#status');
    }
  };
  return (
    <>
      <Button
        className={className}
        aria-haspopup="dialog"
        onClick={start}
        onPointerEnter={() => load().catch(() => {})}
        onFocus={() => load().catch(() => {})}
      >
        {messages.common.start}
      </Button>
      {used && (
        <Suspense>
          <StartDialog open={open} onOpenChange={setOpen} />
        </Suspense>
      )}
    </>
  );
}
