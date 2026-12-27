import messages from '../../messages/en.json';
import { InfoPage } from './InfoPage.jsx';
import { DraftNotice, LegalSections } from './LegalSections.jsx';

const { terms: copy } = messages.legal;

export default function TermsPage() {
  return (
    <InfoPage title={copy.title}>
      <DraftNotice />
      <LegalSections sections={copy.sections} />
    </InfoPage>
  );
}
