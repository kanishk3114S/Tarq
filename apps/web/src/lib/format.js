/** Fill `{name}` slots in a message. @param {string} message @param {Record<string, string | number>} values */
export const fill = (message, values) => message.replace(/\{(\w+)\}/g, (slot, name) => String(values[name] ?? slot));

/** Seconds as m:ss. @param {number} seconds */
export const clock = (seconds) => {
  const whole = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};
