import group from '../../../../../config/group.json';
import messages from '../../messages/room.en.json';

const { duo, group: copy } = messages;

export const AGENTS = ['agent_a', 'agent_b'];

/** What somebody in a debate is called, in the room, in the report and in a file. @param {string} participant */
export const speakerName = (participant) =>
  ({ user: duo.you, opponent: duo.opponent, moderator: copy.moderator })[participant] ??
  group.agents[participant]?.name ??
  '';

/** The side of an agent never changes (GROUP-03). The moderator has none. @param {string} participant @param {string} userSide */
export const sideOf = (participant, userSide) =>
  participant === 'user' ? userSide : (group.agents[participant]?.side ?? null);
