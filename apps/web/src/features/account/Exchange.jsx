import { useEffect, useState } from 'react';
import { AgainstMark, ArrowRightIcon, ForMark, PauseIcon, PlayIcon } from '../../components/icons.jsx';
import { IconButton } from '../../components/ui/Button.jsx';
import { Badge } from '../../components/ui/display.jsx';
import { useReducedMotion } from '../../lib/motion.js';
import messages from '../../messages/app.en.json';
import publicMessages from '../../messages/en.json';
import { VoicesArt } from '../landing/VoicesArt.jsx';

const { exchange: copy } = messages.auth;
const { common } = publicMessages;
const TURN_MS = 8000;

const Line = ({ side, Mark, color, children }) => (
  <p className="flex items-start gap-3 text-16">
    <Mark className={`mt-2 size-3 shrink-0 ${color}`} />
    <span className="sr-only">{common[side]}: </span>
    <span className={side === 'for' ? undefined : 'text-muted'}>{children}</span>
  </p>
);

/**
 * Beside the form on a wide screen: two voices, and one thing at a time that makes an argument better, each with a made
 * up exchange. It moves by itself, so it can be stopped (WCAG 2.2.2), and it stands still for less motion.
 */
export function Exchange() {
  const still = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const playing = !still && !paused;
  useEffect(() => {
    if (!playing) return undefined;
    const timer = setTimeout(() => setIndex((index + 1) % copy.items.length), TURN_MS);
    return () => clearTimeout(timer);
  }, [playing, index]);
  const { title, against, reply } = copy.items[index];
  return (
    <section aria-label={copy.label} className="relative mt-10 hidden max-w-measure md:block">
      <div
        data-playing={playing ? '' : undefined}
        className="voices relative h-figure-sm overflow-hidden rounded-panel opacity-90"
      >
        <VoicesArt />
      </div>
      <div className="glass rim relative mx-6 -mt-12 rounded-panel p-6 shadow-float">
        <div className="flex items-center justify-between gap-4">
          <Badge>{common.example}</Badge>
          <div className="-my-2 -mr-2 flex">
            {!still && (
              <IconButton label={paused ? copy.play : copy.pause} onClick={() => setPaused(!paused)}>
                {paused ? <PlayIcon className="size-4" /> : <PauseIcon className="size-4" />}
              </IconButton>
            )}
            <IconButton label={copy.next} onClick={() => setIndex((index + 1) % copy.items.length)}>
              <ArrowRightIcon className="size-5" />
            </IconButton>
          </div>
        </div>
        <div key={index} className="enter-fade mt-3 flex min-h-figure-sm flex-col gap-3">
          <h2 className="display text-20">{title}</h2>
          <Line side="against" Mark={AgainstMark} color="text-against">
            {against}
          </Line>
          <Line side="for" Mark={ForMark} color="text-for">
            {reply}
          </Line>
        </div>
      </div>
    </section>
  );
}
