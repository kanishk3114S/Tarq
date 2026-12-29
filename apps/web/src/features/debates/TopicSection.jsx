import { useState } from 'react';
import { AgainstMark, ForMark, RetryIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Badge, Skeleton } from '../../components/ui/display.jsx';
import { Surface } from '../../components/ui/InteractiveSurface.jsx';
import messages from '../../messages/app.en.json';
import { Loaded } from '../settings/parts.jsx';
import { CustomTopic } from './CustomTopic.jsx';
import { Fold } from './Fold.jsx';
import { TopicPicker } from './TopicPicker.jsx';

const { setup: copy, categories } = messages;

/** Text in the language of the debate, or in English and marked as English. */
function InLanguage({ label, texts, language, mark }) {
  const own = texts[language] !== undefined;
  const text = own ? texts[language] : texts.en;
  return (
    <div>
      <dt className="flex items-center gap-2 text-14 text-muted">
        {mark}
        {label}
        {!own && `. ${copy.inEnglish}`}
      </dt>
      <dd lang={own ? language : 'en'} className="mt-1 max-w-measure text-16">
        {text}
      </dd>
    </div>
  );
}
const side = (starters, name) => Object.fromEntries(Object.entries(starters).map(([key, value]) => [key, value[name]]));

function Topic({ topic, language }) {
  return (
    <div>
      <p lang={language} className="display text-28">
        {topic.title}
      </p>
      <p className="mt-3 flex flex-wrap items-center gap-3 text-14 text-muted">
        {categories[topic.category]}
        {topic.sensitivity === 'careful' && <Badge tone="warn">{copy.careful}</Badge>}
      </p>
      {topic.sensitivity === 'careful' && <p className="mt-2 max-w-measure text-14 text-muted">{copy.carefulText}</p>}
      {topic.unreviewed && <p className="mt-2 text-14 text-muted">{copy.unreviewed}</p>}
      {topic.background && (
        <Fold title={copy.about} className="mt-3">
          <dl className="flex flex-col gap-5 pt-1">
            <InLanguage label={copy.background} texts={topic.background} language={language} />
            <InLanguage
              mark={<ForMark className="size-3 shrink-0 text-for" />}
              label={copy.starterFor}
              texts={side(topic.starters, 'for')}
              language={language}
            />
            <InLanguage
              mark={<AgainstMark className="size-3 shrink-0 text-against" />}
              label={copy.starterAgainst}
              texts={side(topic.starters, 'against')}
              language={language}
            />
          </dl>
        </Fold>
      )}
    </div>
  );
}

/**
 * What the debate is about, and three ways to change it.
 * @param {{query: any, topic: any, language: string, onAnother: () => void, onPick: (topic: any) => void, onOwn: (result: any) => void, hasOwn: boolean}} props
 */
export function TopicSection({ query, topic, language, onAnother, onPick, onOwn, hasOwn }) {
  const [dialog, setDialog] = useState(/** @type {'browse' | 'own' | null} */ (null));
  const close = () => setDialog(null);
  const waiting = (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-8 w-full" />
      <Skeleton className="h-8 w-3/4" />
      <Skeleton className="mt-3 h-24 w-full" />
      {/* Wide screens show the background and both arguments at once, so more room is kept for them. */}
      <Skeleton className="h-24 w-full max-md:hidden" />
    </div>
  );
  return (
    <Surface className="p-5 sm:p-7">
      <div aria-live="polite">
        {topic ? (
          <div key={topic.id ?? topic.title} className="enter-fade">
            <Topic topic={topic} language={language} />
          </div>
        ) : query.error?.code === 'NOT_FOUND' ? (
          <p className="max-w-measure text-16 text-muted">{copy.noTopic}</p>
        ) : (
          <Loaded query={query} skeleton={waiting}>
            {() => null}
          </Loaded>
        )}
      </div>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={onAnother} aria-disabled={query.isFetching || undefined}>
          <RetryIcon className="size-4" />
          {copy.change}
        </Button>
        <Button variant="secondary" onClick={() => setDialog('browse')}>
          {copy.browse}
        </Button>
        {hasOwn && (
          <Button variant="secondary" onClick={() => setDialog('own')}>
            {copy.own}
          </Button>
        )}
      </div>
      {!hasOwn && <p className="mt-3 text-14 text-muted">{copy.noOwn}</p>}
      {dialog === 'browse' && (
        <TopicPicker
          language={language}
          onClose={close}
          onPick={(picked) => {
            onPick(picked);
            close();
          }}
        />
      )}
      {dialog === 'own' && (
        <CustomTopic
          language={language}
          onClose={close}
          onPick={(picked) => {
            onPick(picked);
            close();
          }}
          onOwn={(result) => {
            onOwn(result);
            close();
          }}
        />
      )}
    </Surface>
  );
}
