const KEY = 'tarq:look';

/**
 * How this person wants TARQ to look: movement and text size (SET-01). Kept in this browser too, so the page starts
 * the right way before anything is loaded.
 * @param {{motion: string, larger_text: boolean}} look
 */
export function applyLook({ motion, larger_text: larger }) {
  const { dataset } = document.documentElement;
  dataset.motion = ['reduce', 'allow'].includes(motion) ? motion : 'system';
  dataset.text = larger ? 'large' : 'normal';
}

/** @param {{motion: string, larger_text: boolean}} look */
export function saveLook({ motion, larger_text: largerText }) {
  applyLook({ motion, larger_text: largerText });
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ motion, larger_text: largerText }));
  } catch {
    // It still applies to this visit.
  }
}

/** What was saved last time in this browser. Anything unexpected in storage is ignored. */
export function restoreLook() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? 'null');
    if (saved) applyLook({ motion: String(saved.motion), larger_text: saved.larger_text === true });
  } catch {
    // The usual look is fine.
  }
}
