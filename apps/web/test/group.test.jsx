import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Heard } from '../src/features/group/Heard.jsx';
import { Tools } from '../src/features/group/Tools.jsx';
import { aboutOf, momentOf, quoteFrom, recentOf } from '../src/features/group/moment.js';
import { useWindow } from '../src/features/group/useWindow.js';
import { EMPTY, reduceRoom } from '../src/features/room/room-state.js';

const live = (next, changes = {}) => ({
  phase: 'rounds',
  round: 1,
  rounds: 4,
  group: { next, window_ends_at: null, hand_raised: false, passes: 0 },
  ...changes,
});
const turn = (participant, state = 'ready', changes = {}) => ({
  id: `${participant}-${state}`,
  participant,
  state,
  content: 'Rules help. They do.',
  ...changes,
});

describe('what is going on in a discussion', () => {
  it.each([
    ['nobody spoke yet', [], live(null), 'agents'],
    ['the floor is open', [turn('agent_b')], live('user'), 'mine'],
    ['an agent writes', [turn('user', 'completed')], live('agent_a'), 'agents'],
    ['a recording is on its way', [turn('user', 'uploading')], live('user'), 'sending'],
    ['a recording is turned into words', [turn('user', 'transcribing')], live('user'), 'hearing'],
    ['the words wait for the person', [turn('user', 'waiting_for_user')], live('user'), 'confirm'],
    ['nothing was heard', [turn('user', 'failed')], live('user'), 'not_heard'],
    ['nothing was heard, and then they passed', [turn('user', 'failed')], live(null), 'agents'],
    ['a message never came', [turn('agent_a', 'failed')], live(null), 'lost'],
    ['what was thrown away does not count', [turn('agent_b'), turn('user', 'cancelled')], live('user'), 'mine'],
    ['it is over', [turn('agent_b')], live(null, { phase: 'over' }), 'over'],
  ])('%s', (_name, turns, state, expected) => {
    expect(momentOf({ turns, live: state })).toBe(expected);
  });
  it('believes the server at once when it says who is next', () => {
    const look = {
      debate: {},
      turns: [],
      evaluation: null,
      live: live('agent_a'),
      server_time: new Date().toISOString(),
    };
    look.live.group.hand_raised = true;
    const next = (participant, window_ends_at) => ({
      type: 'event',
      event: { event: 'speaker.next', data: { participant, window_ends_at } },
    });
    const state = [{ type: 'look', data: look }, next('agent_b', null)].reduce(reduceRoom, EMPTY);
    expect(state.data.live.group).toMatchObject({ next: 'agent_b', hand_raised: true });
    const mine = reduceRoom(state, next('user', '2026-12-29T10:00:00.000Z'));
    expect(mine.data.live.group).toMatchObject({ next: 'user', hand_raised: false });
    expect(reduceRoom(mine, next('nobody', null)).data.live.group.next).toBeNull();
  });
  it('shows the last words of the person and what came after', () => {
    const turns = [turn('moderator'), turn('agent_a'), turn('user', 'completed'), turn('agent_b')];
    expect(recentOf(turns).map(({ participant }) => participant)).toEqual(['user', 'agent_b']);
    expect(recentOf([turn('moderator'), turn('agent_a')])).toHaveLength(2);
    expect(recentOf([turn('agent_a'), turn('user', 'waiting_for_user')])).toHaveLength(1);
  });
});

describe('answering a message (GROUP-05)', () => {
  const text = 'It costs  too much. And 3.5 percent\nis a lot.';
  it('quotes what is marked, or the first sentence, and always exact words of the message', () => {
    expect(quoteFrom(text)).toBe('It costs too much.');
    expect(quoteFrom(text, '3.5 percent is')).toBe('3.5 percent is');
    expect(quoteFrom(text, 'words from another place')).toBe('It costs too much.');
    const long = quoteFrom(`${'word '.repeat(100)}end.`);
    expect(long.length).toBeLessThanOrEqual(300);
    expect(long.endsWith('word')).toBe(true);
  });
  it('sends only what was chosen', () => {
    expect(aboutOf(null, [])).toEqual({});
    expect(aboutOf({ turn: { id: 't' }, quote: null }, ['agent_b'])).toEqual({
      reply_to_turn_id: 't',
      mentions: ['agent_b'],
    });
  });
});

