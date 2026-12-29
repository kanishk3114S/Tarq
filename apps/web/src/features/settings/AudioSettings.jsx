import { useCallback, useEffect, useState } from 'react';
import { Slider, Switch } from '../../components/ui/choices.jsx';
import { Select } from '../../components/ui/Field.jsx';
import { chooseMicrophone, chosenMicrophone, listMicrophones } from '../../lib/microphones.js';
import messages from '../../messages/app.en.json';
import { MicCheck } from '../room/MicCheck.jsx';
import { Group, Loaded } from './parts.jsx';
import { useChangeSettings, useSettings } from './useSettings.js';

const { settings } = messages;
const { audio: copy } = settings;

/** Which microphone, on this device, and whether it works. */
function Microphone() {
  const [found, setFound] = useState(/** @type {{id: string, name: string}[]} */ ([]));
  const [chosen, setChosen] = useState(chosenMicrophone);
  const look = useCallback(
    () =>
      void listMicrophones().then(
        (list) => setFound(list),
        () => {},
      ),
    [],
  );
  useEffect(() => {
    look();
    navigator.mediaDevices?.addEventListener?.('devicechange', look);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', look);
  }, [look]);
  const choose = (id) => {
    chooseMicrophone(id);
    setChosen(id);
  };
  const missing = chosen !== '' && found.length > 0 && !found.some(({ id }) => id === chosen);
  return (
    <Group title={copy.microphone} text={copy.microphoneText}>
      <Select
        label={copy.which}
        value={chosen}
        disabled={!found.length}
        helper={found.length ? (missing ? copy.missing : copy.whichText) : copy.unnamed}
        onChange={(event) => choose(event.target.value)}
        options={[
          { value: '', label: copy.usual },
          ...(chosen && !found.some(({ id }) => id === chosen) ? [{ value: chosen, label: copy.away }] : []),
          ...found.map(({ id, name }) => ({ value: id, label: name })),
        ]}
      />
      <MicCheck key={chosen} side="explore" onOpen={look} />
    </Group>
  );
}

/** Hearing and being heard (PRD 19.3). */
export function AudioSettings() {
  const query = useSettings();
  const change = useChangeSettings();
  return (
    <>
      <Loaded query={query}>
        {({ audio }) => (
          <Group title={copy.playback} save={change.state}>
            <Switch
              label={copy.autoplay}
              description={copy.autoplayText}
              checked={audio.autoplay}
              onChange={(autoplay) => change.mutate({ audio: { autoplay } })}
            />
            <Slider
              label={copy.volume}
              min={0}
              max={1}
              step={0.1}
              value={audio.volume}
              format={(value) => `${Math.round(value * 100)}%`}
              onChange={(volume) => change.mutate({ audio: { volume } })}
            />
          </Group>
        )}
      </Loaded>
      <Microphone />
    </>
  );
}
