import { useState } from 'react';
import { useRead } from '../../app/useRead.js';
import { Switch } from '../../components/ui/choices.jsx';
import { dayAndTime, fill } from '../../lib/format.js';
import copy from '../../messages/admin.en.json';
import { Group, Loaded } from '../settings/parts.jsx';
import { AdminPage } from './AdminPage.jsx';
import { AskReason } from './AskReason.jsx';
import { useChange } from './useAdmin.js';

const { switches: words } = copy;
const KEY = ['admin', 'switches'];
const GROUPS = [
  ['features', (key) => ['tts', 'custom_topics', 'registrations'].includes(key)],
  ['modes', (key) => key.startsWith('mode_')],
  ['providers', (key) => key.startsWith('provider_')],
];

/** The name and what it means, for a fixed switch or for a provider. */
function wordsOf({ key, uses, updated_at: at }, openModes) {
  const [name, whenOff] = words.keys[key] ?? [
    key.replace('provider_', ''),
    fill(words.uses, { uses: uses.map((slot) => words.slots[slot]).join(', ') }),
  ];
  const isClosed = key.startsWith('mode_') && !openModes.includes(key.replace('mode_', ''));
  const text = isClosed ? words.notOpen : words.keys[key] ? fill(words.whenOff, { text: whenOff }) : whenOff;
  return { name, text: at ? `${text} ${fill(words.changed, { time: dayAndTime(at) })}.` : text };
}

function Switches({ data }) {
  const change = useChange(KEY);
  const [asking, setAsking] = useState(/** @type {{key: string, on: boolean, name: string} | null} */ (null));
  const state = asking?.on ? 'on' : 'off';
  return (
    <div className="flex flex-col gap-6">
      {GROUPS.map(([group, belongs]) => (
        <Group key={group} title={words.groups[group]}>
          {data.switches
            .filter(({ key }) => belongs(key))
            .map((item) => {
              const { name, text } = wordsOf(item, data.open_modes);
              return (
                <Switch
                  key={item.key}
                  label={name}
                  description={text}
                  checked={item.on}
                  onChange={(on) => setAsking({ key: item.key, on, name })}
                />
              );
            })}
        </Group>
      ))}
      {asking && (
        <AskReason
          open
          title={fill(words.ask[state], { name: asking.name })}
          action={words[state]}
          destructive={!asking.on}
          onClose={() => setAsking(null)}
          onSend={async (reason) => {
            const said = fill(words.done[state], { name: asking.name });
            await change('PUT', `/admin/switches/${asking.key}`, { on: asking.on, reason }, said);
            setAsking(null);
          }}
        />
      )}
    </div>
  );
}

function Read() {
  return <Loaded query={useRead(KEY, '/admin/switches')}>{(data) => <Switches data={data} />}</Loaded>;
}

export default function SwitchesPage() {
  return (
    <AdminPage area="switches" title={words.title} text={words.text} narrow>
      {() => <Read />}
    </AdminPage>
  );
}
