import messages from '../../messages/en.json';
import { InfoPage, InfoSection, List, Text } from './InfoPage.jsx';

const { aboutPage: copy } = messages;

export default function AboutPage() {
  return (
    <InfoPage title={copy.title}>
      <div className="mt-8 grid gap-x-12 gap-y-4 md:grid-cols-[18rem_1fr]">
        <p lang="hi" className="display text-hero text-muted">
          {copy.name.word}
        </p>
        <div className="max-w-measure text-18 md:text-20">
          <p>{copy.name.text}</p>
          <p className="mt-4 text-muted">{copy.why}</p>
        </div>
      </div>
      <InfoSection id="principles" title={copy.principles.title}>
        <ol className="flex flex-col gap-6">
          {copy.principles.items.map(({ name, text }) => (
            <li key={name} className="max-w-measure">
              <h3 className="font-medium">{name}</h3>
              <p className="mt-1 text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </InfoSection>
      <InfoSection id="not" title={copy.not.title}>
        <List items={copy.not.items} />
      </InfoSection>
      <InfoSection id="languages" title={copy.languages.title}>
        <Text>{copy.languages.text}</Text>
      </InfoSection>
      <InfoSection id="status" title={copy.status.title}>
        <Text>{copy.status.text}</Text>
      </InfoSection>
    </InfoPage>
  );
}
