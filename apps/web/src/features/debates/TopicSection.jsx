import { useState } from 'react';
import { RetryIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Badge, Skeleton } from '../../components/ui/display.jsx';
import messages from '../../messages/app.en.json';
import { Loaded } from '../settings/parts.jsx';
import { CustomTopic } from './CustomTopic.jsx';
import { Fold } from './Fold.jsx';
import { TopicPicker } from './TopicPicker.jsx';

const { setup: copy, categories } = messages;

/** Text in the language of the debate, or in English and marked as English. */
function InLanguage({ label, texts, language, side }) {
  const own = texts[language] !== undefined;
  const text = own ? texts[language] : texts.en;
  return (
    <div>
      <dt className="text-14 text-muted">
        {label}
        {!own && `. ${copy.inEnglish}`}
      </dt>
      <dd lang={own ? language : 'en'} className="mt-1 max-w-measure text-16">
        {side ? text[side] : text}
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
          <dl className="flex flex-col gap-4 pt-1">
            <InLanguage label={copy.background} texts={topic.background} language={language} />
            <InLanguage label={copy.starterFor} texts={side(topic.starters, 'for')} language={language} />
            <InLanguage label={copy.starterAgainst} texts={side(topic.starters, 'against')} language={language} />
          </dl>
        </Fold>
      )}
    </div>
  );
}

/**
 * What the debate is about, and three ways to change it.
 * @param {{query: any, topic: any, language: string, onAnother: () => void, onPick: (topic: any) => void, onOwn: (result: any) => void}} props
 */
export function TopicSection({ query, topic, language, onAnother, onPick, onOwn }) {
  const [dialog, setDialog] = useState(/** @type {'browse' | 'own' | null} */ (null));
  const close = () => setDialog(null);
  const waiting = (
    <div className="flex flex-col gap-3">
      <Skeleton className="h-8 w-full" />
      <Skeleton className="h-8 w-3/4" />
      <Skeleton className="mt-3 h-24 w-full" />
    </div>
  );
  return (
    <div>
      <div aria-live="polite">
        {topic ? (
          <Topic topic={topic} language={language} />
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
        <Button variant="secondary" onClick={() => setDialog('own')}>
          {copy.own}
        </Button>
      </div>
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
    </div>
  );
}
