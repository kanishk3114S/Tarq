import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as server from '../../../services/api/src/platform/words.js';
import { linesOf, notesOf } from '../src/features/report/lines.js';
import { EMPTY, reduceRoom, stageOf } from '../src/features/room/room-state.js';
import { piecesOf } from '../src/features/duo/useVoice.js';
import { createDeviceVoice, createReplyPlayer, deviceVoicesFor, unlockDeviceVoice } from '../src/lib/reply-player.js';
import * as web from '../src/lib/words.js';

const turn = (changes) => ({
  id: 'trn_a',
  sequence_number: 1,
  participant: 'opponent',
  state: 'generating_response',
  content: '',
  audio: [],
  input_type: 'generated',
  ...changes,
});
const look = (turns, debate = { status: 'active' }) => ({
  debate,
  turns,
  evaluation: null,
  live: null,
  server_time: new Date().toISOString(),
});
const event = (name, data) => ({ type: 'event', event: { event: name, data } });
const run = (...actions) => actions.reduce(reduceRoom, EMPTY);

describe('the state of a room', () => {
  it('puts sentences in their place, whatever order and however often they come', () => {
    const state = run(
      { type: 'look', data: look([turn()]) },
      event('reply.delta', { turn_id: 'trn_a', index: 0, text: 'One.' }),
      event('reply.delta', { turn_id: 'trn_a', index: 2, text: 'Three.' }),
      event('reply.delta', { turn_id: 'trn_a', index: 1, text: 'Two.' }),
      event('reply.delta', { turn_id: 'trn_a', index: 1, text: 'Two.' }),
    );
    expect(state.data.turns[0].content).toBe('One. Two. Three.');
  });
  it('goes on after a reload in the middle of an answer', () => {
    const state = run(
      { type: 'look', data: look([turn({ content: 'One. Two.' })]) },
      event('reply.delta', { turn_id: 'trn_a', index: 2, text: 'Three.' }),
    );
    expect(state.data.turns[0].content).toBe('One. Two. Three.');
  });
  it('keeps newer words when an older look arrives late, and believes a finished one', () => {
    const start = [
      { type: 'look', data: look([turn()]) },
      event('reply.delta', { turn_id: 'trn_a', index: 0, text: 'One.' }),
      event('reply.delta', { turn_id: 'trn_a', index: 1, text: 'Two.' }),
    ];
    expect(run(...start, { type: 'look', data: look([turn({ content: 'One.' })]) }).data.turns[0].content).toBe(
      'One. Two.',
    );
    const done = turn({ content: 'One.', state: 'completed' });
    expect(run(...start, { type: 'look', data: look([done]) }).data.turns[0].content).toBe('One.');
  });
  it('replaces an answer that was held back', () => {
    const state = run(
      { type: 'look', data: look([turn()]) },
      event('reply.delta', { turn_id: 'trn_a', index: 0, text: 'Bad.' }),
      event('reply.replace', { turn_id: 'trn_a', text: 'Good.' }),
    );
    expect(state.data.turns[0].content).toBe('Good.');
  });
  it.each([
    [[], 'idle'],
    [[turn({ participant: 'user', input_type: 'voice', state: 'uploading' })], 'sending'],
    [[turn({ participant: 'user', input_type: 'voice', state: 'transcribing' })], 'listening'],
    [[turn()], 'thinking'],
    [[turn({ state: 'completed' })], 'idle'],
    [[turn({ state: 'failed' })], 'failed'],
    [[turn({ state: 'completed' }), turn({ id: 'b', state: 'cancelled' })], 'idle'],
  ])('knows what is happening %#', (turns, stage) => expect(stageOf(turns)).toBe(stage));
});

