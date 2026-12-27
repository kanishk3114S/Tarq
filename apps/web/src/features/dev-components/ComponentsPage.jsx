import { useState } from 'react';
import { AudioPlayer, MicButton, Waveform } from '../../components/debate/voice.jsx';
import {
  MessageBubble,
  ParticipantCard,
  QuoteBlock,
  TranscriptSegment,
  TurnTimeline,
} from '../../components/debate/talk.jsx';
import { AgainstMark, ExploreMark, ForMark, SettingsIcon } from '../../components/icons.jsx';
import { ScoreDial } from '../../components/scoring/ScoreDial.jsx';
import { CriterionBar, SkillBar } from '../../components/scoring/SkillBar.jsx';
import { TrendChart } from '../../components/scoring/TrendChart.jsx';
import { Button, IconButton } from '../../components/ui/Button.jsx';
import { GlassFolder } from '../../components/ui/GlassFolder.jsx';
import { Surface } from '../../components/ui/InteractiveSurface.jsx';
import { SegmentedControl, Slider, Switch } from '../../components/ui/choices.jsx';
import {
  Avatar,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Loading,
  ProgressStages,
  SideBadge,
  Skeleton,
  Stat,
} from '../../components/ui/display.jsx';
import { Input, OtpInput, Select, Textarea } from '../../components/ui/Field.jsx';
import { ConfirmDestructive, Dialog, Sheet, Tabs, Tooltip } from '../../components/ui/overlays.jsx';
import { ToastProvider, useToast } from '../../components/ui/Toast.jsx';
import dev from '../../messages/dev.en.json';
import messages from '../../messages/en.json';
import { EXAMPLE_TREND, NOISE_BAND } from '../landing/example-data.js';

/* eslint-disable tarq/no-literal-copy -- this page is a workbench: its sample text is test data, not interface copy */
const { common, landing } = messages;
const hindi = 'अगर व्याख्यान अच्छा है, तो छात्र बिना दबाव के भी आएँगे।';
const dial = { outOf: landing.sample.outOf, label: landing.sample.scoreLabel };

const Show = ({ name, children }) => (
  <section data-component={name} className="border-t border-hairline py-8">
    <h2 className="tabular mb-4 text-14 text-muted">{name}</h2>
    <div className="flex flex-col gap-6">{children}</div>
  </section>
);
const Row = ({ children }) => <div className="flex flex-wrap items-center gap-4">{children}</div>;

/** Three seconds of a real tone as a file, so the player can be tried without a stored recording. */
function makeTone() {
  const rate = 8000;
  const samples = rate * 3;
  const view = new DataView(new ArrayBuffer(44 + samples * 2));
  const ascii = (at, text) =>
    Array.from(text).forEach((letter, index) => view.setUint8(at + index, letter.charCodeAt(0)));
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + samples * 2, true);
  ascii(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, samples * 2, true);
  for (let index = 0; index < samples; index += 1)
    view.setInt16(44 + index * 2, Math.sin((index / rate) * 2 * Math.PI * 330) * 4000, true);
  return URL.createObjectURL(new Blob([view], { type: 'audio/wav' }));
}

