/**
 * The policy store: who administers a space, its roles read live so a grant
 * made elsewhere moves the controls, the changes only an administrator may make, and the policy in
 * force.
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import type { InMemoryDatasetSeed } from '@we/backend-inmemory';
import { describeRefusal } from '@we/backend-shared';
import {
  CollectionBlock,
  getEntity,
  registerEntityWriteCheck,
  registerIdentityDomain,
  Role,
  RoleGrant,
  Space,
  Wiring,
} from '@we/entities';
import type { Setter } from '@we/reactivity';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { canFrom } from '../src/shared/spacePolicy';
import { ADMIN_ROLE, ADMIN_ROLE_RECORD, cannotRevoke } from '../src/shared/spaceRoles';
import { writeAdminGrant } from '../src/shared/stores/policy/roles';
import { composeWriteCheck } from '../src/shared/stores/policy/writeCheck';
import { createPolicyStore, type PolicyStoreWithCheck } from '../src/shared/stores/PolicyStore';
import { createSpaceList, type SpaceList } from '../src/shared/stores/space/spaces';
import { reactivityPorts } from './support/engines';
import { flush, ME, type SpaceHarness, spaceHarness } from './support/spaceParts';

const SOMEBODY = 'did:key:z6MkSomebodyElse';
const later = () => new Promise((resolve) => setTimeout(resolve, 5));

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  interface Built {
    h: SpaceHarness;
    spaces: SpaceList;
    roles: PolicyStoreWithCheck;
    setOnScreen: Setter<Space | null>;
    dispose: () => void;
  }

  async function build(
    extra: InMemoryDatasetSeed[] = [],
    seed: (h: SpaceHarness) => Promise<void> = () => Promise.resolve(),
  ): Promise<Built> {
    const h = await spaceHarness(makePort(), [
      ...extra,
      { id: 'ds-a', name: 'Allotment' },
      { id: 'ds-p', name: 'Notebook' },
      // Open here, but holding no space record: not known to be a space.
      { id: 'ds-x', name: 'Scratch' },
    ]);
    await Space.create((await h.datasets.get('ds-a')).handle, {
      uuid: 'ds-a',
      name: 'The Allotment',
      url: 'inmemory://allotment',
    });
    await Space.create((await h.datasets.get('ds-p')).handle, { uuid: 'ds-p', name: 'My notebook' });
    await seed(h);
    const { reactivity } = h;
    let spaces!: SpaceList;
    let roles!: PolicyStoreWithCheck;
    let setOnScreen!: Setter<Space | null>;
    let dispose!: () => void;
    disposers.push(
      (dispose = reactivity.root(() => {
        const [onScreen, writeOnScreen] = reactivity.signal<Space | null>(null);
        setOnScreen = writeOnScreen;
        spaces = createSpaceList({
          ...h.ctx,
          routeStore: { segments: () => [], navigate: () => {} },
          templateStore: { appTemplate: () => null, preloadSpaceTemplates: () => Promise.resolve() } as never,
          shapeStore: { addRecordTypes: () => Promise.resolve([]) } as never,
        });
        roles = createPolicyStore({ ...h.ctx, mySpaces: spaces.members.mySpaces, currentSpace: onScreen });
        // Registered as the composition registers them (see `wireHost`).
        reactivity.onCleanup(registerEntityWriteCheck(composeWriteCheck(h.ctx.toasts, [roles.policyCheck])));
        reactivity.onCleanup(registerIdentityDomain(spaces.identityDomain));
      })),
    );
    await spaces.members.loadSpaces();
    return { h, spaces, roles, setOnScreen, dispose };
  }

  async function enter(built: Built, id: string) {
    built.h.datasets.show(id);
    built.setOnScreen(built.spaces.heldSpace(await built.h.datasets.get(id))!);
    await flush();
  }

  it('answers for a personal space always, the space on screen by who made it until its roles land, and no other until read', async () => {
    const built = await build();
    const { roles } = built;
    // A personal space has nobody else to answer to.
    expect(roles.store.canAdministerSpace('ds-p')).toBe(true);
    // A shared space not on screen has no answer until its rules are read: not a guess from who made it.
    expect(roles.store.canAdministerSpace('ds-a')).toBe(null);
    expect(roles.store.canAdministerSpace('ds-unknown')).toBe(false);
    expect(roles.store.canAdministerCurrentSpace()).toBe(false);
    // Any action, answered the same way: by the rules as last read, and not before.
    expect(roles.store.mayOffer('ds-p', 'Bundle.install')).toBe(true);
    expect(roles.store.mayOffer('ds-a', 'Bundle.install')).toBe(null);
    expect(roles.store.mayOffer('ds-unknown', 'Bundle.install')).toBe(false);
    await enter(built, 'ds-a');
    expect(roles.store.rolesLoaded()).toBe(true);
    expect(roles.store.canAdministerCurrentSpace()).toBe(true);
    expect(roles.store.mayOffer('ds-a', 'Bundle.install')).toBe(true);
  });

  it('answers a space not on screen once its rules are read, and reads them again only after a few seconds', async () => {
    const built = await build();
    const { h, roles } = built;
    await enter(built, 'ds-p');
    let now = 1_000_000;
    vi.spyOn(h.platform, 'now').mockImplementation(() => now);
    const handle = (await h.datasets.get('ds-a')).handle;
    // Written before anything asks: each write is judged, and reads the space's rules as it is.
    await Role.create(handle, { ...ADMIN_ROLE_RECORD });
    await RoleGrant.create(handle, { role: ADMIN_ROLE, agent: SOMEBODY });
    expect(roles.store.canAdministerSpace('ds-a')).toBe(null);
    now += 10_000;
    const read = vi.spyOn(getEntity('Policy') as unknown as { findAll: () => Promise<unknown> }, 'findAll');
    await roles.store.governance('ds-a');
    expect(read).toHaveBeenCalledTimes(1);
    // Somebody else holds `admin`, so its maker does not run it, nor set it up for an app.
    expect(roles.store.canAdministerSpace('ds-a')).toBe(false);
    expect(roles.store.mayOffer('ds-a', 'Bundle.install')).toBe(false);
    expect(roles.store.mayOffer('ds-a', 'TaskStates.done.propose')).toBe(true);
    // Asked again within the write check's few seconds: no second read.
    now += 4_000;
    await roles.store.governance('ds-a');
    expect(read).toHaveBeenCalledTimes(1);
    // After them, read again.
    now += 2_000;
    await roles.store.governance('ds-a');
    expect(read).toHaveBeenCalledTimes(2);
    read.mockRestore();
  });

  it('reads a space’s rules when its settings page opens while it is not on screen', async () => {
    const h = await spaceHarness(makePort(), [
      { id: 'ds-a', name: 'Allotment' },
      { id: 'ds-p', name: 'Notebook' },
    ]);
    await Space.create((await h.datasets.get('ds-a')).handle, {
      uuid: 'ds-a',
      name: 'The Allotment',
      url: 'inmemory://allotment',
    });
    const { reactivity } = h;
    let store!: PolicyStoreWithCheck['store'];
    let spaces!: SpaceList;
    let open!: Setter<string | null>;
    disposers.push(
      reactivity.root(() => {
        const [page, setPage] = reactivity.signal<string | null>(null);
        open = setPage;
        spaces = createSpaceList({
          ...h.ctx,
          routeStore: { segments: () => [], navigate: () => {} },
          templateStore: { appTemplate: () => null, preloadSpaceTemplates: () => Promise.resolve() } as never,
          shapeStore: { addRecordTypes: () => Promise.resolve([]) } as never,
        });
        ({ store } = createPolicyStore({
          ...h.ctx,
          mySpaces: spaces.members.mySpaces,
          currentSpace: () => null,
          settingsOpenFor: page,
        }));
      }),
    );
    await spaces.members.loadSpaces();
    expect(store.canAdministerSpace('ds-a')).toBe(null);
    open('ds-a');
    await vi.waitFor(() => expect(store.canAdministerSpace('ds-a')).toBe(true));
  });

  /*
    A space's record carries the id of the dataset on its creator's device, synced as it is. Everywhere
    else — a member who joined, or the creator's second device — the dataset has an id of its own, so
    the roles have to be found by the dataset and not by what the record says.
  */
  it('gives a granted admin the controls where the dataset id is not the one on the record', async () => {
    const built = await build([{ id: 'ds-j', name: 'Orchard', sharedUri: 'inmemory://orchard' }], async (h) => {
      const handle = (await h.datasets.get('ds-j')).handle;
      await h.as(SOMEBODY, async () => {
        await Space.create(handle, { uuid: 'the-creators-id', name: 'The Orchard', url: 'orchard' });
        await Role.create(handle, { ...ADMIN_ROLE_RECORD });
        await RoleGrant.create(handle, { role: ADMIN_ROLE, agent: ME });
      });
    });
    const { roles } = built;
    await enter(built, 'ds-j');
    await later();
    await flush();
    expect(roles.store.rolesLoaded()).toBe(true);
    expect(roles.store.canAdministerCurrentSpace()).toBe(true);
    // The spaces list asks by the id of its row, which is the dataset's.
    expect(roles.store.canAdministerSpace('ds-j')).toBe(true);
  });

  it('follows the roles live: somebody else made the admin takes the controls', async () => {
    const built = await build();
    const { h, roles } = built;
    await enter(built, 'ds-a');
    const handle = (await h.datasets.get('ds-a')).handle;
    await Role.create(handle, { ...ADMIN_ROLE_RECORD });
    await RoleGrant.create(handle, { role: ADMIN_ROLE, agent: SOMEBODY });
    await flush();
    expect(roles.store.roles().find((role) => role.slug === ADMIN_ROLE)?.holders).toEqual([SOMEBODY]);
    expect(roles.store.myRoles()).toEqual([]);
    expect(roles.store.canAdministerCurrentSpace()).toBe(false);
    await expect(roles.store.createRole({ name: 'Moderator' })).rejects.toThrow(/administers/);
  });

  it('follows the wirings live: an app another member set up fills its slots on this screen', async () => {
    const built = await build();
    const { h, roles } = built;
    await enter(built, 'ds-a');
    expect(roles.store.wirings()).toEqual([]);
    const handle = (await h.datasets.get('ds-a')).handle;
    // What `wireApp` writes on the other member's device, arriving here as a synced record.
    await Wiring.create(handle, {
      bundle: 'project-management',
      slots: [{ slot: 'reviewer', kind: 'role', hint: 'Who signs a piece off', to: ADMIN_ROLE, uses: [] }],
    });
    await flush();
    expect(roles.store.wirings().map((w) => [w.bundle, w.slots.map((s) => [s.slot, s.to])])).toEqual([
      ['project-management', [['reviewer', ADMIN_ROLE]]],
    ]);
  });

  it('names a role, refuses one the space already has, and gives and takes it', async () => {
    const built = await build();
    const { h, roles } = built;
    await enter(built, 'ds-a');
    await roles.store.createRole({ name: 'Moderator', description: 'Keeps the peace' });
    await roles.store.createRole({ name: 'moderator' });
    expect(h.toasts.said).toEqual(['error: This space already has one called that.']);
    await roles.store.grantRole('moderator', SOMEBODY);
    await flush();
    expect(roles.store.roles().find((role) => role.slug === 'moderator')?.holders).toEqual([SOMEBODY]);
    await roles.store.revokeRole('moderator', SOMEBODY);
    await flush();
    expect(roles.store.roles().find((role) => role.slug === 'moderator')?.holders).toEqual([]);
  });

  it('gives a new space its first admin, then answers from the grant', async () => {
    const built = await build();
    const { h, roles } = built;
    await writeAdminGrant(h.ctx.sessionStore, (await h.datasets.get('ds-a')).handle);
    await enter(built, 'ds-a');
    expect(roles.store.myRoles()).toEqual([ADMIN_ROLE]);
    expect(roles.store.canAdministerCurrentSpace()).toBe(true);
  });

  it('reads the policy in force, and writes a preset', async () => {
    const built = await build();
    const { roles } = built;
    await enter(built, 'ds-a');
    expect(roles.store.policy()).toMatchObject({ loaded: true, preset: 'open', me: ME });
    await roles.store.setPolicyPreset('community');
    await flush();
    expect(roles.store.policy().preset).toBe('community');
  });

  it('refuses a write to a space whose rules cannot be read, says so, and reads them again next time', async () => {
    const built = await build();
    const { h } = built;
    // On screen is the notebook, so the allotment's rules are read when a write reaches it.
    await enter(built, 'ds-p');
    const handle = (await h.datasets.get('ds-a')).handle;
    const model = getEntity('Policy') as unknown as { findAll: (...a: unknown[]) => Promise<unknown> };
    const failing = vi.spyOn(model, 'findAll').mockRejectedValue(new Error('backend unreachable'));
    await expect(Role.create(handle, { slug: 'steward', name: 'Steward' })).rejects.toMatchObject({
      refusal: { reason: 'unreadable' },
    });
    // The write check says it once, in the policy's own sentence: an operation that hit it adds nothing.
    expect(h.toasts.said).toEqual([`error: ${describeRefusal({ reason: 'unreadable', action: 'Role.create' })}`]);
    failing.mockRestore();
    // Well inside the few seconds a read is kept for: a failed read was not kept.
    await expect(Role.create(handle, { slug: 'steward', name: 'Steward' })).resolves.toBeTruthy();
  });

  it('keeps a newer composition’s write check when an older one ends', async () => {
    const older = await build();
    const newer = await build();
    await enter(newer, 'ds-p');
    // Compositions do not end in the order they began: the older one going must take only its own.
    older.dispose();
    const handle = (await newer.h.datasets.get('ds-a')).handle;
    const failing = failRead('Policy');
    await expect(Role.create(handle, { slug: 'steward', name: 'Steward' })).rejects.toMatchObject({
      refusal: { reason: 'unreadable' },
    });
    failing.mockRestore();
    // And once the newer one ends too, nothing it registered is left asking.
    newer.dispose();
    const failingAgain = failRead('Policy');
    await expect(Role.create(handle, { slug: 'warden', name: 'Warden' })).resolves.toBeTruthy();
    failingAgain.mockRestore();
  });

  const failRead = (entity: string) =>
    vi
      .spyOn(getEntity(entity) as unknown as { findAll: (...a: unknown[]) => Promise<unknown> }, 'findAll')
      .mockRejectedValue(new Error('backend unreachable'));

  it.each(['Role', 'RoleGrant'])(
    'refuses a write to another space whose %s records cannot be read, rather than judging it with no admins',
    async (entity) => {
      const built = await build();
      const { h } = built;
      await enter(built, 'ds-p');
      const handle = (await h.datasets.get('ds-a')).handle;
      const failing = failRead(entity);
      await expect(CollectionBlock.create(handle, { kind: 'post' })).rejects.toMatchObject({
        refusal: { reason: 'unreadable', action: 'CollectionBlock.create' },
      });
      failing.mockRestore();
      await expect(CollectionBlock.create(handle, { kind: 'post' })).resolves.toBeTruthy();
    },
  );

  it('refuses a write to a dataset known to be a space whose own record cannot be read', async () => {
    const built = await build();
    const { h } = built;
    await enter(built, 'ds-p');
    const handle = (await h.datasets.get('ds-a')).handle;
    const failing = failRead('Space');
    await expect(CollectionBlock.create(handle, { kind: 'post' })).rejects.toMatchObject({
      refusal: { reason: 'unreadable' },
    });
    failing.mockRestore();
    await expect(CollectionBlock.create(handle, { kind: 'post' })).resolves.toBeTruthy();
  });

  it('gives the creator’s record its address when a write finds it by its local id, and judges the write', async () => {
    const built = await build();
    const { h } = built;
    await enter(built, 'ds-p');
    // Shared, but the app stopped before the address was written onto the record.
    const handle = (await h.datasets.get('ds-x')).handle;
    const shared = { ...(await h.datasets.get('ds-x')), sharedUri: 'inmemory://scratch', sharedId: 'scratch' };
    h.datasets.track(shared);
    await Space.create(handle, { uuid: 'ds-x', name: 'Scratch' });

    await expect(CollectionBlock.create(handle, { kind: 'post' })).resolves.toBeTruthy();
    await flush();
    expect((await Space.findAll(handle, { where: { url: 'scratch' } })).map((space) => space.uuid)).toEqual(['ds-x']);
  });

  it('refuses a write to a dataset known to be a space whose own record has not arrived, as still arriving', async () => {
    const built = await build();
    const { h } = built;
    await enter(built, 'ds-p');
    const handle = (await h.datasets.get('ds-a')).handle;
    // The read succeeds and finds nothing: the space's record is still syncing, not absent.
    const empty = vi
      .spyOn(getEntity('Space') as unknown as { findAll: (...a: unknown[]) => Promise<unknown> }, 'findAll')
      .mockResolvedValue([]);
    await expect(CollectionBlock.create(handle, { kind: 'post' })).rejects.toMatchObject({
      refusal: { reason: 'unreadable', action: 'CollectionBlock.create', arriving: true },
    });
    expect(h.toasts.said).toEqual(['error: This space is still arriving. Try again in a moment.']);
    // The space's own record is the one write it lets through: it is what the space is waiting for.
    await expect(Space.create(handle, { name: 'Allotment' })).resolves.toBeTruthy();
    empty.mockRestore();
    // Not held: once the record is there the write is judged as any other.
    await expect(CollectionBlock.create(handle, { kind: 'post' })).resolves.toBeTruthy();
  });

  it('refuses a write to a joined space not yet listed or on screen, as still arriving, until its record is in', async () => {
    const built = await build();
    const { h, spaces } = built;
    await enter(built, 'ds-p');
    // Joined and nothing of its record synced: not in the spaces list, and not the one on screen.
    h.datasets.track({ ...(await h.datasets.get('ds-x')), sharedUri: 'inmemory://scratch', sharedId: 'scratch' });
    const handle = (await h.datasets.get('ds-x')).handle;
    expect(spaces.members.mySpaces().map((space) => space.uuid)).not.toContain('ds-x');

    await expect(CollectionBlock.create(handle, { kind: 'post' })).rejects.toMatchObject({
      refusal: { reason: 'unreadable', action: 'CollectionBlock.create', arriving: true },
    });
    expect(h.toasts.said).toEqual(['error: This space is still arriving. Try again in a moment.']);
    // With no backend ports to tell another app's dataset, still arriving too.
    const noPorts = vi.spyOn(h.ctx.sessionStore, 'backendPorts').mockReturnValue(null);
    await expect(CollectionBlock.create(handle, { kind: 'post' })).rejects.toMatchObject({
      refusal: { reason: 'unreadable', action: 'CollectionBlock.create', arriving: true },
    });
    noPorts.mockRestore();

    // Its creator's record arrives: the same write is now judged by the space's policy, which allows it.
    await h.as(SOMEBODY, () => Space.create(handle, { uuid: 'ds-theirs', name: 'Scratch', url: 'scratch' }));
    const policyRead = vi.spyOn(getEntity('Policy') as unknown as { findAll: () => Promise<unknown> }, 'findAll');
    await expect(CollectionBlock.create(handle, { kind: 'post' })).resolves.toBeTruthy();
    expect(policyRead).toHaveBeenCalled();
    policyRead.mockRestore();
  });

  it('lets the creator write a just-shared space its address, though the record does not match by it yet', async () => {
    const h = await spaceHarness(makePort(), [{ id: 'ds-s', name: 'Orchard', sharedUri: 'inmemory://orchard' }]);
    const ds = await h.datasets.get('ds-s');
    expect(ds.sharedId).toBeTruthy();
    // Made before it was shared: the record names the creator's dataset, and has no address yet.
    const record = (await Space.create(ds.handle, { uuid: 'ds-s', name: 'The Orchard' })) as Space;
    let roles!: PolicyStoreWithCheck;
    disposers.push(
      h.reactivity.root(() => {
        const spaces = createSpaceList({
          ...h.ctx,
          routeStore: { segments: () => [], navigate: () => {} },
          templateStore: { appTemplate: () => null, preloadSpaceTemplates: () => Promise.resolve() } as never,
          shapeStore: { addRecordTypes: () => Promise.resolve([]) } as never,
        });
        roles = createPolicyStore({ ...h.ctx, mySpaces: spaces.members.mySpaces, currentSpace: () => null });
        h.reactivity.onCleanup(registerEntityWriteCheck(composeWriteCheck(h.ctx.toasts, [roles.policyCheck])));
        h.reactivity.onCleanup(registerIdentityDomain(spaces.identityDomain));
      }),
    );
    expect(roles).toBeTruthy();
    // On screen, so known to be a space, before its roles have been read.
    h.datasets.show('ds-s');
    await flush();
    // The write that makes the record match its dataset by address is judged, not refused as arriving.
    await expect(Space.update(ds.handle, record.id, { url: ds.sharedId })).resolves.toBeTruthy();
    expect(h.toasts.said).toEqual([]);
  });

  it.each(['global', 'marketplace'] as const)(
    'does not hold a listing written into the %s directory as arriving while it is open',
    async (which) => {
      const built = await build();
      const { h } = built;
      // Open, so it reads as the space on screen, and holding no record of its own here yet.
      h.datasets.setDirectory(which, 'ds-x');
      h.datasets.show('ds-x');
      const handle = (await h.datasets.get('ds-x')).handle;
      await expect(CollectionBlock.create(handle, { kind: 'post' })).resolves.toBeTruthy();
      expect(h.toasts.said).toEqual([]);
    },
  );

  it('does not judge a write to a dataset not known to be a space when its record is not there', async () => {
    const built = await build();
    const { h } = built;
    await enter(built, 'ds-p');
    const handle = (await h.datasets.get('ds-x')).handle;
    const empty = vi
      .spyOn(getEntity('Space') as unknown as { findAll: (...a: unknown[]) => Promise<unknown> }, 'findAll')
      .mockResolvedValue([]);
    await expect(CollectionBlock.create(handle, { kind: 'post' })).resolves.toBeTruthy();
    empty.mockRestore();
  });

  it('refuses a write to a dataset whose own record cannot be read, since it may be a space', async () => {
    const built = await build();
    const { h } = built;
    await enter(built, 'ds-p');
    const handle = (await h.datasets.get('ds-x')).handle;
    const failing = failRead('Space');
    await expect(CollectionBlock.create(handle, { kind: 'post' })).rejects.toMatchObject({
      refusal: { reason: 'unreadable', action: 'CollectionBlock.create' },
    });
    failing.mockRestore();
    await expect(CollectionBlock.create(handle, { kind: 'post' })).resolves.toBeTruthy();
  });

  it('judges no write to another app’s dataset, whose Space read fails for want of the shape', async () => {
    const built = await build();
    const { h } = built;
    await enter(built, 'ds-p');
    const handle = (await h.datasets.get('ds-x')).handle;
    const schemas = h.ctx.sessionStore.backendPorts()!.schemas!;
    const foreign = [
      vi.spyOn(schemas, 'hasCoreSchema').mockResolvedValue(false),
      vi.spyOn(schemas, 'hasAnySchema').mockResolvedValue(true),
    ];
    const failing = failRead('Space');
    await expect(CollectionBlock.create(handle, { kind: 'post' })).resolves.toBeTruthy();
    // A schema check that fails cannot tell it from a space: refused.
    foreign[0].mockRejectedValue(new Error('backend unreachable'));
    await expect(CollectionBlock.create(handle, { kind: 'post' })).rejects.toMatchObject({
      refusal: { reason: 'unreadable', action: 'CollectionBlock.create' },
    });
    // With no backend ports nothing is confirmed foreign: refused too.
    foreign[0].mockResolvedValue(false);
    const noSchemas = vi.spyOn(h.ctx.sessionStore, 'backendPorts').mockReturnValue(null);
    await expect(CollectionBlock.create(handle, { kind: 'post' })).rejects.toMatchObject({
      refusal: { reason: 'unreadable', action: 'CollectionBlock.create' },
    });
    noSchemas.mockRestore();
    failing.mockRestore();
    foreign.forEach((spy) => spy.mockRestore());
  });

  it('holds nobody to the rules where the backend does not enforce them, and still keeps and shows them', async () => {
    const built = await build();
    const { h, roles } = built;
    const handle = (await h.datasets.get('ds-a')).handle;
    // Somebody else administers it, and only members' own posts may be deleted.
    await Role.create(handle, { ...ADMIN_ROLE_RECORD });
    await RoleGrant.create(handle, { role: ADMIN_ROLE, agent: SOMEBODY });
    await enter(built, 'ds-a');
    expect(roles.store.canAdministerCurrentSpace()).toBe(false);
    expect(canFrom(roles.store.policy(), 'Policy.edit')).toBe(false);
    await expect(RoleGrant.create(handle, { role: ADMIN_ROLE, agent: ME })).rejects.toMatchObject({
      refusal: { reason: 'not-permitted' },
    });

    h.ports.enforcesSpaceRules = undefined;
    await enter(built, 'ds-p');
    // On screen or not, read or not: everybody may do anything.
    expect(roles.store.canAdministerSpace('ds-a')).toBe(true);
    expect(roles.store.mayOffer('ds-a', 'Bundle.install')).toBe(true);
    expect(await roles.store.may('ds-a', 'Policy.edit')).toBe(true);
    expect(roles.store.canAdministerSpace('ds-unknown')).toBe(false);
    await enter(built, 'ds-a');
    expect(roles.store.canAdministerCurrentSpace()).toBe(true);
    // Kept and shown as they are, and the roles still say whose app does the space's shared work.
    expect(roles.store.policy().enforced).toBe(false);
    expect(roles.store.policy().sentences.length).toBeGreaterThan(0);
    expect(roles.store.myRoles()).toEqual([]);
    expect(roles.store.administersCurrentSpace()).toBe(false);

    await expect(RoleGrant.create(handle, { role: 'moderator', agent: ME })).resolves.toBeTruthy();
    // The rules they choose are the ones shown, though they administer nothing.
    const other = roles.store.policy().preset === 'community' ? 'open' : 'community';
    await roles.store.setPolicyPreset(other);
    expect(roles.store.policy().preset).toBe(other);
    // Rules that cannot be read refuse nothing either: they are not asked.
    const failing = failRead('Policy');
    await expect(CollectionBlock.create(handle, { kind: 'post' })).resolves.toBeTruthy();
    expect(failing).not.toHaveBeenCalled();
    failing.mockRestore();
  });

  it('forgets the last space’s roles on leaving it', async () => {
    const built = await build();
    const { h, roles } = built;
    await writeAdminGrant(h.ctx.sessionStore, (await h.datasets.get('ds-a')).handle);
    await enter(built, 'ds-a');
    expect(roles.store.myRoles()).toEqual([ADMIN_ROLE]);
    await enter(built, 'ds-p');
    expect(roles.store.myRoles()).toEqual([]);
    expect(roles.store.rolesLoaded()).toBe(true);
  });

  /**
   * The allotment under the community rules with SOMEBODY its admin and this agent a plain member,
   * holding one post of each of theirs. Set up while this agent still administers it — the creator
   * does, until somebody holds the role — so every step is a write the rules allow.
   */
  async function asMember(built: Built) {
    const { h, roles } = built;
    const handle = (await h.datasets.get('ds-a')).handle;
    await writeAdminGrant(h.ctx.sessionStore, handle);
    await enter(built, 'ds-a');
    await roles.store.setPolicyPreset('community');
    // A version is judged by the roles held when it was written, by the millisecond: step past it.
    await later();
    await roles.store.grantRole(ADMIN_ROLE, SOMEBODY);
    await roles.store.revokeRole(ADMIN_ROLE, ME);
    await flush();
    const mine = await CollectionBlock.create(handle, { kind: 'post' });
    const theirs = await h.as(SOMEBODY, () => CollectionBlock.create(handle, { kind: 'post' }));
    await flush();
    return { handle, mine, theirs };
  }

  it('under the community rules, lets a member edit their own record and refuses someone else’s, said once', async () => {
    const built = await build();
    const { h, roles } = built;
    const { handle, mine, theirs } = await asMember(built);
    expect(roles.store.myRoles()).toEqual([]);
    expect(roles.store.policy()).toMatchObject({ preset: 'community', roles: [] });
    h.toasts.said.length = 0;
    await expect(CollectionBlock.update(handle, mine.id, { kind: 'reply' })).resolves.toBeDefined();
    await expect(CollectionBlock.update(handle, theirs.id, { kind: 'reply' })).rejects.toMatchObject({
      refusal: { action: 'CollectionBlock.edit' },
    });
    expect(h.toasts.said).toHaveLength(1);
    expect(h.toasts.said[0]).toMatch(/^error: /);
  });

  it('keeps a plain member from changing the rules or handing out roles', async () => {
    const built = await build();
    const { h, roles } = built;
    await asMember(built);
    h.toasts.said.length = 0;
    await expect(roles.store.grantRole('moderator', ME)).rejects.toThrow(/administers/);
    await expect(roles.store.createRole({ name: 'Gardener' })).rejects.toThrow(/administers/);
    // Not refused by the store: the write check judges `Policy.edit` like any other write.
    await expect(roles.store.setPolicyPreset('open')).rejects.toMatchObject({ refusal: { action: 'Policy.edit' } });
    await flush();
    expect(roles.store.policy().preset).toBe('community');
  });

  it('refuses to take the last admin away, in the roles’ own sentence', async () => {
    const built = await build();
    const { h, roles } = built;
    await writeAdminGrant(h.ctx.sessionStore, (await h.datasets.get('ds-a')).handle);
    await enter(built, 'ds-a');
    await roles.store.revokeRole(ADMIN_ROLE, ME);
    await flush();
    expect(h.toasts.said).toEqual([`error: ${cannotRevoke(roles.store.roles(), ADMIN_ROLE, ME)}`]);
    expect(roles.store.myRoles()).toEqual([ADMIN_ROLE]);
  });

  it('renames a role and keeps who holds it', async () => {
    const built = await build();
    const { roles } = built;
    await enter(built, 'ds-a');
    await roles.store.createRole({ name: 'Moderator' });
    await roles.store.grantRole('moderator', SOMEBODY);
    await roles.store.updateRole('moderator', { name: 'Steward', description: 'Tends the beds' });
    await flush();
    expect(roles.store.roles().find((role) => role.slug === 'moderator')).toMatchObject({
      name: 'Steward',
      description: 'Tends the beds',
      holders: [SOMEBODY],
    });
  });

  it('judges a write to the space on screen by the rules it has loaded, without reading them again', async () => {
    const built = await build();
    const { h, roles } = built;
    await enter(built, 'ds-a');
    expect(roles.store.policy().loaded).toBe(true);
    const handle = (await h.datasets.get('ds-a')).handle;
    const read = vi.spyOn(getEntity('Policy') as unknown as { findAll: () => Promise<unknown> }, 'findAll');
    await CollectionBlock.create(handle, { kind: 'post' });
    await CollectionBlock.create(handle, { kind: 'post' });
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
  });

  it('reads another space’s rules once for several writes close together', async () => {
    const built = await build();
    const { h } = built;
    await enter(built, 'ds-p');
    const handle = (await h.datasets.get('ds-a')).handle;
    const read = vi.spyOn(getEntity('Policy') as unknown as { findAll: () => Promise<unknown> }, 'findAll');
    await CollectionBlock.create(handle, { kind: 'post' });
    await CollectionBlock.create(handle, { kind: 'post' });
    await CollectionBlock.create(handle, { kind: 'post' });
    expect(read).toHaveBeenCalledTimes(1);
    read.mockRestore();
  });

  it('stops judging writes once its root is disposed', async () => {
    const built = await build();
    const { theirs, handle } = await asMember(built);
    await expect(CollectionBlock.update(handle, theirs.id, { kind: 'reply' })).rejects.toBeDefined();
    built.dispose();
    await expect(CollectionBlock.update(handle, theirs.id, { kind: 'reply' })).resolves.toBeDefined();
  });
});
