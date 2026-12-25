/**
 * The space store's holarchy part: the person's spaces as a graph, the "inside" lines read from the
 * records each space holds, putting a space inside another and taking it out, and going into one.
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import { getEntity, Space } from '@we/entities';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { datasetsHoldingSpace, followInParents } from '../src/shared/holarchy';
import { createSpaceDetails } from '../src/shared/stores/space/details';
import { ARRIVE_MS, createSpaceHolarchy, ENTER_MS, HANDOVER_MS } from '../src/shared/stores/space/holarchy';
import { createSpaceList, type SpaceList } from '../src/shared/stores/space/spaces';
import { reactivityPorts } from './support/engines';
import { testPredictions } from './support/operations';
import { flush, ME, type SpaceHarness, spaceHarness } from './support/spaceParts';

// The real `followInParents`, watched: what a picture's write hands the parent copies is the point of one test.
vi.mock('../src/shared/holarchy', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, followInParents: vi.fn(actual.followInParents as never) };
});

/** Another member of the spaces, who can write a copy this person did not. */
const OTHER = 'did:key:z6MkAnotherMember';

const NO_DETAILS = () => ({
  canAdminister: false,
  modules: [],
  views: [],
  usesViews: true,
  templateOverride: '',
  themeOverride: '',
});

