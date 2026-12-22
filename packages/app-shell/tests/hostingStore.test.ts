/**
 * hostingStore: the host list it reads from the platform API and what it does when the index is down,
 * the choice it records for the join, and the operator's listing — what it sends, how it points the
 * device at the index first, and how the listing follows the backend's own state changes.
 */
import type {
  HostingIndexConfig,
  HostingPort,
  HostingStatusView,
  ListingText,
  OwnListingView,
} from '@we/backend-shared';
import type { Accessor, ReactivityPort, Setter } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createHostingStore, type HostingStore } from '../src/shared/stores/HostingStore';
import { reactivityPorts } from './support/engines';

let reactivity!: ReactivityPort;
let ports!: Accessor<{ hosting?: HostingPort } | null>;
let setPorts!: Setter<{ hosting?: HostingPort } | null>;
let canAddCloud!: Accessor<boolean>;
let setCanAddCloud!: Setter<boolean>;
const addCloudDevice = vi.fn(async (_address?: string) => ({ ok: true }) as never);

const flush = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => {
  for (let i = 0; i < 5; i++) await flush();
};

const INDEX = 'https://api.example/v1/index';

/** `null` is a deployment that names no platform API (`undefined` would take the default). */
function mount(platformApiUrl: string | null = 'https://api.example'): HostingStore {
  let store!: HostingStore;
  reactivity.root(() => {
    store = createHostingStore({
      reactivity,
      sessionStore: { backendPorts: ports },
      deviceStore: { canAddCloudDevice: canAddCloud, addCloudDevice },
      platformApiUrl: platformApiUrl ?? undefined,
    });
  });
  return store;
}

const text: ListingText = {
  name: 'Riverbank',
  description: 'For the river towns',
  location: 'Lyon',
  url: 'https://riverbank.example',
};

const listed = (over: Partial<OwnListingView> = {}): OwnListingView => ({
  ...text,
  listingId: 'l1',
  state: 'listed',
  reason: null,
  aiModels: [{ name: 'llama', kind: 'llm' }],
  rates: [{ description: 'link write', credits: 0.25 }],
  ...over,
});

function fakePort(initial: Partial<HostingStatusView> = {}) {
  let status: HostingStatusView = {
    config: { url: '', enabled: false },
    hasOperator: true,
    allowed: true,
    listing: null,
    remembered: null,
    indexError: null,
    ...initial,
  };
  const calls: string[] = [];
  const published: ListingText[] = [];
  let emit: (l: OwnListingView) => void = () => undefined;
  let stopped = false;
  const port: HostingPort = {
    async status() {
      calls.push('status');
      return status;
    },
    async configure(config: HostingIndexConfig) {
      calls.push('configure');
      status = { ...status, config };
      return config;
    },
    async publish(t) {
      calls.push('publish');
      published.push(t);
      const listing = listed({ ...t });
      status = { ...status, listing };
      return listing;
    },
    async withdraw() {
      calls.push('withdraw');
      status = { ...status, listing: listed({ state: 'withdrawn' }) };
    },
    onListingChanged(handler) {
      emit = handler;
      return () => {
        stopped = true;
      };
    },
  };
  return { port, calls, published, emit: (l: OwnListingView) => emit(l), stopped: () => stopped };
}

const hostBody = [
  {
    listingId: 'zed',
    name: 'Zed',
    description: '',
    location: 'Oslo',
    url: 'https://zed.example',
    runByCoasys: false,
    signup: 'anyone',
    full: false,
    freeAccess: true,
    aiModels: [],
    rates: [],
  },
  {
    listingId: 'cloud',
    name: 'Coasys cloud',
    description: '',
    location: '',
    url: 'https://cloud.example',
    runByCoasys: true,
    signup: 'by_invite',
    full: false,
    freeAccess: true,
    aiModels: [],
    rates: [],
  },
];

