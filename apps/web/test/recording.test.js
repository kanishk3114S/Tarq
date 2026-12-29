import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/lib/api.js';
import { createLocalAudio, memoryTables } from '../src/lib/local-audio.js';
import { createRecorder } from '../src/lib/recorder.js';
import { sendTake } from '../src/lib/upload.js';
import { encodeWav } from '../src/lib/wav.js';

const DAY = 24 * 60 * 60 * 1000;
const about = { owner: 'usr_a', debateId: 'dbt_1', number: 1 };
/** jsdom has no Blob.arrayBuffer on some versions, and no recorder at all. */
const sound = (text) => {
  const blob = new Blob([text], { type: 'audio/webm' });
  blob.arrayBuffer ??= async () => new TextEncoder().encode(text).buffer;
  return blob;
};
const newStore = (now) => createLocalAudio({ tables: Promise.resolve(memoryTables()), now });

describe('sound on this device (VOICE-03, SOLO-04)', () => {
  it('gives a take back after a crash, in order and only to its owner', async () => {
    const store = newStore();
    const take = await store.begin(about);
    await store.change(take.id, { types: ['audio/webm', 'audio/webm'] });
    await store.add(take.id, 1, 0, sound('cc'));
    await store.add(take.id, 0, 1, sound('b'));
    await store.add(take.id, 0, 0, sound('a'));
    const found = await store.latest('usr_a', 'dbt_1');
    expect((await store.parts(found)).map(({ size }) => size)).toEqual([2, 2]);
    expect(await store.latest('usr_b', 'dbt_1')).toBeNull();
    expect(await store.latest('usr_a', 'dbt_2')).toBeNull();
  });
  it('forgets what nobody came back for after a day', async () => {
    let now = 0;
    const store = newStore(() => now);
    const take = await store.begin(about);
    await store.change(take.id, { types: ['audio/webm'] });
    await store.write('notes:dbt_1', 'my plan');
    now = DAY - 1000;
    await store.sweep();
    expect(await store.latest('usr_a', 'dbt_1')).not.toBeNull();
    now = DAY + 1000;
    await store.sweep();
    expect(await store.latest('usr_a', 'dbt_1')).toBeNull();
    expect(await store.read('notes:dbt_1')).toBe('');
  });
  it('writes a WAV header that says what follows', async () => {
    const blob = encodeWav([new Float32Array([0, 1, -1, 2])], 16_000);
    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBe(44 + 8);
  });
});

/** A recorder like the one in a browser, driven by the test. */
class FakeMediaRecorder {
  static isTypeSupported = (type) => type.startsWith('audio/mp4');
  static made = [];
  constructor(stream, options) {
    Object.assign(this, { stream, mimeType: options.mimeType, options, state: 'inactive' });
    FakeMediaRecorder.made.push(this);
  }
  start() {
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    this.ondataavailable({ data: sound('end') });
    queueMicrotask(() => this.onstop());
  }
}
const microphone = () => {
  const track = new EventTarget();
  track.stop = vi.fn();
  return { getTracks: () => [track], track };
};

