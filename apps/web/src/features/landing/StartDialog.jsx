import { Link } from 'react-router';
import { buttonClass } from '../../components/ui/Button.jsx';
import { Dialog } from '../../components/ui/overlays.jsx';
import messages from '../../messages/en.json';

const { startDialog, common } = messages;

export default function StartDialog({ open, onOpenChange }) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={startDialog.title}
      description={startDialog.text}
      closeLabel={common.close}
    >
      <p className="mt-4 text-16">{startDialog.next}</p>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <Link
          to="/#sample"
          className={buttonClass()}
          onClick={(event) => {
            event.preventDefault();
            onOpenChange(false);
            // After the dialog has given focus back, or it would scroll the page to the button again.
            setTimeout(() => {
              const heading = document.getElementById('sample-title');
              heading?.focus({ preventScroll: true });
              heading?.scrollIntoView();
            }, 50);
          }}
        >
          {startDialog.sample}
        </Link>
        <Link to="/how-scoring-works" className={buttonClass({ variant: 'secondary' })}>
          {startDialog.scoring}
        </Link>
      </div>
    </Dialog>
  );
}
