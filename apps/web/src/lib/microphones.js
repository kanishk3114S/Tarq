const KEY = 'tarq-microphone';

/** Which microphone, on this device only: its id means nothing on another one. '' is the usual one. */
export function chosenMicrophone() {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

/** @param {string} id */
export function chooseMicrophone(id) {
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {
    // The usual one is used.
  }
}

/** Browsers name microphones only after somebody allowed one. @returns {Promise<{id: string, name: string}[]>} */
export async function listMicrophones(devices = navigator.mediaDevices) {
  const found = (await devices?.enumerateDevices?.()) ?? [];
  return found
    .filter(({ kind, deviceId, label }) => kind === 'audioinput' && label && !['', 'default'].includes(deviceId))
    .map(({ deviceId: id, label: name }) => ({ id, name }));
}
