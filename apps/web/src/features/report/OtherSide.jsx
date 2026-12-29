import { Link } from 'react-router';
import { AlertIcon, CheckIcon, CloseIcon, SpinnerIcon } from '../../components/icons.jsx';
import messages from '../../messages/room.en.json';
import { Part } from './Notes.jsx';

const { other: copy } = messages.report;
/** A sign and a word, so colour says nothing alone (A11Y-05). */
const LOOKS = {
  fair: { Icon: CheckIcon, tone: 'text-good' },
  partly: { Icon: AlertIcon, tone: 'text-warn' },
  missed: { Icon: CloseIcon, tone: 'text-muted' },
};

/** After arguing the other side: what became of this person's own earlier arguments (PRD 23.3). Never part of a score. */
export function OtherSide({ fairness, lang }) {
  const { status, debate_id: earlier, points } = fairness;
  return (
    <Part
      title={copy.title}
      aside={
        <Link
          to={`/app/debate/${earlier}/report`}
          className="link inline-flex min-h-touch shrink-0 items-center text-14 print:hidden"
        >
          {copy.earlier}
        </Link>
      }
    >
      <p className="max-w-measure text-14 text-muted">{copy.text}</p>
      {status === 'running' && (
        <p role="status" className="mt-4 flex items-center gap-3 text-16 text-muted">
          <SpinnerIcon className="spin-slow size-5" />
          {copy.running}
        </p>
      )}
      {status === 'unavailable' && <p className="mt-4 text-16 text-muted">{copy.unavailable}</p>}
      {status === 'ready' && (
        <ul className="mt-2 divide-y divide-hairline">
          {points.map(({ text, treatment, quote, note }) => {
            const { Icon, tone } = LOOKS[treatment];
            return (
              <li key={text} className="py-5">
                <h3 className={`flex items-center gap-2 text-16 font-medium ${tone}`}>
                  <Icon className="size-5 shrink-0" />
                  {copy[treatment]}
                </h3>
                <dl className="mt-3 grid gap-4 sm:grid-cols-2">
                  <div>
                    <dt className="text-14 text-muted">{copy.you}</dt>
                    <dd lang={lang} className="mt-1 text-16">
                      “{text}”
                    </dd>
                  </div>
                  {quote && (
                    <div>
                      <dt className="text-14 text-muted">{copy.now}</dt>
                      <dd lang={lang} className="mt-1 text-16">
                        “{quote.text}”
                      </dd>
                    </div>
                  )}
                </dl>
                <p className="mt-3 text-16 text-muted">{note}</p>
              </li>
            );
          })}
        </ul>
      )}
    </Part>
  );
}
