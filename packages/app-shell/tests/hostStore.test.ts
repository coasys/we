/**
 * hostStore: a person's own place on a host (usage, leave, export, import, the held state) and the host
 * this computer runs (sign-ups, invites, people), over a fake host port. The store holds no token: the
 * port opens the session, and a fake tenant stands for it.
 *
 * Plain store tests, run once under each engine (Solid, the test port, Vue).
 */
import type { HostPolicyView, HostPort, TenantHostPort, TenantUsageView } from '@we/backend-shared';
import type { Accessor, ReactivityPort, Setter } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestPlatform, type TestPlatform } from '../src/shared/platform/testPlatform';
import { createHostStore, type HostReachability, type HostStore } from '../src/shared/stores/HostStore';
import { reactivityPorts } from './support/engines';

const saved: { name: string; type: string; bytes: number[] }[] = [];
let saveOutcome: 'saved' | 'cancelled' | 'downloaded' = 'saved';
/** While set, the save dialog stays open until the test resolves it. */
let dialogOpen: Promise<void> | null = null;
vi.mock('@we/design-utils', () => ({
  saveFile: async (options: { name: string; type: string; content: () => Promise<Blob> }) => {
    if (dialogOpen) await dialogOpen;
    if (saveOutcome === 'cancelled') return 'cancelled';
    const blob = await options.content();
    saved.push({ name: options.name, type: options.type, bytes: [...new Uint8Array(await blob.arrayBuffer())] });
    return saveOutcome;
  },
}));

const flush = () => new Promise((r) => setTimeout(r, 0));

const usage = (state: string): TenantUsageView => ({
  tenantId: 't1',
  didScid: 'did:scid:coasys:1:QmScid',
  state,
  activatedAt: 1,
  host: { name: 'Coasys cloud', runByCoasys: true, operatorDid: 'did:key:z6MkOp' },
  spaces: [
    { perspectiveUuid: 'p1', name: 'Garden', neighbourhoodUrl: 'neighbourhood://x', sharedWithOtherTenants: true },
  ],
  privatePerspectives: 2,
  storage: { usedBytes: 1_500_000, measuredAt: '2026-11-20T00:00:00Z' },
  aiRuns: { day: '2026-11-20', count: 1 },
  spend: { freeAccess: true, credits: null, rates: null, chargedSoFar: 0 },
});

const refuse = () => {
  throw new Error('RPC error 403: not-admitted: this tenant is held');
};

