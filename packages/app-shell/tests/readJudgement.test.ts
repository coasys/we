/**
 * A space's rules judged where its records are read: each record by the person its author speaks for,
 * as of when it was written, or, for a bot, as things stand now. A bot writes through the backend without WE's write check, so this is
 * what makes a space's rules apply to it, and the same rule applies to everybody else.
 *
 * A bot's key resolves to its owner's person. The write check judges the session (the space's maker
 * here), so a record written `as` another key stands for one written straight to the backend.
 */
import { createLivePool } from '@we/backend-shared';
import {
  bindLivePool,
  CollectionBlock,
  getEntity,
  Policy,
  registerEntityReadCheck,
  registerEntityWriteCheck,
  registerIdentityDomain,
  Role,
  RoleGrant,
  RulesUnavailable,
  Signal,
  Space,
  storedRead,
  TaskState,
} from '@we/entities';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { POLICY_PRESETS } from '../src/shared/spacePolicy';
import { ADMIN_ROLE } from '../src/shared/spaceRoles';
import { writeAdminGrant } from '../src/shared/stores/policy/roles';
import { composeWriteCheck, GOVERNED_TTL_MS } from '../src/shared/stores/policy/writeCheck';
import { createPolicyStore, type PolicyStoreWithCheck } from '../src/shared/stores/PolicyStore';
import { createSpaceList, type SpaceList } from '../src/shared/stores/space/spaces';
import { reactivityPorts } from './support/engines';
import { flush, ME, type SpaceHarness, spaceHarness } from './support/spaceParts';

const OWNER = 'did:scid:owner';
const OWNER_DEVICE = 'did:key:z6MkOwnerDevice';
const BOT = 'did:key:z6MkOwnerBot';
const PERSONS: Record<string, string> = { [OWNER_DEVICE]: OWNER, [BOT]: OWNER };

const later = () => new Promise((resolve) => setTimeout(resolve, 5));
const names = (rows: unknown[]) => (rows as { name: string }[]).map((row) => row.name).sort();

