import { useSyncExternalStore } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';
const subscribe = (notify) => {
  const query = window.matchMedia(QUERY);
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
};

/** The same answer outside of rendering, for code that starts an animation. */
export const reducedMotion = () => {
  const { motion } = document.documentElement.dataset;
  return motion === 'reduce' || (motion !== 'allow' && window.matchMedia(QUERY).matches);
};

/** True when the person asked for less motion. Also true while prerendering, so nothing depends on movement. */
export const useReducedMotion = () => useSyncExternalStore(subscribe, reducedMotion, () => true);
