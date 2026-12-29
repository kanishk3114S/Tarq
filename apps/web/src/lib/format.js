/** Fill `{name}` slots in a message. @param {string} message @param {Record<string, string | number>} values */
export const fill = (message, values) => message.replace(/\{(\w+)\}/g, (slot, name) => String(values[name] ?? slot));

/** The right words for one or for many. @param {{one: string, many: string}} words @param {number} count */
export const counted = ({ one, many }, count) => fill(count === 1 ? one : many, { count });

/** Seconds as m:ss. @param {number} seconds */
export const clock = (seconds) => {
  const whole = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

/** A day in words, such as 4 January 2027. @param {string | Date} date */
export const longDate = (date) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(date));

/** Day and time, such as 4 Jan, 14:05. @param {string | Date} date */
export const dayAndTime = (date) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(
    new Date(date),
  );

/** A size in words, such as 1.4 MB. @param {number} bytes */
export const fileSize = (bytes) =>
  bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1000))} KB`
    : `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`;
