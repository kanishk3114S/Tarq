import { SegmentedControl, Slider, Switch } from '../../components/ui/choices.jsx';
import { Select } from '../../components/ui/Field.jsx';
import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import limits from '../../../../../config/limits.json';
import { Fold } from './Fold.jsx';
import { choicesOf } from './words.js';

const { setup: copy, onboarding, settings, debates } = messages;
const entries = (labels) => Object.entries(labels).map(([value, label]) => ({ value, label }));
const numbers = (values, label) => values.map((count) => ({ value: String(count), label: fill(label, { count }) }));

/** A sensitive topic never gets the aggressive opponent (PRD 46.3). */
export const personalityFor = (personality, careful) =>
  careful && personality === 'aggressive' ? 'challenging' : personality;

function Length({ mode, config, onChange }) {
  const [field, values, label] =
    mode === 'solo'
      ? ['length_minutes', limits.solo.length_minutes, copy.minutes]
      : ['rounds', limits[mode].rounds, '{count}'];
  return (
    <SegmentedControl
      label={mode === 'solo' ? copy.length : copy.rounds}
      options={numbers(values, label)}
      value={String(config[field])}
      onChange={(value) => onChange({ config: { [field]: Number(value) } })}
    />
  );
}

/** Everything that has a sensible start already. It opens by itself where there is room for it (PRD 13). */
export function SetupFields({ mode, choices, careful, onChange }) {
  const { config } = choices;
  const personality = personalityFor(config.personality, careful);
  return (
    <Fold
      title={copy.details}
      note={`${choicesOf({ mode, ...choices })}, ${debates.inputs[choices.input_mode]}`}
      className="border-y border-hairline py-1"
    >
      <div className="flex flex-col items-stretch gap-6 pb-6 pt-3">
        <SegmentedControl
          label={copy.difficulty}
          options={entries(onboarding.difficulties)}
          value={choices.difficulty}
          onChange={(difficulty) => onChange({ difficulty })}
        />
        <Length mode={mode} config={config} onChange={onChange} />
        {mode === 'duo' && (
          <>
            <div>
              <SegmentedControl
                label={copy.style}
                options={entries(settings.debate.personalities).map((option) => ({
                  ...option,
                  disabled: careful && option.value === 'aggressive',
                }))}
                value={personality}
                onChange={(value) => onChange({ config: { personality: value } })}
              />
              <p className="mt-2 text-14 text-muted">
                {careful ? copy.calmer : settings.debate.personalityTexts[personality]}
              </p>
            </div>
            <Slider
              label={copy.speed}
              min={0.8}
              max={1.2}
              step={0.1}
              value={config.speed}
              format={(value) => fill(copy.speedValue, { value: value.toFixed(1) })}
              onChange={(speed) => onChange({ config: { speed } })}
            />
          </>
        )}
        {mode === 'group' && (
          <Switch
            label={copy.voice}
            description={copy.voiceText}
            checked={config.agent_voice}
            onChange={(value) => onChange({ config: { agent_voice: value } })}
          />
        )}
        <Select
          label={copy.language}
          value={choices.language}
          onChange={(event) => onChange({ language: event.target.value })}
          options={entries(onboarding.languages)}
        />
        <SegmentedControl
          label={copy.input}
          options={entries(debates.inputs)}
          value={choices.input_mode}
          onChange={(value) => onChange({ input_mode: value })}
        />
      </div>
    </Fold>
  );
}
