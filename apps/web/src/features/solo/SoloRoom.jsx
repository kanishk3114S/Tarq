import { useCallback, useEffect, useState } from 'react';
import limits from '../../../../../config/limits.json';
import { useOnline } from '../../app/AppShell.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { canRecord } from '../../lib/recorder.js';
import messages from '../../messages/room.en.json';
import { DeviceCard, MicrophoneProblem, SavedCard } from '../room/DeviceCard.jsx';
import { Hearing, NotHeard } from '../room/Heard.jsx';
import { MicCheck, micChecked } from '../room/MicCheck.jsx';
import { RoomFrame } from '../room/RoomFrame.jsx';
import { SpeakDock } from '../room/SpeakDock.jsx';
import { lastOf } from '../room/room-state.js';
import { useTake } from '../room/useTake.js';
import { useWork } from '../room/useWork.js';
import { Notes, Prepare } from './Prepare.jsx';
import { Preview, Recording, Sending } from './Recording.jsx';
import { TranscriptCheck } from './TranscriptCheck.jsx';
import { Write } from './Write.jsx';

const { solo, mic } = messages;
const MAX_PAUSES = 5;
const MAX_PAUSED_MS = 5 * 60_000;
const SLACK_MS = 4000;

const limitsFor = (minutes) => {
  const stop = (minutes * 60 + limits.solo.grace_seconds) * 1000;
  return { stop_ms: stop, longest_ms: stop + SLACK_MS, paused_ms: MAX_PAUSED_MS };
};

