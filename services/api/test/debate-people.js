export const SOLO = Object.freeze({
  mode: 'solo',
  user_position: 'for',
  difficulty: 'beginner',
  language: 'en',
  input_mode: 'text',
  keep_audio: false,
  config: { length_minutes: 3 },
});
export const DUO = Object.freeze({
  ...SOLO,
  mode: 'duo',
  config: { rounds: 5, personality: 'challenging', voice: null, speed: 1 },
});
export const GROUP = Object.freeze({
  ...SOLO,
  mode: 'group',
  user_position: 'explore',
  config: { rounds: 4, agent_voice: false },
});
export const key = (value = crypto.randomUUID()) => ({ headers: { 'idempotency-key': value } });

/** Short ways to do what the setup screen does. */
export function debating(app) {
  let topicId;
  const topic = async () => {
    topicId ??= (await app.browser().get('/topics?category=technology&limit=1')).data.topics[0].id;
    return topicId;
  };
  const draft = async (person, setup = SOLO) => {
    const answer = await person.post('/debates', { topic: { topic_id: await topic() }, ...setup }, key());
    if (answer.status !== 201) throw new Error(JSON.stringify(answer.json));
    return answer.data;
  };
  const act = (person, action, { id, version }) =>
    person.post(`/debates/${id}/${action}`, { version }, action === 'start' ? key() : undefined);
  const running = async (person, setup) => {
    const answer = await act(person, 'start', await draft(person, setup));
    if (answer.status !== 200) throw new Error(JSON.stringify(answer.json));
    return answer.data;
  };
  /** Put a debate in a state that nothing reaches before Phase 4. */
  const force = (id, changes) => app.db.collection('debates').updateOne({ _id: id }, { $set: changes });
  return { topic, draft, act, running, force };
}