describe('the voice of an answer (TTS-05, DUO-12)', () => {
  let said;
  let voice;
  let status;
  let end;
  beforeEach(() => {
    vi.useFakeTimers();
    said = [];
    status = [];
    voice = {
      prepare: vi.fn(),
      change: vi.fn(),
      stop: vi.fn(),
      unlock: vi.fn(),
      play(item, how) {
        said.push(item.url);
        end = how;
      },
    };
  });
  afterEach(() => vi.useRealTimers());
  const player = () => createReplyPlayer({ voice, onChange: (now) => status.push(now) });

  it('says the sentences in order, whatever order they come in', () => {
    const one = player();
    one.begin('t');
    one.add('t', 1, { url: 'b' });
    expect(said).toEqual([]);
    one.add('t', 0, { url: 'a' });
    expect(said).toEqual(['a']);
    expect(voice.prepare).toHaveBeenCalledWith({ url: 'b' });
    end.onEnd();
    one.finish('t');
    end.onEnd();
    expect(said).toEqual(['a', 'b']);
    expect(status.at(-1)).toBe('idle');
  });
  it('passes over a missing sentence after a moment, and over a broken one at once', () => {
    const one = player();
    one.begin('t');
    one.add('t', 0, { url: 'a' });
    one.add('t', 2, { url: 'c' });
    end.onEnd();
    expect(said).toEqual(['a']);
    vi.advanceTimersByTime(1500);
    expect(said).toEqual(['a', 'c']);
    one.add('t', 3, { url: 'd' });
    end.onError();
    expect(said).toEqual(['a', 'c', 'd']);
  });
  it('is quiet the moment somebody takes their turn', () => {
    const one = player();
    one.begin('t');
    one.add('t', 0, { url: 'a' });
    const old = end;
    one.stop();
    one.add('t', 1, { url: 'b' });
    old.onEnd();
    expect(said).toEqual(['a']);
    expect(voice.stop).toHaveBeenCalled();
    expect(status.at(-1)).toBe('idle');
  });
  it('waits for a tap when the browser holds sound back', () => {
    const one = player();
    one.begin('t');
    one.add('t', 0, { url: 'a' });
    end.onBlocked();
    one.add('t', 1, { url: 'b' });
    expect(status.at(-1)).toBe('blocked');
    one.resume();
    expect(said).toEqual(['a', 'a']);
  });
  it('takes only voices that live on this device', () => {
    const voices = [
      { lang: 'en-IN', localService: false },
      { lang: 'en_GB', localService: true },
      { lang: 'hi-IN', localService: true },
    ];
    expect(deviceVoicesFor('en', voices)).toEqual([voices[1]]);
    expect(deviceVoicesFor('hi', voices)).toEqual([voices[2]]);
    expect(deviceVoicesFor('hi', [voices[0]])).toEqual([]);
  });
  it('reads Hinglish with an English voice where there is no Indian one, but never Hindi, and likes better voices', () => {
    const [plain, natural] = [
      { name: 'David', lang: 'en-US', localService: true },
      { name: 'Aria Natural', lang: 'en-US', localService: true },
    ];
    expect(deviceVoicesFor('hi-Latn', [plain])).toEqual([plain]);
    expect(deviceVoicesFor('hi', [plain])).toEqual([]);
    expect(deviceVoicesFor('en', [plain, natural])).toEqual([natural, plain]);
  });
  it('says a whole answer, also when the page opened in the middle of it', () => {
    const said = (one, sentences) => piecesOf(one, { sentences }, false).map(({ index, item }) => [index, item.text]);
    const writing = turn({ content: 'One. Two. Three.' });
    expect(said(writing, { 0: 'One.', 1: 'Two.' })).toEqual([
      [0, 'One.'],
      [1, 'Two.'],
    ]);
    expect(said(writing, { 2: 'Three.' })).toEqual([]);
    expect(said({ ...writing, state: 'completed' }, { 2: 'Three.' })).toEqual([
      [0, 'One.'],
      [1, 'Two.'],
      [2, 'Three.'],
    ]);
  });
  describe('from the device itself', () => {
    let synthesis;
    let how;
    const says = () => synthesis.speak.mock.calls.map(([{ text }]) => text);
    const last = () => synthesis.speak.mock.calls.at(-1)[0];
    beforeEach(() => {
      vi.stubGlobal(
        'SpeechSynthesisUtterance',
        class {
          constructor(text) {
            this.text = text;
          }
        },
      );
      synthesis = { speak: vi.fn(), cancel: vi.fn(), speaking: false, pending: false };
      how = { speed: 1, volume: 1, onEnd: vi.fn(), onError: vi.fn(), onBlocked: vi.fn() };
    });
    afterEach(() => vi.unstubAllGlobals());
    const device = () => createDeviceVoice([{ lang: 'en-US' }], synthesis);

    it('goes on when the browser never says that a sentence ended', () => {
      device().play({ text: 'One.' }, how);
      last().onstart();
      synthesis.speaking = true;
      vi.advanceTimersByTime(20_000);
      expect(how.onEnd).not.toHaveBeenCalled();
      synthesis.speaking = false;
      vi.advanceTimersByTime(1000);
      last().onend();
      expect(how.onEnd).toHaveBeenCalledTimes(1);
      expect(how.onBlocked).not.toHaveBeenCalled();
    });
    it('asks for a tap when the browser holds the voice back, with a word or without', () => {
      device().play({ text: 'One.' }, how);
      last().onerror({ error: 'not-allowed' });
      expect(how.onBlocked).toHaveBeenCalledTimes(1);
      device().play({ text: 'Two.' }, how);
      vi.advanceTimersByTime(4000);
      expect(how.onBlocked).toHaveBeenCalledTimes(2);
      expect(synthesis.cancel).toHaveBeenCalled();
    });
    it('does not count a sentence as said when it ended and never began, and passes over one without words', () => {
      device().play({ text: 'One.' }, how);
      last().onend();
      expect(how.onBlocked).toHaveBeenCalledTimes(1);
      expect(how.onEnd).not.toHaveBeenCalled();
      device().play({ text: '***' }, how);
      expect(how.onEnd).toHaveBeenCalledTimes(1);
      expect(says()).toEqual(['One.']);
    });
    it('does not believe a sentence that was stopped', () => {
      const one = device();
      one.play({ text: 'One.' }, how);
      const old = last();
      one.stop();
      const next = { ...how, onEnd: vi.fn(), onError: vi.fn() };
      one.play({ text: 'Two.' }, next);
      old.onend();
      old.onerror({ error: 'interrupted' });
      vi.advanceTimersByTime(1000);
      for (const call of [how.onEnd, how.onError, next.onEnd, next.onError]) expect(call).not.toHaveBeenCalled();
    });
    it('does not read signs out, and is unlocked by a tap without a sound', () => {
      device().play({ text: '**Rules** help.' }, how);
      expect(says()[0]).toMatch(/^Rules\s+help\.$/);
      unlockDeviceVoice(synthesis);
      expect(last()).toMatchObject({ text: '', volume: 0 });
      synthesis.speaking = true;
      unlockDeviceVoice(synthesis);
      expect(says()).toHaveLength(2);
      expect(() => unlockDeviceVoice(undefined)).not.toThrow();
    });
  });
  it('gives the second speaker another voice, or another pitch where there is only one (GROUP-10)', () => {
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        constructor(text) {
          Object.assign(this, { text, pitch: 1 });
        }
      },
    );
    const say = (voices, second) => {
      let words;
      const how = { speed: 1, volume: 1, onEnd() {}, onError() {}, onBlocked() {} };
      createDeviceVoice(voices, { speak: (one) => (words = one), cancel() {} }).play({ text: 'Hello.', second }, how);
      return words;
    };
    const [one, two] = [{ lang: 'en-IN' }, { lang: 'en-GB' }];
    expect(say([one, two], false)).toMatchObject({ voice: one, pitch: 1 });
    expect(say([one, two], true)).toMatchObject({ voice: two, pitch: 1 });
    expect(say([one], true)).toMatchObject({ voice: one, pitch: 0.7 });
  });
});

