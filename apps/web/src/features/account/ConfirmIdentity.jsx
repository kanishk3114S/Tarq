import { useQueryClient } from '@tanstack/react-query';
import { createContext, use, useCallback, useRef, useState } from 'react';
import { useSession } from '../../app/session-context.js';
import { Dialog } from '../../components/ui/overlays.jsx';
import messages from '../../messages/app.en.json';
import { SignInAgain } from './SignInAgain.jsx';

const { auth, common } = messages;

const ConfirmContext = createContext(/** @type {<T>(work: () => Promise<T>) => Promise<T>} */ ((work) => work()));
/** Run something that needs a recent sign-in. If the last one is too old, ask for it and then run it again. */
export const useConfirmed = () => use(ConfirmContext);

/**
 * One dialog for two moments: the session has ended while somebody was working (AUTH-14), or a change needs a fresh
 * sign-in. The page behind it stays as it is, with everything that was typed.
 */
export function ConfirmIdentity({ children }) {
  const { status, session } = useSession();
  const queries = useQueryClient();
  const [asking, setAsking] = useState(false);
  const waiting = useRef(/** @type {{resolve: () => void, reject: (error: unknown) => void} | null} */ (null));

  const confirmed = useCallback(async (work) => {
    try {
      return await work();
    } catch (error) {
      if (error.code !== 'RECENT_AUTH_REQUIRED') throw error;
      setAsking(true);
      await new Promise((resolve, reject) => {
        waiting.current = { resolve: () => resolve(undefined), reject: () => reject(error) };
      });
      return work();
    }
  }, []);
  const finish = (outcome) => {
    setAsking(false);
    waiting.current?.[outcome]();
    waiting.current = null;
  };
  const expired = status === 'expired';
  return (
    <ConfirmContext value={confirmed}>
      {children}
      <Dialog
        open={expired || asking}
        onOpenChange={(open) => !open && (expired ? session.forget() : finish('reject'))}
        title={expired ? auth.expired.title : auth.expired.recentTitle}
        description={expired ? auth.expired.text : auth.expired.recentText}
        closeLabel={expired ? auth.expired.leave : common.cancel}
      >
        <SignInAgain
          onDone={() => {
            finish('resolve');
            // What failed while signed out loads now.
            void queries.invalidateQueries();
          }}
        />
      </Dialog>
    </ConfirmContext>
  );
}
