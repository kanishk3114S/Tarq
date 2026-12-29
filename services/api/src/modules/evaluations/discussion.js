const CLIP = 400;
/** A point is the start of a message, not all of it. */
const POINT_CLIP = 160;
const AGENTS = ['agent_a', 'agent_b'];
const MAX_POINTS = 12;
const MAX_MOVED = 20;
const MAX_RESPONSES = 4;
const clip = (text, most = CLIP) => {
  const plain = text.replace(/\s+/g, ' ').trim();
  if (plain.length <= most) return plain;
  const cut = plain.slice(0, most - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), most / 2))}…`;
};

/**
 * GROUP-11: what a discussion was, in its own words. Counted and copied by code, so it is also honest for somebody
 * who said too little for a score.
 * @param {any[]} turns Everything that was said, in order.
 */
export function discussionOf(turns) {
  const said = turns.filter(({ participant }) => participant === 'user');
  const agents = turns.filter(({ participant }) => AGENTS.includes(participant));
  const point = ({ _id: id, participant, content }) => ({ participant, turn_id: id, text: clip(content, POINT_CLIP) });
  const moved = said
    .map((turn) => ({
      turn_id: turn._id,
      text: clip(turn.content),
      responses: agents
        .filter(({ reply_to_turn_id: answered }) => answered === turn._id)
        .slice(0, MAX_RESPONSES)
        .map(({ _id: id, participant, content }) => ({ turn_id: id, participant, text: clip(content) })),
    }))
    .filter(({ responses }) => responses.length > 0);
  // One point for each speaker first, then the rest in order, so nobody is missing from a short list.
  const first = ['user', ...AGENTS]
    .map((name) => turns.find(({ participant }) => participant === name))
    .filter(Boolean);
  const rest = [...said, ...agents].filter((turn) => !first.includes(turn));
  const points = [...first, ...rest].slice(0, MAX_POINTS).sort((a, b) => a.sequence_number - b.sequence_number);
  return { contributions: said.length, points: points.map(point), moved: moved.slice(0, MAX_MOVED) };
}
