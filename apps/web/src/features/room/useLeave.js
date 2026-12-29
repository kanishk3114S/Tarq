import { useEffect, useRef } from 'react';

/**
 * Asks before somebody leaves a running debate (LIFE-05): the back button, closing the tab and reloading. Links inside
 * the room ask by themselves. A step is added to the history, so that "back" lands here first.
 * @param {boolean} on @param {() => void} onBack
 */
export function useLeaveGuard(on, onBack) {
  const ask = useRef(onBack);
  useEffect(() => {
    ask.current = onBack;
  });
  useEffect(() => {
    if (!on) return undefined;
    const hold = () => {
      if (!window.history.state?.room) window.history.pushState({ ...window.history.state, room: true }, '');
    };
    const back = () => {
      hold();
      ask.current();
    };
    const close = (event) => event.preventDefault();
    hold();
    window.addEventListener('popstate', back);
    window.addEventListener('beforeunload', close);
    return () => {
      window.removeEventListener('popstate', back);
      window.removeEventListener('beforeunload', close);
    };
  }, [on]);
}