describe('what a report points at', () => {
  it('counts words and changes exactly like the server', () => {
    const texts = [
      'Main yeh maanta hoon ki rules help karte hain.',
      'नियम मदद करते हैं, सच में!',
      '“Quoted” words… and 3 more',
      '',
    ];
    for (const from of texts)
      for (const to of texts) expect(web.changeRatio(from, to)).toBe(server.changeRatio(from, to));
    expect(texts.map((text) => web.wordsOf(text).length)).toEqual(texts.map((text) => server.wordsOf(text).length));
  });
  it('finds the words of a live turn, also when the quote is only a part of them', () => {
    const turns = [
      turn({ id: 'o', state: 'completed', content: 'Rules help. Why?', created_at: '2026-12-29T00:00:05Z' }),
      turn({
        id: 'u',
        participant: 'user',
        state: 'completed',
        content: 'First I agree. But rules help quiet people too! Really.',
        created_at: '2026-12-29T00:00:10Z',
      }),
    ];
    const lines = linesOf({ debate: { mode: 'duo', started_at: '2026-12-29T00:00:00Z' }, turns, transcript: null });
    expect(lines.map(({ seconds }) => seconds)).toEqual([5, 5, 10, 10, 10]);
    const quote = { text: 'rules help quiet people', turn_id: 'T1', start_ms: null, end_ms: null };
    const report = { strongest: null, weakest: [{ quote }], needs_support: [{ quote }], reasoning_slips: [] };
    const notes = notesOf({ report, turns: [{ label: 'T1', turn_id: 'u' }] }, lines);
    expect(notes.map(({ number }) => number)).toEqual([1, 2]);
    expect(notes[0].line.key).toBe('u.1');
  });
  it('goes by the time when both have one', () => {
    const transcript = {
      turn_id: 'trn_u',
      original_segments: [
        { id: 's1', start_ms: 0, end_ms: 4000, text: 'It helps.' },
        { id: 's2', start_ms: 4000, end_ms: 8000, text: 'It helps.' },
      ],
      corrected_segments: null,
    };
    const lines = linesOf({ debate: { mode: 'solo' }, turns: [], transcript });
    const quote = { text: 'It helps', turn_id: 'T1', start_ms: 4000, end_ms: 8000 };
    const report = { strongest: { quote }, weakest: [], needs_support: [], reasoning_slips: [] };
    const [note] = notesOf({ report, turns: [{ label: 'T1', turn_id: 'trn_u' }] }, lines);
    expect(note.line.seconds).toBe(4);
  });
});