describe('the recorder (VOICE-01 to VOICE-05)', () => {
  let now = 0;
  let loud = 0.5;
  let stream;
  const setup = async (limits = { stop_ms: 60_000, paused_ms: 300_000 }, open) => {
    const store = newStore();
    const take = await store.begin(about);
    const states = [];
    const recorder = createRecorder({
      store,
      take,
      limits,
      onChange: (state) => states.push(state),
      open: open ?? (async () => stream),
      meterFor: () => ({ level: () => loud, close: vi.fn() }),
      now: () => now,
    });
    return { store, take, recorder, states };
  };
  const pass = async (ms) => {
    for (let left = ms; left > 0; left -= 100) {
      now += 100;
      const { made } = FakeMediaRecorder;
      if (now % 1000 === 0 && made.at(-1)?.state === 'recording') made.at(-1).ondataavailable({ data: sound('x') });
      await vi.advanceTimersByTimeAsync(100);
    }
  };
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
    FakeMediaRecorder.made = [];
    now = 0;
    loud = 0.5;
    stream = microphone();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('takes the first type this browser can write, at 32 kbit/s', async () => {
    const { recorder, take, store } = await setup();
    await recorder.start();
    expect(FakeMediaRecorder.made[0].options).toMatchObject({ audioBitsPerSecond: 32_000 });
    expect(FakeMediaRecorder.made[0].mimeType).toMatch(/^audio\/mp4/);
    expect((await store.change(take.id, {})).types).toEqual(['audio/mp4']);
  });
  it('does not count a pause, lets the microphone go, and goes on in a new part', async () => {
    const { recorder } = await setup();
    await recorder.start();
    await pass(3000);
    await recorder.pause();
    expect(stream.track.stop).toHaveBeenCalled();
    await pass(5000);
    expect(recorder.getState()).toMatchObject({ phase: 'paused', pauses: 1, paused_ms: 5000, elapsed_ms: 3000 });
    await recorder.start();
    await pass(2000);
    await recorder.stop();
    expect(recorder.getState()).toMatchObject({ phase: 'finished', elapsed_ms: 5000 });
    expect(FakeMediaRecorder.made).toHaveLength(2);
  });
  it('stops at the limit and keeps everything (SOLO-02)', async () => {
    const { recorder, store, take } = await setup({ stop_ms: 4000 });
    await recorder.start();
    await pass(5000);
    expect(recorder.getState().phase).toBe('finished');
    const kept = await store.change(take.id, {});
    expect(kept.finished).toBe(true);
    expect((await store.parts(kept))[0].size).toBeGreaterThan(0);
  });
  it('says so after five silent seconds, and goes on recording (VOICE-04)', async () => {
    loud = 0;
    const { recorder } = await setup();
    await recorder.start();
    await pass(4800);
    expect(recorder.getState().silent).toBe(false);
    await pass(500);
    expect(recorder.getState()).toMatchObject({ silent: true, phase: 'recording' });
    loud = 0.5;
    await pass(200);
    expect(recorder.getState().silent).toBe(false);
  });
  it('keeps what was said when a call takes the microphone (ROOM-05)', async () => {
    const { recorder } = await setup();
    await recorder.start();
    await pass(3000);
    stream.track.dispatchEvent(new Event('ended'));
    await pass(100);
    expect(recorder.getState()).toMatchObject({ phase: 'paused', interrupted: true, elapsed_ms: 3000 });
  });
  it.each([
    ['NotAllowedError', 'denied'],
    ['NotFoundError', 'missing'],
    ['NotReadableError', 'busy'],
  ])('knows what %s means', async (name, problem) => {
    const { recorder } = await setup(undefined, async () => {
      throw new DOMException('no', name);
    });
    await recorder.start();
    expect(recorder.getState()).toMatchObject({ phase: 'idle', problem });
  });
  it('lets the microphone go when the room closes, also while it is being asked for', async () => {
    let give;
    const { recorder } = await setup(undefined, () => new Promise((resolve) => (give = resolve)));
    const starting = recorder.start();
    await recorder.close();
    give(stream);
    await starting;
    expect(stream.track.stop).toHaveBeenCalled();
    expect(FakeMediaRecorder.made).toHaveLength(0);
  });
  it('says when the device is full, and does not stop', async () => {
    const { recorder, store } = await setup();
    store.add = async () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    await recorder.start();
    await pass(1500);
    expect(recorder.getState()).toMatchObject({ phase: 'recording', problem: 'full' });
  });
});

