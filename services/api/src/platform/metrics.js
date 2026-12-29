/** Upper edges in milliseconds. They hold the promises of PRD 54.1: 300 ms to read, 500 ms to write, seconds for a turn. */
const EDGES = [50, 100, 300, 500, 1000, 2500, 5000, 15_000, 60_000];

const escape = (value) => String(value).replace(/[\\"\n]/g, '_');
const line = (name, labels, value) => {
  const inside = Object.entries(labels)
    .map(([key, label]) => `${key}="${escape(label)}"`)
    .join(',');
  return `${name}${inside ? `{${inside}}` : ''} ${value}`;
};

/**
 * Numbers about this process since it started (OBS-03), in the text form every monitoring tool reads. Labels are route
 * templates, names and codes from our own code. An id or an address never becomes one.
 */
export function createMetrics() {
  const series = new Map();
  const find = (name, labels, empty) => {
    const key = `${name}|${JSON.stringify(labels)}`;
    if (!series.has(key)) series.set(key, { name, labels, ...empty() });
    return series.get(key);
  };
  return {
    /** @param {string} name @param {Record<string, string | number>} [labels] @param {number} [by] */
    count(name, labels = {}, by = 1) {
      find(name, labels, () => ({ value: 0 })).value += by;
    },
    /** How long something took. @param {string} name @param {Record<string, string | number>} labels @param {number} ms */
    time(name, labels, ms) {
      const found = find(name, labels, () => ({ sum: 0, total: 0, under: EDGES.map(() => 0) }));
      found.sum += ms;
      found.total += 1;
      EDGES.forEach((edge, index) => {
        if (ms <= edge) found.under[index] += 1;
      });
    },
    /** @param {{name: string, labels?: Record<string, string | number>, value: number}[]} [gauges] What is true right now. */
    render(gauges = []) {
      const rows = [...series.values()].flatMap(({ name, labels, value, sum, total, under }) => {
        if (value !== undefined) return [line(`tarq_${name}_total`, labels, value)];
        return [
          ...EDGES.map((edge, index) => line(`tarq_${name}_ms_bucket`, { ...labels, le: edge }, under[index])),
          line(`tarq_${name}_ms_bucket`, { ...labels, le: '+Inf' }, total),
          line(`tarq_${name}_ms_sum`, labels, Math.round(sum)),
          line(`tarq_${name}_ms_count`, labels, total),
        ];
      });
      const now = [...gauges, { name: 'process_memory_bytes', value: process.memoryUsage.rss() }];
      return [...rows, ...now.map(({ name, labels = {}, value }) => line(`tarq_${name}`, labels, value)), ''].join(
        '\n',
      );
    },
  };
}
