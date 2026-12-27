import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { useReducedMotion } from '../../lib/motion.js';
import { VoicesArt } from './VoicesArt.jsx';

const HeroScene = lazy(() => import('./HeroScene.jsx'));

/** What the scene adds is an answer to the mouse. Phones and tablets would only pay for it, so they keep the drawing. */
const WIDE_WITH_MOUSE = '(min-width: 64rem) and (hover: hover) and (pointer: fine)';

/** Weak devices, data savers and browsers without real graphics keep it too. */
function capable() {
  if (!window.matchMedia(WIDE_WITH_MOUSE).matches) return false;
  const { connection, deviceMemory = 8, hardwareConcurrency = 4 } = navigator;
  if (connection?.saveData || /2g|3g/.test(connection?.effectiveType ?? '')) return false;
  if (deviceMemory < 4 || hardwareConcurrency < 4) return false;
  const context = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  context?.getExtension('WEBGL_lose_context')?.loseContext();
  return Boolean(context);
}

/** Resolves once the page has loaded, the browser is idle and the hero is on screen. */
function whenQuiet(element, run) {
  let idle;
  const wait = window.requestIdleCallback ?? ((callback) => setTimeout(callback, 200));
  const cancel = window.cancelIdleCallback ?? clearTimeout;
  const watcher = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    watcher.disconnect();
    idle = wait(run);
  });
  const start = () => watcher.observe(element);
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
  return () => {
    window.removeEventListener('load', start);
    watcher.disconnect();
    cancel(idle);
  };
}

/** A scene that fails leaves the drawing in place, and nobody notices (3D-03). */
class Quietly extends Component {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * The drawing, and on capable devices the same picture with depth. Both fill the same box, so nothing shifts.
 * `children` lie on top of either.
 */
export function HeroVisual({ children }) {
  const box = useRef(null);
  const reducedMotion = useReducedMotion();
  const [scene, setScene] = useState('off');

  useEffect(() => {
    if (reducedMotion) return undefined;
    return whenQuiet(box.current, () => {
      if (capable()) setScene((current) => (current === 'off' ? 'loading' : current));
    });
  }, [reducedMotion]);

  const shown = !reducedMotion && (scene === 'loading' || scene === 'ready');
  const ready = shown && scene === 'ready';
  return (
    <div
      ref={box}
      data-follow=""
      data-scene={reducedMotion ? 'off' : scene}
      className="stage relative h-figure-lg overflow-clip"
    >
      <div className={cx('motion-fade absolute inset-0', ready && 'opacity-0')}>
        <VoicesArt />
      </div>
      {shown && (
        <Quietly onError={() => setScene('failed')}>
          <Suspense fallback={null}>
            <div className={cx('motion-fade absolute inset-0', !ready && 'opacity-0')}>
              <HeroScene onReady={() => setScene('ready')} onLost={() => setScene('failed')} />
            </div>
          </Suspense>
        </Quietly>
      )}
      {children}
    </div>
  );
}
