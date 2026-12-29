import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { chooseMicrophone, chosenMicrophone, listMicrophones } from '../src/lib/microphones.js';
import { openMicrophone } from '../src/lib/recorder.js';

describe('which microphone (PRD 19.3)', () => {
  const getUserMedia = vi.fn(async () => ({}));
  beforeEach(() => {
    localStorage.clear();
    getUserMedia.mockClear();
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  });
  afterEach(() => vi.unstubAllGlobals());

  test('the usual one unless somebody chose, and a missing one never stops anybody', async () => {
    await openMicrophone();
    expect(getUserMedia.mock.lastCall[0].audio).not.toHaveProperty('deviceId');
    chooseMicrophone('usb-1');
    expect(chosenMicrophone()).toBe('usb-1');
    await openMicrophone();
    // `ideal`, not `exact`: the browser falls back by itself.
    expect(getUserMedia.mock.lastCall[0].audio.deviceId).toEqual({ ideal: 'usb-1' });
    chooseMicrophone('');
    await openMicrophone();
    expect(getUserMedia.mock.lastCall[0].audio).not.toHaveProperty('deviceId');
  });

  test('only microphones with a name are offered', async () => {
    const enumerateDevices = async () => [
      { kind: 'audioinput', deviceId: 'default', label: 'Default - Headset' },
      { kind: 'audioinput', deviceId: 'a', label: 'Headset' },
      { kind: 'audioinput', deviceId: 'b', label: '' },
      { kind: 'videoinput', deviceId: 'c', label: 'Camera' },
    ];
    expect(await listMicrophones({ enumerateDevices })).toEqual([{ id: 'a', name: 'Headset' }]);
    expect(await listMicrophones(undefined)).toEqual([]);
  });
});
