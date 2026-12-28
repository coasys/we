/**
 * The space store's spaces part: the records of the spaces the agent holds, read across their
 * datasets once the app is up — the space on screen followed, every other read once and again when
 * this agent's own write to it lands — kept through a removal and a lock, and the share and join
 * actions that change them.
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import { getEntity, Role, RoleGrant, Space } from '@we/entities';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { getSeed, provideSeed } from '../src/shared/seedRegistry';
import { ADMIN_ROLE } from '../src/shared/spaceRoles';
import { createSpaceList, type SpaceList } from '../src/shared/stores/space/spaces';
import { reactivityPorts } from './support/engines';
import { flush, ME, type SpaceHarness, spaceHarness } from './support/spaceParts';

const NO_DETAILS = () => ({
  canAdminister: false,
  modules: [],
  views: [],
  usesViews: true,
  templateOverride: '',
  themeOverride: '',
});

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  function build(h: SpaceHarness, segments: string[] = [], emailCheck: () => (() => void) | null = () => null) {
    let spaces!: SpaceList;
    disposers.push(
      h.reactivity.root(() => {
        spaces = createSpaceList({
          emailCheck,
          ...h.ctx,
          routeStore: { segments: () => segments, navigate: () => {} },
          templateStore: { appTemplate: () => null, preloadSpaceTemplates: () => Promise.resolve() } as never,
          shapeStore: { addRecordTypes: () => Promise.resolve([]) } as never,
        });
      }),
    );
    return spaces;
  }

  async function seeded() {
    const h = await spaceHarness(makePort(), [
      { id: 'ds-a', name: 'Allotment' },
      { id: 'ds-b', name: 'Bakery' },
      { id: 'ds-root', name: 'we-root' },
    ]);
    await Space.create((await h.datasets.get('ds-b')).handle, { uuid: 'ds-b', name: 'The Bakery' });
    await Space.create((await h.datasets.get('ds-a')).handle, { uuid: 'ds-a', name: 'The Allotment' });
    return h;
  }

  it('reads each space’s record once the app is up, and says the list is in', async () => {
    const h = await seeded();
    const spaces = build(h);
    const row = (id: string) => spaces.spaceRows(NO_DETAILS).find((r) => r.id === id);

    expect(row('ds-a')).toMatchObject({ name: 'Allotment', kind: 'foreign', loading: true });
    await spaces.members.loadSpaces();
    expect(row('ds-a')).toMatchObject({ name: 'The Allotment', kind: 'personal', loading: false });
    // The host's own dataset is no row; the rest are in the order the backend lists them.
    expect(spaces.spaceRows(NO_DETAILS).map((r) => r.name)).toEqual(['The Allotment', 'The Bakery']);
    expect(
      spaces.members
        .mySpaces()
        .map((space) => space.uuid)
        .sort(),
    ).toEqual(['ds-a', 'ds-b']);
  });

  it('lists the spaces in the person’s stored order, with no way into one on its row', async () => {
    const h = await seeded();
    const spaces = build(h);
    await spaces.members.loadSpaces();
    h.setAgentSettings({ datasetOrder: ['ds-b', 'ds-root', 'ds-a'] });

    const rows = spaces.spaceRows(NO_DETAILS);
    expect(rows.map((r) => [r.id, r.spaceId, r.kind])).toEqual([
      ['ds-b', 'ds-b', 'personal'],
      ['ds-a', 'ds-a', 'personal'],
    ]);
    expect(rows.flatMap((r) => Object.keys(r)).filter((k) => /share|guest|sharing/i.test(k))).toEqual([]);
    // How each is reached from outside is kept beside the rows, by dataset id.
    expect(Object.keys(spaces.members.spaceInvites()).sort()).toEqual(['ds-a', 'ds-b']);
  });

  it('follows the space on screen, and brings a change to another space when it comes on screen', async () => {
    const h = await seeded();
    const spaces = build(h);
    h.datasets.show('ds-a');
    await spaces.members.loadSpaces();
    const a = await h.datasets.get('ds-a');
    const b = await h.datasets.get('ds-b');
    const rename = async (ds: typeof a, name: string) => {
      const [space] = await Space.findAll(ds.handle, {});
      await h.as('did:key:somebody-else', () => Space.update(ds.handle, space.id, { name }));
      await flush();
    };

    // On screen, a change somebody else makes arrives by itself.
    await rename(a, 'The Allotment Gardens');
    expect(spaces.heldSpace(a)?.name).toBe('The Allotment Gardens');
    // Not on screen, it is read once: the change arrives when the space comes on screen.
    await rename(b, 'The Bakehouse');
    h.datasets.show('ds-b');
    await flush();
    expect(spaces.heldSpace(b)?.name).toBe('The Bakehouse');
    expect(
      spaces.members
        .mySpaces()
        .map((space) => space.name)
        .sort(),
    ).toEqual(['The Allotment Gardens', 'The Bakehouse']);
  });

  it('draws this agent’s write to a space not on screen at once, and reads the space again once it lands', async () => {
    const h = await seeded();
    const spaces = build(h);
    h.datasets.show('ds-a');
    await spaces.members.loadSpaces();
    const b = await h.datasets.get('ds-b');
    const [bakery] = await Space.findAll(b.handle, {});
    const reads = vi.spyOn(getEntity('Space') as unknown as { findAll: (...a: unknown[]) => unknown }, 'findAll');

    // Drawn from what the list holds, before the backend has answered anything.
    const release = h.ports.holdReads();
    const written = h.ctx.runCore('updateSpaceMeta', { space: bakery.id, name: 'The Bakehouse' }, b.handle);
    await flush();
    expect(spaces.heldSpace(b)?.name).toBe('The Bakehouse');
    reads.mockClear();
    release();
    await written;
    await flush();
    expect(spaces.heldSpace(b)?.name).toBe('The Bakehouse');
    // The read after it landed is the part's own, of that dataset alone.
    expect(reads.mock.calls.filter(([handle]) => handle === b.handle).length).toBeGreaterThan(0);
    expect(reads.mock.calls.filter(([handle]) => handle !== b.handle)).toEqual([]);
    reads.mockRestore();
  });

  it('lets go of a removed space before telling whoever asked to hear of it', async () => {
    const h = await seeded();
    const spaces = build(h);
    await spaces.members.loadSpaces();
    const heard: string[][] = [];
    const stop = spaces.onRemoved(() => heard.push(spaces.members.mySpaces().map((s) => s.uuid)));
    await spaces.members.removeSpace('ds-a');
    expect(heard).toEqual([['ds-b']]);
    stop();
    await spaces.members.removeSpace('ds-b');
    expect(heard).toHaveLength(1);
  });

  it('forgets the spaces when the agent locks', async () => {
    const h = await seeded();
    const spaces = build(h);
    await spaces.members.loadSpaces();
    h.setBootState('login');
    expect(spaces.members.mySpaces()).toEqual([]);
    const [row] = spaces.spaceRows(NO_DETAILS);
    expect(row.loading).toBe(true);
  });

  it('shares a space, and offers a failed share again from the toast', async () => {
    const h = await seeded();
    const spaces = build(h);
    await spaces.members.loadSpaces();
    const publish = vi.spyOn(h.ports.lifecycle, 'publish').mockRejectedValueOnce(new Error('no route'));

    await spaces.members.shareSpace('ds-a');
    const ds = () => h.ctx.datasetStore.datasets().find((d) => d.id === 'ds-a')!;
    expect(spaces.members.spaceInvites()['ds-a']).toMatchObject({ sharing: 'failed', shareError: 'no route' });
    expect(h.toasts.said).toEqual(['error: Could not share “The Allotment”. It is here, unshared.']);
    expect(h.toasts.actions.map((action) => action.label)).toEqual(['Try again']);

    h.toasts.actions[0].run();
    await flush();
    expect(publish).toHaveBeenCalledTimes(2);
    expect(spaces.members.spaceInvites()['ds-a']).toMatchObject({ sharing: '' });
    expect(spaces.spaceRows(NO_DETAILS).find((r) => r.id === 'ds-a')).toMatchObject({ kind: 'shared' });
    const [stored] = await Space.findAll(ds().handle, {});
    expect(stored.url).toBe(ds().sharedId);
  });

  it('offers the email check for a share refused as not vouched only where this device can run it', async () => {
    const notVouched = () => new Error('RPC error: membrane-required: not-vouched');
    const opened: string[] = [];
    for (const [canCheck, label] of [
      [true, 'Verify email'],
      [false, 'Try again'],
    ] as const) {
      const h = await seeded();
      const spaces = build(h, [], () => (canCheck ? () => opened.push('security') : null));
      await spaces.members.loadSpaces();
      vi.spyOn(h.ports.lifecycle, 'publish').mockRejectedValueOnce(notVouched());
      await spaces.members.shareSpace('ds-a');
      expect(h.toasts.said).toEqual(['error: Verify your email to share this']);
      expect(h.toasts.actions.map((action) => action.label)).toEqual([label]);
      if (canCheck) h.toasts.actions[0].run();
    }
    expect(opened).toEqual(['security']);
  });

  it('gives a shared space’s record its address on the next read, when the app stopped before writing it', async () => {
    // Published, but stopped before the address was written onto the record: it matches nobody by it.
    const h = await spaceHarness(makePort(), [{ id: 'ds-s', name: 'Orchard', sharedUri: 'inmemory://orchard' }]);
    const handle = (await h.datasets.get('ds-s')).handle;
    await Space.create(handle, { uuid: 'ds-s', name: 'The Orchard' });
    const spaces = build(h);

    await spaces.members.loadSpaces();
    await flush();
    // Its record now says where it lives, and the list reads it again: held as the shared space it is.
    expect((await Space.findAll(handle, { where: { url: 'orchard' } })).map((space) => space.uuid)).toEqual(['ds-s']);
    expect(spaces.members.mySpaces().map((space) => [space.uuid, space.url])).toEqual([['ds-s', 'orchard']]);

    // Once: a later read finds it by its address and writes nothing.
    const update = vi.spyOn(getEntity('Space') as unknown as { update: (...a: unknown[]) => unknown }, 'update');
    await build(h).members.loadSpaces();
    await flush();
    expect(update).not.toHaveBeenCalled();
    update.mockRestore();
  });

  it('makes two presses on one join into one join, and goes to the space', async () => {
    const h = await seeded();
    const spaces = build(h);
    h.ports.lifecycle.seedShared({ id: 'ds-c', name: 'Choir', sharedUri: 'inmemory://choir' });
    const join = vi.spyOn(h.ports.lifecycle, 'join');

    const first = spaces.members.joinSpace('choir');
    expect(spaces.members.joiningSpace()).toBe('choir');
    await Promise.all([first, spaces.members.joinSpace('choir')]);

    expect(join).toHaveBeenCalledTimes(1);
    expect(h.datasets.switched).toEqual(['ds-c', 'ds-c']);
    expect(spaces.members.joiningSpace()).toBe('');
    expect(spaces.members.joinError()).toBeNull();
  });

  it('moves into a space it joins from another space’s page, so an app whose address names the space follows', async () => {
    const h = await seeded();
    const spaces = build(h, ['space', 'ds-a', 'about']);
    const focus = vi.fn(() => Promise.resolve());
    spaces.provideSpaceFocus(focus);
    h.ports.lifecycle.seedShared({ id: 'ds-c', name: 'Choir', sharedUri: 'inmemory://choir' });

    await spaces.members.joinSpace('choir');

    expect(focus).toHaveBeenCalledWith('ds-c');
    // And for a space already joined, which a second invite link reaches.
    focus.mockClear();
    await spaces.members.joinSpace('ds-b');
    expect(focus).toHaveBeenCalledWith('ds-b');
  });

  it('keeps the address when it already names the joined space, as the space gate’s does', async () => {
    const h = await seeded();
    const spaces = build(h, ['space', 'choir', 'canvas']);
    const focus = vi.fn(() => Promise.resolve());
    spaces.provideSpaceFocus(focus);
    h.ports.lifecycle.seedShared({ id: 'ds-c', name: 'Choir', sharedUri: 'inmemory://choir' });

    await spaces.members.joinSpace('choir');

    expect(focus).not.toHaveBeenCalled();
    expect(h.datasets.switched).toEqual(['ds-c']);
  });

  it('joins without moving when asked to', async () => {
    const h = await seeded();
    const spaces = build(h, ['space', 'ds-a']);
    const focus = vi.fn(() => Promise.resolve());
    spaces.provideSpaceFocus(focus);
    h.ports.lifecycle.seedShared({ id: 'ds-c', name: 'Choir', sharedUri: 'inmemory://choir' });

    await spaces.members.joinSpace('choir', false);

    expect(focus).not.toHaveBeenCalled();
    expect(h.datasets.switched).toEqual([]);
  });

  it('makes a space with its collection and its creator as its first admin', async () => {
    const h = await seeded();
    const spaces = build(h);
    await spaces.members.loadSpaces();
    const id = await spaces.members.createSpace('Garden', 'Beds and paths', 'personal', 'hidden');
    await flush();
    expect(id).toBeTruthy();
    const handle = (await h.datasets.get(id!)).handle;
    expect(((await Role.findAll(handle, {})) as Role[]).map((role) => role.slug)).toEqual([ADMIN_ROLE]);
    expect(((await RoleGrant.findAll(handle, {})) as RoleGrant[]).map((grant) => [grant.role, grant.agent])).toEqual([
      [ADMIN_ROLE, ME],
    ]);
    const made = spaces.members.mySpaces().find((space) => space.uuid === id);
    expect(made).toMatchObject({ name: 'Garden', description: 'Beds and paths' });
    expect(made?.root).toBeTruthy();
    expect(spaces.members.creatingSpace()).toBe(false);
  });

  it('makes a space in the hue it is given, and in none for anything that is not a hue', async () => {
    const h = await seeded();
    const spaces = build(h);
    await spaces.members.loadSpaces();
    const make = (name: string, hue?: number) =>
      spaces.members.createSpace(
        name,
        '',
        'personal',
        'hidden',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        hue,
      );
    const hued = await make('Garden', 200);
    const plain = await make('Orchard');
    const odd = await make('Meadow', 400);
    await flush();
    const made = (id: string | undefined) => spaces.members.mySpaces().find((space) => space.uuid === id);
    expect(made(hued)?.hue).toBe(200);
    expect(made(plain)?.hue).toBeUndefined();
    expect(made(odd)?.hue).toBeUndefined();
  });

  it('lists a new space with the copy of the template its starter gave it, before the create resolves', async () => {
    const seed = getSeed();
    provideSeed({ ...seed, spaceStarters: [{ id: 'blank', name: 'Blank slate', template: 'blank-slate' }] });
    disposers.push(() => provideSeed(seed));
    const h = await seeded();
    let spaces!: SpaceList;
    disposers.push(
      h.reactivity.root(() => {
        spaces = createSpaceList({
          emailCheck: () => null,
          ...h.ctx,
          routeStore: { segments: () => [], navigate: () => {} },
          templateStore: {
            appTemplate: () => null,
            preloadSpaceTemplates: () => Promise.resolve(),
            forkIntoSpace: () => Promise.resolve('blank-slate-copy'),
          } as never,
          shapeStore: { addRecordTypes: () => Promise.resolve([]) } as never,
        });
      }),
    );
    await spaces.members.loadSpaces();
    const id = await spaces.members.createSpace(
      'D',
      '',
      'personal',
      'hidden',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      ['blank'],
    );
    // Not on screen yet, so read once: what the space opens with is what that read found.
    expect(spaces.members.mySpaces().find((space) => space.uuid === id)?.defaultTemplateId).toBe('blank-slate-copy');
  });
});