const NAMES: Record<string, string> = { riverside: 'Riverside', garden: 'Garden group', coasys: 'Coasys' };

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
    testPredictions.clear();
  });

  /** `beforeReads` runs once the spaces' records exist and before anything reads them. */
  async function build(beforeReads?: () => void) {
    const h: SpaceHarness = await spaceHarness(
      makePort(),
      Object.entries(NAMES).map(([id, name]) => ({ id, name })),
    );
    for (const id of Object.keys(NAMES))
      await Space.create((await h.datasets.get(id)).handle, { uuid: id, name: NAMES[id] });
    beforeReads?.();
    const navigated: string[] = [];
    let spaces!: SpaceList;
    let part!: ReturnType<typeof createSpaceHolarchy>;
    disposers.push(
      h.reactivity.root(() => {
        spaces = createSpaceList({
          ...h.ctx,
          routeStore: { segments: () => [], navigate: () => {} },
          templateStore: { appTemplate: () => null, preloadSpaceTemplates: () => Promise.resolve() } as never,
          shapeStore: { addRecordTypes: () => Promise.resolve([]) } as never,
        });
        part = createSpaceHolarchy({
          ...h.ctx,
          mySpaces: spaces.members.mySpaces,
          spaceRows: () => spaces.spaceRows(NO_DETAILS),
          navigateToSpace: (id) => {
            navigated.push(id);
            return Promise.resolve();
          },
        });
      }),
    );
    await spaces.members.loadSpaces();
    await flush();
    await vi.waitFor(() => expect(part.members.holarchy().spaces).toHaveLength(3));
    return { h, part, navigated, spaces };
  }

  it('places every held space, with no lines before any is put inside another', async () => {
    const { part } = await build();
    const { spaces, lines, stage } = part.members.holarchy();
    expect(spaces.map((s) => s.id).sort()).toEqual(['coasys', 'garden', 'riverside']);
    expect(lines).toEqual([]);
    expect(stage.width).toBeGreaterThan(0);
    // The harness has opened no space, so none is the current one.
    expect(part.members.holarchy().current).toBe('');
  });

  it('puts a space inside two spaces, as lines every member reads, and takes it out of one', async () => {
    const { part } = await build();
    await part.members.putSpaceInside('garden', 'riverside');
    await part.members.putSpaceInside('garden', 'coasys');
    await part.members.putSpaceInside('riverside', 'coasys');
    await vi.waitFor(() => expect(part.members.holarchy().lines).toHaveLength(3));

    expect(part.members.spacesInsideOf('garden').sort()).toEqual(['coasys', 'riverside']);
    expect(part.members.spacesInside('coasys').sort()).toEqual(['garden', 'riverside']);
    const garden = part.members.holarchy().spaces.find((s) => s.id === 'garden')!;
    expect(garden.insideOf.sort()).toEqual(['coasys', 'riverside']);

    await part.members.takeSpaceOut('garden', 'coasys');
    await vi.waitFor(() => expect(part.members.spacesInsideOf('garden')).toEqual(['riverside']));
    expect(
      part.members
        .holarchy()
        .lines.map((l) => `${l.parent}>${l.child}`)
        .sort(),
    ).toEqual(['coasys>riverside', 'riverside>garden']);
  });

  describe('the copies a space has in the spaces it is inside', () => {
    /**
     * Garden group put inside Riverside, with the details part's host steps in place: by this person,
     * or by `author` (another member, who wrote the copy in Riverside).
     */
    async function insideRiverside(author?: string) {
      const built = await build();
      const { h, part, spaces } = built;
      disposers.push(
        h.reactivity.root(() => {
          const details = createSpaceDetails({
            ...h.ctx,
            profileStore: {
              profileFor: () => undefined,
              fetchProfile: () => Promise.resolve(undefined),
              personOf: (d: string) => d,
            } as never,
            onScreen: { currentSpace: () => null },
          });
          for (const [name, steps] of Object.entries(details.hostSteps))
            disposers.push(h.ctx.operations.hostSteps(name, steps));
        }),
      );
      const put = () => part.members.putSpaceInside('garden', 'riverside');
      await (author ? h.as(author, put) : put());
      await vi.waitFor(() => expect(part.members.spacesInside('riverside')).toEqual(['garden']));
      const garden = await h.datasets.get('garden');
      const riverside = await h.datasets.get('riverside');
      const copy = async () => (await Space.findAll(riverside.handle)).find((s) => s.uuid === 'garden');
      return { ...built, garden, riverside, copy, own: spaces.heldSpace(garden)! };
    }

    it('carry an address the space was given while it was being put inside', async () => {
      const built = await build();
      const garden = await built.h.datasets.get('garden');
      const riverside = await built.h.datasets.get('riverside');
      const own = built.spaces.heldSpace(garden)!;
      // Published: the record gets its address, and the held snapshot has not read it yet.
      await Space.update(garden.handle, own.id, { url: 'neighbourhood://garden-shared' });
      await built.part.members.putSpaceInside('garden', 'riverside');
      const copy = (await Space.findAll(riverside.handle)).find((s) => s.uuid === 'garden');
      expect(copy?.url).toBe('neighbourhood://garden-shared');
    });

    it('follow a rename, a hue and a new description of the space', async () => {
      const { h, copy, own, garden } = await insideRiverside();
      expect((await copy())?.name).toBe('Garden group');
      await h.ctx.runCore('updateSpaceMeta', { space: own.id, name: 'Allotment', description: 'Beans' }, garden.handle);
      expect(await copy()).toMatchObject({ name: 'Allotment', description: 'Beans' });
      await h.ctx.runCore('setSpaceHue', { space: own.id, hue: 120 }, garden.handle);
      expect((await copy())?.hue).toBe(120);
    });

    it('follow a new picture, and a picture taken away', async () => {
      const { h, copy, own, garden } = await insideRiverside();
      const image = { name: 'cover.png', file_type: 'image/png', data_base64: 'iVBORw0KGgo=' };
      await h.ctx.runCore('setSpaceImage', { space: own.id, field: 'avatar', image }, garden.handle);
      expect((await copy())?.avatar).toBeTruthy();
      await h.ctx.runCore('setSpaceImage', { space: own.id, field: 'avatar' }, garden.handle);
      expect((await copy())?.avatar ?? '').toBe('');
    });

    it('end with the source’s picture when an earlier upload’s copy lands after a later clear', async () => {
      const { h, copy, own, garden } = await insideRiverside();
      const image = { name: 'cover.png', file_type: 'image/png', data_base64: 'iVBORw0KGgo=' };
      const actual = await vi.importActual<typeof import('../src/shared/holarchy')>('../src/shared/holarchy');
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      // The upload's copy to the parent is slow; the clear's is not.
      vi.mocked(followInParents).mockImplementationOnce((async (...args: Parameters<typeof actual.followInParents>) => {
        await held;
        return actual.followInParents(...args);
      }) as never);
      const upload = h.ctx.runCore('setSpaceImage', { space: own.id, field: 'avatar', image }, garden.handle);
      const clear = h.ctx.runCore('setSpaceImage', { space: own.id, field: 'avatar' }, garden.handle);
      await new Promise((resolve) => setTimeout(resolve, 100));
      release();
      await Promise.all([upload, clear]);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect((await copy())?.avatar ?? '').toBe('');
    });

    it('end with the source’s picture when a rename that read the old picture lands after a later clear', async () => {
      const { h, copy, own, garden } = await insideRiverside();
      const image = { name: 'cover.png', file_type: 'image/png', data_base64: 'iVBORw0KGgo=' };
      await h.ctx.runCore('setSpaceImage', { space: own.id, field: 'avatar', image }, garden.handle);
      expect((await copy())?.avatar).toBeTruthy();
      const actual = await vi.importActual<typeof import('../src/shared/holarchy')>('../src/shared/holarchy');
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      // The rename's copy to the parent is slow; the clear's is not.
      vi.mocked(followInParents).mockImplementationOnce((async (...args: Parameters<typeof actual.followInParents>) => {
        await held;
        return actual.followInParents(...args);
      }) as never);
      const rename = h.ctx.runCore('updateSpaceMeta', { space: own.id, name: 'Allotment' }, garden.handle);
      await new Promise((resolve) => setTimeout(resolve, 50));
      const clear = h.ctx.runCore('setSpaceImage', { space: own.id, field: 'avatar' }, garden.handle);
      await new Promise((resolve) => setTimeout(resolve, 100));
      release();
      await Promise.all([rename, clear]);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(await copy()).toMatchObject({ name: 'Allotment' });
      expect((await copy())?.avatar ?? '').toBe('');
    });

    it('are handed the raw picture, which AD4M writes through its file language, and none for a clear', async () => {
      const { h, own, garden } = await insideRiverside();
      const image = { name: 'cover.png', file_type: 'image/png', data_base64: 'iVBORw0KGgo=' };
      const optionsOfLastFollow = () => vi.mocked(followInParents).mock.calls.at(-1)?.[5];
      await h.ctx.runCore('setSpaceImage', { space: own.id, field: 'avatar', image }, garden.handle);
      expect(optionsOfLastFollow()).toMatchObject({ avatarData: image });
      expect(optionsOfLastFollow()).not.toHaveProperty('coverImageData');
      await h.ctx.runCore('setSpaceImage', { space: own.id, field: 'coverImage', image }, garden.handle);
      expect(optionsOfLastFollow()).toMatchObject({ coverImageData: image });
      expect(optionsOfLastFollow()).not.toHaveProperty('avatarData');
      await h.ctx.runCore('setSpaceImage', { space: own.id, field: 'coverImage' }, garden.handle);
      expect(optionsOfLastFollow()).toBeUndefined();
    });

    it('follow a rename even when the listing in global discovery could not be written', async () => {
      const { h, copy, own, garden } = await insideRiverside();
      await h.ctx.runCore('updateSpaceMeta', { space: own.id, discovery: 'listed' }, garden.handle);
      // A discovery space the person holds but cannot write: every read of it fails.
      const unwritable = {};
      h.ctx.datasetStore.globalDataset = () => ({ id: 'discovery', name: 'Discovery', handle: unwritable }) as never;
      await h.ctx.runCore('updateSpaceMeta', { space: own.id, name: 'Allotment' }, garden.handle);
      await h.ctx.runCore('setSpaceHue', { space: own.id, hue: 40 }, garden.handle);
      expect(await copy()).toMatchObject({ name: 'Allotment', hue: 40 });
    });

    it('stay when the space is made hidden: inside is not listing', async () => {
      const { h, copy, own, garden } = await insideRiverside();
      await h.ctx.runCore('updateSpaceMeta', { space: own.id, name: 'Quiet', discovery: 'hidden' }, garden.handle);
      expect(await copy()).toMatchObject({ name: 'Quiet', discovery: 'hidden' });
    });

    it('go when the person who wrote the copy removes the space, and the parent’s own record stays', async () => {
      const { spaces, copy, riverside } = await insideRiverside();
      expect((await copy())?.author).toBe(ME);
      await spaces.members.removeSpace('garden');
      expect(await copy()).toBeUndefined();
      expect((await Space.findAll(riverside.handle)).map((s) => s.uuid)).toEqual(['riverside']);
    });

    it('stay for everyone else when a member who did not write the copy leaves the space', async () => {
      const { spaces, copy } = await insideRiverside(OTHER);
      expect((await copy())?.author).toBe(OTHER);
      await spaces.members.removeSpace('garden');
      expect(await copy()).toMatchObject({ uuid: 'garden', author: OTHER });
    });

    it('are found by a one-off read that starts no live read', async () => {
      const { h, part, riverside, garden } = await insideRiverside();
      const own = (await Space.findAll(garden.handle))[0];
      const all = [riverside, garden, await h.datasets.get('coasys')];
      expect((await datasetsHoldingSpace(own, all, 'garden', undefined)).map((d) => d.id)).toEqual(['riverside']);
      expect(part.members.spacesInside('coasys')).toEqual([]);
    });
  });

  it('refuses to take a space out of itself, and leaves its own record', async () => {
    const { h, part } = await build();
    await expect(part.members.takeSpaceOut('garden', 'garden')).rejects.toThrow(/itself/);
    const garden = await h.datasets.get('garden');
    expect((await Space.findAll(garden.handle)).map((s) => s.uuid)).toEqual(['garden']);
  });

  it('gives the copies a space has inside other spaces the address it is published at', async () => {
    const { h, part, spaces } = await build();
    await part.members.putSpaceInside('garden', 'riverside');
    const riverside = await h.datasets.get('riverside');
    const copy = async () => (await Space.findAll(riverside.handle)).find((s) => s.uuid === 'garden');
    expect((await copy())?.url ?? '').toBe('');
    await spaces.members.shareSpace('garden');
    const garden = await h.datasets.get('garden');
    expect(garden.sharedId).toBeTruthy();
    expect((await copy())?.url).toBe(garden.sharedId);
  });

  it('refuses a loop, a repeat, and a space it does not hold, and says so', async () => {
    const { h, part } = await build();
    await part.members.putSpaceInside('garden', 'riverside');
    await vi.waitFor(() => expect(part.members.spacesInside('riverside')).toEqual(['garden']));
    await expect(part.members.putSpaceInside('riverside', 'garden')).rejects.toThrow(/inside this one/);
    await expect(part.members.putSpaceInside('garden', 'riverside')).rejects.toThrow(/already/);
    await expect(part.members.putSpaceInside('nowhere', 'riverside')).rejects.toThrow();
    expect(h.toasts.said.filter((s) => s.startsWith('error:'))).toHaveLength(3);
    // A space that is not held is waited for (HELD_WAIT_MS) before it is refused.
  }, 15_000);

  it('refuses to put a space inside another while a space it must check could not be read, and writes nothing', async () => {
    /*
      Only the holarchy's own read of Riverside fails: the space list reads the same records, and a space
      whose own record is unread is not held at all. The in-memory handle is its dataset entry, with the id;
      the holarchy's read is told apart by its opener, which lives in holarchy.ts.
    */
    let spy!: ReturnType<typeof vi.spyOn>;
    let h!: Awaited<ReturnType<typeof build>>['h'];
    try {
      const built = await build(() => {
        // The real class: `Space` is a stand-in whose property definitions land on its empty target.
        const real = getEntity('Space') as unknown as { query: (d: unknown, o: unknown) => unknown };
        const query = real.query.bind(real);
        spy = vi.spyOn(real, 'query').mockImplementation(((dataset: { id?: string }, options: unknown) => {
          if (dataset?.id === 'riverside' && /holarchy\.ts/.test(new Error().stack ?? ''))
            throw new Error('riverside cannot be read');
          return (query as (d: unknown, o: unknown) => unknown)(dataset, options);
        }) as never);
      });
      h = built.h;
      await expect(built.part.members.putSpaceInside('garden', 'coasys')).rejects.toThrow(/not read/);
    } finally {
      spy.mockRestore();
    }
    expect(h.toasts.said.some((s) => s.startsWith('error:') && /could not be read/.test(s))).toBe(true);
    const coasys = await h.datasets.get('coasys');
    expect((await Space.findAll(coasys.handle)).map((s) => s.uuid)).toEqual(['coasys']);
  }, 15_000);

  it('names the space it is zooming into for the length of the zoom, then goes there', async () => {
    const { part, navigated } = await build();
    const going = part.members.enterSpace('garden');
    expect(part.members.holarchy().entering).toBe('garden');
    // A second press while the zoom runs does nothing.
    await part.members.enterSpace('riverside');
    expect(navigated).toEqual([]);
    // The address changes after the zoom, and the picture stays a while longer to fade out over the space.
    await vi.waitFor(() => expect(navigated).toEqual(['garden']));
    expect(part.members.holarchy().entering).toBe('garden');
    await going;
    expect(part.members.holarchy().entering).toBe('');
    expect(ENTER_MS).toBeGreaterThan(0);
    expect(HANDOVER_MS).toBeGreaterThan(0);
  });

  it('names no space arriving where none is on screen', async () => {
    const { part } = await build();
    part.members.showHolarchy();
    expect(part.members.holarchy().arriving).toBe('');
  });

  it('names the space on screen as arriving for a moment after the holarchy is shown, then clears', async () => {
    const { h, part } = await build();
    h.datasets.show('garden');
    part.members.showHolarchy();
    expect(part.members.holarchy().arriving).toBe('garden');
    await vi.waitFor(() => expect(part.members.holarchy().arriving).toBe(''));
    expect(ARRIVE_MS).toBeGreaterThan(0);
  });
});
