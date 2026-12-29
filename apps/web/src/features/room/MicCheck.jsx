import { useEffect, useRef, useState } from 'react';
import { AudioPlayer } from '../../components/debate/voice.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { canRecord, createMeter, openMicrophone, pickType, problemOf } from '../../lib/recorder.js';
import messages from '../../messages/room.en.json';
import { MicrophoneProblem } from './DeviceCard.jsx';
import { LiveWave } from './LiveWave.jsx';

const { check, player } = messages;
const KEY = 'tarq-mic-checked';
const TEST_MS = 3000;

/** Once per device. After that the first card of a room is the debate itself (SETUP-02). */
export const micChecked = () => {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return true;
  }
};
const remember = () => {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    // Asked again next time.
  }
};

/**
 * May we listen, does something arrive, and can you hear it (SETUP-02). Without `onDone` it is only a test, as in the
 * settings. `onOpen` is told when the browser lets us listen.
 * @param {{onDone?: () => void, onWrite?: () => void, onOpen?: () => void, side: 'for' | 'against' | 'explore'}} props
 */
export function MicCheck({ onDone, onWrite, onOpen, side }) {
  const open = useRef(/** @type {{stream: MediaStream, meter: ReturnType<typeof createMeter>} | null} */ (null));
  const [url, setUrl] = useState('');
  const [step, setStep] = useState(/** @type {'start' | 'opening' | 'live' | 'recording' | 'done'} */ ('start'));
  const [problem, setProblem] = useState(/** @type {any} */ (canRecord() ? null : 'unsupported'));
  const release = () => {
    open.current?.stream.getTracks().forEach((track) => track.stop());
    open.current?.meter.close();
    open.current = null;
  };
  useEffect(() => release, []);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const listen = async () => {
    setProblem(null);
    setStep('opening');
    try {
      const stream = await openMicrophone();
      open.current = { stream, meter: createMeter(stream) };
      setStep('live');
      onOpen?.();
    } catch (error) {
      setStep('start');
      setProblem(problemOf(error));
    }
  };
  const record = () => {
    if (!open.current) return;
    const type = pickType();
    const recorder = new MediaRecorder(open.current.stream, type ? { mimeType: type } : {});
    const sound = [];
    recorder.ondataavailable = ({ data }) => sound.push(data);
    recorder.onstop = () => {
      setUrl(URL.createObjectURL(new Blob(sound, { type: recorder.mimeType })));
      release();
      setStep('done');
    };
    recorder.start();
    setStep('recording');
    setTimeout(() => recorder.state !== 'inactive' && recorder.stop(), TEST_MS);
  };
  const finish = () => {
    remember();
    onDone?.();
  };
  if (problem) return <MicrophoneProblem problem={problem} onRetry={() => void listen()} onWrite={onWrite} />;
  const listening = step === 'live' || step === 'recording';
  return (
    <div className="panel rim enter-page flex w-full max-w-measure flex-col items-start gap-4 p-5 sm:p-6">
      <h2 className="display text-24">{check.title}</h2>
      <p role="status" className="text-16 text-muted">
        {
          { start: check.text, opening: check.text, live: check.say, recording: check.recording, done: check.play }[
            step
          ]
        }
      </p>
      {step === 'done' ? (
        <div className="w-full">
          <AudioPlayer src={url} title={check.playback} messages={player} />
        </div>
      ) : (
        <div className="well w-full px-4">
          <LiveWave level={() => open.current?.meter.level() ?? 0} live={listening} side={side} />
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        {(step === 'start' || step === 'opening') && (
          <Button loading={step === 'opening'} onClick={() => void listen()}>
            {check.start}
          </Button>
        )}
        {listening && (
          <Button loading={step === 'recording'} loadingLabel={check.recording} onClick={record}>
            {check.record}
          </Button>
        )}
        {step === 'done' && (
          <>
            {onDone && <Button onClick={finish}>{check.good}</Button>}
            <Button variant="secondary" onClick={() => void listen()}>
              {check.again}
            </Button>
          </>
        )}
        {step !== 'done' && onDone && (
          <Button variant="ghost" onClick={finish}>
            {check.skip}
          </Button>
        )}
      </div>
      <p className="text-14 text-muted">{check.local}</p>
    </div>
  );
}