describe('sending a take (UPLOAD-01 to UPLOAD-03)', () => {
  const lost = (code = 'NETWORK', status = 0) =>
    new ApiError({ code, message: '', requestId: null, status, retryable: status === 0 });
  const setup = async () => {
    const store = newStore();
    const take = await store.begin(about);
    await store.change(take.id, { types: ['audio/webm'], elapsed_ms: 70_000 });
    await store.add(take.id, 0, 0, sound('speech'));
    const kept = await store.change(take.id, {});
    const parts = store.parts;
    store.parts = async (which) =>
      (await parts(which)).map((blob) => Object.assign(blob, { arrayBuffer: async () => new ArrayBuffer(6) }));
    let turns = 0;
    const request = vi.fn(async (path) =>
      path.endsWith('/submit')
        ? { data: { id: path.split('/').at(-2), state: 'transcribing' } }
        : { data: { turn: { id: `trn_${(turns += 1)}` }, upload: { url: 'u', headers: {} } } },
    );
    const send = (options) =>
      sendTake({
        request,
        store,
        take: kept,
        debateId: 'dbt_1',
        longest_ms: 65_000,
        wait: vi.fn(async () => {}),
        ...options,
      });
    return { store, take, request, send };
  };
  it('sends, submits, and never says it is longer than allowed', async () => {
    const { request, send, store, take } = await setup();
    await expect(send({ put: vi.fn(async () => {}) })).resolves.toMatchObject({ id: 'trn_1' });
    expect(request.mock.calls[0][1].body).toMatchObject({
      duration_ms: 65_000,
      size_bytes: 6,
      mime_type: 'audio/webm',
    });
    expect(request.mock.calls[0][1].body.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect((await store.change(take.id, {})).turn_id).toBe('trn_1');
  });
  it('sends a repair to its own place', async () => {
    const { send, store, take } = await setup();
    const request = vi.fn(async (path) =>
      path.endsWith('/submit')
        ? { data: { id: 'rep_1' } }
        : { data: { repair: { id: 'rep_1' }, upload: { url: 'u', headers: {} } } },
    );
    await send({ request, path: '/debates/dbt_1/repairs', item: 'repair', put: vi.fn(async () => {}) });
    expect(request.mock.calls.map(([path]) => path)).toEqual([
      '/debates/dbt_1/repairs',
      '/debates/dbt_1/repairs/rep_1/submit',
    ]);
    expect((await store.change(take.id, {})).turn_id).toBe('rep_1');
  });
  it('tries again with the same turn after a lost connection', async () => {
    const { request, send } = await setup();
    const put = vi.fn().mockRejectedValueOnce(lost()).mockRejectedValueOnce(lost()).mockResolvedValue(undefined);
    await send({ put });
    expect(put).toHaveBeenCalledTimes(3);
    expect(request.mock.calls.filter(([path]) => path.endsWith('/turns'))).toHaveLength(1);
  });
  it('asks for a new address when the old one ran out', async () => {
    const { request, send } = await setup();
    const put = vi.fn().mockRejectedValueOnce(lost('NETWORK', 403)).mockResolvedValue(undefined);
    await expect(send({ put })).resolves.toMatchObject({ id: 'trn_2' });
    const keys = request.mock.calls
      .filter(([path]) => path.endsWith('/turns'))
      .map(([, { idempotencyKey }]) => idempotencyKey);
    expect(new Set(keys).size).toBe(2);
  });
  it('gives up after five tries and keeps the copy', async () => {
    const { send, store } = await setup();
    const put = vi.fn().mockRejectedValue(lost());
    await expect(send({ put })).rejects.toMatchObject({ code: 'NETWORK' });
    expect(put).toHaveBeenCalledTimes(5);
    expect(await store.latest('usr_a', 'dbt_1')).not.toBeNull();
  });
  it('waits offline without using up tries', async () => {
    const { send } = await setup();
    const line = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const onOffline = vi.fn();
    let times = 0;
    const put = vi.fn(async () => {
      times += 1;
      if (times < 9) throw lost();
      line.mockReturnValue(true);
    });
    await send({ put, onOffline });
    expect(put).toHaveBeenCalledTimes(9);
    expect(onOffline).toHaveBeenCalledWith(true);
    line.mockRestore();
  });
  it('does not try again when the server says no, or when it was cancelled', async () => {
    const { send, request } = await setup();
    request.mockRejectedValueOnce(lost('VALIDATION_ERROR', 400));
    await expect(send({ put: vi.fn() })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    const cancel = new AbortController();
    const put = vi.fn(async () => {
      cancel.abort();
      throw cancel.signal.reason;
    });
    await expect(send({ put, signal: cancel.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(put).toHaveBeenCalledTimes(1);
  });
});