function Overlays() {
  const [open, setOpen] = useState('');
  const toast = useToast();
  const props = (name) => ({
    open: open === name,
    onOpenChange: (next) => setOpen(next ? name : ''),
    closeLabel: common.close,
  });
  return (
    <>
      <Row>
        <Button variant="secondary" onClick={() => setOpen('dialog')}>
          Open dialog
        </Button>
        <Button variant="secondary" onClick={() => setOpen('sheet')}>
          Open sheet
        </Button>
        <Button variant="destructive" onClick={() => setOpen('confirm')}>
          Delete debate
        </Button>
        <Tooltip content="Extra words for this control">
          <IconButton label="Settings">
            <SettingsIcon />
          </IconButton>
        </Tooltip>
      </Row>
      <Row>
        <Button
          variant="ghost"
          onClick={() => toast({ tone: 'good', title: 'Saved', text: 'Your settings apply from the next debate.' })}
        >
          Good toast
        </Button>
        <Button
          variant="ghost"
          onClick={() =>
            toast({ tone: 'bad', title: "We couldn't save that", text: 'Your recording is safe. Try again.' })
          }
        >
          Bad toast
        </Button>
        <Button variant="ghost" onClick={() => toast({ title: 'You are offline' })}>
          Info toast
        </Button>
      </Row>
      <Dialog
        {...props('dialog')}
        title="Leave this debate?"
        description="Your last answer is saved. You can come back within 24 hours."
      >
        <div className="mt-6">
          <Button onClick={() => setOpen('')}>Keep going</Button>
        </div>
      </Dialog>
      <Sheet {...props('sheet')} title="Transcript">
        <p lang="hi" className="mt-4 text-18">
          {hindi}
        </p>
      </Sheet>
      <ConfirmDestructive
        {...props('confirm')}
        title="Delete this debate?"
        description="The transcript, the report and any audio go for good. This cannot be undone."
        confirmLabel="Delete for good"
        cancelLabel="Keep it"
        onConfirm={() => setOpen('')}
      />
    </>
  );
}

function Fields() {
  const [otp, setOtp] = useState('482');
  const [mode, setMode] = useState('for');
  const [keep, setKeep] = useState(false);
  const [speed, setSpeed] = useState(1);
  return (
    <>
      <Show name="Input">
        <Input label="Topic" placeholder="What do you want to argue about?" helper="15 to 200 characters" />
        <Input label="Topic" defaultValue="Too short" error="Use 15 to 200 characters" />
        <Input label="विषय" lang="hi" defaultValue="कॉलेज में उपस्थिति" helper="Hindi" />
        <Input label="Topic" defaultValue="Locked while the debate runs" disabled />
      </Show>
      <Show name="OtpInput">
        <OtpInput label="Code from your email" value={otp} onChange={setOtp} helper="Six digits. Pasting works." />
        <OtpInput
          label="Code from your email"
          value="123456"
          onChange={() => {}}
          error="That code has expired. Ask for a new one."
        />
        <OtpInput label="Code from your email" value="12" onChange={() => {}} disabled />
      </Show>
      <Show name="Textarea">
        <Textarea
          label="Your answer"
          maxLength={1200}
          overLimit="Cut it to 1,200 characters"
          placeholder="Type instead of talking"
        />
        <Textarea
          label="Your answer"
          maxLength={20}
          overLimit="Cut it to 20 characters"
          defaultValue="This answer is longer than it may be."
        />
      </Show>
      <Show name="Select">
        <Select
          label="Language"
          options={[
            { value: 'en', label: 'English' },
            { value: 'hinglish', label: 'Hinglish' },
            { value: 'hi', label: 'हिन्दी' },
          ]}
        />
        <Select label="Language" disabled options={[{ value: 'en', label: 'English' }]} />
      </Show>
      <Show name="SegmentedControl">
        <SegmentedControl
          label="Position"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'for', label: 'For', icon: <ForMark className="size-3" /> },
            { value: 'against', label: 'Against', icon: <AgainstMark className="size-3" /> },
            { value: 'explore', label: 'Explore', icon: <ExploreMark className="size-4" /> },
            { value: 'locked', label: 'Locked', disabled: true },
          ]}
        />
      </Show>
      <Show name="Switch">
        <Switch
          label="Keep my audio"
          description="Off: audio is deleted once you confirm the transcript."
          checked={keep}
          onChange={setKeep}
        />
        <Switch label="Keep my audio" checked disabled onChange={() => {}} />
      </Show>
      <Show name="Slider">
        <Slider
          label="Voice speed"
          min={0.8}
          max={1.2}
          step={0.1}
          value={speed}
          onChange={setSpeed}
          format={(value) => `${value.toFixed(1)}×`}
        />
        <Slider label="Voice speed" min={0} max={1} step={0.1} value={0.5} onChange={() => {}} disabled />
      </Show>
    </>
  );
}

