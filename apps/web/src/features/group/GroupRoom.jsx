import { useCallback, useMemo, useState } from 'react';
import limits from '../../../../../config/limits.json';
import { PlayIcon, StopIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { errorText } from '../../lib/errors.js';
import { fill } from '../../lib/format.js';
import { canRecord } from '../../lib/recorder.js';
import messages from '../../messages/room.en.json';
import { FormError } from '../account/fields.jsx';
import { Compose } from '../duo/Compose.jsx';
import { Said } from '../duo/Said.jsx';
import { Speaking, VoiceControls } from '../duo/Stage.jsx';
import { useVoice } from '../duo/useVoice.js';
import { micChecked } from '../room/MicCheck.jsx';
import { RoomFrame } from '../room/RoomFrame.jsx';
import { SpeakDock } from '../room/SpeakDock.jsx';
import { takeCard } from '../room/TakeCard.jsx';
import { lastOf } from '../room/room-state.js';
import { AGENTS, sideOf } from '../room/speakers.js';
import { rulesFor, useTalk } from '../room/useTalk.js';
import { useWork } from '../room/useWork.js';
import { useSettings } from '../settings/useSettings.js';
import { Moment } from './Moment.jsx';
import { People } from './People.jsx';
import { Answers } from './Talk.jsx';
import { Tools } from './Tools.jsx';
import { NOT_SAID, aboutOf, momentOf } from './moment.js';
import { useSteps } from './useSteps.js';
import { useWindow } from './useWindow.js';

const { group: copy, duo, frame, mic } = messages;
const rules = limits.group;
const MORE_TIME = 1.5;

/** You and two agents, with a moderator that is code (PRD 16). The server decides who is next; this shows it. */
export function GroupRoom({ room, onLeave, onEnd }) {
  const { debate, turns, live } = room.data;
  const { data: settings } = useSettings();
  const work = useWork();
  const voice = useVoice(room, { speakers: AGENTS, start: debate.config.agent_voice });
  const [checked, setChecked] = useState(micChecked);
  const [writing, setWriting] = useState(debate.input_mode === 'text');
  const [text, setText] = useState('');
  const [target, setTarget] = useState(/** @type {{turn: any, quote: string | null} | null} */ (null));
  const [mentions, setMentions] = useState(/** @type {string[]} */ ([]));
  const [again, setAgain] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  /** Recordings sent from this very page. Only those go out by themselves. */
  const [sentHere, setSentHere] = useState(/** @type {string[]} */ ([]));

  const seen = momentOf(room.data);
  const moment = again && ['not_heard', 'sending'].includes(seen) ? 'mine' : seen;
  const mine = moment === 'mine';
  const closing = live?.phase === 'closing';
  const side = debate.user_position;
  const newest = lastOf(turns, 'user');
  const factor = settings?.accessibility.more_time ? MORE_TIME : 1;
  const speech = useMemo(() => rulesFor(closing ? rules.closing_seconds : rules.voice_turn_seconds_max), [closing]);
  const longest = closing ? rules.closing_characters : rules.text_characters;
  const send = useMemo(() => ({ about: aboutOf(target, mentions) }), [target, mentions]);

  const sent = useCallback(() => {
    setAgain(false);
    setTimedOut(false);
    setTarget(null);
    setMentions([]);
  }, []);
  const onSent = useCallback(
    (turn) => {
      setSentHere((before) => [...before, turn.id]);
      sent();
      room.show(turn);
    },
    [room, sent],
  );
  const talk = useTalk({ debateId: debate.id, limits: speech, mine: newest, send, onSent });
  const { take, recording } = talk;
  const speak = () => {
    voice.stop();
    voice.unlock();
    work.clear();
    setAgain(true);
    talk.start();
  };
  const steps = useSteps({ room, work, about: send.about, onSaid: sent });
  const write = (content) => {
    voice.stop();
    return steps.write(content);
  };
  const timeUp = async () => {
    const words = text.trim();
    // The last word is never lost to the clock.
    if (closing && words && words.length <= longest) {
      if (await write(words)) setText('');
      return;
    }
    if (await steps.pass('time_up')) setTimedOut(words !== '');
  };

  const speaking = voice.speaking || voice.status === 'waiting';
  const left = useWindow({
    endsAt: live?.group?.window_ends_at ?? null,
    late: room.late,
    length_ms: (closing ? rules.closing_seconds : rules.window_seconds) * factor * 1000,
    running: mine && !recording && !take.sending.busy && !work.busy,
    listening: speaking,
    onEnd: () => void timeUp(),
  });

  const raised = live?.group?.hand_raised ?? false;
  const canRaise = moment === 'agents' && !closing;
  const change = (next) => {
    setText(next);
    // PRD 16.2: who starts to write wants to speak next.
    if (next && !text && canRaise && !raised) void steps.hand(true);
  };
  const answer = (next) => {
    setTarget(next);
    if (canRaise && !raised) void steps.hand(true);
  };

  const card = takeCard({
    talk,
    side,
    writing,
    checked,
    waiting: !mine,
    onChecked: () => setChecked(true),
    onSpeak: speak,
    onWrite: () => setWriting(true),
    onUse: () => setAgain(true),
  });
  const writer = moment === 'agents' ? (live.group.next ?? null) : undefined;
  let content = card;
  if (!card)
    content = recording ? (
      <Speaking take={take} side={side} seconds={speech.seconds} />
    ) : (
      <Moment
        room={room}
        moment={moment}
        writer={writer}
        closing={closing}
        factor={factor}
        longest={longest}
        auto={moment === 'confirm' && sentHere.includes(newest.id)}
        work={work}
        steps={steps}
        onAnswer={answer}
        onSpeak={writing ? undefined : speak}
        onWrite={() => {
          setAgain(true);
          setWriting(true);
        }}
        onEnd={onEnd}
      />
    );

  const floor = voice.speaking ? null : recording || !['agents', 'over', 'lost'].includes(moment) ? 'user' : writer;
  const status = {
    user: recording
      ? copy.status.recording
      : mine
        ? copy.status.yours
        : ['sending', 'hearing', 'confirm'].includes(moment)
          ? copy.status.sending
          : raised
            ? copy.status.hand
            : copy.status.waiting,
    ...Object.fromEntries(
      AGENTS.map((agent) => [
        agent,
        voice.now === agent ? copy.status.speaking : writer === agent ? copy.status.writing : copy.status.waiting,
      ]),
    ),
  };
  const progress =
    live?.phase === 'rounds'
      ? fill(frame.round, { round: Math.min(live.round + 1, live.rounds), rounds: live.rounds })
      : live?.phase === 'opening' || !live
        ? frame.opening
        : frame.closing;
  const off = voice.speaking ? copy.listenFirst : mine ? undefined : mic.unavailable;
  const hasDock = !card && ['mine', 'agents'].includes(moment);
  const dock = hasDock && (
    <>
      {!recording && (
        <Tools
          mine={mine}
          closing={closing}
          left={left}
          listening={speaking}
          raised={raised}
          busy={work.busy}
          note={talk.tooShort ? duo.tooShort : timedOut && !mine && !raised ? copy.timeUp : undefined}
          target={target}
          mentions={mentions}
          onHand={(next) => void steps.hand(next)}
          onPass={() => {
            voice.stop();
            void steps.pass();
          }}
          onMention={(agent) =>
            setMentions((now) => (now.includes(agent) ? now.filter((one) => one !== agent) : [...now, agent]))
          }
          onClear={() => setTarget(null)}
        />
      )}
      {writing ? (
        <Compose
          debate={debate}
          off={mine ? undefined : mic.unavailable}
          busy={work.busy === 'write'}
          error={work.error}
          max={longest}
          label={closing ? copy.writeSummary : copy.write}
          draft={[text, change]}
          onSend={write}
          onSpeak={canRecord() ? () => setWriting(false) : undefined}
        />
      ) : (
        <>
          <FormError>{work.error && errorText(work.error)}</FormError>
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
        </>
      )}
    </>
  );

  return (
    <RoomFrame
      debate={debate}
      line={room.line}
      mic={take.phase === 'recording' ? 'on' : 'off'}
      progress={progress}
      onLeave={onLeave}
      onEnd={onEnd}
      lit={floor ? sideOf(floor, side) : side}
      people={<People side={side} floor={floor ?? voice.now} status={status} />}
      dock={dock}
      aside={{
        title: duo.transcript,
        count: turns.filter(({ content: words, state }) => words && ['ready', 'completed'].includes(state)).length,
        content: (close) => (
          <Said
            debate={debate}
            turns={turns.filter(({ state }) => !NOT_SAID.includes(state))}
            empty={copy.empty}
            actions={
              closing || moment === 'over'
                ? undefined
                : (turn) => (
                    <Answers
                      turn={turn}
                      onAnswer={(next) => {
                        answer(next);
                        close();
                      }}
                    />
                  )
            }
          />
        ),
      }}
    >
      <div className="flex w-full grow flex-col items-center justify-center gap-5">{content}</div>
      <div className="flex w-full max-w-measure flex-wrap items-center justify-between gap-4">
        <VoiceControls voice={voice} about={copy.readAloudText} />
        {voice.blocked && (
          <Button variant="secondary" onClick={voice.resume}>
            <PlayIcon className="size-4" />
            {copy.play}
          </Button>
        )}
        {voice.speaking && (
          <Button variant="secondary" onClick={voice.stop}>
            <StopIcon className="size-4" />
            {duo.stop}
          </Button>
        )}
      </div>
    </RoomFrame>
  );
}
