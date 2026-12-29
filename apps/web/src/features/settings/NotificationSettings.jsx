import { Switch } from '../../components/ui/choices.jsx';
import messages from '../../messages/app.en.json';
import { Group, Loaded } from './parts.jsx';
import { useChangeSettings, useSettings } from './useSettings.js';

const { notifications: copy } = messages.settings;
/** What can be told, and the switch for each way of telling it (PRD 25). */
const TYPES = [
  { key: 'report', app: 'report_ready_app', email: 'report_ready' },
  { key: 'streak', app: 'streak_reminder_app', email: 'streak_reminder' },
  { key: 'week', app: 'weekly_progress_app', email: 'weekly_progress' },
  { key: 'news', email: 'product_news' },
];

export function NotificationSettings() {
  const query = useSettings();
  const change = useChangeSettings();
  return (
    <Loaded query={query}>
      {({ notifications }) => (
        <Group title={messages.settings.sections.notifications} text={copy.text} save={change.state}>
          {TYPES.map(({ key, app, email }) => (
            <fieldset key={key} className="border-t border-hairline pt-5">
              <legend className="float-left text-16 font-medium">{copy.types[key].name}</legend>
              <p className="clear-both text-14 text-muted">{copy.types[key].text}</p>
              <div className="mt-2 grid gap-x-10 sm:grid-cols-2">
                {[
                  [app, copy.app],
                  [email, copy.email],
                ]
                  .filter(([name]) => name)
                  .map(([name, label]) => (
                    <Switch
                      key={name}
                      label={label}
                      checked={notifications[name]}
                      onChange={(value) => change.mutate({ notifications: { [name]: value } })}
                    />
                  ))}
              </div>
            </fieldset>
          ))}
          <div className="border-t border-hairline pt-5">
            <h3 className="text-16 font-medium">{copy.always.name}</h3>
            <p className="text-14 text-muted">{copy.always.text}</p>
          </div>
        </Group>
      )}
    </Loaded>
  );
}
