import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import limits from '../../../../../config/limits.json';
import { Button } from '../../components/ui/Button.jsx';
import { fill } from '../../lib/format.js';
import { canRecord } from '../../lib/recorder.js';
import messages from '../../messages/room.en.json';
import { MicrophoneProblem, SavedCard } from '../room/DeviceCard.jsx';
import { NotHeard } from '../room/Heard.jsx';
import { MicCheck, micChecked } from '../room/MicCheck.jsx';
import { RoomFrame } from '../room/RoomFrame.jsx';
import { SpeakDock } from '../room/SpeakDock.jsx';
import { lastOf, stageOf } from '../room/room-state.js';
import { useTake } from '../room/useTake.js';
import { useWork } from '../room/useWork.js';
import { Sending } from '../solo/Recording.jsx';
import { Compose } from './Compose.jsx';
import { Said } from './Said.jsx';
import { Answer, Sides, Speaking, VoiceControls, Working } from './Stage.jsx';
import { Failed, Offer } from './Trouble.jsx';
import { useVoice } from './useVoice.js';

const { duo, frame, mic, device } = messages;
const SHORTEST_MS = 1000;
const SLACK_MS = 4000;
const OTHER = { for: 'against', against: 'for' };

/** Which rule holds for the next thing somebody says. */
const useLimits = (closing) =>
  useMemo(() => {
    const seconds = closing ? limits.duo.closing_seconds : limits.duo.voice_turn_seconds_max;
    return { seconds, stop_ms: seconds * 1000, longest_ms: seconds * 1000 + SLACK_MS };
  }, [closing]);

