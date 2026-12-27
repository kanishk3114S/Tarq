import { useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { buttonClass } from '../../components/ui/Button.jsx';
import { hadSession } from '../../lib/session-hint.js';
import messages from '../../messages/en.json';

const never = () => () => {};
/** Where "Start debating" leads. The finished HTML is the same for everybody, so this is known only in the browser. */
const useStartPath = () =>
  useSyncExternalStore(
    never,
    () => (hadSession() ? '/app' : '/register'),
    () => '/register',
  );

/** The main action: to the app for somebody who signed in here before, to a new account for everybody else. */
export const StartButton = ({ className }) => (
  <Link to={useStartPath()} data-follow="" className={buttonClass({ className })}>
    {messages.common.start}
  </Link>
);
