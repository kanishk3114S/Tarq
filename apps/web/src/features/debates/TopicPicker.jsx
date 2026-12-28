import { useState } from 'react';
import { usePages } from '../../app/useRead.js';
import { Button } from '../../components/ui/Button.jsx';
import { EmptyState } from '../../components/ui/display.jsx';
import { Select } from '../../components/ui/Field.jsx';
import { Dialog } from '../../components/ui/overlays.jsx';
import { errorText } from '../../lib/errors.js';
import messages from '../../messages/app.en.json';
import publicMessages from '../../messages/en.json';
import { Loaded } from '../settings/parts.jsx';

const { setup, categories, onboarding } = messages;
const { picker } = setup;
const choices = (labels) => [
  { value: '', label: picker.any },
  ...Object.entries(labels).map(([value, label]) => ({ value, label })),
];

/** A list of topics where each one is a button. */
export const TopicList = ({ topics, language, onPick }) => (
  <ul className="stagger">
    {topics.map((topic) => (
      <li key={topic.id} className="border-t border-hairline first:border-t-0">
        <button
          type="button"
          onClick={() => onPick(topic)}
          className="motion-press flex min-h-touch w-full flex-col items-start gap-1 rounded-control px-3 py-3 text-left hover:bg-lit active:scale-98"
        >
          <span lang={language} className="text-16 font-medium">
            {topic.titles[language]}
          </span>
          <span className="flex gap-4 text-14 text-muted">
            <span>{categories[topic.category]}</span>
            <span>{onboarding.difficulties[topic.difficulty]}</span>
          </span>
        </button>
      </li>
    ))}
  </ul>
);

/** Every topic, by category and difficulty. */
export function TopicPicker({ language, onPick, onClose }) {
  const [filters, setFilters] = useState({ category: '', difficulty: '' });
  const asked = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
  const query = usePages(['topics'], '/topics', asked, 'topics');
  const filter = (name, labels) => (
    <Select
      label={picker[name]}
      value={filters[name]}
      onChange={(event) => setFilters((all) => ({ ...all, [name]: event.target.value }))}
      options={choices(labels)}
    />
  );
  return (
    <Dialog open onOpenChange={onClose} title={picker.title} closeLabel={publicMessages.common.close}>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {filter('category', categories)}
        {filter('difficulty', onboarding.difficulties)}
      </div>
      <div className="mt-6" aria-busy={query.isPlaceholderData}>
        <Loaded query={query}>
          {() =>
            query.items.length ? (
              <TopicList topics={query.items} language={language} onPick={onPick} />
            ) : (
              <EmptyState title={picker.empty} text={picker.emptyText} as="h3" />
            )
          }
        </Loaded>
        {query.isFetchNextPageError && (
          <p role="alert" className="mt-4 text-14 text-bad">
            {errorText(query.error)}
          </p>
        )}
        {query.hasNextPage && (
          <Button
            variant="secondary"
            className="mt-4"
            loading={query.isFetchingNextPage}
            loadingLabel={picker.loadingMore}
            onClick={() => query.fetchNextPage()}
          >
            {picker.more}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