describe.each(reactivityPorts)('read judgement under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
    vi.restoreAllMocks();
  });

  async function build(preset: 'open' | 'community' = 'community') {
    const h: SpaceHarness = await spaceHarness(makePort(), [
      { id: 'ds-a', name: 'Allotment' },
      { id: 'ds-b', name: 'Orchard' },
      { id: 'ds-c', name: 'Pond', sharedUri: 'inmemory://pond' },
    ]);
    h.ports.persons = {
      personOf: (did) => Promise.resolve(PERSONS[did] ?? did),
      isBot: (did) => Promise.resolve(did === BOT),
    };
    const dataset = (await h.datasets.get('ds-a')).handle;
    await Space.create(dataset, { uuid: 'ds-a', name: 'The Allotment', url: 'inmemory://allotment' });
    let spaces!: SpaceList;
    let policy!: PolicyStoreWithCheck;
    let setOnScreen!: (space: Space | null) => void;
    disposers.push(
      h.reactivity.root(() => {
        const [onScreen, write] = h.reactivity.signal<Space | null>(null);
        setOnScreen = write;
        spaces = createSpaceList({
          ...h.ctx,
          routeStore: { segments: () => [], navigate: () => {} },
          templateStore: { appTemplate: () => null, preloadSpaceTemplates: () => Promise.resolve() } as never,
          shapeStore: { addRecordTypes: () => Promise.resolve([]) } as never,
        });
        policy = createPolicyStore({ ...h.ctx, mySpaces: spaces.members.mySpaces, currentSpace: onScreen });
        // Registered as the composition registers them (see `wireHost`).
        h.reactivity.onCleanup(registerEntityWriteCheck(composeWriteCheck(h.ctx.toasts, [policy.policyCheck])));
        h.reactivity.onCleanup(registerEntityReadCheck(policy.readCheck));
        h.reactivity.onCleanup(registerIdentityDomain(spaces.identityDomain));
      }),
    );
    await spaces.members.loadSpaces();
    await writeAdminGrant({ me: () => ({ did: ME }) } as never, dataset);
    await later();
    h.datasets.show('ds-a');
    setOnScreen(spaces.heldSpace(await h.datasets.get('ds-a'))!);
    await flush();
    if (preset === 'community') {
      await policy.store.setPolicyPreset('community');
      await later();
      await flush();
    }
    const grant = async (role: string, agent: string) => {
      const made = await RoleGrant.create(dataset, { role, agent });
      await later();
      await flush();
      return made;
    };
    const revoke = async (id: string) => {
      await RoleGrant.update(dataset, id, { revokedAt: new Date().toISOString() });
      await later();
      await flush();
    };
    // A workflow state: the community policy takes an administrator to make one.
    const state = async (did: string, name: string) => {
      const made = await h.as(did, () => TaskState.create(dataset, { name }));
      await later();
      return made;
    };
    const states = async () => names(await TaskState.findAll(dataset));
    const post = async (did: string, title: string) => {
      const made = await h.as(did, () => CollectionBlock.create(dataset, { kind: 'post', title }));
      await later();
      return made;
    };
    const posts = async () => {
      const rows = (await CollectionBlock.findAll(dataset, { where: { kind: 'post' } })) as { title?: string }[];
      return rows.map((row) => row.title).sort();
    };
    /** Leaves the space, so its rules are read as another space's are rather than held live. */
    const leave = async () => {
      h.datasets.show(null);
      setOnScreen(null);
      await flush();
    };
    return { h, dataset, policy, spaces, grant, revoke, state, states, post, posts, leave };
  }

  // The composition binds the backend's pool, which shares one subscription between askers of one question.
  it.each(['stored', 'judged'])(
    'keeps a stored and a judged live read of one question apart (%s first)',
    async (first) => {
      const { h, dataset } = await build();
      await h.as(BOT, () => RoleGrant.create(dataset, { role: ADMIN_ROLE, agent: BOT }));
      await later();
      const pool = createLivePool({ releaseGraceMs: 0, datasetKey: (d) => d as object, timers: h.platform.timers });
      disposers.push(
        bindLivePool(() => pool),
        () => pool.dispose(),
      );

      const ask = {
        stored: () => RoleGrant.query(dataset, storedRead({})),
        judged: () => RoleGrant.query(dataset, {}),
      };
      const order = first === 'stored' ? (['stored', 'judged'] as const) : (['judged', 'stored'] as const);
      const seen: Record<string, string[]> = {};
      for (const as of order) {
        const rows = (await ask[as]().first).results as { agent: string }[];
        seen[as] = rows.map((row) => row.agent).sort();
      }
      expect(seen).toEqual({ stored: [BOT, ME].sort(), judged: [ME] });
    },
  );

  it('does not show or count a record a bot wrote for somebody without the role it takes', async () => {
    const { dataset, state, states } = await build();
    await state(ME, 'Doing');
    const refused = await state(BOT, 'Spam');

    expect(await states()).toEqual(['Doing']);
    expect(await TaskState.count(dataset)).toBe(1);
    expect(await TaskState.findOne(dataset, { where: { id: refused.id } })).toBeNull();
    const live = TaskState.query(dataset, {});
    expect(names((await live.first).results)).toEqual(['Doing']);
    live.dispose();
  });

  it('shows the record of a bot whose owner holds the role', async () => {
    const { grant, state, states } = await build();
    await grant(ADMIN_ROLE, OWNER);
    await state(BOT, 'Review');

    expect(await states()).toEqual(['Review']);
  });

  it('judges the owner by the same rule as their bot', async () => {
    const { state, states } = await build();
    await state(OWNER_DEVICE, 'Mine');
    await state(BOT, 'Spam');

    expect(await states()).toEqual([]);
  });

  it('judges a record the same when a read selects only some of its fields', async () => {
    const { dataset, state } = await build();
    await state(ME, 'Doing');
    await state(BOT, 'Spam');

    expect(names(await TaskState.findAll(dataset, { properties: ['name'] }))).toEqual(['Doing']);
  });

  it('answers the first record that counts when an earlier one does not', async () => {
    const { dataset, state } = await build();
    await state(BOT, 'Spam');
    await state(ME, 'Doing');

    const first = await TaskState.findOne(dataset, { order: { createdAt: 'ASC' } });
    expect((first as { name?: string } | null)?.name).toBe('Doing');
  });

  it('judges what a bot wrote by its owner’s role now, and what the owner wrote by the role they held then', async () => {
    const { grant, revoke, state, states } = await build();
    const held = await grant(ADMIN_ROLE, OWNER);
    await state(BOT, 'BotBefore');
    await state(OWNER_DEVICE, 'OwnerBefore');
    await revoke(held.id);
    await state(BOT, 'BotAfter');

    expect(await states()).toEqual(['OwnerBefore']);
  });

  it('hides everything a bot wrote while its owner is muted, and what the owner wrote before stays', async () => {
    const { grant, post, posts } = await build();
    await post(BOT, 'BotHello');
    await post(OWNER_DEVICE, 'OwnerHello');
    await grant('muted', OWNER);
    await post(BOT, 'BotMuted');

    expect(await posts()).toEqual(['OwnerHello']);
  });

  it('judges a bot’s records again in a live view as its owner is muted and let go', async () => {
    const { dataset, grant, revoke, post } = await build();
    await post(BOT, 'BotHello');
    await post(OWNER_DEVICE, 'OwnerHello');
    const live = CollectionBlock.query(dataset, { where: { kind: 'post' } });
    const titles = (rows: unknown[]) => (rows as { title: string }[]).map((row) => row.title).sort();
    let shown = titles((await live.first).results);
    live.subscribe((snapshot) => (shown = titles(snapshot.data?.results ?? [])));
    expect(shown).toEqual(['BotHello', 'OwnerHello']);

    const muted = await grant('muted', OWNER);
    await vi.waitFor(() => expect(shown).toEqual(['OwnerHello']));
    await revoke(muted.id);
    await vi.waitFor(() => expect(shown).toEqual(['BotHello', 'OwnerHello']));
    live.dispose();
  });

  it('keeps its owner muted when a bot revokes the grant, and lets go when an admin does', async () => {
    const { dataset, h, grant, revoke, post, posts } = await build();
    const muted = await grant('muted', OWNER);
    await h.as(BOT, () => RoleGrant.update(dataset, muted.id, { revokedAt: new Date().toISOString() }));
    await later();
    await flush();
    await post(OWNER_DEVICE, 'Still muted');
    expect(await posts()).toEqual([]);

    await revoke(muted.id);
    await post(OWNER_DEVICE, 'Free');
    expect(await posts()).toEqual(['Free']);
  });

  it('lets an admin revoke a grant that somebody wrote a revokedAt on without the right to', async () => {
    const { dataset, h, policy, grant, post, posts } = await build();
    const muted = await grant('muted', OWNER);
    await h.as(BOT, () => RoleGrant.update(dataset, muted.id, { revokedAt: new Date().toISOString() }));
    await later();
    await flush();
    const holders = () => policy.store.roles().find((role) => role.slug === 'muted')?.holders ?? [];
    expect(holders()).toEqual([OWNER]);

    await policy.store.revokeRole('muted', OWNER);
    await later();
    await flush();
    expect(holders()).toEqual([]);
    await post(OWNER_DEVICE, 'Free');
    expect(await posts()).toEqual(['Free']);
  });

  it('keeps its owner released when the bot writes another revoke after the admin’s', async () => {
    const { dataset, h, grant, revoke, post, posts } = await build();
    const muted = await grant('muted', OWNER);
    await revoke(muted.id);
    await h.as(BOT, () =>
      RoleGrant.update(dataset, muted.id, { revokedAt: new Date(Date.now() + 1000).toISOString() }),
    );
    await later();
    await flush();
    await post(OWNER_DEVICE, 'Free');
    expect(await posts()).toEqual(['Free']);
  });

  it('does not count a role grant its author could not make', async () => {
    const { dataset, h, state, states } = await build();
    // The bot makes its owner an admin, straight to the backend.
    await h.as(BOT, () => RoleGrant.create(dataset, { role: ADMIN_ROLE, agent: OWNER }));
    await later();
    await flush();
    await state(BOT, 'Spam');

    expect(await states()).toEqual([]);
  });

  it('leaves out a refused record included under one that counts, and a save does not unlink it', async () => {
    const { dataset, h, grant, post } = await build();
    const parent = await post(ME, 'Plot 4');
    await grant('muted', OWNER);
    const reply = await h.as(BOT, () => CollectionBlock.create(dataset, { kind: 'comment', title: 'Spam' }));
    await parent.addChildren(reply.id);

    const row = (await CollectionBlock.findOne(dataset, { where: { id: parent.id }, include: { children: true } }))!;
    expect(row.children).toEqual([]);
    row.title = 'Plot 5';
    await row.save();
    const tables = (dataset as unknown as { tables: Record<string, Record<string, unknown>[]> }).tables;
    expect(tables.CollectionBlock.find((block) => block.id === parent.id)!.children).toEqual([reply.id]);
  });

  it('counts a bot’s reaction only while its owner may react, whenever it was made', async () => {
    const { dataset, h, grant, post } = await build();
    const parent = await post(ME, 'Plot 4');
    const react = async () => {
      const signal = await h.as(BOT, () => Signal.create(dataset, { signalTypeId: 'like', value: 1 }));
      await parent.addSignals(signal.id);
      await later();
      return signal.id;
    };
    const counted = await react();
    const reactions = async () => {
      const row = (await CollectionBlock.findOne(dataset, { where: { id: parent.id }, include: { signals: true } }))!;
      return (row.signals as unknown as { id: string }[]).map((signal) => signal.id);
    };
    expect(await reactions()).toEqual([counted]);
    const muted = await grant('muted', OWNER);
    await react();

    expect(await reactions()).toEqual([]);
    expect(await Signal.count(dataset)).toBe(0);
    await RoleGrant.update(dataset, muted.id, { revokedAt: new Date().toISOString() });
    await later();
    expect(await reactions()).toHaveLength(2);
  });

  /** A read of one kind of rule record that fails, as while the rules are still arriving. */
  const unreadable = (entity: string) =>
    vi
      .spyOn(getEntity(entity) as unknown as { findAll: () => Promise<unknown[]> }, 'findAll')
      .mockRejectedValue(new Error('still syncing'));

  const UNREADABLE = /content is hidden/;

  it('says the rules cannot be read rather than answering empty, and judges once they arrive', async () => {
    const { dataset, grant, state, states, leave } = await build();
    await state(ME, 'Doing');
    await state(BOT, 'Spam');
    const rules = unreadable('RoleGrant');
    await leave();

    await expect(states()).rejects.toThrow(UNREADABLE);
    await expect(TaskState.count(dataset)).rejects.toThrow(UNREADABLE);
    await expect(TaskState.findOne(dataset)).rejects.toThrow(UNREADABLE);
    const live = TaskState.query(dataset, {});
    await expect(live.first).rejects.toThrow(UNREADABLE);
    expect(live.getSnapshot().status).toBe('error');
    let shown: string[] | null = null;
    live.subscribe((snapshot) => (shown = snapshot.data ? names(snapshot.data.results) : null));

    // The rules arrive: no record of the query changes.
    rules.mockRestore();
    await grant('muted', 'did:scid:somebody');
    await vi.waitFor(() => expect(shown).toEqual(['Doing']));
    live.dispose();
  });

  it('reads the rules again for a live view when nothing arrives to say they can be read', async () => {
    const { h, dataset, state, leave } = await build();
    await state(ME, 'Doing');
    const rules = unreadable('Policy');
    await leave();
    const retries: (() => void)[] = [];
    vi.spyOn(h.platform.timers, 'setTimeout').mockImplementation((retry) => retries.push(retry));

    const live = TaskState.query(dataset, {});
    await expect(live.first).rejects.toThrow(UNREADABLE);
    let shown: string[] | null = null;
    live.subscribe((snapshot) => (shown = snapshot.data ? names(snapshot.data.results) : null));
    await flush();

    rules.mockRestore();
    for (const retry of retries.splice(0)) retry();
    await vi.waitFor(() => expect(shown).toEqual(['Doing']));
    live.dispose();
  });

  it('holds back what a view shows once the rules can no longer be read', async () => {
    const { dataset, grant, state, leave } = await build();
    await state(ME, 'Doing');
    await leave();
    const live = TaskState.query(dataset, {});
    let shown = names((await live.first).results);
    live.subscribe((snapshot) => (shown = names(snapshot.data?.results ?? [])));
    // The write below is judged by the rules as already read.
    await flush();
    expect(shown).toEqual(['Doing']);

    unreadable('Policy');
    await grant('muted', 'did:scid:somebody');
    await vi.waitFor(() => expect(shown).toEqual([]));
    // Held back, not gone: the page says which.
    expect(live.getSnapshot().data?.unavailable).toBeInstanceOf(RulesUnavailable);
    live.dispose();
  });

  it('holds a record whose key could not be looked up, rather than judging it as a member’s, and judges it as a bot’s once it can', async () => {
    const { h, grant, state, states, leave } = await build();
    // Written before its owner held the role: as a person's record it would not count, as a bot's it does.
    await state(BOT, 'Review');
    await grant(ADMIN_ROLE, OWNER);
    let reachable = false;
    h.ports.persons = {
      personOf: (did) => Promise.resolve(PERSONS[did] ?? did),
      isBot: (did) =>
        did === BOT && !reachable
          ? Promise.reject(new Error('identity store unreachable'))
          : Promise.resolve(did === BOT),
    };
    await leave();
    const retries: (() => void)[] = [];
    vi.spyOn(h.platform.timers, 'setTimeout').mockImplementation((retry) => retries.push(retry));

    await expect(states()).rejects.toThrow(UNREADABLE);

    reachable = true;
    for (const retry of retries.splice(0)) retry();
    expect(await states()).toEqual(['Review']);
  });

  it('holds back a joined space not yet listed whose own record cannot be read, until it can', async () => {
    const { h, spaces } = await build();
    const joined = (await h.datasets.get('ds-b')).handle;
    await Space.create(joined, { uuid: 'ds-b', name: 'The Orchard', url: 'inmemory://orchard' });
    await Policy.create(joined, { document: POLICY_PRESETS.community.policy });
    await later();
    await TaskState.create(joined, { name: 'Doing' });
    await h.as(BOT, () => TaskState.create(joined, { name: 'Spam' }));
    expect(spaces.members.mySpaces().map((space) => space.uuid)).not.toContain('ds-b');
    // Past what was remembered of the dataset while it was being written.
    const now = h.platform.now() + GOVERNED_TTL_MS;
    vi.spyOn(h.platform, 'now').mockReturnValue(now);

    const self = unreadable('Space');
    await expect(TaskState.findAll(joined)).rejects.toThrow(UNREADABLE);

    self.mockRestore();
    expect(names(await TaskState.findAll(joined))).toEqual(['Doing']);
  });

  /** What another device wrote, arriving by sync: this app's write check is not asked of it. */
  const arrive = async (write: () => Promise<unknown>) => {
    const off = registerEntityWriteCheck(() => {});
    try {
      await write();
    } finally {
      off();
    }
    await later();
  };

  it('holds back, and writes nothing to, a joined space whose own record has not arrived, until it has', async () => {
    const { h } = await build();
    const joined = (await h.datasets.get('ds-c')).handle;
    await arrive(() => Policy.create(joined, { document: POLICY_PRESETS.community.policy }));
    await arrive(() => TaskState.create(joined, { name: 'Doing' }));
    await arrive(() => h.as(BOT, () => TaskState.create(joined, { name: 'Spam' })));

    await expect(TaskState.findAll(joined)).rejects.toThrow(UNREADABLE);
    await expect(TaskState.create(joined, { name: 'Mine' })).rejects.toThrow(/still arriving/);
    const live = TaskState.query(joined, {});
    await expect(live.first).rejects.toThrow(UNREADABLE);
    let shown: string[] | null = null;
    live.subscribe((snapshot) => (shown = snapshot.data ? names(snapshot.data.results) : null));

    await arrive(() => Space.create(joined, { uuid: 'their-id', name: 'The Pond', url: 'pond' }));
    await vi.waitFor(() => expect(shown).toEqual(['Doing']));
    live.dispose();
  });

  /*
    "Initialize as WE space": WE's schema goes into another app's dataset, then one transaction writes
    the `Space` record and its root. AD4M checks the root while the record is still staged, where no
    read sees it (this backend checks at commit), so the root is asked for here with no record.
  */
  it('writes to the dataset on screen as another app’s while it is being made a space', async () => {
    const { h } = await build();
    h.datasets.show('ds-c');
    vi.spyOn(h.ctx.datasetStore, 'isWeSpace').mockReturnValue(false);
    const joined = (await h.datasets.get('ds-c')).handle;

    await expect(CollectionBlock.create(joined, { kind: 'root' })).resolves.toBeTruthy();
  });

  it.each(['another app’s dataset', 'a directory', 'a dataset made here'])(
    'does not take %s with no space record for a space still arriving',
    async (which) => {
      const { h } = await build();
      const id = which === 'a dataset made here' ? 'ds-b' : 'ds-c';
      // Another app's community holds its own schema and none of WE's.
      if (which === 'another app’s dataset') vi.spyOn(h.ports.schemas, 'hasCoreSchema').mockResolvedValue(false);
      if (which === 'a directory') h.datasets.setDirectory('global', id);
      const dataset = (await h.datasets.get(id)).handle;
      await TaskState.create(dataset, { name: 'Doing' });

      expect(names(await TaskState.findAll(dataset))).toEqual(['Doing']);
    },
  );

  it('follows the space record of a view opened on screen once it is left', async () => {
    const { dataset, state, leave } = await build();
    await state(ME, 'Doing');
    const live = TaskState.query(dataset, {});
    let shown = names((await live.first).results);
    live.subscribe((snapshot) => (shown = names(snapshot.data?.results ?? [])));
    await leave();
    expect(shown).toEqual(['Doing']);

    // With its own record gone the space is still arriving, so nothing in it counts.
    const [self] = await Space.findAll(dataset);
    await Space.delete(dataset, self.id);
    await vi.waitFor(() => expect(shown).toEqual([]));
    live.dispose();
  });

  it.each(['on screen', 'elsewhere'])(
    'judges a shown record again when an older mute arrives late (%s)',
    async (where) => {
      const { grant, post, leave, dataset } = await build();
      const before = Date.now();
      await later();
      await post(BOT, 'Hello');
      if (where === 'elsewhere') await leave();
      const live = CollectionBlock.query(dataset, { where: { kind: 'post' } });
      const titles = (rows: unknown[]) => (rows as { title: string }[]).map((row) => row.title);
      let shown = titles((await live.first).results);
      live.subscribe((snapshot) => (shown = titles(snapshot.data?.results ?? [])));
      expect(shown).toEqual(['Hello']);

      // Made before the post, and only now synced.
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(before);
      const granted = grant('muted', OWNER);
      vi.useRealTimers();
      await granted;

      await vi.waitFor(() => expect(shown).toEqual([]));
      live.dispose();
    },
  );

  it.each(['open', 'community'] as const)(
    'does not show the rule records a bot wrote for somebody who may not (%s)',
    async (preset) => {
      const { h, dataset, policy } = await build(preset);
      await h.as(BOT, () => Role.create(dataset, { slug: 'spy', name: 'Spy' }));
      await h.as(BOT, () => RoleGrant.create(dataset, { role: ADMIN_ROLE, agent: OWNER }));
      await h.as(BOT, () => Policy.create(dataset, { document: POLICY_PRESETS.open.policy }));
      await later();
      await flush();

      const slugs = (rows: unknown[]) => (rows as { slug: string }[]).map((row) => row.slug);
      expect(slugs(await Role.findAll(dataset))).toEqual([ADMIN_ROLE]);
      expect(slugs(policy.store.roles())).toEqual([ADMIN_ROLE]);
      expect(((await RoleGrant.findAll(dataset)) as { agent: string }[]).map((g) => g.agent)).toEqual([ME]);
      expect(((await Policy.findAll(dataset)) as { author: string }[]).filter((v) => v.author === BOT)).toEqual([]);
    },
  );

  it('shows the rule records its admins wrote, a first policy and a grant to somebody else included', async () => {
    const { dataset, grant } = await build();
    await Role.create(dataset, { slug: 'gardener', name: 'Gardener' });
    await grant(ADMIN_ROLE, OWNER);

    expect(await Role.count(dataset)).toBe(2);
    expect(await RoleGrant.count(dataset)).toBe(2);
    expect(await Policy.count(dataset)).toBe(1);
  });

  it('shows everything in an open space', async () => {
    const { state, states } = await build('open');
    await state(BOT, 'Anything');

    expect(await states()).toEqual(['Anything']);
  });
});
