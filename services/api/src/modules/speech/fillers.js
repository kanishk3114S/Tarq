/**
 * Words that fill a gap, per language and with rules (PRD 22.2). A word that could mean something is left alone: telling
 * somebody about a habit they do not have is worse than missing one.
 */
const SOUNDS = [
  [/^(u+m+|u+h+m+)$/, 'um'],
  [/^(u+h+|e+r+m*)$/, 'uh'],
  [/^(उम+|उम्म+|अं+)$/, 'um'],
];
const set = (text) => new Set(text.split(' '));

const LIKE_VERB = set(
  "i you we they people who would don't didn't really to also do does looks look feels feel sounds seems",
);
const KNOW_VERB = set('do did if as that what how when whether let would should might may will to because');
const KNOW_OBJECT = set('that what how why who where when if whether the a an this these it him her them about');
const MEANS_BEFORE = set(
  'ka ki ke iska uska jiska kiska inka unka kya koi का की के इसका उसका जिसका किसका इनका उनका क्या कोई',
);
const MEANS_AFTER = set('hai hain tha thi hota hoga samajh है हैं था थी होता होगा समझ');
const CONDITION = set('agar jab jo yadi अगर जब जो यदि');

/** @typedef {import('./tokens.js').Token} Token */
/** Set apart by signs, as a listener hears it. @param {Token[]} tokens @param {number} from @param {number} to */
const apart = (tokens, from, to) => {
  const before = tokens[from - 1];
  const last = tokens[to];
  const opens = !before || before.end || before.comma;
  return (opens && (last.comma || last.end)) || (opens && isSound(tokens[to + 1]));
};
const isSound = (token) => Boolean(token) && SOUNDS.some(([pattern]) => pattern.test(token.word));

const RULES = [
  { name: 'basically', words: [set('basically')], fits: () => true },
  {
    name: 'like',
    words: [set('like')],
    fits: (tokens, at) => {
      const before = tokens[at - 1];
      if (before && !before.comma && !before.end && LIKE_VERB.has(before.word)) return false;
      const twice = !tokens[at].end && tokens[at + 1]?.word === 'like';
      return twice || apart(tokens, at, at);
    },
  },
  {
    name: 'you know',
    words: [set('you'), set('know')],
    fits: (tokens, at) => {
      const before = tokens[at - 1];
      if (before && !before.comma && !before.end && KNOW_VERB.has(before.word)) return false;
      const { comma, end } = tokens[at + 1];
      if (!comma && !end && KNOW_OBJECT.has(tokens[at + 2]?.word)) return false;
      return apart(tokens, at, at + 1);
    },
  },
  {
    name: 'matlab',
    words: [set('matlab मतलब')],
    fits: (tokens, at) => {
      const before = tokens[at - 1];
      const next = tokens[at].end ? null : tokens[at + 1];
      if (before && !before.end && MEANS_BEFORE.has(before.word)) return false;
      return !(next && MEANS_AFTER.has(next.word));
    },
  },
  {
    name: 'toh',
    words: [set('toh तो')],
    fits: (tokens, at) => {
      // "Agar baarish hui, toh..." is grammar and not a habit.
      for (let i = at - 1; i >= 0 && !tokens[i].end; i -= 1) if (CONDITION.has(tokens[i].word)) return false;
      return apart(tokens, at, at) || !tokens[at - 1] || tokens[at - 1].end;
    },
  },
];

/** Where each one stands. @param {Token[]} tokens @returns {{filler: string, index: number, length: number}[]} */
export function fillersIn(tokens) {
  const found = [];
  for (let at = 0; at < tokens.length; at += 1) {
    const sound = SOUNDS.find(([pattern]) => pattern.test(tokens[at].word));
    const rule = RULES.find(
      ({ words, fits }) => words.every((those, i) => those.has(tokens[at + i]?.word)) && fits(tokens, at),
    );
    if (!sound && !rule) continue;
    const length = sound ? 1 : rule.words.length;
    found.push({ filler: sound ? sound[1] : rule.name, index: at, length });
    at += length - 1;
  }
  return found;
}
