const LETTERS = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
/** Codes that are not countries: unions, tests and "unknown". */
const NOT_COUNTRIES = new Set(['EU', 'EZ', 'UN', 'QO', 'XA', 'XB', 'ZZ']);

/** Countries by name, from the browser's own list. @returns {{value: string, label: string}[]} */
export function countries() {
  const names = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' });
  return LETTERS.flatMap((first) => LETTERS.map((second) => first + second))
    .filter((code) => !NOT_COUNTRIES.has(code) && new Intl.Locale(`und-${code}`).region === code)
    .map((code) => ({ value: code, label: names.of(code) ?? '' }))
    .filter(({ label }) => label)
    .toSorted((a, b) => a.label.localeCompare(b.label));
}

/** Time zones of the browser, always with the one in use. @param {string} current @returns {{value: string, label: string}[]} */
export const timezones = (current) =>
  Array.from(new Set([current, ...Intl.supportedValuesOf('timeZone')]), (zone) => ({
    value: zone,
    label: zone.replaceAll('_', ' '),
  })).toSorted((a, b) => a.label.localeCompare(b.label));

/** @param {string} code Two letters. */
export const countryName = (code) => new Intl.DisplayNames('en', { type: 'region' }).of(code) ?? code;
