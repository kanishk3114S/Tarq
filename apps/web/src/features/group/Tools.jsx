import { CloseIcon, HandIcon } from '../../components/icons.jsx';
import { Button, IconButton } from '../../components/ui/Button.jsx';
import { cx } from '../../lib/cx.js';
import { clock, fill } from '../../lib/format.js';
import messages from '../../messages/room.en.json';
import { AGENTS, sideOf, speakerName } from '../room/speakers.js';

const { group: copy } = messages;
const SOON = 10;
/** Read out loud at these, and never every second. */
const SAID_AT = [30, 10];

const chip = (on) =>
  cx(
    'motion-press inline-flex min-h-touch items-center gap-2 rounded-full border px-3 text-14 sm:px-4 font-medium active:scale-97',
    on ? 'border-text bg-text text-canvas' : 'border-line-strong text-text hover:border-text',
  );

/** How long the person still has. Numbers of one width, so nothing trembles. */
function Clock({ left, closing }) {
  const spoken = SAID_AT.find((mark) => left <= mark && left > mark - 3);
  return (
    <p className="flex items-baseline gap-2">
      <span role="timer" className={cx('tabular text-24', left <= SOON && 'text-warn')}>
        {clock(left)}
      </span>
      <span className="text-14 text-muted">{closing ? copy.yourSummary : copy.yourTurn}</span>
      <span role="status" className="sr-only">
        {spoken && fill(copy.left, { count: spoken })}
      </span>
    </p>
  );
}

/**
 * Steering the discussion, right above the field and the microphone: the clock, hand and pass, and whom it is for.
 * @param {{mine: boolean, closing: boolean, left: number | null, listening: boolean, raised: boolean, busy: string,
 *   note?: string, target: any, mentions: string[], onHand: (raised: boolean) => void, onPass: () => void,
 *   onMention: (agent: string) => void, onClear: () => void}} props
 */
export function Tools(props) {
  const { mine, closing, left, listening, raised, busy, note, target, mentions } = props;
  const { onHand, onPass, onMention, onClear } = props;
  const hint = note || (raised && !mine ? copy.raised : listening && mine ? copy.listenFirst : '');
  return (
    <div className="mx-auto flex w-full max-w-measure flex-col gap-2 pt-2">
      {mine && (
        <div className="flex min-h-touch items-center justify-between gap-2">
          {left === null ? <span className="text-14 text-muted">{hint}</span> : <Clock left={left} closing={closing} />}
          <Button variant="secondary" loading={busy === 'pass'} loadingLabel={copy.passing} onClick={onPass}>
            {closing ? copy.skip : copy.pass}
          </Button>
        </div>
      )}
      {!closing && (
        <div className="flex flex-wrap items-center gap-2">
          {AGENTS.map((agent) => {
            const on = mentions.includes(agent);
            return (
              <button
                key={agent}
                type="button"
                aria-pressed={on}
                aria-label={fill(copy.mention, { name: speakerName(agent) })}
                onClick={() => onMention(agent)}
                className={chip(on)}
              >
                <span
                  aria-hidden="true"
                  className={cx(!on && (sideOf(agent, '') === 'for' ? 'text-for' : 'text-against'))}
                >
                  @
                </span>
                {speakerName(agent)}
              </button>
            );
          })}
          {!mine && (
            <button
              type="button"
              aria-pressed={raised}
              aria-busy={busy === 'hand' || undefined}
              onClick={() => onHand(!raised)}
              className={cx(chip(raised), 'ml-auto')}
            >
              <HandIcon className="size-5" />
              {raised ? copy.lower : copy.raise}
            </button>
          )}
        </div>
      )}
      {target && (
        <div className="well flex items-start gap-3 py-1 pl-4 pr-1">
          <p className="min-w-0 grow py-2 text-14">
            <span className="font-medium">{fill(copy.answering, { name: speakerName(target.turn.participant) })}</span>
            {target.quote && <span className="block truncate text-muted">“{target.quote}”</span>}
          </p>
          <IconButton label={copy.clear} onClick={onClear}>
            <CloseIcon className="size-5" />
          </IconButton>
        </div>
      )}
      {hint && !(mine && left === null) && (
        <p role="status" className="text-14 text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
