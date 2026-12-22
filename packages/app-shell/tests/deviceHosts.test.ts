/** "Add a hosted device" lists the hosting index's hosts: their order, rows, states, and the retry. */
import { describe, expect, it, vi } from 'vitest';

import { type HostDirectory, orderHosts, readDirectoryHost } from '../src/shared/connect/hostDirectory';
import { createDeviceStore } from '../src/shared/stores/DeviceStore';
import { reactivityPorts } from './support/engines';

const INDEX = 'https://index.example';
const host = (raw: Record<string, unknown>) => readDirectoryHost(raw, INDEX)!;

const LISTED: HostDirectory = {
  state: 'listed',
  hosts: orderHosts([
    host({
      id: '1',
      name: 'Zed',
      url: 'https://zed.example',
      location: 'Berlin',
      rates: [{ description: 'a', priceInHOT: 2 }],
    }),
    host({ id: '2', name: 'Coasys cloud', url: 'https://cloud.example', runByCoasys: true, location: 'Paris' }),
    host({ id: '3', name: 'Alpha', url: 'https://alpha.example' }),
  ]),
};

describe.each(reactivityPorts)('device store host list under %s', (_name, makePort) => {
  function mount(read?: () => Promise<HostDirectory>) {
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
        ...(read ? { readHosts: read } : {}),
      });
    });
    return { store, dispose };
  }

  it('is idle until asked, then lists the featured host first with its words', async () => {
    const read = vi.fn(async () => LISTED);
    const { store, dispose } = mount(read);
    expect(store.hostDirectory()).toEqual({ state: 'idle', hosts: [] });
    expect(read).not.toHaveBeenCalled();
    await store.findHosts();
    const listed = store.hostDirectory();
    expect(listed.state).toBe('listed');
    expect(listed.hosts.map((h) => h.label)).toEqual(['Coasys cloud', 'Alpha', 'Zed']);
    expect(listed.hosts[0]).toMatchObject({ address: 'https://cloud.example', featured: true, detail: 'Paris' });
    expect(listed.hosts[2]).toMatchObject({ featured: false, detail: expect.stringMatching(/^Berlin · .+/) });
    dispose();
  });

  it('says offline when the index does not answer, and reads again on a retry', async () => {
    const answers: HostDirectory[] = [{ state: 'offline' }, LISTED];
    const read = vi.fn(async () => answers.shift()!);
    const { store, dispose } = mount(read);
    await store.findHosts();
    expect(store.hostDirectory()).toEqual({ state: 'offline', hosts: [] });
    await store.findHosts();
    expect(store.hostDirectory().state).toBe('listed');
    expect(read).toHaveBeenCalledTimes(2);
    dispose();
  });

  it('is loading while the read runs, and does not start a second read', async () => {
    let finish!: (d: HostDirectory) => void;
    const read = vi.fn(() => new Promise<HostDirectory>((r) => (finish = r)));
    const { store, dispose } = mount(read);
    const first = store.findHosts();
    expect(store.hostDirectory().state).toBe('loading');
    await store.findHosts();
    expect(read).toHaveBeenCalledTimes(1);
    finish(LISTED);
    await first;
    expect(store.hostDirectory().state).toBe('listed');
    dispose();
  });

  it('lists nobody where the app reads no index', async () => {
    const { store, dispose } = mount();
    await store.findHosts();
    expect(store.hostDirectory()).toEqual({ state: 'listed', hosts: [] });
    dispose();
  });
});
