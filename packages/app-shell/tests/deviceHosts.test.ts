/** "Add a hosted device" takes an address the person types: the device store keeps no list of hosts to pick from. */
import { describe, expect, it } from 'vitest';

import { createDeviceStore } from '../src/shared/stores/DeviceStore';
import { reactivityPorts } from './support/engines';

describe.each(reactivityPorts)('device store hosts under %s', (_name, makePort) => {
  it('has no host list to read or pick from', () => {
    const reactivity = makePort();
    let store!: ReturnType<typeof createDeviceStore>;
    const dispose = reactivity.root(() => {
      store = createDeviceStore({
        reactivity,
        toasts: { error: () => undefined },
        sessionStore: {
          backendPorts: () => null,
          identityCapabilities: () => ({ switchDevice: false, cloudDevice: false }),
        } as never,
        identityStore: { keyLogLoaded: () => false, custody: () => null, keyLog: () => [], did: () => '' } as never,
      });
    });
    expect('hostDirectory' in store).toBe(false);
    expect('findHosts' in store).toBe(false);
    expect(typeof store.addCloudDevice).toBe('function');
    dispose();
  });
});
