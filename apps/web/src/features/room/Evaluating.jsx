import { ActionLink } from '../../app/AppShell.jsx';
import { ProgressStages } from '../../components/ui/display.jsx';
import messages from '../../messages/room.en.json';

const { evaluating: copy } = messages;
const STAGES = ['reading', 'checking_evidence', 'scoring', 'writing_feedback'];

/** Real steps, as the server reports them. No percentages, because nobody knows them (SOLO-08, SOLO-09). */
export function Evaluating({ stage }) {
  const at = Math.max(0, STAGES.indexOf(stage));
  return (
    <div className="enter-page flex w-full max-w-narrow flex-col gap-8">
      <div>
        <h2 className="display text-title">{copy.title}</h2>
        <p className="mt-2 text-16 text-muted">{copy.text}</p>
      </div>
      <ProgressStages
        label={copy.label}
        stateLabels={copy.states}
        stages={STAGES.map((key, index) => ({
          key,
          label: copy.stages[key],
          state: index < at ? 'done' : index === at ? 'current' : 'waiting',
        }))}
      />
      <div>
        <ActionLink to="/app" variant="secondary">
          {copy.leave}
        </ActionLink>
      </div>
    </div>
  );
}
