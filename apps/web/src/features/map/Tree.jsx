import { Link } from 'react-router';
import { Badge } from '../../components/ui/display.jsx';
import { cx } from '../../lib/cx.js';
import messages from '../../messages/insights.en.json';

const { map: copy } = messages;
const LINE = {
  supports: 'text-good',
  attacks: 'text-warn',
  answers: 'text-text',
  assumes: 'text-muted',
};
/** Lines meet a point beside its first words, so a long branch still starts on the first screen. */
const AT = 30;
const DASHES = { attacks: '6 5', assumes: '2 5' };

/** What it is, what it does to the point above it, and where it was said (MAP-02). */
function Point({ item, lang, placeOf }) {
  const { node, edge } = item;
  const to = placeOf(node);
  const text = (
    <>
      <span lang="en" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-14 text-muted">
        <span className="font-medium text-text">{copy.types[node.type]}</span>
        {edge && <span className={LINE[edge]}>{copy.edges[edge]}</span>}
        {node.added && <Badge>{copy.added}</Badge>}
      </span>
      <span className="mt-1 block text-16 break-words">{node.text}</span>
      {node.added && (
        <span lang="en" className="mt-1 block text-14 text-muted">
          {copy.addedText[node.added]}
        </span>
      )}
    </>
  );
  const look = cx(
    'block w-full rounded-control border bg-surface px-4 py-3 text-left',
    node.added ? 'border-dashed border-line-strong' : 'border-hairline',
  );
  if (!to) return <div className={look}>{text}</div>;
  return (
    <Link
      to={to}
      lang={lang}
      title={node.added ? copy.about : copy.place}
      className={cx(look, 'motion-press hover:bg-raised')}
    >
      {text}
    </Link>
  );
}

/** The line from a point to the one it belongs to. Drawn for the eye only: the words in the point say the same. */
const Join = ({ type, index, count }) => (
  // Out of the flow, because a drawing has a height of its own that would push the points apart.
  <div className="relative w-10 shrink-0 self-stretch">
    <svg aria-hidden="true" className={cx('absolute inset-0 size-full', LINE[type])}>
      {count > 1 && (
        <line
          className="text-line-strong"
          stroke="currentColor"
          strokeWidth="1.5"
          x1="1"
          x2="1"
          y1={index === 0 ? AT : 0}
          y2={index === count - 1 ? AT : '100%'}
        />
      )}
      <line stroke="currentColor" strokeWidth="1.5" strokeDasharray={DASHES[type]} x1="1" x2="100%" y1={AT} y2={AT} />
    </svg>
  </div>
);

/** From left to right, each point beside what belongs to it. The list underneath is the same as in the outline. */
function Drawn({ items, lang, placeOf, top = false }) {
  return (
    <ul className="flex flex-col">
      {items.map((item, index) => (
        <li key={item.node.id} className="flex items-start">
          {!top && <Join type={item.edge} index={index} count={items.length} />}
          <div className="w-figure shrink-0 py-2">
            <Point item={item} lang={lang} placeOf={placeOf} />
          </div>
          {item.children.length > 0 && (
            <>
              <svg aria-hidden="true" className="h-10 w-5 shrink-0 text-line-strong">
                <line stroke="currentColor" strokeWidth="1.5" x1="0" x2="100%" y1={AT} y2={AT} />
              </svg>
              <Drawn items={item.children} lang={lang} placeOf={placeOf} />
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

function Outline({ items, lang, placeOf, top = false }) {
  return (
    <ul className={cx('flex flex-col gap-3', !top && 'mt-3 border-l border-hairline pl-4 sm:pl-6')}>
      {items.map((item) => (
        <li key={item.node.id}>
          <Point item={item} lang={lang} placeOf={placeOf} />
          {item.children.length > 0 && <Outline items={item.children} lang={lang} placeOf={placeOf} />}
        </li>
      ))}
    </ul>
  );
}

/** One list in two shapes, so nobody gets less of it (MAP-04). @param {{items: any[], view: string, lang: string, placeOf: (node: any) => string | null}} props */
export function Tree({ items, view, lang, placeOf }) {
  if (view === 'outline') return <Outline top items={items} lang={lang} placeOf={placeOf} />;
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrolling box must be reachable by keyboard
    <div role="group" aria-label={copy.title} tabIndex={0} className="overflow-x-auto pb-4">
      <Drawn top items={items} lang={lang} placeOf={placeOf} />
    </div>
  );
}