/** One speech against the clock (PRD 14): get ready, speak, listen, check the words, send. */
export function SoloRoom({ room, onLeave }) {
  const { debate, turns } = room.data;
  const online = useOnline();
  const work = useWork();
  const [rules] = useState(() => limitsFor(debate.config.length_minutes * debate.time_factor));
  const [writing, setWriting] = useState(debate.input_mode === 'text');
  const [checked, setChecked] = useState(micChecked);
  const [again, setAgain] = useState(false);
  const take = useTake({
    debateId: debate.id,
    limits: rules,
    onSent: useCallback(
      (turn) => {
        setAgain(false);
        room.show(turn);
      },
      [room],
    ),
  });
  const last = lastOf(turns, 'user');
  const said = last && !again ? last : null;
  const understood = said?.state === 'completed' && said.input_type === 'voice';
  const { store } = take;
  const { saved } = take;
  // A newer take from before a crash is still waiting. The one the server knows is not.
  const waiting = saved && saved.turn_id !== last?.id ? saved : null;
  // The server has the words. The copy here has done its work (VOICE-03).
  useEffect(() => {
    if (!understood || saved === undefined || waiting) return;
    void store.removeAll(debate.id).catch(() => {});
  }, [understood, saved, waiting, store, debate.id]);

  const evaluate = () =>
    work.post('evaluate', `/debates/${debate.id}/evaluation`, { body: { transcript_checked: true } });
  const write = async (text) => {
    const sent =
      said?.state === 'completed' && said.content === text.trim()
        ? said
        : (await work.post('write', `/debates/${debate.id}/turns`, { body: { input_type: 'text', content: text } }))
            ?.turn;
    if (!sent) return;
    room.show(sent);
    if (await evaluate()) void store.write(`text:${debate.id}`, '').catch(() => {});
  };
  const speak = () => {
    work.clear();
    setAgain(true);
    void take.begin();
  };
  const restart = () => {
    setAgain(true);
    void take.drop();
  };

  const number = Math.max(take.take?.number ?? 0, turns.filter(({ input_type: type }) => type === 'voice').length);
  const maySpeakAgain = number < limits.solo.takes;
  const running = ['recording', 'requesting', 'working', 'paused'].includes(take.phase);
  let content;
  let dock = null;
  let aside = { title: solo.prepare.notes, content: <Notes store={store} debateId={debate.id} /> };
  const speakDock = (props) => (
    <SpeakDock tapOnly take={take} onStart={speak} onStop={take.stop} onWrite={() => setWriting(true)} {...props} />
  );

  if (take.sending.busy || take.sending.error) {
    content = <Sending sending={take.sending} onCancel={take.cancel} onRetry={() => void take.send()} />;
  } else if (['transcribing', 'analyzing'].includes(said?.state)) {
    content = <Hearing />;
  } else if (saved === undefined && !writing) {
    content = null;
  } else if (writing) {
    content = (
      <>
        <Write debate={debate} store={store} busy={work.busy !== ''} error={work.error} onSend={write} />
        {debate.input_mode === 'voice' && canRecord() && (
          <Button variant="ghost" onClick={() => setWriting(false)}>
            {mic.speak}
          </Button>
        )}
      </>
    );
  } else if (waiting) {
    content = (
      <SavedCard
        seconds={waiting.elapsed_ms / 1000}
        onGoOn={
          waiting.finished
            ? undefined
            : () => {
                setAgain(true);
                void take.goOn();
              }
        }
        onUse={() => {
          setAgain(true);
          take.useSaved();
        }}
        onDrop={() => void take.drop()}
      />
    );
  } else if (understood) {
    aside = null;
    content = <TranscriptCheck debate={debate} take={take} work={work} canRecord={maySpeakAgain} onAgain={restart} />;
  } else if (said?.state === 'failed') {
    content = (
      <NotHeard
        turn={said}
        busy={work.busy === 'retry'}
        onRetry={async () => {
          const turn = await work.post('retry', `/debates/${debate.id}/turns/${said.id}/retry`);
          if (turn) room.show(turn);
        }}
        onAgain={maySpeakAgain ? restart : undefined}
        onWrite={() => setWriting(true)}
      />
    );
  } else if (['denied', 'missing', 'busy'].includes(take.problem)) {
    content = (
      <MicrophoneProblem
        problem={take.problem}
        onRetry={() => void (take.take?.types.length ? take.goOn() : speak())}
        onWrite={() => setWriting(true)}
      />
    );
  } else if (take.interrupted) {
    content = (
      <SavedCard
        interrupted
        seconds={take.elapsed_ms / 1000}
        onGoOn={() => void take.goOn()}
        onUse={() => void take.stop()}
        onDrop={() => void take.drop()}
      />
    );
  } else if (take.phase === 'finished' && take.take) {
    content = <Preview take={take} limit={limits.solo.takes} onSend={() => void take.send()} onAgain={speak} />;
  } else if (running) {
    content = (
      <Recording
        take={take}
        side={debate.user_position}
        seconds={debate.config.length_minutes * debate.time_factor * 60}
        offline={!online}
      />
    );
    dock = speakDock({
      onStart: () => void take.goOn(),
      onPause: () => void take.pause(),
      pausesLeft: MAX_PAUSES - take.pauses,
      onWrite: undefined,
    });
  } else if (!canRecord()) {
    content = <MicrophoneProblem problem="unsupported" onRetry={() => {}} onWrite={() => setWriting(true)} />;
  } else if (!checked) {
    content = <MicCheck side={debate.user_position} onDone={() => setChecked(true)} onWrite={() => setWriting(true)} />;
  } else if (!maySpeakAgain) {
    content = (
      <DeviceCard
        title={solo.preview.noMore}
        actions={<Button onClick={() => setWriting(true)}>{messages.device.write}</Button>}
      />
    );
  } else {
    content = <Prepare debate={debate} late={room.late} />;
    dock = speakDock();
  }

  return (
    <RoomFrame
      debate={debate}
      line={room.line}
      mic={take.phase === 'recording' ? 'on' : take.phase === 'paused' ? 'paused' : 'off'}
      onLeave={onLeave}
      dock={dock}
      aside={aside}
    >
      {content}
    </RoomFrame>
  );
}
