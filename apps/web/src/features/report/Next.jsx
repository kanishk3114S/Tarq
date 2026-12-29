import { Link, useNavigate } from 'react-router';
import rubrics from '../../../../../config/rubrics.json';
import { ActionLink } from '../../app/AppShell.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { SideLight, Surface } from '../../components/ui/InteractiveSurface.jsx';
import { errorText } from '../../lib/errors.js';
import messages from '../../messages/room.en.json';
import { FormError } from '../account/fields.jsx';
import { useDebateActions } from '../debates/useDebateActions.js';
import { Note, Part } from './Notes.jsx';

const { report: copy } = messages;
const criterionName = (mode, key) => rubrics.modes[mode].find((criterion) => criterion.key === key)?.name ?? key;
const repairPath = (id, unit) => `/app/debate/${id}/repair/${encodeURIComponent(unit)}`;

/** The one thing to do next, and what starts it (block 3). The quickest way comes first: one argument, one minute. */
export function Next({ debate, report }) {
  const { next_step: step, weakest } = report;
  const target = weakest.find(({ criterion }) => criterion === step.criterion) ?? weakest[0];
  const navigate = useNavigate();
  const { busy, failure, repeat } = useDebateActions(debate);
  const again = async (other) => {
    const made = await repeat(other);
    if (made) navigate(`/app/debate/${made.id}`);
  };
  return (
    <Surface className="p-6 sm:p-7">
      <SideLight side={debate.user_position} />
      <h2 className="text-14 text-muted">{copy.next}</h2>
      <p className="display mt-1 text-24">{criterionName(debate.mode, step.criterion)}</p>
      <p className="mt-2 max-w-measure text-18">{step.instruction}</p>
      {target && <p className="mt-2 text-14 text-muted print:hidden">{copy.nextText}</p>}
      <div className="mt-5 flex flex-wrap gap-3 print:hidden">
        {target && <ActionLink to={repairPath(debate.id, target.unit_id)}>{copy.repair}</ActionLink>}
        <Button
          variant={target ? 'secondary' : 'primary'}
          loading={busy === 'again'}
          loadingLabel={copy.working}
          onClick={() => void again(false)}
        >
          {copy.tryAgain}
        </Button>
        {debate.user_position !== 'explore' && (
          <Button
            variant="secondary"
            loading={busy === 'other'}
            loadingLabel={copy.working}
            onClick={() => void again(true)}
          >
            {copy.otherSide}
          </Button>
        )}
      </div>
      <FormError>{failure && errorText(failure)}</FormError>
    </Surface>
  );
}

/** Up to three weak arguments, each with a way to make it again (REPAIR-01). */
export function Weakest({ debate, weakest, notes }) {
  if (!weakest.length) return null;
  return (
    <Part title={copy.weakest}>
      <div className="divide-y divide-hairline">
        {weakest.map((weak, index) => (
          <Note
            key={weak.unit_id}
            debateId={debate.id}
            lang={debate.language}
            note={notes[index]}
            heading={criterionName(debate.mode, weak.criterion)}
            suggestion={weak.stronger_version}
            action={
              <Link
                to={repairPath(debate.id, weak.unit_id)}
                className="link inline-flex min-h-touch items-center text-16 font-medium print:hidden"
              >
                {copy.repairThis}
              </Link>
            }
          >
            <p>{weak.weakness}</p>
            <p className="mt-2">
              <span className="font-medium text-text">{copy.matters}.</span> {weak.why_it_matters}
            </p>
          </Note>
        ))}
      </div>
    </Part>
  );
}
