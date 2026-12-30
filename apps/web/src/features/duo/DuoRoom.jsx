import { useCallback, useMemo, useState } from 'react';
import limits from '../../../../../config/limits.json';
import { Button } from '../../components/ui/Button.jsx';
import { fill } from '../../lib/format.js';
import { canRecord } from '../../lib/recorder.js';
import messages from '../../messages/room.en.json';
import { NotHeard } from '../room/Heard.jsx';
import { micChecked } from '../room/MicCheck.jsx';
import { RoomFrame } from '../room/RoomFrame.jsx';
import { SpeakDock } from '../room/SpeakDock.jsx';
import { takeCard } from '../room/TakeCard.jsx';
import { lastOf, stageOf } from '../room/room-state.js';
import { rulesFor, useTalk } from '../room/useTalk.js';
import { useWork } from '../room/useWork.js';
import { Compose } from './Compose.jsx';
import { Said } from './Said.jsx';
import { Answer, Sides, Speaking, VoiceControls, Working } from './Stage.jsx';
import { Failed, Offer } from './Trouble.jsx';
import { useVoice } from './useVoice.js';

const { duo, frame, mic, device } = messages;
const OTHER = { for: 'against', against: 'for' };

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
  const last_word = live?.phase === 'closing' || closing;
  const { time_factor: factor } = debate;
  const rules = useMemo(
    () => rulesFor((last_word ? limits.duo.closing_seconds : limits.duo.voice_turn_seconds_max) * factor),
    [last_word, factor],
  );
  const send = useMemo(() => ({ closing: last_word }), [last_word]);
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
  const talk = useTalk({ debateId: debate.id, limits: rules, mine, send, onSent });
  const { take, recording } = talk;

  const speak = () => {
    voice.stop();
    voice.unlock();
    work.clear();
    setAgain(true);
    talk.start();
  };
  const write = async (content) => {
    voice.stop();
    voice.unlock();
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

  const over = live?.phase === 'over';
  const offered = live?.offer === 'end_or_easier' && !kept && !waiting && !recording;
  const closeIsNext = last_word && !waiting && !recording && !voice.speaking;
  // While the opponent speaks the microphone is off, so it never hears itself (DUO-08).
  // Writing may cut in: sending it stops the voice.
  const notYet = waiting || lost || over ? mic.unavailable : undefined;
  const off = voice.speaking ? mic.off : notYet;

  let content = takeCard({
    talk,
    side: sides.user,
    writing,
    checked,
    waiting,
    onChecked: () => setChecked(true),
    onSpeak: speak,
    onWrite: () => setWriting(true),
    onUse: () => setAgain(true),
  });
  let ready = false;
  if (content) {
    // The microphone or a recording comes first.
  } else if (recording) {
    content = <Speaking take={take} side={sides.user} seconds={rules.seconds} />;
    ready = true;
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
        work={work}
        text={lost.round === 0 ? duo.failedOpening : duo.failedText}
        onRetry={() => void retry(lost)}
        otherWay={
          lost.round !== 0 && {
            label: duo.otherWords,
            onClick: () => {
              setAgain(true);
              setWriting(true);
            },
          }
        }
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
            <p className="mt-1 text-16 text-muted">{fill(duo.closingText, { seconds: rules.seconds })}</p>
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
        {talk.tooShort && (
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
