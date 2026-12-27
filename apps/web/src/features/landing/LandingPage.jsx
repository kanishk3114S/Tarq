import { AgainstMark, CheckIcon, ChevronDownIcon, ForMark } from '../../components/icons.jsx';
import { buttonClass } from '../../components/ui/Button.jsx';
import { GlassFolder } from '../../components/ui/GlassFolder.jsx';
import { Reveal } from '../../components/ui/InteractiveSurface.jsx';
import { cx } from '../../lib/cx.js';
import messages from '../../messages/en.json';
import { Bento } from './Bento.jsx';
import { HeroVisual } from './HeroVisual.jsx';
import { SampleReport } from './SampleReport.jsx';
import { StartButton } from './StartButton.jsx';
import { VoicesArt } from './VoicesArt.jsx';

const { landing } = messages;

/** One turn of the example exchange, in glass over the voices. `rest` is how far it is turned, `drift` how far it moves. */
function Turn({ side, rest, drift, className }) {
  const { who, text } = landing.hero.exchange[side];
  const Mark = side === 'for' ? ForMark : AgainstMark;
  return (
    <div
      style={{ '--rest': rest, '--drift': drift }}
      className={cx('stage-turn glass rim shadow-float absolute w-3/4 max-w-turn rounded-panel p-4 sm:p-5', className)}
    >
      <p className="flex items-center gap-2 text-14 text-muted">
        <Mark className={`size-3 ${side === 'for' ? 'text-for' : 'text-against'}`} />
        {who}
      </p>
      <p className="mt-2 text-16 sm:text-18">{text}</p>
    </div>
  );
}

function Hero() {
  const { hero } = landing;
  return (
    <section aria-labelledby="hero-title" className="pb-12">
      <div className="page-x flex flex-col items-center pt-10 text-center sm:pt-12">
        <ul className="flex divide-x divide-line-strong rounded-full bg-raised/70 px-2 py-2 text-12 text-muted shadow-rim">
          {hero.eyebrow.map((item) => (
            <li key={item} className="px-2 leading-none sm:px-3">
              {item}
            </li>
          ))}
        </ul>
        <h1 id="hero-title" className="display hero-title mt-5 text-hero">
          {hero.title}
        </h1>
        <p className="mt-4 max-w-measure text-16 text-muted sm:text-18">{hero.text}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <StartButton />
          <a href="#sample" data-follow="" className={buttonClass({ variant: 'secondary' })}>
            {hero.sample}
          </a>
        </div>
      </div>
      <figure className="mt-8">
        <HeroVisual>
          <span aria-hidden="true" className="stage-line" />
          <Turn side="for" rest="5deg" drift="-10px" className="turn-for" />
          <Turn side="against" rest="-5deg" drift="-18px" className="turn-against" />
        </HeroVisual>
        <figcaption className="page-x mt-4 text-center text-14 text-muted">{hero.caption}</figcaption>
      </figure>
    </section>
  );
}

const FOLDER_SIDES = { solo: 'for', duo: 'against', group: 'both' };
function Modes() {
  const { modes } = landing;
  return (
    <section aria-labelledby="modes-title" className="later page-x py-16 md:py-24">
      <h2 id="modes-title" className="display text-title">
        {modes.title}
      </h2>
      <p className="mt-3 text-16 text-muted">{modes.text}</p>
      <ul className="mt-6 grid gap-x-6 gap-y-16 md:grid-cols-3">
        {modes.items.map(({ key, name, pitch, who, trains, input, sheets }, index) => (
          <Reveal
            as="li"
            key={key}
            delay={index * 80}
            className="mx-auto grid w-full max-w-narrow items-center gap-x-10 gap-y-6 sm:max-w-none sm:grid-cols-2 md:grid-cols-1 md:content-start"
          >
            <GlassFolder
              name={name}
              side={FOLDER_SIDES[key]}
              seed={index * 9 + 4}
              sheets={sheets}
              messages={modes.folder}
            />
            <div>
              <p className="text-18">{pitch}</p>
              <dl className="mt-4 grid grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-14">
                {[
                  [modes.who, who],
                  [modes.trains, trains],
                  [modes.input, input],
                ].map(([term, value]) => (
                  <div key={term} className="contents">
                    <dt className="text-muted">{term}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </Reveal>
        ))}
      </ul>
    </section>
  );
}

/** Four moves as the conversation they are: yours on one side, what comes back on the other. */
const MOVES = {
  argue: { Mark: ForMark, mark: 'text-for', bubble: 'bg-for-dim', own: true },
  challenge: { Mark: AgainstMark, mark: 'text-against', bubble: 'bg-against-dim' },
  repair: { Mark: ForMark, mark: 'text-for', bubble: 'bg-for-dim', own: true },
  improve: { Mark: CheckIcon, mark: 'text-good', bubble: 'bg-raised' },
};
function How() {
  return (
    <section
      aria-labelledby="how-title"
      className="later page-x grid gap-x-12 gap-y-8 py-16 md:grid-cols-[1fr_2fr] md:py-24"
    >
      <h2 id="how-title" className="display text-title">
        {landing.how.title}
      </h2>
      <ol className="flex flex-col gap-8">
        {landing.how.steps.map(({ key, name, text, example }) => {
          const { Mark, mark, bubble, own } = MOVES[key];
          return (
            <Reveal as="li" key={key} className={cx('flex w-11/12 max-w-measure flex-col gap-2', own && 'self-end')}>
              <h3 className="flex flex-wrap items-center gap-x-2 text-16 font-medium">
                <Mark className={cx('shrink-0', key === 'improve' ? 'size-4' : 'size-3', mark)} />
                {name}
                <span className="font-normal text-muted">{text}</span>
              </h3>
              <p className={cx('rounded-panel px-5 py-4 text-18 shadow-rim', bubble)}>{example}</p>
            </Reveal>
          );
        })}
      </ol>
    </section>
  );
}

/** Native details elements: they open without JavaScript, and find-in-page can search them. */
function Faq() {
  return (
    <section
      aria-labelledby="faq-title"
      className="later page-x grid gap-x-12 gap-y-6 py-16 md:grid-cols-[1fr_2fr] md:py-24"
    >
      <h2 id="faq-title" className="display text-title">
        {landing.faq.title}
      </h2>
      <div className="panel rim divide-y divide-hairline px-5 py-2 sm:px-6">
        {landing.faq.items.map(({ q, a }) => (
          <details key={q} className="group">
            <summary className="flex min-h-touch list-none items-center justify-between gap-4 rounded-control py-4 text-16 font-medium [&::-webkit-details-marker]:hidden">
              {q}
              <span className="motion-press inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-raised text-muted shadow-rim group-open:rotate-180 group-hover:text-text">
                <ChevronDownIcon className="size-4" />
              </span>
            </summary>
            <p className="enter-rise max-w-measure pb-5 text-16 text-muted">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section aria-labelledby="closing-title" className="later page-x py-16">
      <div className="panel rim overflow-clip">
        <div className="closing-art absolute inset-0">
          <VoicesArt />
        </div>
        <div className="relative flex flex-col items-center px-6 py-16 text-center md:py-24">
          <h2 id="closing-title" className="display text-hero">
            {landing.closing.title}
          </h2>
          <p className="mb-6 mt-3 text-18 text-muted">{landing.closing.text}</p>
          <StartButton />
        </div>
      </div>
    </section>
  );
}

export default function LandingPage() {
  return (
    <>
      <Hero />
      <SampleReport />
      <Modes />
      <How />
      <Bento />
      <Faq />
      <Closing />
    </>
  );
}
