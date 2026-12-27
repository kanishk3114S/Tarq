import { NavLink, Navigate, useParams } from 'react-router';
import { cx } from '../../lib/cx.js';
import messages from '../../messages/app.en.json';
import { AccessibilitySettings, DebateSettings, PrivacySettings } from './PreferenceSettings.jsx';
import { AccountSettings } from './AccountSettings.jsx';
import { SecuritySettings } from './SecuritySettings.jsx';

const { settings: copy } = messages;

const SECTIONS = {
  account: AccountSettings,
  security: SecuritySettings,
  debate: DebateSettings,
  privacy: PrivacySettings,
  accessibility: AccessibilitySettings,
};

export default function SettingsPage() {
  const { section = 'account' } = useParams();
  const Section = Object.hasOwn(SECTIONS, section) ? SECTIONS[section] : null;
  if (!Section) return <Navigate to="/app/settings" replace />;
  return (
    <div className="page-x py-8">
      <h1 className="display text-title">{copy.title}</h1>
      <div className="mt-6 grid gap-x-12 gap-y-8 md:mt-8 md:grid-cols-[13rem_minmax(0,1fr)]">
        <nav aria-label={copy.title}>
          <ul className="flex flex-wrap gap-2 md:sticky md:top-6 md:flex-col md:gap-1">
            {Object.keys(SECTIONS).map((key) => (
              <li key={key}>
                <NavLink
                  to={`/app/settings/${key}`}
                  aria-current={key === section ? 'page' : undefined}
                  className={cx(
                    'motion-press flex min-h-touch items-center rounded-full border border-line-strong px-4 text-14 font-medium text-muted hover:text-text md:rounded-control md:border-transparent md:text-16 md:font-normal',
                    key === section && 'bg-raised text-text',
                  )}
                >
                  {copy.sections[key]}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="max-w-measure">
          <Section />
        </div>
      </div>
    </div>
  );
}