/** A host port that records what it was asked, with a tenant the test steers. */
function fakeHosts(
  options: {
    held?: boolean;
    multiUser?: boolean;
    failReads?: { value: boolean };
    identitySite?: string | Error | Promise<string>;
  } = {},
) {
  const calls: string[] = [];
  const dialled: string[] = [];
  const closed: string[] = [];
  // The host keeps what `setPolicy` set, as a real one does.
  let policy: HostPolicyView = {
    signup: 'no_one',
    maxTenants: null,
    display: { name: 'My host', run_by_coasys: false },
    choiceNeeded: true,
  };
  const tenant = (url: string): TenantHostPort => {
    dialled.push(url);
    return {
      usage: async () => usage(options.held ? 'held' : 'active'),
      leave: async (keep) => {
        calls.push(`leave:${keep}`);
        return { kept: keep, removedPerspectives: 0, leftSharedPerspectives: 0 };
      },
      exportFile: async () => {
        calls.push('export');
        return new Uint8Array([1, 2, 3]);
      },
      importFile: async (file) => {
        calls.push(`import:${file.length}`);
        if (options.held) refuse();
        return { linksWritten: 4, linksInvalid: 1, neighbourhoodUrls: [] };
      },
      close: () => void closed.push(url),
    };
  };
  const hosts: Required<HostPort> = {
    operator: {
      info: async () => ({
        multiUser: options.multiUser ?? true,
        signup: 'no_one',
        name: 'n',
        runByCoasys: false,
        full: false,
      }),
      policy: async () => {
        if (options.failReads?.value) throw new Error('boom');
        return policy;
      },
      setPolicy: async (patch) => {
        calls.push(`signup:${patch.signup}`);
        policy = { ...policy, signup: patch.signup ?? policy.signup, choiceNeeded: false };
        return policy;
      },
      createInvite: async (days, note) => {
        calls.push(`invite:${days}:${note}`);
        return { inviteId: 'i1', secret: 'secret-code', expiresAt: 5 };
      },
      identitySite: async () => {
        const site = await (options.identitySite ?? 'https://dev.coasys.id');
        if (site instanceof Error) throw site;
        return site;
      },
      listInvites: async () => {
        if (options.failReads?.value) throw new Error('boom');
        return [{ id: 'i1', createdAt: 1, expiresAt: 4_000_000_000, usedBy: null, revoked: false, note: 'for Sam' }];
      },
      revokeInvite: async (id) => {
        calls.push(`revoke:${id}`);
        return true;
      },
      tenants: async () => [
        {
          tenantId: 't9',
          didScid: 'did:scid:coasys:1:QmAbcdef',
          state: 'detached',
          createdAt: 1,
          activatedAt: 2,
          detachedAt: 3,
        },
      ],
      removeTenant: async (id) => {
        calls.push(`remove:${id}`);
        return true;
      },
    },
    tenant,
  };
  return { hosts, calls, dialled, closed };
}

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  let reactivity: ReactivityPort;
  let ports: Accessor<{ hosts?: HostPort } | null>;
  let did: Accessor<string>;
  let signOut: () => void;
  let setPorts: Setter<{ hosts?: HostPort } | null>;
  let setDid: Setter<string>;
  let platform: TestPlatform;
  const disposers: (() => void)[] = [];

  /** What the host's address check says; `mount` reads it when an invite is made. */
  let reach: HostReachability = { publicUrl: 'https://host.example.org', verified: true, signInNote: '' };

  function mount(): HostStore {
    let store!: HostStore;
    disposers.push(
      reactivity.root(() => {
        store = createHostStore({
          reactivity,
          platform,
          sessionStore: {
            backendPorts: ports,
            onSignOutStart: (listener) => {
              signOut = listener;
              return () => {};
            },
          },
          identityStore: { did, custody: () => ({ cloudUrl: 'https://cloud.example.org' }) as never },
          runtimeStore: { hostingReachability: () => reach },
        });
      }),
    );
    return store;
  }

  beforeEach(() => {
    reactivity = makePort();
    [ports, setPorts] = reactivity.signal<{ hosts?: HostPort } | null>(null);
    [did, setDid] = reactivity.signal('did:scid:coasys:1:QmScid');
    platform = createTestPlatform();
    reach = { publicUrl: 'https://host.example.org', verified: true, signInNote: '' };
    saved.length = 0;
    saveOutcome = 'saved';
    dialogOpen = null;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    while (disposers.length) disposers.pop()!();
    vi.restoreAllMocks();
  });

  describe('hostStore as a tenant', () => {
    it('sends nothing to the host once a sign-out starts while a file is being read, and hosts work after sign-in', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await store.openHost();
      let release!: (bytes: Uint8Array) => void;
      const pick = platform.document.pickFileBytes;
      platform.document.pickFileBytes = () => new Promise((r) => (release = r));
      const importing = store.importData();
      await flush();
      signOut();
      expect(f.closed).toEqual(['https://cloud.example.org']);
      release(new Uint8Array(3));
      expect(await importing).toBe(false);
      expect(f.calls).toEqual([]);

      // A later sign-in uses hosts again.
      platform.document.pickFileBytes = pick;
      platform.setPickedFile(new Uint8Array(3));
      expect(await store.importData()).toBe(true);
      expect(f.calls).toEqual(['import:3']);
    });

    it('offers a host only where this computer can sign in to one as the person', () => {
      const store = mount();
      expect(store.canViewHost()).toBe(false);
      setPorts({ hosts: fakeHosts().hosts });
      expect(store.canViewHost()).toBe(true);
      setDid('');
      expect(store.canViewHost()).toBe(false);
    });

    it('asks nothing of a host until the person looks at it, then reads the usage in words', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await flush();
      expect(f.dialled).toEqual([]);

      await store.openHost();
      expect(f.dialled).toEqual(['https://cloud.example.org']);
      expect(store.isCoasysCloud()).toBe(true);
      expect(store.usage()).toEqual({
        host: 'Coasys cloud',
        address: 'cloud.example.org',
        spend: 'Free during the closed beta',
        storage: '1.5 MB stored',
        aiRuns: '1 AI run today',
        spaces: [{ name: 'Garden', shared: 'Shared with other people on this host' }],
        privateSpaces: '2 private spaces',
      });
      expect(store.held()).toBe(false);
    });

    it('looks at a host at a typed address, and ends the session of the one before', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await store.openHost();
      await store.openHost(' https://other.example.org ');
      expect(f.dialled).toEqual(['https://cloud.example.org', 'https://other.example.org']);
      expect(f.closed).toEqual(['https://cloud.example.org']);
      expect(store.isCoasysCloud()).toBe(false);
    });

    it('shows the held state, and a refused call leaves it shown without an error', async () => {
      const f = fakeHosts({ held: true });
      setPorts({ hosts: f.hosts });
      const store = mount();
      await store.openHost();
      expect(store.held()).toBe(true);
      platform.setPickedFile(new Uint8Array(3));
      expect(await store.importData()).toBe(false);
      expect(store.held()).toBe(true);
      expect(store.error()).toBe('');
    });

    it('says in words when the host cannot be reached', async () => {
      const f = fakeHosts();
      f.hosts.tenant = () => ({
        usage: async () => {
          throw new Error('connect ECONNREFUSED');
        },
        leave: async () => {
          throw new Error('x');
        },
        exportFile: async () => new Uint8Array(),
        importFile: async () => {
          throw new Error('x');
        },
        close: () => {},
      });
      setPorts({ hosts: f.hosts });
      const store = mount();
      await store.openHost();
      expect(store.error()).toBe("Can't reach cloud.example.org. Try again.");
      expect(store.held()).toBe(false);
      expect(store.usage()).toBeNull();
    });

    it("says the host's refusal in words, not that it cannot be reached", async () => {
      const f = fakeHosts();
      const tenant = f.hosts.tenant;
      f.hosts.tenant = (url) => ({
        ...tenant(url),
        exportFile: async () => {
          throw new Error('RPC error 429: rate-limited: retry in 30 s');
        },
        importFile: async () => {
          throw new Error('RPC error 400: too-large: 2000 bytes is over the limit of 1000');
        },
      });
      setPorts({ hosts: f.hosts });
      const store = mount();
      await store.openHost();
      expect(await store.exportData()).toBe(false);
      expect(store.error()).toBe('cloud.example.org is busy. Try again in a minute.');
      platform.setPickedFile(new Uint8Array(3));
      expect(await store.importData()).toBe(false);
      expect(store.error()).toBe("This is over cloud.example.org's limit of 1 KB.");
    });

    it('saves the export to a gzip file named for the host', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await store.openHost();
      expect(await store.exportData()).toBe(true);
      expect(saved).toEqual([{ name: 'cloud.example.org-export.json.gz', type: 'application/gzip', bytes: [1, 2, 3] }]);
      expect(store.notice()).toBe('Export saved');
    });

    it('does not say it saved when the person closed the save dialog', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await store.openHost();
      saveOutcome = 'cancelled';
      expect(await store.exportData()).toBe(false);
      expect(store.notice()).toBe('');
    });

    it('says a download is not a saved export, and does not delete the data on the strength of it', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await store.openHost();
      saveOutcome = 'downloaded';

      expect(await store.leave(false, true)).toBe(false);
      expect(f.calls).toEqual(['export']);
      expect(store.notice()).toBe('Your browser downloaded the file. Check it saved, then leave without exporting.');

      // Keeping the data loses nothing, so the leave goes ahead.
      expect(await store.leave(true, true)).toBe(true);
      expect(f.calls).toEqual(['export', 'export', 'leave:true']);
    });

    it('says so when the chosen file cannot be read', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      platform.document.pickFileBytes = async () => {
        throw new Error('NotReadableError');
      };
      const store = mount();
      await store.openHost();
      expect(await store.importData()).toBe(false);
      expect(store.error()).toBe("Can't read that file. Try another one.");
      expect(f.calls).toEqual([]);
    });

    it('does not log in again for a save dialog that closes after the store is disposed', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await store.openHost();
      let close!: () => void;
      dialogOpen = new Promise((resolve) => (close = resolve));
      const exporting = store.exportData();
      while (disposers.length) disposers.pop()!();
      close();
      expect(await exporting).toBe(false);
      expect(f.calls).not.toContain('export');
      expect(f.dialled).toEqual(['https://cloud.example.org']);
    });

    it('ends the session when the store is disposed, and does not open one after', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await store.openHost();
      while (disposers.length) disposers.pop()!();
      expect(f.closed).toEqual(['https://cloud.example.org']);
      expect(await store.exportData()).toBe(false);
      expect(f.dialled).toEqual(['https://cloud.example.org']);
    });

    it('imports a file and counts what did not pass the signature check', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await store.openHost();
      expect(await store.importData()).toBe(false);
      expect(f.calls).toEqual([]);

      platform.setPickedFile(new Uint8Array(7));
      expect(await store.importData()).toBe(true);
      expect(f.calls).toEqual(['import:7']);
      expect(store.notice()).toBe('Imported 4 items. 1 did not pass the signature check.');
    });

    it('sends no file to any host when the person picks another host while the file is being chosen', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await store.openHost();
      let release!: (bytes: Uint8Array) => void;
      platform.document.pickFileBytes = () => new Promise((resolve) => (release = resolve));

      const importing = store.importData();
      await store.openHost('https://other.example.org');
      release(new Uint8Array(7));

      expect(await importing).toBe(false);
      expect(f.calls).toEqual([]);
      expect(store.notice()).toBe('');
    });

    it('sends no file anywhere when the store is disposed while the file is being chosen', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await store.openHost();
      let release!: (bytes: Uint8Array) => void;
      platform.document.pickFileBytes = () => new Promise((resolve) => (release = resolve));

      const importing = store.importData();
      while (disposers.length) disposers.pop()!();
      release(new Uint8Array(7));

      expect(await importing).toBe(false);
      expect(f.calls).toEqual([]);
    });

    it('still imports into the host the person pressed Import on when nothing else changed', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await store.openHost('https://mine.example.org');
      let release!: (bytes: Uint8Array) => void;
      platform.document.pickFileBytes = () => new Promise((resolve) => (release = resolve));

      const importing = store.importData();
      release(new Uint8Array(5));

      expect(await importing).toBe(true);
      expect(f.calls).toEqual(['import:5']);
      expect(f.dialled).toEqual(['https://mine.example.org']);
    });

    it('leaves keeping the data, and deleting it only when told to', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await store.openHost();
      expect(await store.leave(true, false)).toBe(true);
      expect(store.notice()).toBe('You left cloud.example.org. Your data stays there.');
      expect(store.usage()).toBeNull();

      await store.openHost();
      expect(await store.leave(false, false)).toBe(true);
      expect(store.notice()).toBe('You left cloud.example.org. Your data is deleted.');
      expect(f.calls).toEqual(['leave:true', 'leave:false']);
    });

    it('exports first when asked, and does not leave if the file was not saved', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await store.openHost();

      saveOutcome = 'cancelled';
      expect(await store.leave(false, true)).toBe(false);
      expect(f.calls).toEqual([]);

      saveOutcome = 'saved';
      expect(await store.leave(false, true)).toBe(true);
      expect(f.calls).toEqual(['export', 'leave:false']);
    });

    it('ends the session and forgets the host when the backend changes', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await store.openHost();
      setPorts({ hosts: fakeHosts().hosts });
      await flush();
      expect(f.closed).toEqual(['https://cloud.example.org']);
      expect(store.usage()).toBeNull();
    });
  });

  describe('hostStore as the operator', () => {
    it('offers no operator controls where the port has no operator half', async () => {
      setPorts({ hosts: fakeHosts().hosts });
      const store = mount();
      await flush();
      expect(store.canOperate()).toBe(true);

      const { operator: _, ...tenantOnly } = fakeHosts().hosts;
      setPorts({ hosts: tenantOnly });
      await flush();
      expect(store.canOperate()).toBe(false);
    });

    it('offers Sign-ups and People only where the host takes more than one person', async () => {
      setPorts({ hosts: fakeHosts({ multiUser: false }).hosts });
      const store = mount();
      await flush();
      expect(store.canOperate()).toBe(false);

      setPorts({ hosts: fakeHosts().hosts });
      await flush();
      expect(store.canOperate()).toBe(true);
      expect(store.choiceNeeded()).toBe(true);
      expect(store.people()).toEqual([
        { id: 't9', label: 'Person Abcdef', state: 'Left', canRemove: true, since: expect.any(String) },
      ]);
      expect(store.invites()).toEqual([
        { id: 'i1', note: 'for Sam', status: 'Open', expires: expect.any(String), canRevoke: true },
      ]);
    });

    it('sets who may join, and the choice is no longer needed', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await flush();
      await store.setSignup('by_invite');
      expect(f.calls).toEqual(['signup:by_invite']);
      expect(store.policy()?.signup).toBe('by_invite');
      expect(store.choiceNeeded()).toBe(false);
    });

    it('makes an invite for a week and keeps its code to show once', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await flush();
      await store.createInvite('  for Sam ');
      expect(f.calls).toEqual(['invite:7:for Sam']);
      expect(store.newInvite()).toBe('secret-code');
    });

    it('builds the link from the verified public address and the identity site, and copies it', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await flush();
      await store.createInvite('for Sam');
      expect(store.newInviteLink()).toBe(
        'https://dev.coasys.id/invite#host=https://host.example.org&secret=secret-code',
      );
      expect(await store.copyInviteLink()).toBe(true);
      expect(platform.copied).toEqual([store.newInviteLink()]);
      store.dismissInvite();
      expect(store.newInviteLink()).toBe('');
      expect(await store.copyInviteLink()).toBe(false);
    });

    it('shows the code and the link together, never the code alone while the identity site is read', async () => {
      let answer: (site: string) => void = () => {};
      const f = fakeHosts({ identitySite: new Promise<string>((resolve) => (answer = resolve)) });
      setPorts({ hosts: f.hosts });
      const store = mount();
      await flush();
      const creating = store.createInvite('for Sam');
      await flush();
      expect(f.calls).toContain('invite:7:for Sam');
      expect(store.newInvite()).toBe('');
      answer('https://dev.coasys.id');
      await creating;
      expect(store.newInvite()).toBe('secret-code');
      expect(store.newInviteLink()).toBe(
        'https://dev.coasys.id/invite#host=https://host.example.org&secret=secret-code',
      );
    });

    it('builds a link for a private-network address too: it works for people on that network', async () => {
      reach = { publicUrl: 'https://box.tail1.ts.net:12443', verified: true, signInNote: '' };
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await flush();
      await store.createInvite('for Sam');
      expect(store.newInviteLink()).toBe(
        'https://dev.coasys.id/invite#host=https://box.tail1.ts.net:12443&secret=secret-code',
      );
    });

    it.each([
      ['an address that did not verify', { publicUrl: 'https://host.example.org', verified: false, signInNote: '' }],
      ['a loopback address', { publicUrl: 'https://localhost:12000', verified: true, signInNote: '' }],
      ['a plain http address', { publicUrl: 'http://host.example.org', verified: true, signInNote: '' }],
      ['no address', { publicUrl: '', verified: false, signInNote: '' }],
      [
        'an address where people cannot sign in yet',
        {
          publicUrl: 'https://host.example.org',
          verified: true,
          signInNote: 'Restart Coasys so people can sign in at this address.',
        },
      ],
    ])('makes the invite with its code and no link for %s', async (_name, state) => {
      reach = state;
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await flush();
      await store.createInvite('for Sam');
      expect(store.newInvite()).toBe('secret-code');
      expect(store.newInviteLink()).toBe('');
      expect(store.operatorError()).toBe('');
      expect(await store.copyInviteLink()).toBe(false);
      expect(platform.copied).toEqual([]);
    });

    it('keeps the code and offers no link when the network names no identity site, or it cannot be read', async () => {
      for (const identitySite of ['', new Error('boom')]) {
        const f = fakeHosts({ identitySite });
        setPorts({ hosts: f.hosts });
        const store = mount();
        await flush();
        await store.createInvite('');
        expect(store.newInvite()).toBe('secret-code');
        expect(store.newInviteLink()).toBe('');
        expect(store.operatorError()).toBe('');
      }
    });

    it('lets the operator choose from 1 to 30 days, a week when none, and refuses the rest', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await flush();
      expect(store.inviteDaysRange).toEqual({ min: 1, max: 30, initial: 7 });
      await store.createInvite('', '1');
      await store.createInvite('', 30);
      await store.createInvite('', '');
      expect(f.calls).toEqual(['invite:1:undefined', 'invite:30:undefined', 'invite:7:undefined']);
      f.calls.length = 0;
      for (const bad of ['0', '31', '2.5', 'abc', -3]) {
        await store.createInvite('', bad);
        expect(store.operatorError()).toBe('Choose a whole number of days, from 1 to 30.');
      }
      expect(f.calls).toEqual([]);
    });

    it('revokes an invite and removes a person who left', async () => {
      const f = fakeHosts();
      setPorts({ hosts: f.hosts });
      const store = mount();
      await flush();
      await store.revokeInvite('i1');
      await store.removePerson('t9');
      expect(f.calls).toEqual(['revoke:i1', 'remove:t9']);
    });

    it('keeps the controls when reading the host fails, says so, and reads again on request', async () => {
      const failReads = { value: true };
      setPorts({ hosts: fakeHosts({ failReads }).hosts });
      const store = mount();
      await flush();
      expect(store.canOperate()).toBe(true);
      expect(store.operatorError()).toBe("Can't read this host. Try again.");
      expect(store.invites()).toEqual([]);

      failReads.value = false;
      await store.refreshOperator();
      expect(store.operatorError()).toBe('');
      expect(store.invites()).toHaveLength(1);
    });

    it('keeps what a call did when only the list refresh fails, and a retry does not repeat the call', async () => {
      const failReads = { value: false };
      const f = fakeHosts({ failReads });
      setPorts({ hosts: f.hosts });
      const store = mount();
      await flush();
      const create = f.hosts.operator.createInvite;
      f.hosts.operator.createInvite = async (days, note) => {
        const made = await create(days, note);
        failReads.value = true;
        return made;
      };
      await store.createInvite('for Sam');
      expect(store.newInvite()).toBe('secret-code');
      expect(store.operatorError()).toBe("Done, but the list didn't update. Try again.");

      failReads.value = false;
      await store.refreshOperator();
      expect(f.calls).toEqual(['invite:7:for Sam']);
      expect(store.operatorError()).toBe('');
    });

    it('reads the lists again after a sign-up change, so a failed first read is not left as empty lists', async () => {
      const failReads = { value: true };
      setPorts({ hosts: fakeHosts({ failReads }).hosts });
      const store = mount();
      await flush();
      expect(store.operatorError()).toBe("Can't read this host. Try again.");
      expect(store.invites()).toEqual([]);

      failReads.value = false;
      await store.setSignup('by_invite');
      expect(store.operatorError()).toBe('');
      expect(store.invites()).toHaveLength(1);
    });

    it('forgets the invite code once it is dismissed', async () => {
      setPorts({ hosts: fakeHosts().hosts });
      const store = mount();
      await flush();
      await store.createInvite('');
      expect(store.newInvite()).toBe('secret-code');
      store.dismissInvite();
      expect(store.newInvite()).toBe('');
    });

    it('reads the invites again when an invite call fails, and says the invite may exist', async () => {
      // The host may have made the invite and lost only its answer: the code is gone, the invite is not.
      const failReads = { value: true };
      const f = fakeHosts({ failReads });
      f.hosts.operator.createInvite = async () => {
        failReads.value = false;
        throw new Error('connection closed');
      };
      setPorts({ hosts: f.hosts });
      const store = mount();
      await flush();
      expect(store.invites()).toEqual([]);

      await store.createInvite('for Sam');
      expect(store.newInvite()).toBe('');
      expect(store.invites()).toHaveLength(1);
      expect(store.operatorError()).toBe(
        "We couldn't confirm the invite. If a new one is in the list, revoke it, then create another.",
      );
      expect(store.operatorBusy()).toBe(false);
    });

    it('says the list may be out of date when the read after a failed invite call fails too', async () => {
      const failReads = { value: false };
      const f = fakeHosts({ failReads });
      f.hosts.operator.createInvite = async () => {
        failReads.value = true;
        throw new Error('connection closed');
      };
      setPorts({ hosts: f.hosts });
      const store = mount();
      await flush();

      await store.createInvite('for Sam');
      expect(store.operatorError()).toBe(
        "We couldn't confirm the invite. If a new one is in the list, revoke it, then create another. The list may be out of date.",
      );
      expect(store.operatorBusy()).toBe(false);
    });

    it('says in words when a call fails, and frees the controls', async () => {
      const f = fakeHosts();
      f.hosts.operator.setPolicy = async () => {
        throw new Error('boom');
      };
      setPorts({ hosts: f.hosts });
      const store = mount();
      await flush();
      await store.setSignup('anyone');
      expect(store.operatorError()).toBe('Something went wrong. Try again.');
      expect(store.operatorBusy()).toBe(false);
    });
  });
});