/** One person against one AI, turn by turn (PRD 15). The server decides whose turn it is; this shows it. */
export function DuoRoom({ room, onLeave, onEnd }) {
  const { debate, turns, live } = room.data;
  const work = useWork();
  const voice = useVoice(room);
  const [checked, setChecked] = useState(micChecked);
  const [writing, setWriting] = useState(debate.input_mode === 'text');
  const [closing, setClosing] = useState(false);
  const [kept, setKept] = useState(false);
  const [again, setAgain] = useState(false);
  const [tooShort, setTooShort] = useState(false);
  const last_word = live?.phase === 'closing' || closing;
  const rules = useLimits(last_word);
  const sides = { user: debate.user_position, opponent: OTHER[debate.user_position] };
  const stage = stageOf(turns);
  const answer = lastOf(turns, 'opponent');
  const mine = lastOf(turns, 'user');
  const failed = turns.findLast(({ state }) => state !== 'cancelled')?.state === 'failed' ? turns.at(-1) : null;
  const notHeard = failed?.participant === 'user' && !again ? failed : null;
  const lost = failed?.participant === 'opponent' && !again ? failed : null;
  const waiting = ['sending', 'listening', 'thinking'].includes(stage) && !again;

  const onSent = useCallback(
    (turn) => {
      setAgain(false);
      room.show(turn);
    },
    [room],
  );
  const take = useTake({ debateId: debate.id, limits: rules, onSent });
  const { store, saved } = take;

  // Letting go of the button is the whole decision: there is nothing to confirm in a live talk.
  const sentOne = useRef('');
  useEffect(() => {
    const id = take.take?.id;
    if (take.phase !== 'finished' || !id || sentOne.current === id) return;
    sentOne.current = id;
    if (take.elapsed_ms < SHORTEST_MS) {
      void take.drop().then(() => setTooShort(true));
    } else void take.send({ closing: last_word });
  }, [take, last_word]);
  // Once the words are there the copy on this device has done its work.
  const understood = mine && !['uploading', 'transcribing', 'failed'].includes(mine.state) ? mine.id : '';
  useEffect(() => {
    if (understood) void store.removeAll(debate.id).catch(() => {});
  }, [understood, store, debate.id]);

  const speak = () => {
    voice.stop();
    voice.unlock();
    work.clear();
    setTooShort(false);
    setAgain(true);
    void take.begin();
  };
  const write = async (content) => {
    voice.stop();
    const body = { input_type: 'text', content, ...(last_word && { is_closing: true }) };
    const made = await work.post('write', `/debates/${debate.id}/turns`, { body });
    if (!made) return false;
    setAgain(false);
    room.show(made.turn);
    return true;
  };
  const retry = async (turn) => {
    const next = await work.post('retry', `/debates/${debate.id}/turns/${turn.id}/retry`);
    if (next) await room.look().catch(() => {});
  };
  const report = () =>
    work.post('evaluate', `/debates/${debate.id}/evaluation`, { body: { transcript_checked: true } });

  const recording = ['requesting', 'working', 'recording'].includes(take.phase);
  const over = live?.phase === 'over';
  const offered = live?.offer === 'end_or_easier' && !kept && !waiting && !recording;
  const closeIsNext = last_word && !waiting && !recording && !voice.speaking;
  // While the opponent speaks the microphone is off, so it never hears itself (DUO-08).
  // Writing may cut in: sending it stops the voice.
  const notYet = waiting || lost || over ? mic.unavailable : undefined;
  const off = voice.speaking ? mic.off : notYet;

  let content;
  let ready = false;
  if (take.sending.busy || take.sending.error) {
    content = (
      <Sending sending={take.sending} onCancel={take.cancel} onRetry={() => void take.send({ closing: last_word })} />
    );
  } else if (saved && saved.turn_id === null) {
    content = (
      <SavedCard
        seconds={saved.elapsed_ms / 1000}
        onUse={() => {
          setAgain(true);
          take.useSaved();
        }}
        onDrop={() => void take.drop()}
      />
    );
  } else if (['denied', 'missing', 'busy'].includes(take.problem) && !writing) {
    content = <MicrophoneProblem problem={take.problem} onRetry={speak} onWrite={() => setWriting(true)} />;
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
  } else if (recording) {
    content = <Speaking take={take} side={sides.user} seconds={rules.seconds} />;
    ready = true;
  } else if (!writing && !canRecord()) {
    content = <MicrophoneProblem problem="unsupported" onRetry={() => {}} onWrite={() => setWriting(true)} />;
  } else if (!writing && !checked && !waiting) {
    content = <MicCheck side={sides.user} onDone={() => setChecked(true)} onWrite={() => setWriting(true)} />;
  } else if (notHeard) {
    content = (
      <NotHeard
        turn={notHeard}
        busy={work.busy === 'retry'}
        onRetry={() => void retry(notHeard)}
        onAgain={writing ? undefined : speak}
        onWrite={() => {
          setAgain(true);
          setWriting(true);
        }}
      />
    );
  } else if (lost) {
    content = (
      <Failed
        turn={lost}
        work={work}
        onRetry={() => void retry(lost)}
        onWrite={() => {
          setAgain(true);
          setWriting(true);
        }}
        onEnd={onEnd}
      />
    );
  } else if (offered) {
    content = (
      <Offer
        work={work}
        onEnd={onEnd}
        onKeep={() => setKept(true)}
        onEasier={async () => {
          if (await work.post('easier', `/debates/${debate.id}/easier`)) await room.look().catch(() => {});
        }}
      />
    );
  } else {
    ready = true;
    const speakingNow =
      answer?.content &&
      stage !== 'listening' &&
      stage !== 'sending' &&
      !(stage === 'thinking' && answer.state === 'completed');
    content = speakingNow ? (
      <>
        <Answer
          key={answer.id}
          turn={answer}
          lang={debate.language}
          voice={voice}
          live={answer.state === 'generating_response'}
        />
        {closeIsNext && (
          <div className="well w-full max-w-measure p-4">
            <h2 className="display text-20">{duo.closingTitle}</h2>
            <p className="mt-1 text-16 text-muted">{fill(duo.closingText, { seconds: limits.duo.closing_seconds })}</p>
            <div className="-ml-5 mt-1 flex flex-wrap">
              <Button variant="ghost" loading={work.busy === 'evaluate'} onClick={() => void report()}>
                {duo.closingSkip}
              </Button>
              {live?.phase !== 'closing' && (
                <Button variant="ghost" onClick={() => setClosing(false)}>
                  {duo.closingBack}
                </Button>
              )}
            </div>
          </div>
        )}
        {tooShort && (
          <p role="alert" className="text-16 text-warn">
            {duo.tooShort}
          </p>
        )}
      </>
    ) : (
      <Working key={stage} stage={waiting ? stage : 'thinking'} opening={turns.length <= 1} />
    );
  }

  const status = voice.speaking
    ? duo.status.speaking
    : recording
      ? duo.status.recording
      : waiting
        ? duo.status[answer?.state === 'generating_response' && answer.content ? 'speaking' : stage]
        : duo.yourTurn;
  const floor = voice.speaking || (waiting && ['thinking'].includes(stage)) ? 'opponent' : 'user';
  const canClose = !last_word && debate.rounds_completed >= 1 && !waiting && !recording && !offered && ready;
  const progress =
    live?.phase === 'opening' || !live
      ? frame.opening
      : last_word || over
        ? frame.closing
        : fill(frame.round, { round: Math.min(live.round + 1, live.rounds), rounds: live.rounds });
  const dock =
    ready || (writing && !lost && !offered) ? (
      writing ? (
        <Compose
          debate={debate}
          off={notYet}
          busy={work.busy === 'write'}
          error={work.error}
          onSend={write}
          onSpeak={canRecord() ? () => setWriting(false) : undefined}
        />
      ) : (
        <SpeakDock
          take={take}
          off={off}
          onStart={speak}
          onStop={() => void take.stop()}
          onWrite={() => {
            setWriting(true);
            void take.drop();
          }}
        />
      )
    ) : null;

  return (
    <RoomFrame
      debate={debate}
      line={room.line}
      mic={take.phase === 'recording' ? 'on' : 'off'}
      progress={progress}
      onLeave={onLeave}
      lit={sides[floor]}
      dock={dock}
      aside={{
        title: duo.transcript,
        count: turns.filter(({ content: words, state }) => words && state === 'completed').length,
        content: <Said debate={debate} turns={turns} sides={sides} />,
      }}
    >
      <Sides debate={debate} sides={sides} floor={floor} status={status} />
      <div className="flex w-full grow flex-col items-center justify-center gap-6">{content}</div>
      <div className="flex w-full flex-wrap items-center justify-between gap-4">
        <VoiceControls voice={voice} />
        {canClose && (
          <Button variant="ghost" onClick={() => setClosing(true)}>
            {duo.closeNow}
          </Button>
        )}
      </div>
      {take.problem === 'full' && <p className="text-14 text-warn">{device.full.text}</p>}
    </RoomFrame>
  );
}
