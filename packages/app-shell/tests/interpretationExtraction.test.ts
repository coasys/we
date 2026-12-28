/**
 * The interpretation store's extraction part, which the space store builds: each asked-about collection's own answer, read live and deferring
 * to the space's default where it has none; who may change the space's own; and the space's defaults,
 * narrowed to what could be extracted and written whole.
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import { CollectionBlock, RoleGrant, Space } from '@we/entities';
import type { Setter } from '@we/reactivity';
import { afterEach, describe, expect, it } from 'vitest';

import { createSpaceExtraction, type SpaceExtraction } from '../src/shared/stores/interpretation/extraction';
import { createSpaceList, type SpaceList } from '../src/shared/stores/space/spaces';
import { reactivityPorts } from './support/engines';
import { flush, type SpaceHarness, spaceHarness } from './support/spaceParts';

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  interface Built {
    h: SpaceHarness;
    spaces: SpaceList;
    extraction: SpaceExtraction;
    setOnScreen: Setter<Space | null>;
    setRoot: Setter<string>;
    admin: { yes: boolean };
    collections: { own: string; inherits: string };
  }

  async function build(space: Partial<Space> = {}): Promise<Built> {
    const h = await spaceHarness(makePort(), [
      { id: 'ds-a', name: 'Allotment' },
      { id: 'ds-b', name: 'Bakery' },
    ]);
    const handle = (await h.datasets.get('ds-a')).handle;
    await Space.create(handle, { uuid: 'ds-a', name: 'The Allotment', ...space });
    await Space.create((await h.datasets.get('ds-b')).handle, {
      uuid: 'ds-b',
      name: 'The Bakery',
      autoInterpret: false,
    });
    const own = (await CollectionBlock.create(handle, { kind: 'call', autoExtract: true })).id;
    const inherits = (await CollectionBlock.create(handle, { kind: 'call' })).id;
    const { reactivity } = h;
    const admin = { yes: true };
    let spaces!: SpaceList;
    let extraction!: SpaceExtraction;
    let setOnScreen!: Setter<Space | null>;
    let setRoot!: Setter<string>;
    disposers.push(
      reactivity.root(() => {
        const [onScreen, writeOnScreen] = reactivity.signal<Space | null>(null);
        const [root, writeRoot] = reactivity.signal('');
        setOnScreen = writeOnScreen;
        setRoot = writeRoot;
        spaces = createSpaceList({
          openSecurity: () => {},
          ...h.ctx,
          routeStore: { segments: () => [], navigate: () => {} },
          templateStore: { appTemplate: () => null, preloadSpaceTemplates: () => Promise.resolve() } as never,
          shapeStore: { addRecordTypes: () => Promise.resolve([]) } as never,
        });
        extraction = createSpaceExtraction({
          ...h.ctx,
          shapeStore: {
            interpretationCandidatesFor: () => Promise.resolve({ candidates: [], installed: [] }),
            provideInterpretationEnroller: () => () => {},
          } as never,
          recordStore: { interpretable: () => ['TaskBlock', 'EventBlock', 'NoteBlock'], entitiesLoaded: () => true },
          navigation: { root, members: { currentSpace: onScreen } },
          spaces,
          canAdministerCurrentSpace: () => admin.yes,
        });
      }),
    );
    // As `wireHost` registers them.
    for (const [name, steps] of Object.entries(extraction.hostSteps))
      disposers.push(h.ctx.operations.hostSteps(name, steps));
    await spaces.members.loadSpaces();
    h.datasets.show('ds-a');
    setOnScreen(spaces.heldSpace(await h.datasets.get('ds-a'))!);
    return { h, spaces, extraction, setOnScreen, setRoot, admin, collections: { own, inherits } };
  }

  it('answers false for a collection until its own answer is read, then gives it', async () => {
    const { extraction, collections } = await build({ autoInterpret: false });
    expect(extraction.members.autoInterpretFor(collections.own)).toBe(false);
    await flush();
    expect(extraction.members.autoInterpretFor(collections.own)).toBe(true);
    // Made without an answer of its own: the space's default, which says no.
    expect(extraction.members.autoInterpretFor(collections.inherits)).toBe(false);
  });

  it('defers to the space’s default for a collection made without its own', async () => {
    const { extraction, collections } = await build({ autoInterpret: true });
    extraction.members.autoInterpretFor(collections.inherits);
    await flush();
    expect(extraction.members.autoInterpretFor(collections.inherits)).toBe(true);
    expect(extraction.members.autoInterpret()).toBe(true);
  });

  it('forgets what it read about the last space’s collections when the space changes', async () => {
    const { h, spaces, extraction, collections, setOnScreen } = await build();
    extraction.members.autoInterpretFor(collections.own);
    await flush();
    expect(extraction.members.autoInterpretFor(collections.own)).toBe(true);
    h.datasets.show('ds-b');
    setOnScreen(spaces.heldSpace(await h.datasets.get('ds-b'))!);
    expect(extraction.members.autoInterpretFor(collections.own)).toBe(false);
    await flush();
    // Not in this space: nothing of its own here, and this space's default says no.
    expect(extraction.members.autoInterpretFor(collections.own)).toBe(false);
  });

  it('shows a switch on the press and stores it; the space’s own is its administrators’', async () => {
    const { h, extraction, collections, setRoot, admin } = await build();
    extraction.members.autoInterpretFor(collections.inherits);
    await flush();
    const press = extraction.members.setAutoInterpretFor(collections.inherits, true);
    expect(extraction.members.autoInterpretFor(collections.inherits)).toBe(true);
    await press;
    const stored = await CollectionBlock.findOne((await h.datasets.get('ds-a')).handle, {
      where: { id: collections.inherits },
    });
    expect(stored?.autoExtract).toBe(true);

    // The space's own collection: whoever administers the space decides, and the operation holds it.
    const handle = (await h.datasets.get('ds-a')).handle;
    const [space] = await Space.findAll(handle, {});
    await Space.update(handle, space.id, { root: collections.own } as never);
    setRoot(collections.own);
    // Somebody else holds `admin`, so having made the space does not make this person its administrator.
    await RoleGrant.create(handle, { role: 'admin', agent: 'did:test:somebody' });
    admin.yes = false;
    expect(extraction.members.canSetInterpretationFor(collections.own)).toBe(false);
    expect(extraction.members.canSetInterpretationFor(collections.inherits)).toBe(true);
    await expect(extraction.members.setAutoInterpretFor(collections.own, false)).rejects.toMatchObject({
      code: 'notAdmin',
    });
    expect(h.toasts.said.at(-1)).toBe(
      'error: Only whoever administers this space can change how its own conversation is interpreted.',
    );
  });

  it('narrows the space’s list to what could be extracted, and writes each switch on the one before', async () => {
    const { extraction, spaces, h } = await build({ extractionTargets: ['TaskBlock', 'Retired'] as never });
    expect(extraction.members.interpretationTargets()).toEqual(['TaskBlock']);
    const ds = await h.datasets.get('ds-a');
    const space = spaces.heldSpace(ds)!.id;
    // Two switches pressed before either landed: the second reads the first's list (`serial`).
    await Promise.all([
      h.ctx.runCore('setSpaceInterpretation', { space, entity: 'EventBlock', on: true }),
      h.ctx.runCore('setSpaceInterpretation', { space, entity: 'NoteBlock', on: true }),
    ]);
    const [stored] = await Space.findAll(ds.handle, {});
    expect(stored.extractionTargets).toEqual(['TaskBlock', 'Retired', 'EventBlock', 'NoteBlock']);
    expect(spaces.heldSpace(ds)?.extractionTargets).toEqual(['TaskBlock', 'Retired', 'EventBlock', 'NoteBlock']);
  });

  it('keeps an earlier switch, working each one out from the record rather than the listed row, we#608', async () => {
    const { spaces, h } = await build({ extractionTargets: ['TaskBlock'] as never });
    const ds = await h.datasets.get('ds-a');
    const space = spaces.heldSpace(ds)!.id;
    await h.ctx.runCore('setSpaceInterpretation', { space, entity: 'EventBlock', on: true });
    // Nothing the list holds feeds the next write: the operation reads the record when it runs.
    await h.ctx.runCore('setSpaceInterpretation', { space, entity: 'NoteBlock', on: true });
    const [stored] = await Space.findAll(ds.handle, {});
    expect(stored.extractionTargets).toEqual(['TaskBlock', 'EventBlock', 'NoteBlock']);
    expect(spaces.heldSpace(ds)?.extractionTargets).toEqual(['TaskBlock', 'EventBlock', 'NoteBlock']);
  });

  describe('the chips a call is pressed for', () => {
    const OFFERED = ['TaskBlock', 'EventBlock', 'NoteBlock'];
    const chips = (extraction: SpaceExtraction, collection: string) =>
      extraction.moduleHostServices.interpretationTargets!(collection);
    const on = (extraction: SpaceExtraction, collection: string) =>
      chips(extraction, collection)
        .filter((chip) => chip.selected)
        .map((chip) => chip.entity);

    async function withOwnList(list: string[]) {
      const built = await build();
      const handle = (await built.h.datasets.get('ds-a')).handle;
      await CollectionBlock.update(handle, built.collections.own, { extractionTargets: list } as never);
      built.extraction.members.autoInterpretFor(built.collections.own);
      await flush();
      return { ...built, handle };
    }

    it('lists the models in one order, whatever is on', async () => {
      const { extraction, collections } = await withOwnList(['NoteBlock']);
      const order = () => chips(extraction, collections.own).map((chip) => chip.entity);
      expect(order()).toEqual(OFFERED);
      await extraction.moduleHostServices.setInterpretationTarget!(collections.own, 'TaskBlock', true);
      expect(order()).toEqual(OFFERED);
      await extraction.moduleHostServices.setInterpretationTarget!(collections.own, 'NoteBlock', false);
      expect(order()).toEqual(OFFERED);
    });

    it('keeps both of two chips pressed before either write landed', async () => {
      const { extraction, collections, handle } = await withOwnList(['TaskBlock']);
      const press = extraction.moduleHostServices.setInterpretationTarget!;
      await Promise.all([press(collections.own, 'EventBlock', true), press(collections.own, 'NoteBlock', true)]);
      const stored = await CollectionBlock.findOne(handle, { where: { id: collections.own } });
      expect([...(stored?.extractionTargets as string[])].sort()).toEqual([...OFFERED].sort());
      expect(on(extraction, collections.own)).toEqual(OFFERED);
    });

    it('shows each press at once, and still shows both after the writes land', async () => {
      const { extraction, collections, handle } = await withOwnList(['TaskBlock']);
      const press = extraction.moduleHostServices.setInterpretationTarget!;
      const first = press(collections.own, 'EventBlock', true);
      expect(on(extraction, collections.own)).toEqual(['TaskBlock', 'EventBlock']);
      const second = press(collections.own, 'NoteBlock', true);
      expect(on(extraction, collections.own)).toEqual(OFFERED);
      await Promise.all([first, second]);
      await flush();
      expect(on(extraction, collections.own)).toEqual(OFFERED);
      const stored = await CollectionBlock.findOne(handle, { where: { id: collections.own } });
      expect([...(stored?.extractionTargets as string[])].sort()).toEqual([...OFFERED].sort());
    });

    it('turns a whole group on or off in one write, keeping the order and the rest of the list', async () => {
      const { extraction, collections, handle } = await withOwnList(['TaskBlock']);
      const press = extraction.moduleHostServices.setInterpretationTarget!;
      const group = press(collections.own, ['EventBlock', 'NoteBlock', 'TaskBlock'], true);
      expect(on(extraction, collections.own)).toEqual(OFFERED);
      await group;
      const stored = () => CollectionBlock.findOne(handle, { where: { id: collections.own } });
      expect((await stored())?.extractionTargets).toEqual(['TaskBlock', 'EventBlock', 'NoteBlock']);
      const off = press(collections.own, ['EventBlock', 'TaskBlock'], false);
      expect(on(extraction, collections.own)).toEqual(['NoteBlock']);
      await off;
      await flush();
      expect((await stored())?.extractionTargets).toEqual(['NoteBlock']);
      expect(on(extraction, collections.own)).toEqual(['NoteBlock']);
    });

    it('keeps a group write and a single press made before either landed', async () => {
      const { extraction, collections, handle } = await withOwnList([]);
      const press = extraction.moduleHostServices.setInterpretationTarget!;
      await Promise.all([
        press(collections.own, ['TaskBlock', 'EventBlock'], true),
        press(collections.own, 'NoteBlock', true),
      ]);
      const stored = await CollectionBlock.findOne(handle, { where: { id: collections.own } });
      expect([...(stored?.extractionTargets as string[])].sort()).toEqual([...OFFERED].sort());
    });
  });
});
