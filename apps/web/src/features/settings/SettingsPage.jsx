import { NavLink, Navigate, useParams } from 'react-router';
import messages from '../../messages/app.en.json';
import { AccessibilitySettings, DebateSettings, PrivacySettings } from './PreferenceSettings.jsx';
import { AccountSettings } from './AccountSettings.jsx';
import { AudioSettings } from './AudioSettings.jsx';
import { NotificationSettings } from './NotificationSettings.jsx';
import { SecuritySettings } from './SecuritySettings.jsx';

const { settings: copy } = messages;

const SECTIONS = {
  account: AccountSettings,
  security: SecuritySettings,
  debate: DebateSettings,
  audio: AudioSettings,
  notifications: NotificationSettings,
  privacy: PrivacySettings,
  accessibility: AccessibilitySettings,
};

export default function SettingsPage() {
  const { section = 'account' } = useParams();
  const Section = Object.hasOwn(SECTIONS, section) ? SECTIONS[section] : null;
  const keys = Object.keys(SECTIONS);
  if (!Section) return <Navigate to="/app/settings" replace />;
  return (
    <div className="page-x py-8">
      <h1 className="display text-title">{copy.title}</h1>
      <div className="mt-6 grid gap-x-12 gap-y-8 md:mt-8 md:grid-cols-[13rem_minmax(0,1fr)]">
        <nav aria-label={copy.title} className="md:sticky md:top-6 md:self-start">
          <div className="places places-wrap" style={{ '--count': keys.length, '--index': keys.indexOf(section) }}>
            <span aria-hidden="true" className="places-marker" />
            {keys.map((key) => (
              <NavLink
                key={key}
                to={`/app/settings/${key}`}
                aria-current={key === section ? 'page' : undefined}
                className="motion-press relative flex min-h-touch items-center rounded-full border border-line-strong px-4 text-14 font-medium text-muted hover:text-text active:scale-97 aria-[current=page]:text-text max-md:aria-[current=page]:bg-raised md:border-transparent md:text-16 md:font-normal"
              >
                {copy.sections[key]}
              </NavLink>
            ))}
          </div>
        </nav>
        <div key={section} className="enter-page flex max-w-measure flex-col gap-5">
          <Section />
        </div>
      </div>
    </div>
  );
}
