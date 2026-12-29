const cost = (rows) => {
  const known = rows.map(({ cost_usd }) => cost_usd).filter((value) => typeof value === 'number');
  return known.length ? known.reduce((sum, value) => sum + value, 0) : null;
};
const units = (unit, rows) => rows.filter((row) => row.unit === unit).reduce((sum, row) => sum + row.units, 0);
const maker = ([{ provider = null, model = null } = {}]) => ({ provider, model });

/** Writes down what a live answer cost, from the usage lines Python sends. @param {ReturnType<typeof import('./repository.js').createUsage>} usage */
export function createSpending(usage) {
  return {
    /** @param {string} key Of the call, as it was started. @param {any[]} items @param {number} startedAt @returns {Promise<number>} How many tokens it took. */
    async words(key, items, startedAt) {
      const llm = items.filter(({ service }) => service === 'llm');
      const used = { input_tokens: units('input_tokens', llm), output_tokens: units('output_tokens', llm) };
      await usage.succeed(key, {
        ...maker(llm),
        units: used,
        calls: Math.max(0, ...llm.map(({ calls = 0 }) => calls)),
        cost_usd: cost(llm),
        latency_ms: Math.round(performance.now() - startedAt),
      });
      return used.input_tokens + used.output_tokens;
    },
    /** Nothing is written when nobody spoke. @param {string} key @param {any[]} items @param {object} about Whose turn it was. */
    async voice(key, items, about) {
      const tts = items.filter(({ service }) => service === 'tts');
      if (!tts.length) return;
      await usage.start({ key, ...about, service: 'tts', purpose: 'voice' });
      await usage.succeed(key, {
        ...maker(tts),
        units: { characters: units('characters', tts) },
        calls: tts.length,
        cost_usd: cost(tts),
      });
    },
  };
}
