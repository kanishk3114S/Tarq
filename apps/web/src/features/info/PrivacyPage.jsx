import messages from '../../messages/en.json';
import { InfoPage, InfoSection, InfoTable } from './InfoPage.jsx';
import { DraftNotice, LegalSections } from './LegalSections.jsx';

const { privacy: copy } = messages.legal;

export default function PrivacyPage() {
  return (
    <InfoPage title={copy.title}>
      <DraftNotice />
      <LegalSections sections={copy.sections} />
      <InfoSection id="retention" title={copy.retention.title}>
        <InfoTable caption={copy.retention.title} columns={copy.retention.columns}>
          {copy.retention.rows.map(([what, howLong]) => (
            <tr key={what} className="border-b border-hairline align-top last:border-0">
              <th scope="row" className="w-1/2 py-3 pr-4 font-normal">
                {what}
              </th>
              <td className="py-3 text-muted">{howLong}</td>
            </tr>
          ))}
        </InfoTable>
      </InfoSection>
      <LegalSections sections={copy.after} />
    </InfoPage>
  );
}
