import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';

const { fields, sources } = messages.admin;
export const LANGUAGES = ['en', 'hi', 'hi-Latn'];
const SIDES = ['for', 'against'];
const MAX_WORDS = 60;

/** The names of the fields are the paths the server uses, so its problems land in the right place. */
export const toValues = (topic) => ({
  slug: topic?.slug ?? '',
  category: topic?.category ?? 'society',
  difficulty: topic?.difficulty ?? 'beginner',
  sensitivity: topic?.sensitivity ?? 'standard',
  needs_native_review: topic?.needs_native_review ?? true,
  evidence_pack: topic?.evidence_pack ?? [],
  ...Object.fromEntries(
    LANGUAGES.flatMap((language) => [
      [`titles.${language}`, topic?.titles[language] ?? ''],
      [`background.${language}`, topic?.background[language] ?? ''],
      ...SIDES.map((side) => [`starters.${language}.${side}`, topic?.starters[language]?.[side] ?? '']),
    ]),
  ),
});

/** @param {ReturnType<typeof toValues>} values */
export function toBody(values) {
  const text = (name) => values[name].trim();
  const filled = (languages, read) =>
    Object.fromEntries(languages.map((language) => [language, read(language)]).filter(([, value]) => value));
  return {
    slug: text('slug'),
    category: values.category,
    difficulty: values.difficulty,
    sensitivity: values.sensitivity,
    needs_native_review: values.needs_native_review,
    evidence_pack: values.evidence_pack,
    titles: filled(LANGUAGES, (language) => text(`titles.${language}`)),
    background: filled(LANGUAGES, (language) => text(`background.${language}`)),
    starters: filled(
      LANGUAGES,
      (language) =>
        text(`starters.${language}.for`) && {
          for: text(`starters.${language}.for`),
          against: text(`starters.${language}.against`),
        },
    ),
  };
}

const length =
  (max, optional = false) =>
  (value) => {
    const { length: count } = value.trim();
    if (optional && !count) return undefined;
    return count < 5 ? fill(fields.short, { min: 5 }) : count > max ? fill(fields.long, { max }) : undefined;
  };
const short = (value) => (value.trim().split(/\s+/).length > MAX_WORDS ? fields.words : undefined);
const https = (url) => URL.canParse(url) && url.startsWith('https://');

export const rules = {
  slug: (value) => (/^[a-z0-9]+(-[a-z0-9]+)*$/.test(value.trim()) ? undefined : fields.slugInvalid),
  evidence_pack: (facts) =>
    facts.some(({ fact, source, publisher }) => ![fact, source, publisher].every((text) => text.trim()))
      ? sources.incomplete
      : facts.some(({ url }) => !https(url))
        ? sources.urlInvalid
        : undefined,
  ...Object.fromEntries(
    LANGUAGES.flatMap((language) => {
      const optional = language !== 'en';
      return [
        [`titles.${language}`, length(200)],
        [`background.${language}`, (value) => length(500, optional)(value) ?? short(value)],
        ...SIDES.map((side, index) => {
          const other = `starters.${language}.${SIDES[1 - index]}`;
          return [
            `starters.${language}.${side}`,
            (value, values) =>
              optional && !value.trim() && values[other].trim() ? fields.pair : length(300, optional)(value),
          ];
        }),
      ];
    }),
  ),
};
