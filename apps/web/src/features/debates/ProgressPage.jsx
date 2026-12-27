import { ActionLink } from '../../app/AppShell.jsx';
import { useRead } from '../../app/useRead.js';
import { EmptyState } from '../../components/ui/display.jsx';
import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import { Failed, Loaded } from '../settings/parts.jsx';
import { ScoredSteps } from './ScoredSteps.jsx';

const { progress } = messages;

/** Nothing here is made up: until there are trends, it says what they need (PRD 22, "No fake numbers"). */
export default function ProgressPage() {
  const query = useRead(['dashboard'], '/dashboard');
  return (
    <div className="page-x py-8">
      <h1 className="display text-title">{progress.title}</h1>
      <div className="mt-8 max-w-measure">
        <Loaded query={query}>
          {({ skills }) => {
            if (!skills.ok) return <Failed error={null} onRetry={() => query.refetch()} retrying={query.isFetching} />;
            const { scored_debates: count, needed } = skills.data;
            if (count >= needed)
              return <EmptyState title={fill(progress.count, { count, needed })} text={progress.soon} />;
            return (
              <EmptyState
                title={fill(progress.empty.title, { needed })}
                text={progress.empty.text}
                action={
                  <div className="flex flex-col items-start gap-6">
                    <div className="w-full">
                      <ScoredSteps count={count} needed={needed} />
                    </div>
                    <ActionLink to="/app/debate/new">{progress.empty.action}</ActionLink>
                  </div>
                }
              />
            );
          }}
        </Loaded>
      </div>
    </div>
  );
}