export default function ComponentsPage() {
  const [width, setWidth] = useState('full');
  const [tone] = useState(makeTone);
  const levels = Array.from({ length: 48 }, (_, index) => Math.abs(Math.sin(index / 3) * Math.cos(index / 7)));
  return (
    <ToastProvider regionLabel="Notifications" closeLabel={common.close}>
      <div className="page-x py-12">
        <h1 className="display text-hero">{dev.gallery.title}</h1>
        <p className="mt-4 max-w-measure text-18 text-muted">{dev.gallery.intro}</p>
        <div className="mt-6">
          <SegmentedControl
            label={dev.gallery.width}
            value={width}
            onChange={setWidth}
            options={Object.entries(dev.gallery.widths).map(([value, label]) => ({ value, label }))}
          />
        </div>
        <div className="mt-8" style={width === 'phone' ? { maxWidth: '20.5rem' } : undefined}>
          <Show name="Button">
            <Row>
              <Button>Get my feedback</Button>
              <Button variant="secondary">Try again</Button>
              <Button variant="ghost">Skip</Button>
              <Button variant="destructive">End debate</Button>
            </Row>
            <Row>
              <Button loading loadingLabel="Saving">
                Save
              </Button>
              <Button variant="secondary" loading>
                Loading
              </Button>
              <Button disabled>Disabled</Button>
              <Button lang="hi">फिर से कोशिश करें</Button>
            </Row>
          </Show>
          <Show name="IconButton">
            <Row>
              <IconButton label="Settings">
                <SettingsIcon />
              </IconButton>
              <IconButton label="Settings" disabled>
                <SettingsIcon />
              </IconButton>
            </Row>
          </Show>
          <Fields />
          <Show name="Overlays: Dialog, Sheet, ConfirmDestructive, Tooltip, Toast">
            <Overlays />
          </Show>
          <Show name="Tabs">
            <Tabs
              label="Report"
              tabs={[
                { value: 'a', label: 'Arguments', content: 'Your arguments' },
                { value: 'b', label: 'प्रतिलेख', content: <span lang="hi">{hindi}</span> },
                { value: 'c', label: 'Replay', content: '', disabled: true },
              ]}
            />
          </Show>
          <Show name="Card">
            <Card>
              <p className="font-medium">Colleges should make attendance optional</p>
              <p className="text-14 text-muted">SOLO, 3 minutes</p>
            </Card>
          </Show>
          <Show name="Surface: panel, with lean, and glass">
            <div className="grid gap-4 sm:grid-cols-3">
              <Surface className="p-5">
                <p className="font-medium">Panel</p>
                <p className="text-14 text-muted">Catches the light of the mouse</p>
              </Surface>
              <Surface lean className="p-5">
                <p className="font-medium">Panel that leans</p>
                <p className="text-14 text-muted">Up to two degrees</p>
              </Surface>
              <div className="glass rim rounded-panel p-5 shadow-float">
                <p className="font-medium">Glass</p>
                <p className="text-14 text-muted">Only over something worth blurring</p>
              </div>
            </div>
          </Show>
          <Show name="GlassFolder">
            <div className="grid gap-x-6 gap-y-12 sm:grid-cols-2 md:grid-cols-3">
              {landing.modes.items.map(({ key, name, sheets }, index) => (
                <GlassFolder
                  key={key}
                  heading="h3"
                  name={name}
                  side={['for', 'against', 'both'][index]}
                  seed={index * 9 + 4}
                  sheets={sheets}
                  messages={landing.modes.folder}
                  defaultOpen={index === 1}
                />
              ))}
              <GlassFolder
                name="अभ्यास"
                lang="hi"
                side="for"
                seed={31}
                messages={{ open: 'Open the folder', close: 'Close the folder', sheets: 'three sheets' }}
                sheets={[
                  { title: 'विषय चुनें', text: 'अपनी पसंद का विषय और पक्ष लें।' },
                  { title: 'बोलें', text: 'एक से दस मिनट तक अपनी बात रखें।' },
                  { title: 'रिपोर्ट', text: 'आपके अपने शब्दों पर बनी रिपोर्ट।' },
                ]}
                defaultOpen
              />
            </div>
          </Show>
          <Show name="Badge">
            <Row>
              <SideBadge side="for" label="For" />
              <SideBadge side="against" label="Against" />
              <SideBadge side="explore" label="Explore" />
              <Badge>Example</Badge>
              <Badge tone="warn">Low confidence</Badge>
              <Badge tone="good">Saved</Badge>
              <Badge tone="bad">Failed</Badge>
            </Row>
          </Show>
          <Show name="Avatar">
            <Row>
              <Avatar name="Asha" />
              <Avatar name="Vela" kind="for" />
              <Avatar name="Orrin" kind="against" />
              <Avatar name="अमन" />
            </Row>
          </Show>
          <Show name="Skeleton">
            <Loading label="Loading your debates">
              <Skeleton className="h-6 w-3/4" />
              <Skeleton className="mt-3 h-4 w-full" />
            </Loading>
          </Show>
          <Show name="EmptyState">
            <EmptyState
              as="h3"
              title="No debates yet"
              text="Your debates and their reports will be listed here."
              action={<Button>Choose a topic</Button>}
            />
          </Show>
          <Show name="ErrorState">
            <ErrorState
              as="h3"
              title="We couldn't load your report"
              text="Your debate is safe. Try again in a moment."
              onRetry={() => {}}
              retryLabel={common.retry}
              requestId="req_0123456789abcdef"
              requestIdLabel={common.requestId}
            />
          </Show>
          <Show name="ProgressStages">
            <ProgressStages
              label="Progress"
              stateLabels={{ done: 'done', current: 'in progress', waiting: 'waiting', failed: 'failed' }}
              stages={[
                { key: 'a', label: 'Writing down what you said', state: 'done' },
                {
                  key: 'b',
                  label: 'Judging your argument',
                  state: 'current',
                  note: 'Taking longer than usual. You can leave this page.',
                },
                { key: 'c', label: 'Checking quotes', state: 'waiting' },
                { key: 'd', label: 'Writing your report', state: 'failed' },
              ]}
            />
          </Show>
          <Show name="Stat">
            <dl className="flex flex-wrap gap-12">
              <Stat label="Debates" value={12} />
              <Stat label="Time spoken" value={48} unit="min" />
              <Stat label="Weakest skill" value={null} note="Needs 2 more debates" />
            </dl>
          </Show>
          <Show name="ScoreDial">
            <Row>
              {[0, 43, 81, 96].map((score) => (
                <div key={score} className="w-figure-md">
                  <ScoreDial animate score={score} levelNames={common.levels} messages={dial} />
                </div>
              ))}
            </Row>
          </Show>
          <Show name="SkillBar">
            <div>
              <SkillBar name="Clarity" value={66} levelNames={common.levels} messages={landing.progress} />
              <SkillBar name="तर्क" value={12} levelNames={common.levels} messages={landing.progress} />
              <SkillBar
                name="Coherence"
                value={null}
                debatesNeeded={1}
                levelNames={common.levels}
                messages={landing.progress}
              />
            </div>
          </Show>
          <Show name="CriterionBar">
            {[0, 2, 5].map((level) => (
              <CriterionBar key={level} name="Evidence" weight="15%" level={level} levelName={`Level ${level} of 5`} />
            ))}
          </Show>
          <Show name="TrendChart">
            <TrendChart
              title={landing.progress.trendTitle}
              points={EXAMPLE_TREND}
              band={NOISE_BAND}
              messages={landing.progress.trend}
            />
          </Show>
          <Show name="Waveform">
            <Waveform levels={levels} />
            <Waveform levels={levels} tone="for" />
            <Waveform levels={levels.map(() => 0)} tone="against" />
          </Show>
          <Show name="MicButton">
            <div className="grid grid-cols-2 gap-8 sm:grid-cols-3">
              {[
                ['ready', 'Tap to talk'],
                ['requesting', 'Waiting for permission'],
                ['recording', 'Recording. Tap to stop'],
                ['paused', 'Paused. Tap to go on'],
                ['processing', 'Writing it down'],
                ['unavailable', "TARQ can't hear you yet"],
              ].map(([state, label]) => (
                <MicButton key={state} state={state} label={label} onClick={() => {}} />
              ))}
            </div>
          </Show>
          <Show name="AudioPlayer">
            {tone && (
              <AudioPlayer
                src={tone}
                title="Your recording"
                messages={{ play: 'Play', pause: 'Pause', seek: 'Position', failed: "This recording won't play." }}
              />
            )}
            <AudioPlayer
              src="/missing.webm"
              title="Broken recording"
              messages={{
                play: 'Play',
                pause: 'Pause',
                seek: 'Position',
                failed: "This recording won't play. The transcript is still here.",
              }}
            />
          </Show>
          <Show name="TranscriptSegment">
            <div>
              <TranscriptSegment
                seconds={7}
                text="If a lecture is worth it, students will come."
                mark={{ kind: 'strong', number: 1, label: 'Go to note 1', href: '#q1' }}
                onJump={() => {}}
                jumpLabel="Play from"
              />
              <TranscriptSegment
                seconds={36}
                lang="hi"
                text={hindi}
                mark={{ kind: 'weak', number: 2, label: 'Go to note 2', href: '#q2' }}
              />
            </div>
          </Show>
          <Show name="QuoteBlock">
            <h3 className="text-18 font-medium">What you said</h3>
            <div className="divide-y divide-hairline">
              <QuoteBlock
                id="q1"
                kind="strong"
                number={1}
                heading="It turns the rule against itself"
                quote="If a lecture is worth it, students will come."
                seconds={7}
                why="That follows, and it is hard to answer."
              />
              <QuoteBlock
                id="q2"
                kind="weak"
                number={2}
                lang="hi"
                heading="One habit, stretched to everyone"
                slip="Hasty generalisation"
                quote={hindi}
                seconds={36}
                why="One exception is enough to break it."
                suggestion={{ label: 'AI suggestion', text: 'मेरे अनुभव में, [add a real example here]।' }}
              />
            </div>
          </Show>
          <Show name="ParticipantCard">
            <div>
              <ParticipantCard
                name="Vela"
                about="Defends the proposition"
                side="for"
                sideLabel="For"
                status="Waiting"
              />
              <ParticipantCard
                name="Orrin"
                about="Opposes it"
                side="against"
                sideLabel="Against"
                status="Speaking"
                active
              />
              <ParticipantCard name="You" about="Any stance" status="Hand raised" />
            </div>
          </Show>
          <Show name="MessageBubble">
            <div className="flex flex-col gap-6">
              <MessageBubble
                own
                side="for"
                speaker="You, For"
                sentences={['Homework builds habits.', 'Habits last longer than facts.']}
              />
              <MessageBubble
                side="against"
                speaker="Opponent, Against"
                sentences={['Which habit, exactly?']}
                pending="Still answering"
              />
              <MessageBubble own side="for" lang="hi" speaker="You, For" sentences={[hindi]} />
            </div>
          </Show>
          <Show name="TurnTimeline">
            <TurnTimeline
              label="Your turns"
              note="Tags describe single turns. They don't change the score."
              turns={[
                {
                  round: 'Round 1',
                  tag: 'strong',
                  tagLabel: 'Strong',
                  text: 'You named the exact claim you were answering.',
                },
                { round: 'Round 2', tag: 'solid', tagLabel: 'Solid', text: 'A clear reason, without an example.' },
                { round: 'Round 3', tag: 'missed', tagLabel: 'Missed', text: 'The cost question went unanswered.' },
                {
                  round: 'Round 4',
                  tag: 'off_topic',
                  tagLabel: 'Off topic',
                  text: 'This was about exams, not attendance.',
                },
              ]}
            />
          </Show>
        </div>
      </div>
    </ToastProvider>
  );
}
