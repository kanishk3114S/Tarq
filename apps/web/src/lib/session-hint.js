const KEY = 'tarq:has-session';

/**
 * Whether somebody signed in here before. Only yes or no, so the public pages know where "Start debating" leads and a
 * new visitor causes no request. Storage that is switched off counts as yes: then the server is asked.
 */
export function hadSession() {
  try {
    return window.localStorage.getItem(KEY) === 'yes';
  } catch {
    return true;
  }
}

/** @param {boolean} value */
export function rememberSession(value) {
  try {
    if (value) window.localStorage.setItem(KEY, 'yes');
    else window.localStorage.removeItem(KEY);
  } catch {
    // Nothing depends on it.
  }
}