describe.each(reactivityPorts)('hostingStore under %s', (_engine, makeReactivity) => {
  beforeEach(() => {
    reactivity = makeReactivity();
    [ports, setPorts] = reactivity.signal<{ hosting?: HostingPort } | null>(null);
    [canAddCloud, setCanAddCloud] = reactivity.signal(true);
    addCloudDevice.mockClear();
  });
  afterEach(() => vi.unstubAllGlobals());

  describe('hostingStore: the host list', () => {
    it('reads the index the seed names, Coasys cloud first, and asks for nothing before it is told to', async () => {
      const fetchFn = vi.fn(async () => ({ ok: true, status: 200, json: async () => hostBody }) as unknown as Response);
      vi.stubGlobal('fetch', fetchFn);
      const store = mount();
      await settle();
      expect(fetchFn).not.toHaveBeenCalled();
      expect(store.hostListState()).toBe('idle');
      await store.loadHosts();
      expect(fetchFn).toHaveBeenCalledWith(`${INDEX}/hosts`, expect.anything());
      expect(store.hostListState()).toBe('ready');
      expect(store.hosts().map((h) => h.name)).toEqual(['Coasys cloud', 'Zed']);
    });

    it('starts Add a cloud device with the host chosen: Coasys cloud with no address, another host by its address', async () => {
      setCanAddCloud(true);
      addCloudDevice.mockClear();
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({ ok: true, status: 200, json: async () => hostBody }) as unknown as Response),
      );
      const store = mount();
      await store.loadHosts();
      const ids = store.hosts().map((h) => ({ id: h.id, name: h.name }));
      await store.choose(ids.find((h) => h.name === 'Coasys cloud')!.id);
      expect(addCloudDevice).toHaveBeenLastCalledWith('');
      await store.choose('zed');
      expect(addCloudDevice).toHaveBeenLastCalledWith('https://zed.example');
      store.setAddress('riverbank.example');
      await store.chooseAddress();
      expect(addCloudDevice).toHaveBeenLastCalledWith('https://riverbank.example');
      expect(addCloudDevice).toHaveBeenCalledTimes(3);
    });

    it('only records the choice where this computer cannot add a cloud device', async () => {
      setCanAddCloud(false);
      addCloudDevice.mockClear();
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({ ok: true, status: 200, json: async () => hostBody }) as unknown as Response),
      );
      const store = mount();
      await store.loadHosts();
      await store.choose('zed');
      expect(store.chosen()).toMatchObject({ kind: 'listed' });
      expect(addCloudDevice).not.toHaveBeenCalled();
      setCanAddCloud(true);
    });

    it('says the index does not answer, lists no hosts, and still takes an address', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))),
      );
      const store = mount();
      await store.loadHosts();
      expect(store.hostListState()).toBe('down');
      expect(store.hostListError()).toMatch(/^The hosting index does not answer/);
      expect(store.hosts()).toEqual([]);
      store.setAddress('riverbank.example');
      store.chooseAddress();
      expect(store.chosen()).toEqual({ kind: 'address', url: 'https://riverbank.example' });
    });

    /** AR-12 CB-08 (6): a host added by its address is never sent to the index. */
    it('sends the index no request that carries the address a person typed', async () => {
      const fetchFn = vi.fn(async () => ({ ok: true, status: 200, json: async () => hostBody }) as unknown as Response);
      vi.stubGlobal('fetch', fetchFn);
      const store = mount();
      await store.loadHosts();
      store.setAddress('unlisted.example');
      store.chooseAddress();
      await store.loadHosts();
      const sent = fetchFn.mock.calls.map((call) => JSON.stringify(call));
      expect(sent.some((s) => s.includes('unlisted.example'))).toBe(false);
      expect(store.chosen()).toEqual({ kind: 'address', url: 'https://unlisted.example' });
    });

    it('reads nothing where the deployment names no platform API', async () => {
      const fetchFn = vi.fn();
      vi.stubGlobal('fetch', fetchFn);
      const store = mount(null);
      await store.loadHosts();
      expect(store.hostListState()).toBe('unconfigured');
      expect(fetchFn).not.toHaveBeenCalled();
    });

    it('records the host chosen, and refuses an address that is not https', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({ ok: true, status: 200, json: async () => hostBody }) as unknown as Response),
      );
      const store = mount();
      await store.loadHosts();
      store.choose('zed');
      expect(store.chosen()).toMatchObject({ kind: 'listed', host: { id: 'zed', url: 'https://zed.example' } });
      store.clearChoice();
      expect(store.chosen()).toBeNull();
      store.choose('not-there');
      expect(store.chosen()).toBeNull();
      store.setAddress('http://riverbank.example');
      expect(store.addressProblem()).toMatch(/address/);
      store.chooseAddress();
      expect(store.chosen()).toBeNull();
    });
  });

  describe('hostingStore: Earn with it', () => {
    it('offers nothing on a backend with no hosting port', async () => {
      const store = mount();
      await settle();
      expect(store.available()).toBe(false);
      expect(store.canOffer()).toBe(false);
      expect(store.listing()).toBeNull();
    });

    it('is unavailable on an executor that predates the index', async () => {
      const fake = fakePort();
      fake.port.status = async () => {
        throw new Error('Unknown type: index.status');
      };
      setPorts({ hosting: fake.port });
      const store = mount();
      await settle();
      expect(store.available()).toBe(false);
      expect(store.error()).toBe('');
    });

    it('says so when the index does not admit this identity, and offers no listing', async () => {
      setPorts({ hosting: fakePort({ allowed: false }).port });
      const store = mount();
      await settle();
      expect(store.notAllowed()).toBe(true);
      expect(store.canOffer()).toBe(false);
    });

    it('says so when the device has no operator', async () => {
      setPorts({ hosting: fakePort({ hasOperator: false, allowed: null }).port });
      const store = mount();
      await settle();
      expect(store.noOperator()).toBe(true);
      expect(store.canOffer()).toBe(false);
    });

    it('points the device at the index, then lists it with the text as typed', async () => {
      const fake = fakePort();
      setPorts({ hosting: fake.port });
      const store = mount();
      await settle();
      expect(store.canOffer()).toBe(true);
      expect(store.problem()).toMatch(/name/);
      expect(await store.publish()).toBe(false);
      expect(fake.calls).toEqual(['status']);

      store.setDraftField('name', ' Riverbank ');
      store.setDraftField('location', 'Lyon');
      store.setDraftField('description', 'For the river towns');
      store.setDraftField('url', 'riverbank.example');
      expect(store.problem()).toBe('');
      expect(await store.publish()).toBe(true);
      expect(fake.calls.slice(0, 3)).toEqual(['status', 'configure', 'publish']);
      expect(fake.published[0]).toEqual({ ...text, name: 'Riverbank', url: 'https://riverbank.example' });
      expect(store.listing()).toMatchObject({
        label: 'Listed',
        tone: 'success',
        confirmed: true,
        rates: ['link write: 0.25 credits'],
      });
      expect(store.isListed()).toBe(true);
    });

    it('does not set the index again when the device already calls it', async () => {
      const fake = fakePort({ config: { url: INDEX, enabled: true } });
      setPorts({ hosting: fake.port });
      const store = mount();
      await settle();
      ['name', 'location'].forEach((f) => store.setDraftField(f as 'name', f === 'name' ? 'Riverbank' : 'Lyon'));
      store.setDraftField('url', 'https://riverbank.example');
      await store.publish();
      expect(fake.calls).not.toContain('configure');
    });

    it('reads the device back when the listing fails after the index was set, and does not set it again', async () => {
      const fake = fakePort();
      let refuse = true;
      const publish = fake.port.publish;
      fake.port.publish = async (t) => {
        if (refuse) throw new Error('The index refused the listing.');
        return publish(t);
      };
      setPorts({ hosting: fake.port });
      const store = mount();
      await settle();
      for (const [f, v] of Object.entries(text)) store.setDraftField(f as keyof ListingText, v);
      expect(await store.publish()).toBe(false);
      expect(store.error()).toBe('The index refused the listing.');
      expect(fake.calls.filter((c) => c === 'configure')).toHaveLength(1);
      refuse = false;
      expect(await store.publish()).toBe(true);
      // The device already calls the index: the retry lists it without pointing it there again.
      expect(fake.calls.filter((c) => c === 'configure')).toHaveLength(1);
    });

    it('shows what a refused listing says, and keeps the draft', async () => {
      const fake = fakePort();
      fake.port.publish = async () => {
        throw new Error('This device is not a host.');
      };
      setPorts({ hosting: fake.port });
      const store = mount();
      await settle();
      store.setDraftField('name', 'Riverbank');
      store.setDraftField('location', 'Lyon');
      store.setDraftField('url', 'riverbank.example');
      expect(await store.publish()).toBe(false);
      expect(store.error()).toBe('This device is not a host.');
      expect(store.draft().name).toBe('Riverbank');
      expect(store.publishing()).toBe(false);
    });

    it('starts the draft from the listing the device already has, until the operator types', async () => {
      setPorts({ hosting: fakePort({ listing: listed() }).port });
      const store = mount();
      await settle();
      expect(store.draft()).toEqual(text);
    });

    it('counts a publish the index has not confirmed as listed after a reload, with Withdraw on offer', async () => {
      // The index is down: the executor answers only what it remembers, still `publishing`.
      const fake = fakePort({
        config: { url: INDEX, enabled: true },
        remembered: listed({ state: 'publishing', aiModels: [], rates: [] }),
        indexError: 'unreachable',
      });
      setPorts({ hosting: fake.port });
      const store = mount();
      await settle();
      expect(store.isListed()).toBe(true);
      expect(store.listing()).toMatchObject({ label: 'Waiting', confirmed: false });
      expect(store.draft()).toEqual(text);
      // Withdraw is offered (the page shows it while `isListed`), and it reaches the executor.
      await store.withdraw();
      expect(fake.calls).toContain('withdraw');
    });

    it('withdraws at once, and shows the listing as not listed', async () => {
      const fake = fakePort({ config: { url: INDEX, enabled: true }, listing: listed() });
      setPorts({ hosting: fake.port });
      const store = mount();
      await settle();
      expect(store.isListed()).toBe(true);
      expect(await store.withdraw()).toBe(true);
      expect(fake.calls).toContain('withdraw');
      expect(store.listing()).toMatchObject({ label: 'Not listed', line: 'Not listed.' });
      expect(store.isListed()).toBe(false);
    });

    it('does not say a withdrawal happened while the index has not confirmed it', async () => {
      const fake = fakePort({ listing: listed() });
      fake.port.withdraw = async () => {
        fake.calls.push('withdraw');
        // The request is answered, and the index still shows the listing as being removed.
        fake.port.status = async () => ({ ...(await baseStatus()), listing: listed({ state: 'withdrawing' }) });
      };
      const baseStatus = async () => ({
        config: { url: INDEX, enabled: true },
        hasOperator: true,
        allowed: true,
        listing: listed(),
        remembered: null,
        indexError: null,
      });
      setPorts({ hosting: fake.port });
      const store = mount();
      await settle();
      expect(await store.withdraw()).toBe(false);
      expect(store.listing()).toMatchObject({ label: 'Removing' });
      expect(store.isListed()).toBe(true);
      expect(store.error()).toBe('');
    });

    it('does not say a withdrawal happened when the read after it fails, or only the device remembers it', async () => {
      const enabled = { config: { url: INDEX, enabled: true }, listing: listed() };
      // The read after the withdrawal fails: what the store shows is from before it.
      const failing = fakePort(enabled);
      failing.port.withdraw = async () => {
        failing.port.status = async () => {
          throw new Error('timed out');
        };
      };
      setPorts({ hosting: failing.port });
      let store = mount();
      await settle();
      expect(await store.withdraw()).toBe(false);

      // The index did not answer: only the device's memory says withdrawn.
      const remembered = fakePort(enabled);
      remembered.port.withdraw = async () => {
        const before = await remembered.port.status();
        remembered.port.status = async () => ({
          ...before,
          listing: null,
          remembered: listed({ state: 'withdrawn' }),
          indexError: 'timed out',
        });
      };
      setPorts({ hosting: remembered.port });
      store = mount();
      await settle();
      expect(await store.withdraw()).toBe(false);
    });

    it("follows the listing through the backend's own events: unreachable, then delisted with its reason", async () => {
      const fake = fakePort({ listing: listed() });
      setPorts({ hosting: fake.port });
      const store = mount();
      await settle();
      fake.emit(listed({ state: 'unreachable' }));
      expect(store.listing()).toMatchObject({ label: "Can't be reached", tone: 'warning' });
      expect(store.listing()?.line).toContain('https://riverbank.example');
      expect(store.isListed()).toBe(true);
      fake.emit(listed({ state: 'delisted', reason: 'charging' }));
      expect(store.listing()).toMatchObject({ label: 'Removed', tone: 'danger' });
      expect(store.listing()?.line).toMatch(/closed beta is free/);
      expect(store.isListed()).toBe(false);
    });

    it('keeps a listing event over a status read that was already on its way', async () => {
      const fake = fakePort({ listing: listed() });
      setPorts({ hosting: fake.port });
      const store = mount();
      await settle();
      const earlier = fake.port.status.bind(fake.port);
      let release!: () => void;
      fake.port.status = async () => {
        const snapshot = await earlier();
        await new Promise<void>((r) => (release = r));
        return snapshot;
      };
      const pending = store.refresh();
      await flush();
      fake.emit(listed({ state: 'delisted', reason: 'charging' }));
      release();
      await pending;
      await settle();
      expect(store.listing()).toMatchObject({ label: 'Removed' });
    });

    it('publishes the draft that passed validation, not what the operator typed while the device was pointed at the index', async () => {
      const fake = fakePort();
      setPorts({ hosting: fake.port });
      const store = mount();
      await settle();
      for (const [f, v] of Object.entries(text)) store.setDraftField(f as keyof ListingText, v);
      fake.port.configure = async (config) => {
        store.setDraftField('name', '');
        return config;
      };
      await store.publish();
      expect(fake.published).toEqual([text]);
    });

    it('refuses a withdrawal while a publish waits on the index, so the publish cannot list the device again', async () => {
      const fake = fakePort({ listing: listed() });
      let release!: () => void;
      const configure = fake.port.configure;
      fake.port.configure = async (config) => {
        await new Promise<void>((r) => (release = r));
        return configure(config);
      };
      setPorts({ hosting: fake.port });
      const store = mount();
      await settle();
      store.setDraftField('name', 'Riverbank 2');
      const publishing = store.publish();
      await settle();
      expect(store.publishing()).toBe(true);
      expect(await store.withdraw()).toBe(false);
      expect(fake.calls).not.toContain('withdraw');
      release();
      expect(await publishing).toBe(true);
      expect(store.listing()).toMatchObject({ label: 'Listed' });
      // Once the publish is done, a withdrawal goes through.
      expect(await store.withdraw()).toBe(true);
      expect(fake.calls).toContain('withdraw');
    });

    it('refuses a publish while a withdrawal waits on the index', async () => {
      const fake = fakePort({ listing: listed(), config: { url: INDEX, enabled: true } });
      let release!: () => void;
      const withdraw = fake.port.withdraw;
      fake.port.withdraw = async () => {
        await new Promise<void>((r) => (release = r));
        return withdraw();
      };
      setPorts({ hosting: fake.port });
      const store = mount();
      await settle();
      const withdrawing = store.withdraw();
      await settle();
      expect(await store.publish()).toBe(false);
      expect(fake.calls).not.toContain('publish');
      release();
      expect(await withdrawing).toBe(true);
    });

    it('ignores the result of a publish that was started on another backend', async () => {
      const a = fakePort();
      let finish!: () => void;
      a.port.publish = async () => {
        await new Promise<void>((r) => (finish = r));
        throw new Error('Backend A refused the listing.');
      };
      const b = fakePort();
      setPorts({ hosting: a.port });
      const store = mount();
      await settle();
      for (const [f, v] of Object.entries(text)) store.setDraftField(f as keyof ListingText, v);
      const publishing = store.publish();
      await settle();
      setPorts({ hosting: b.port });
      await settle();
      finish();
      await publishing;
      await settle();
      expect(store.listing()).toBeNull();
      expect(store.error()).toBe('');
      expect(store.publishing()).toBe(false);
    });

    it('shows what the device remembers while the index does not answer, and says so', async () => {
      setPorts({
        hosting: fakePort({ listing: null, remembered: listed(), indexError: 'the index did not answer' }).port,
      });
      const store = mount();
      await settle();
      expect(store.indexError()).toBe('the index did not answer');
      expect(store.listing()).toMatchObject({ name: 'Riverbank', confirmed: false });
    });

    it('keeps Withdraw on offer while a withdrawal waits for the index', async () => {
      setPorts({
        hosting: fakePort({ listing: null, remembered: listed({ state: 'withdrawing' }), indexError: 'timed out' })
          .port,
      });
      const store = mount();
      await settle();
      expect(store.listing()).toMatchObject({ label: 'Removing', tone: 'warning' });
      expect(store.isListed()).toBe(true);
    });
  });

  describe('hostingStore: overlapping host reads', () => {
    it('keeps the newer answer when an older read fails after it', async () => {
      let rejectFirst!: (e: Error) => void;
      let calls = 0;
      vi.stubGlobal(
        'fetch',
        vi.fn(() => {
          calls++;
          if (calls === 1) return new Promise((_, reject) => (rejectFirst = reject));
          return Promise.resolve({ ok: true, status: 200, json: async () => hostBody } as unknown as Response);
        }),
      );
      const store = mount();
      const first = store.loadHosts();
      await store.loadHosts();
      expect(store.hostListState()).toBe('ready');
      rejectFirst(new TypeError('Failed to fetch'));
      await first;
      expect(store.hostListState()).toBe('ready');
      expect(store.hostListError()).toBe('');
      expect(store.hosts().map((h) => h.name)).toEqual(['Coasys cloud', 'Zed']);
    });

    it('keeps the newer failure when an older read succeeds after it', async () => {
      let resolveFirst!: (r: Response) => void;
      let calls = 0;
      vi.stubGlobal(
        'fetch',
        vi.fn(() => {
          calls++;
          if (calls === 1) return new Promise((resolve) => (resolveFirst = resolve));
          return Promise.reject(new TypeError('Failed to fetch'));
        }),
      );
      const store = mount();
      const first = store.loadHosts();
      await store.loadHosts();
      expect(store.hostListState()).toBe('down');
      resolveFirst({ ok: true, status: 200, json: async () => hostBody } as unknown as Response);
      await first;
      expect(store.hostListState()).toBe('down');
      expect(store.hosts()).toEqual([]);
    });
  });

  describe('hostingStore: read statuses', () => {
    it('reads the host list as loading until the index answers, then ready, or error when it is down', async () => {
      let answer!: (r: Response) => void;
      vi.stubGlobal(
        'fetch',
        vi.fn(() => new Promise((resolve) => (answer = resolve))),
      );
      const store = mount();
      expect(store.hostsRead()).toEqual({ state: 'loading' });
      const pending = store.loadHosts();
      expect(store.hostsRead()).toEqual({ state: 'loading' });
      answer({ ok: true, status: 200, json: async () => hostBody } as unknown as Response);
      await pending;
      expect(store.hostsRead()).toEqual({ state: 'ready' });
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))),
      );
      await store.loadHosts();
      expect(store.hostsRead()).toMatchObject({ state: 'error', why: expect.stringMatching(/does not answer/) });
    });

    it('reads a deployment with no platform API as an error, not as an empty list', () => {
      expect(mount(null).hostsRead()).toMatchObject({ state: 'error' });
    });

    it('reads the listing as loading until the backend answers, and an unavailable backend as an error', async () => {
      const store = mount();
      await settle();
      expect(store.listingRead()).toMatchObject({ state: 'error' });
      let answer!: (s: HostingStatusView) => void;
      const slow = fakePort();
      slow.port.status = () => new Promise((resolve) => (answer = resolve));
      setPorts({ hosting: slow.port });
      await settle();
      expect(store.listingRead()).toEqual({ state: 'loading' });
      answer({
        config: { url: '', enabled: false },
        hasOperator: true,
        allowed: null,
        listing: null,
        remembered: null,
        indexError: null,
      });
      await settle();
      expect(store.listingRead()).toEqual({ state: 'ready' });
    });

    it('reads the listing as an error when the first read fails', async () => {
      const fake = fakePort();
      fake.port.status = async () => {
        throw new Error('executor down');
      };
      setPorts({ hosting: fake.port });
      const store = mount();
      await settle();
      expect(store.listingRead()).toEqual({ state: 'error', why: 'executor down' });
    });

    it('reads the listing as an error when a refresh fails after a read that answered', async () => {
      const fake = fakePort();
      setPorts({ hosting: fake.port });
      const store = mount();
      await settle();
      expect(store.listingRead()).toEqual({ state: 'ready' });

      fake.port.status = async () => {
        throw new Error('executor down');
      };
      await store.refresh();
      expect(store.listingRead()).toEqual({ state: 'error', why: 'executor down' });
    });
  });
});
