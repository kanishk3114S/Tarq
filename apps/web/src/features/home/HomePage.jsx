import { Navigate } from 'react-router';
import { ActionLink } from '../../app/AppShell.jsx';
import { useSession } from '../../app/session-context.js';
import { EmptyState } from '../../components/ui/display.jsx';
import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';

const { home } = messages;

export default function HomePage() {
  const { user } = useSession();
  if (user.onboarding.status === 'pending') return <Navigate to="/app/onboarding" replace />;
  return (
    <div className="page-x py-8">
      <h1 className="display text-title">{fill(home.title, { name: user.display_name })}</h1>
      <div className="mt-8">
        <EmptyState
          title={home.empty.title}
          text={home.empty.text}
          action={
            <ActionLink to="/app/settings" variant="secondary">
              {home.settings}
            </ActionLink>
          }
        />
      </div>
    </div>
  );
}
