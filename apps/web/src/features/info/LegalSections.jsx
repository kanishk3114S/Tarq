import messages from '../../messages/en.json';
import { InfoSection, Text } from './InfoPage.jsx';

/** Says before anything else that no lawyer has read the page yet (Q-02). */
export const DraftNotice = () => (
  <aside aria-label={messages.legal.draft} className="mt-6 max-w-measure border-l-2 border-warn pl-4">
    <p className="text-16 font-medium text-warn">{messages.legal.draft}</p>
    <p className="mt-1 text-16 text-muted">{messages.legal.draftText}</p>
  </aside>
);

export const LegalSections = ({ sections }) =>
  sections.map(({ title, paragraphs }) => (
    <InfoSection key={title} id={title.toLowerCase().replaceAll(/[^a-z]+/g, '-')} title={title}>
      {paragraphs.map((paragraph) => (
        <Text key={paragraph}>{paragraph}</Text>
      ))}
    </InfoSection>
  ));