describe('time', () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-29T10:00:00Z') }));
  afterEach(() => vi.useRealTimers());
  const pass = (ms) => act(() => vi.advanceTimersByTime(ms));

  const words = { turn: { content: 'What was heard.' }, lang: 'en', seconds: 5, max: 800, busy: '', error: null };
  const heard = (changes = {}) => {
    const on = { onSend: vi.fn(), onDiscard: vi.fn() };
    render(<Heard {...words} auto {...on} {...changes} />);
    return on;
  };
  it('sends what was heard after five seconds, once (GROUP-06)', () => {
    const { onSend } = heard();
    for (let second = 0; second < 4; second += 1) pass(1000);
    expect(onSend).not.toHaveBeenCalled();
    pass(1000);
    expect(onSend).toHaveBeenCalledTimes(1);
    pass(20_000);
    expect(onSend).toHaveBeenCalledTimes(1);
  });
  it.each(['Wait', 'Edit', 'Discard'])('sends nothing by itself after %s', (name) => {
    const { onSend } = heard();
    pass(1000);
    fireEvent.click(screen.getByRole('button', { name }));
    for (let second = 0; second < 10; second += 1) pass(1000);
    expect(onSend).not.toHaveBeenCalled();
  });
  it('sends nothing by itself after a reload, and sends corrected words', () => {
    const { onSend } = heard({ auto: false });
    for (let second = 0; second < 10; second += 1) pass(1000);
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'What was said.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSend).toHaveBeenCalledWith('What was said.');
  });

  const window = (changes) => {
    const onEnd = vi.fn();
    const props = { endsAt: '2026-12-29T10:01:30Z', late: 0, length_ms: 90_000, running: true, listening: false };
    const hook = renderHook((now) => useWindow({ ...props, ...changes, ...now, onEnd }));
    return { ...hook, onEnd };
  };
  it('counts down by the clock of the server and says once that time is up', () => {
    const { result, onEnd } = window({ late: 10_000 });
    expect(result.current).toBe(80);
    pass(79_000);
    expect(onEnd).not.toHaveBeenCalled();
    pass(1000);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(result.current).toBe(0);
  });
  it('stands still while somebody speaks, and starts again after an agent was heard', () => {
    const { result, rerender, onEnd } = window({ listening: true });
    expect(result.current).toBeNull();
    pass(100_000);
    expect(onEnd).not.toHaveBeenCalled();
    rerender({ listening: false });
    expect(result.current).toBe(90);
    rerender({ running: false });
    pass(200_000);
    expect(onEnd).not.toHaveBeenCalled();
  });
});

describe('the tools of a discussion', () => {
  const base = { closing: false, left: null, listening: false, raised: false, busy: '', target: null, mentions: [] };
  const on = () => ({ onHand: vi.fn(), onPass: vi.fn(), onMention: vi.fn(), onClear: vi.fn() });
  it('offers the hand while others speak, and Pass on the own turn', () => {
    const calls = on();
    const { rerender } = render(<Tools {...base} {...calls} mine={false} />);
    expect(screen.queryByRole('button', { name: 'Pass' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Raise hand' }));
    expect(calls.onHand).toHaveBeenCalledWith(true);
    rerender(<Tools {...base} {...calls} mine left={61} />);
    expect(screen.queryByRole('button', { name: 'Raise hand' })).toBeNull();
    expect(screen.getByRole('timer')).toHaveTextContent('1:01');
    fireEvent.click(screen.getByRole('button', { name: 'Pass' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ask Basalt' }));
    expect(calls.onPass).toHaveBeenCalledTimes(1);
    expect(calls.onMention).toHaveBeenCalledWith('agent_b');
  });
  it('has no names and no hand for the last word', () => {
    render(<Tools {...base} {...on()} mine closing left={60} />);
    expect(screen.getAllByRole('button').map(({ textContent }) => textContent)).toEqual(['No summary']);
  });
});
