import { useState } from 'react';
import { useSession } from '../../app/session-context.js';
import { SegmentedControl, Switch } from '../../components/ui/choices.jsx';
import { Select } from '../../components/ui/Field.jsx';
import { ConfirmDestructive } from '../../components/ui/overlays.jsx';
import { useToast } from '../../components/ui/Toast.jsx';
import { errorText } from '../../lib/errors.js';
import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import { Group, Loaded } from './parts.jsx';
import { useChangeSettings, useSettings } from './useSettings.js';

const { settings: copy, onboarding, common } = messages;
const options = (labels) => Object.entries(labels).map(([value, label]) => ({ value, label }));

export function DebateSettings() {
  const { user, session } = useSession();
  const query = useSettings();
  const change = useChangeSettings();
  const toast = useToast();
  const [language, setLanguageState] = useState(/** @type {'' | 'saving' | 'saved'} */ (''));
  /** Part of the profile, but changed the same way: at once, and back when saving fails. */
  const setLanguage = async (wanted) => {
    session.setUser({ ...user, debate_language: wanted });
    setLanguageState('saving');
    try {
      const body = { debate_language: wanted };
      session.setUser((await session.request('/users/me', { method: 'PATCH', body })).data);
      setLanguageState('saved');
    } catch (error) {
      setLanguageState('');
      const now = session.getState().user;
      if (now) session.setUser({ ...now, debate_language: user.debate_language });
      toast({ tone: 'bad', title: copy.failed, text: errorText(error) });
    }
  };
  return (
    <Loaded query={query}>
      {({ debate }) => (
        <Group
          title={copy.sections.debate}
          text={copy.debate.text}
          save={language === 'saving' ? language : change.state || language}
        >
          <Select
            label={copy.debate.language}
            value={user.debate_language}
            onChange={(event) => setLanguage(event.target.value)}
            options={options(onboarding.languages)}
          />
          <SegmentedControl
            label={copy.debate.difficulty}
            options={options(onboarding.difficulties)}
            value={debate.difficulty}
            onChange={(difficulty) => change.mutate({ debate: { difficulty } })}
          />
          <div>
            <SegmentedControl
              label={copy.debate.personality}
              options={options(copy.debate.personalities)}
              value={debate.personality}
              onChange={(personality) => change.mutate({ debate: { personality } })}
            />
            <p key={debate.personality} className="enter-fade mt-2 text-14 text-muted">
              {copy.debate.personalityTexts[debate.personality]}
            </p>
          </div>
        </Group>
      )}
    </Loaded>
  );
}

/** Each consent is its own switch, off until somebody turns it on (REC-02). */
export function PrivacySettings() {
  const query = useSettings();
  const change = useChangeSettings();
  const [question, setQuestion] = useState(/** @type {{retention: string, count: number} | null} */ (null));

  const setRetention = (retention, count) =>
    change.mutate(
      { privacy: { audio_retention: retention }, ...(count && { confirm_deletes: count }) },
      {
        onSuccess: () => setQuestion(null),
        onError: (error) => {
          const found = /** @type {any} */ (error).details?.find(({ issue }) => issue.startsWith('deletes:'));
          setQuestion(found ? { retention, count: Number(found.issue.split(':')[1]) } : null);
        },
      },
    );
  return (
    <Loaded query={query}>
      {({ privacy }) => (
        <Group title={copy.sections.privacy} text={copy.privacy.notYet} save={change.state}>
          <Switch
            label={copy.privacy.keepAudio}
            description={copy.privacy.keepAudioText}
            checked={privacy.keep_audio}
            onChange={(value) => change.mutate({ privacy: { keep_audio: value } })}
          />
          {privacy.keep_audio && (
            <Select
              label={copy.privacy.retention}
              value={privacy.audio_retention}
              onChange={(event) => setRetention(event.target.value)}
              options={options(copy.privacy.retentions)}
            />
          )}
          <Switch
            label={copy.privacy.improvement}
            description={copy.privacy.improvementText}
            checked={privacy.improvement}
            onChange={(value) => change.mutate({ privacy: { improvement: value } })}
          />
          <ConfirmDestructive
            open={question !== null}
            onOpenChange={(open) => !open && setQuestion(null)}
            title={copy.privacy.shorterTitle}
            description={fill(copy.privacy.shorterText, { count: question?.count ?? 0 })}
            confirmLabel={copy.privacy.shorterConfirm}
            cancelLabel={common.cancel}
            loading={change.isPending}
            loadingLabel={common.saving}
            onConfirm={() => question && setRetention(question.retention, question.count)}
          />
        </Group>
      )}
    </Loaded>
  );
}

export function AccessibilitySettings() {
  const query = useSettings();
  const change = useChangeSettings();
  return (
    <Loaded query={query}>
      {({ accessibility }) => (
        <Group title={copy.sections.accessibility} save={change.state}>
          <SegmentedControl
            label={copy.accessibility.motion}
            options={options(copy.accessibility.motions)}
            value={accessibility.motion}
            onChange={(motion) => change.mutate({ accessibility: { motion } })}
          />
          <Switch
            label={copy.accessibility.largerText}
            description={copy.accessibility.largerTextText}
            checked={accessibility.larger_text}
            onChange={(value) => change.mutate({ accessibility: { larger_text: value } })}
          />
        </Group>
      )}
    </Loaded>
  );
}
