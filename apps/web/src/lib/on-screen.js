/**
 * Calls `run` once, when the element first comes into view after having been out of it. What a visitor already sees is
 * never animated again, and without this script everything is simply visible (MOTION-04).
 * @param {Element} element
 * @param {() => void} run
 * @returns {() => void} stop
 */
export function onEnter(element, run) {
  let wasAway = false;
  const watcher = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) {
      wasAway = true;
      return;
    }
    watcher.disconnect();
    if (wasAway) run();
  });
  watcher.observe(element);
  return () => watcher.disconnect();
}
