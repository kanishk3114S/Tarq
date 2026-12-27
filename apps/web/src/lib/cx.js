/** Join class names, skipping empty ones. @param {...(string | false | null | undefined)} names */
export const cx = (...names) => names.filter(Boolean).join(' ');
