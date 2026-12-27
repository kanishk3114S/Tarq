import { useState } from 'react';
import { QuoteBlock, TranscriptSegment } from '../../components/debate/talk.jsx';
import { ScoreDial } from '../../components/scoring/ScoreDial.jsx';
import { SegmentedControl } from '../../components/ui/choices.jsx';
import { Badge, SideBadge } from '../../components/ui/display.jsx';
import { Reveal } from '../../components/ui/InteractiveSurface.jsx';
import { fill } from '../../lib/format.js';
import messages from '../../messages/en.json';
import { EXAMPLE_SCORE, STRONG_SEGMENT, WEAK_SEGMENTS } from './example-data.js';

const { sample } = messages.landing;
const { common } = messages;
const MARKED = [STRONG_SEGMENT, ...WEAK_SEGMENTS];

/**
 * A whole report in small: what was said on the left, what we say about it on the right, tied together by numbers.
 * One note is open at a time, and the line it is about lights up.
 */
export function SampleReport() {
  const [language, setLanguage] = useState('en');
  const [openNote, setOpenNote] = useState(2);
  const { lang, segments, suggestions } = sample.content[language];
  const toggle = (number) => setOpenNote((now) => (now === number ? 0 : number));
  const markFor = (index) => {
    const number = MARKED.indexOf(index) + 1;
    if (!number) return undefined;
    return {
      kind: number === 1 ? 'strong' : 'weak',
      number,
      label: fill(sample.noteLink, { number }),
      href: `#note-${number}`,
    };
  };
  const quoteOf = (number) => ({
    number,
    id: `note-${number}`,
    lang,
    quote: segments[MARKED[number - 1]].text,
    seconds: segments[MARKED[number - 1]].seconds,
    open: openNote === number,
    onToggle: () => toggle(number),
  });
  return (
    <section id="sample" aria-labelledby="sample-title" className="page-x scroll-mt-16 py-16 md:py-24">
      <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between md:gap-12">
        <div>
          <h2 id="sample-title" tabIndex={-1} className="display text-title outline-none">
            {sample.title}
          </h2>
          <p className="mt-3 max-w-measure text-16 text-muted">{sample.text}</p>
        </div>
        <div className="shrink-0">
          <SegmentedControl
            hideLabel
            label={sample.language}
            value={language}
            onChange={setLanguage}
            options={Object.entries(sample.languages).map(([value, label]) => ({ value, label }))}
          />
        </div>
      </div>

      <Reveal className="panel rim mt-8 grid md:grid-cols-[5fr_6fr]">
        <div className="p-3 pt-5 sm:p-6 md:pt-8">
          <div className="px-3">
            <div className="flex items-center gap-2">
              <Badge>{common.example}</Badge>
              <SideBadge side="for" label={common.for} />
            </div>
            <p className="mt-5 text-14 text-muted">{sample.topicLabel}</p>
            <p className="display mt-1 text-24">{sample.topic}</p>
            <h3 className="mt-6 text-14 text-muted">{sample.spoken}</h3>
          </div>
          <div className="mt-2">
            {segments.map(({ seconds, text }, index) => (
              <TranscriptSegment
                key={seconds}
                seconds={seconds}
                text={text}
                lang={lang}
                mark={markFor(index)}
                active={openNote > 0 && MARKED[openNote - 1] === index}
                onMark={setOpenNote}
              />
            ))}
          </div>
        </div>

        <div className="border-t border-hairline p-6 md:border-l md:border-t-0 md:p-8">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:gap-8">
            <div className="w-figure-sm shrink-0 self-center">
              <ScoreDial
                animate
                score={EXAMPLE_SCORE}
                levelNames={common.levels}
                messages={{ outOf: sample.outOf, label: sample.scoreLabel }}
              />
            </div>
            <div>
              <h3 className="text-14 text-muted">{sample.verdictLabel}</h3>
              <p className="mt-1 text-18">{sample.verdict}</p>
            </div>
          </div>

          <h3 className="mt-8 text-14 text-muted">{sample.strongest}</h3>
          <QuoteBlock {...quoteOf(1)} kind="strong" heading={sample.strong.heading} why={sample.strong.why} />

          <h3 className="mt-3 border-t border-hairline pt-6 text-14 text-muted">{sample.weakest}</h3>
          <div className="divide-y divide-hairline">
            {sample.weak.map(({ slip, heading, why }, index) => (
              <QuoteBlock
                key={slip}
                {...quoteOf(index + 2)}
                kind="weak"
                heading={heading}
                slip={slip}
                why={why}
                suggestion={{ label: sample.suggestion, text: suggestions[index] }}
              />
            ))}
          </div>
          <p className="border-t border-hairline pt-5 text-14 text-muted">
            <strong className="font-medium text-text">{fill(sample.slips, { count: sample.weak.length })}.</strong>{' '}
            {sample.slipsText}
          </p>
        </div>
      </Reveal>
    </section>
  );
}
