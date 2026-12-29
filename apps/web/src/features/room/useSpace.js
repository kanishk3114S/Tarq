import { useEffect, useRef } from 'react';

/** The space bar starts and stops speaking, unless it has something else to do where the focus is (ROOM-03). @param {(() => void) | null} act */
export function useSpace(act) {
  const newest = useRef(act);
  useEffect(() => {
    newest.current = act;
  });
  useEffect(() => {
    const press = (event) => {
      if (event.code !== 'Space' || event.repeat || !newest.current) return;
      const at = /** @type {HTMLElement} */ (event.target);
      if (at.closest?.('input, textarea, select, button, a, summary, [role="dialog"], [role="alertdialog"]')) return;
      event.preventDefault();
      newest.current();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);
}
