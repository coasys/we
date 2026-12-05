/**
 * A space's rules judged where its records are read: each record by the person its author speaks for,
 * as of when it was written. A bot writes through the backend without WE's write check, so this is
 * what makes a space's rules apply to it, and the same rule applies to everybody else.
 *
 * A bot's key resolves to its owner's person. The write check judges the session (the space's maker
 * here), so a record written `as` another key stands for one written straight to the backend.
 */
import {
  CollectionBlock,
  registerEntityReadCheck,
  registerEntityWriteCheck,
  registerIdentityDomain,
  RoleGrant,
  Signal,
  Space,
  TaskState,
} from '@we/entities';
import { afterEach, describe, expect, it } from 'vitest';

import { ADMIN_ROLE } from '../src/shared/spaceRoles';
import { writeAdminGrant } from '../src/shared/stores/policy/roles';
import { composeWriteCheck } from '../src/shared/stores/policy/writeCheck';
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
  });

  async function build(preset: 'open' | 'community' = 'community') {
    const h: SpaceHarness = await spaceHarness(makePort(), [{ id: 'ds-a', name: 'Allotment' }]);
    h.ports.persons = { personOf: (did) => Promise.resolve(PERSONS[did] ?? did) };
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
    return { h, dataset, policy, grant, revoke, state, states, post, posts };
  }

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

  it('stops showing what a bot writes once its owner loses the role, keeping what counted before', async () => {
    const { grant, revoke, state, states } = await build();
    const held = await grant(ADMIN_ROLE, OWNER);
    await state(BOT, 'Before');
    await revoke(held.id);
    await state(BOT, 'After');

    expect(await states()).toEqual(['Before']);
  });

  it('hides what a bot writes while its owner is muted', async () => {
    const { grant, post, posts } = await build();
    await post(BOT, 'Hello');
    await grant('muted', OWNER);
    await post(BOT, 'Muted');

    expect(await posts()).toEqual(['Hello']);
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

  it('counts a bot’s reaction only while its owner may react', async () => {
    const { dataset, h, grant, post } = await build();
    const parent = await post(ME, 'Plot 4');
    const react = async () => {
      const signal = await h.as(BOT, () => Signal.create(dataset, { signalTypeId: 'like', value: 1 }));
      await parent.addSignals(signal.id);
      await later();
      return signal.id;
    };
    const counted = await react();
    await grant('muted', OWNER);
    await react();

    const row = (await CollectionBlock.findOne(dataset, { where: { id: parent.id }, include: { signals: true } }))!;
    expect((row.signals as unknown as { id: string }[]).map((signal) => signal.id)).toEqual([counted]);
    expect(await Signal.count(dataset)).toBe(1);
  });

  it('shows everything in an open space', async () => {
    const { state, states } = await build('open');
    await state(BOT, 'Anything');

    expect(await states()).toEqual(['Anything']);
  });
});
