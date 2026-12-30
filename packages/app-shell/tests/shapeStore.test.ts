/**
 * shapeStore: the space's models read and adopted on a switch, the wizard's draft and its guards,
 * a save, and the hint editor.
 *
 * Plain store tests, run once under each engine (Solid, the test port, Vue). The backend is a
 * stand-in schema port that keeps models in a map and records what it installs.
 */
import type { EntityHintState, EntityManifest, StoredShape } from '@we/backend-shared';
import type { ReactivityPort, Setter } from '@we/reactivity';
import { isOutcome } from '@we/schema-shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTestPlatform } from '../src/shared/platform/testPlatform';
import { draftMember, draftToManifest, emptyShapeDraft } from '../src/shared/shapes/shapeDraft';
import type { AppDataset } from '../src/shared/stores/DatasetStore';
import { createShapeStore, type ShapeStore } from '../src/shared/stores/ShapeStore';
import { reactivityPorts } from './support/engines';

const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};

function manifestOf(name: string, extractable = false): EntityManifest {
  const lowered = draftToManifest(
    { ...emptyShapeDraft(), name, extractable, members: [draftMember({ name: 'title', required: true })] },
    `${name.toLowerCase()}-uuid`,
  );
  if (!lowered.ok) throw new Error(lowered.errors.join('; '));
  return lowered.manifest;
}

const space = (id: string): AppDataset => ({ id, name: id, handle: { id } }) as never;

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  let reactivity: ReactivityPort;
  const disposers: (() => void)[] = [];
  let toasts: string[];
  let installed: string[];
  let models: Map<string, StoredShape[]>;
  let hints: Map<string, EntityHintState>;
  let llm: boolean;
  /** Held lists: a list read waits on its space's gate while one is set. */
  let gates: Map<string, Promise<void>>;
  let setDataset: Setter<AppDataset | null>;
  let setWeSpace: Setter<boolean>;
  let setPorts: Setter<object>;

  const schemas = {
    shapes: {
      async list(dataset: { id: string }) {
        await gates.get(dataset.id);
        return [...(models.get(dataset.id) ?? [])];
      },
      async save(dataset: { id: string }, shape: Omit<StoredShape, 'id' | 'editable'>, id?: string) {
        const list = models.get(dataset.id) ?? [];
        const recordId = id ?? `record-${shape.name}`;
        models.set(dataset.id, [...list.filter((s) => s.id !== recordId), { ...shape, id: recordId, editable: true }]);
        return recordId;
      },
      async remove(dataset: { id: string }, id: string) {
        models.set(
          dataset.id,
          (models.get(dataset.id) ?? []).filter((s) => s.id !== id),
        );
      },
    },
    declareInDataset: (_dataset: unknown, manifest: EntityManifest) =>
      Object.fromEntries(Object.keys(manifest.entities).map((name) => [name, { name }])),
    async installModules(_dataset: unknown, classes: { name: string }[]) {
      installed.push(...classes.map((c) => c.name));
    },
    hasCoreSchema: async () => true,
    foreignEntries: async () => [],
    async interpretationHints(_dataset: unknown, entity: string) {
      return hints.get(entity) ?? null;
    },
    async setInterpretationHints(_dataset: unknown, entity: string, set: Omit<EntityHintState, 'customized'>) {
      hints.set(entity, { ...set, customized: true });
    },
    async resetInterpretationHints(_dataset: unknown, entity: string) {
      hints.delete(entity);
    },
  };

  /** The space's own classes as the dataset store gives them: read at once, unless a case says. */
  let foreign: { list: () => { name: string }[]; loaded: () => boolean };

  function mount(): ShapeStore {
    let store!: ShapeStore;
    const [dataset, writeDataset] = reactivity.signal<AppDataset | null>(space('garden'));
    const [weSpace, writeWeSpace] = reactivity.signal(true);
    const [ports, writePorts] = reactivity.signal<object>({
      schemas,
      languageModel: { available: async () => llm },
    });
    setPorts = writePorts;
    setDataset = writeDataset;
    setWeSpace = writeWeSpace;
    disposers.push(
      reactivity.root(() => {
        store = createShapeStore({
          reactivity,
          platform: createTestPlatform(),
          toasts: { success: (m) => toasts.push(m), error: (m) => toasts.push(`error: ${m}`) },
          sessionStore: { backendPorts: ports as never },
          datasetStore: {
            currentDataset: dataset,
            isWeSpace: weSpace,
            currentDatasetEntities: () => foreign.list() as never,
            currentDatasetEntitiesLoaded: () => foreign.loaded(),
            datasets: () => [space('garden'), space('orchard')],
          },
        });
      }),
    );
    return store;
  }

  beforeEach(() => {
    reactivity = makePort();
    toasts = [];
    installed = [];
    hints = new Map();
    llm = false;
    gates = new Map();
    foreign = { list: () => [], loaded: () => true };
    models = new Map([
      [
        'garden',
        [
          {
            id: 'record-Sighting',
            name: 'Sighting',
            description: 'A bird seen',
            icon: 'bird',
            shapeId: 'we://shapes/sighting-uuid',
            version: 1,
            forkedFrom: '',
            manifest: manifestOf('Sighting', true),
            editable: true,
          },
          {
            id: 'record-Lost',
            name: 'Lost',
            description: '',
            icon: '',
            shapeId: 'we://shapes/lost',
            version: 1,
            forkedFrom: '',
            manifest: null,
            editable: true,
          },
        ],
      ],
    ]);
  });

  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  it('reads and adopts the space’s models, and says why one does not stand', async () => {
    const store = mount();
    await flush();
    expect(store.shapesLoaded()).toBe(true);
    expect(store.spaceDefined().map((s) => [s.name, s.problems])).toEqual([
      ['Sighting', []],
      ['Lost', ['definition document missing or unreadable']],
    ]);
    expect(installed).toEqual(['Sighting']);
    expect(store.relationshipTargets().find((t) => t.value === 'Sighting')?.icon).toBe('bird');
    expect(store.hintableTypes().filter((e) => e.source === 'shape')).toEqual([
      { entity: 'Sighting', source: 'shape' },
    ]);
  });

  it('lists nothing, and is loaded, in a space that is not a WE space', async () => {
    const store = mount();
    await flush();
    setWeSpace(false);
    await flush();
    expect(store.spaceDefined()).toEqual([]);
    expect(store.shapesLoaded()).toBe(true);
  });

  it('publishes only the newest space’s models when a switch overtakes a read', async () => {
    let release!: () => void;
    gates.set('garden', new Promise((r) => (release = r)));
    models.set('orchard', []);
    const store = mount();
    await flush();
    expect(store.shapesLoaded()).toBe(false);
    setDataset(space('orchard'));
    await flush();
    release();
    await flush();
    expect(store.spaceDefined()).toEqual([]);
    expect(store.shapesLoaded()).toBe(true);
  });

  it('stops naming the last space’s models the moment the space changes, before the new read starts', async () => {
    const store = mount();
    await flush();
    expect(store.spaceDefined().map((s) => s.name)).toContain('Sighting');
    gates.set('orchard', new Promise(() => {}));
    models.set('orchard', []);

    // Read straight after the switch, before anything has had a turn: a query run first asked the
    // new space for the old space's models, and was told they were not available.
    setDataset(space('orchard'));
    expect(store.spaceDefined()).toEqual([]);
    expect(store.shapesLoaded()).toBe(false);

    await flush();
    expect(store.spaceDefined()).toEqual([]);
    expect(store.shapesLoaded()).toBe(false);
  });

  it('closes a pristine new draft at once, and asks once something is written', async () => {
    const store = mount();
    await flush();
    store.openRecordTypeEditor();
    expect(store.draft()).not.toBeNull();
    store.requestCloseWizard();
    expect(store.draft()).toBeNull();

    store.openRecordTypeEditor();
    store.setDraftField('name', 'Recipe');
    expect(store.generateIntent()).toBe('generate');
    store.requestCloseWizard();
    expect(store.confirmDiscard()).toBe(true);
    store.cancelDiscard();
    expect(store.draft()?.name).toBe('Recipe');
  });

  it('opens a stored model collapsed, and asks about closing only once it changed', async () => {
    const store = mount();
    await flush();
    store.openRecordTypeEditor('record-Sighting');
    expect(store.editingId()).toBe('record-Sighting');
    expect(store.expandedMembers()).toEqual([]);
    store.requestCloseWizard();
    expect(store.draft()).toBeNull();

    store.openRecordTypeEditor('record-Lost');
    expect(store.draft()).toBeNull();
    expect(toasts).toEqual(['error: This shape has no readable definition to edit.']);

    store.openRecordTypeEditor('record-Sighting');
    const row = store.draft()!.members[0];
    // Typed in place, as an input does — the guard reads the draft on the click.
    store.setMemberField(row.rowId, 'hint', 'The species seen');
    store.requestCloseWizard();
    expect(store.confirmDiscard()).toBe(true);
  });

  it('keeps the worked-out name, the identity and the expanded rows in step with the draft', async () => {
    const store = mount();
    await flush();
    store.openRecordTypeEditor();
    store.addField('text');
    const [row] = store.draft()!.members.slice(-1);
    expect(store.expandedMembers()).toContain(row.rowId);
    store.setMemberField(row.rowId, 'name', 'title');
    store.commitDraft();
    store.setDraftField('name', 'Book');
    expect(store.draftNameMember()).toBe(row.rowId);
    store.setInterpretable(true);
    store.setIdentityMember(row.rowId);
    expect(store.draft()?.identityMember).toBe(row.rowId);
    store.removeMember(row.rowId);
    expect(store.draft()?.identityMember).toBe('');
    expect(store.expandedMembers()).toEqual([]);
  });

  it('opens a new kind on its start, named in plain words, and leaves it by a field kind', async () => {
    const store = mount();
    await flush();
    store.openRecordTypeEditor();
    expect(store.draftStage()).toBe('start');

    store.setDraftLabel('Book recommendation');
    expect(store.draft()).toMatchObject({ name: 'BookRecommendation', label: 'Book recommendation' });
    store.setDraftLabel('Venue');
    // One word reads as it is stored, so it keeps no label of its own.
    expect(store.draft()).toMatchObject({ name: 'Venue', label: '' });
    store.setDraftField('name', 'Place');
    store.setDraftLabel('Venue for the day');
    expect(store.draft()).toMatchObject({ name: 'Place', label: 'Venue for the day' });

    store.startDraft('date');
    expect(store.draftStage()).toBe('fill');
    const [row] = store.draft()!.members;
    expect(row).toMatchObject({ kind: 'property', type: 'date' });
    expect(store.expandedMembers()).toEqual([row.rowId]);

    store.addField('record');
    expect(store.draft()!.members[1].kind).toBe('relationship');
    // Content is a link to the block that holds it.
    store.addField('place');
    expect(store.draft()!.members[2]).toMatchObject({ kind: 'relationship', target: 'LocationBlock' });
    // An event where a kind was meant adds nothing.
    store.addField({} as never);
    expect(store.draft()!.members).toHaveLength(3);
  });

  it('starts a new kind from the fields of one already here, under its own name and storage keys', async () => {
    const store = mount();
    await flush();
    store.openRecordTypeEditor();
    store.setDraftLabel('Bird spotting');
    store.startDraftFrom('record-Sighting');
    const draft = store.draft()!;
    expect(store.draftStage()).toBe('fill');
    expect(draft.name).toBe('BirdSpotting');
    expect(draft.members.length).toBeGreaterThan(0);
    expect(draft.members.every((m) => m.predicate === undefined)).toBe(true);
  });

  it('keeps a stored kind’s stored name when its plain-words name changes', async () => {
    const store = mount();
    await flush();
    store.openRecordTypeEditor('record-Sighting');
    expect(store.draftStage()).toBe('fill');
    store.setDraftLabel('Bird seen');
    expect(store.draft()).toMatchObject({ name: 'Sighting', label: 'Bird seen' });
  });

  it('saves a new model: installs it, stores it, enrols it, and reads the list again', async () => {
    const enrolled: string[] = [];
    const store = mount();
    store.provideInterpretationEnroller(async (entity) => void enrolled.push(entity));
    await flush();
    store.openRecordTypeEditor();
    store.setDraftField('name', 'Recipe');
    store.addField('text');
    store.setMemberField(store.draft()!.members[0].rowId, 'name', 'title');
    store.setInterpretable(true);
    await store.saveShapeDraft();
    await flush();
    expect(installed).toContain('Recipe');
    expect(enrolled).toEqual(['Recipe']);
    expect(toasts).toContain('Shape "Recipe" created');
    expect(store.draft()).toBeNull();
    expect(store.spaceDefined().map((s) => s.name)).toContain('Recipe');
  });

  it('defines a kind a person reads as words, and adds to it without touching what it holds', async () => {
    const store = mount();
    await flush();
    const stored = () => models.get('garden')!.find((shape) => shape.name === 'BookReview')!;
    await store.defineModel({ name: 'BookReview', properties: [{ name: 'title', type: 'text' }] });
    const first = stored();
    expect(first.manifest!.entities.BookReview.display?.label).toBe('Book review');
    await store.extendModel({ name: 'BookReview', properties: [{ name: 'rating', type: 'number' }] });
    const entity = stored().manifest!.entities.BookReview;
    expect(Object.keys(entity.properties)).toEqual(['title', 'rating']);
    // The same record, and the same predicate: what was written under it is still found.
    expect(stored()).toMatchObject({ id: first.id, shapeId: first.shapeId, version: 2 });
    expect(entity.properties.title.predicate).toBe(first.manifest!.entities.BookReview.properties.title.predicate);
    expect(entity.display?.label).toBe('Book review');
  });

  it('refuses to add a field a kind has, or to add to a kind the space did not define', async () => {
    const store = mount();
    await flush();
    await store.defineModel({ name: 'Recipe', properties: [{ name: 'title', type: 'text' }] });
    const again = store.extendModel({ name: 'Recipe', properties: [{ name: 'title', type: 'number' }] });
    await expect(again).rejects.toThrow('Recipe already has title.');
    const other = store.extendModel({ name: 'TaskBlock', properties: [{ name: 'x', type: 'text' }] });
    await expect(other).rejects.toThrow(/did not define TaskBlock/);
  });

  it('refuses a name the space already uses, and says so', async () => {
    const store = mount();
    await flush();
    store.openRecordTypeEditor();
    store.setDraftField('name', 'Sighting');
    store.addField('text');
    store.setMemberField(store.draft()!.members[0].rowId, 'name', 'title');
    await store.saveShapeDraft();
    expect(store.draftErrors()).toEqual(['"Sighting" already names a shape here — pick another name.']);
    expect(store.savingDraft()).toBe(false);
  });

  it('adds a bundle’s record types once, and names a clash with a model it did not bring', async () => {
    const store = mount();
    await flush();
    const problems = await store.addRecordTypes('garden-app', [
      { name: 'Seed', manifest: manifestOf('Seed') },
      { name: 'Sighting', manifest: manifestOf('Sighting') },
    ] as never);
    expect(problems).toEqual(['it already has a kind of record called "Sighting" that this app did not bring']);
    expect(models.get('garden')!.find((s) => s.name === 'Seed')?.shapeId).toBe('we://shapes/bundle/garden-app/Seed');
    expect(await store.addRecordTypes('garden-app', [{ name: 'Seed', manifest: manifestOf('Seed') }] as never)).toEqual(
      [],
    );
    expect(models.get('garden')!.filter((s) => s.name === 'Seed')).toHaveLength(1);
  });

  it('checks a model against the space’s own classes, waiting for them after a switch', async () => {
    // A model with a relation to the space's own `Message`, which only the space's classes name.
    const linked = draftToManifest(
      {
        ...emptyShapeDraft(),
        name: 'Reply',
        members: [
          draftMember({ name: 'title', required: true }),
          draftMember({ kind: 'relationship', name: 'about', target: 'Message' }),
        ],
      },
      'reply-uuid',
    );
    if (!linked.ok) throw new Error(linked.errors.join('; '));
    models.get('garden')!.push({
      id: 'record-Reply',
      name: 'Reply',
      description: '',
      icon: '',
      shapeId: 'we://shapes/reply',
      version: 1,
      forkedFrom: '',
      manifest: linked.manifest,
      editable: true,
    });
    const [classes, setClasses] = reactivity.signal<{ name: string }[]>([]);
    const [read, setRead] = reactivity.signal(false);
    foreign = { list: classes, loaded: read };

    const store = mount();
    await flush();
    // Not yet read: the models wait rather than being checked against nothing.
    expect(store.shapesLoaded()).toBe(false);

    setClasses([{ name: 'Message' }]);
    setRead(true);
    await flush();
    expect(store.shapesLoaded()).toBe(true);
    expect(store.spaceDefined().find((shape) => shape.name === 'Reply')?.problems).toEqual([]);
  });

  it('lets a bundle’s type name a class of the space it is added to, before that space is read', async () => {
    const linked = draftToManifest(
      {
        ...emptyShapeDraft(),
        name: 'Reply',
        members: [
          draftMember({ name: 'title', required: true }),
          draftMember({ kind: 'relationship', name: 'about', target: 'Message' }),
        ],
      },
      'reply-uuid',
    );
    if (!linked.ok) throw new Error(linked.errors.join('; '));
    const own = schemas.foreignEntries;
    // The space it goes to holds `Message`; no space's loaded catalog says so.
    (schemas as { foreignEntries: unknown }).foreignEntries = async (dataset: { id: string }) =>
      dataset.id === 'orchard' ? [{ name: 'Message' }] : [];
    try {
      const store = mount();
      await flush();
      expect(
        await store.addRecordTypes('chat-app', [{ name: 'Reply', manifest: linked.manifest }] as never, 'orchard'),
      ).toEqual([]);
      expect(models.get('orchard')?.map((shape) => shape.name)).toEqual(['Reply']);
    } finally {
      (schemas as { foreignEntries: unknown }).foreignEntries = own;
    }
  });

  it('adds nothing twice while the space on screen is still being read', async () => {
    // The space already holds the bundle's type, under a record id of its own.
    models.get('garden')!.push({
      id: 'stored-Seed',
      name: 'Seed',
      description: '',
      icon: 'shapes',
      shapeId: 'we://shapes/bundle/garden-app/Seed',
      version: 1,
      forkedFrom: '',
      manifest: manifestOf('Seed'),
      editable: true,
    });
    let open!: () => void;
    gates.set('garden', new Promise<void>((resolve) => (open = resolve)));
    const store = mount();
    await flush();
    expect(store.shapesLoaded()).toBe(false);

    const adding = store.addRecordTypes('garden-app', [{ name: 'Seed', manifest: manifestOf('Seed') }] as never);
    open();
    expect(await adding).toEqual([]);
    await flush();
    expect(
      models
        .get('garden')!
        .filter((s) => s.name === 'Seed')
        .map((s) => s.id),
    ).toEqual(['stored-Seed']);
  });

  it('opens the hint editor on the declaration, tells an edit from a read, and saves', async () => {
    const store = mount();
    await flush();
    await store.openRecordTypeHints('Sighting');
    expect(store.hintEditor()?.entity).toBe('Sighting');
    expect(store.hintEditorDirty()).toBe(false);
    store.setHintDraft('class', 'Birds people saw');
    expect(store.hintEditorDirty()).toBe(true);
    await store.saveHintEditor();
    expect(store.hintEditor()).toBeNull();
    expect(hints.get('Sighting')?.classHint).toBe('Birds people saw');
    await store.openRecordTypeHints('Sighting');
    expect(store.hintEditor()?.customized).toBe(true);
    await store.resetHintEditor();
    expect(store.hintEditor()?.customized).toBe(false);
    expect(toasts).toContain('Hints for Sighting reset to defaults');
  });

  it('changes a kind in place: its adoption rule, hint and label, as a new version of the same record', async () => {
    const store = mount();
    await flush();
    const stored = () => models.get('garden')!.find((s) => s.name === 'Sighting')!;
    expect(await store.updateRecordType('record-Sighting', { adoption: 'auto' })).toBe(true);
    expect(stored().id).toBe('record-Sighting');
    expect(stored().version).toBe(2);
    expect(stored().manifest?.entities.Sighting.adoption).toBe('auto');
    expect(stored().manifest?.entities.Sighting.extractable).toBe(true);
    expect(store.spaceDefined().find((s) => s.name === 'Sighting')?.manifest?.entities.Sighting.adoption).toBe('auto');

    expect(
      await store.updateRecordType('record-Sighting', { hint: ' Birds people saw ', label: 'Bird sighting' }),
    ).toBe(true);
    expect(stored().manifest?.entities.Sighting.interpretationHint).toBe('Birds people saw');
    expect(stored().manifest?.entities.Sighting.display?.label).toBe('Bird sighting');
    expect(stored().manifest?.entities.Sighting.adoption).toBe('auto');

    // Ask is what a kind does when it says nothing, so the key goes.
    expect(await store.updateRecordType('record-Sighting', { adoption: 'ask' })).toBe(true);
    expect('adoption' in stored().manifest!.entities.Sighting).toBe(false);
  });

  it('keeps both of two changes to one kind made before the first has saved', async () => {
    const store = mount();
    await flush();
    // A label on blur, then an adoption click, with nothing awaited between them.
    const [named, adopted] = await Promise.all([
      store.updateRecordType('record-Sighting', { label: 'Bird sighting' }),
      store.updateRecordType('record-Sighting', { adoption: 'auto' }),
    ]);
    expect([named, adopted]).toEqual([true, true]);
    const stored = models.get('garden')!.find((s) => s.name === 'Sighting')!;
    expect(stored.version).toBe(3);
    expect(stored.manifest?.entities.Sighting.display?.label).toBe('Bird sighting');
    expect(stored.manifest?.entities.Sighting.adoption).toBe('auto');
  });

  it('keeps both of two changes to one kind when the reload after the first is superseded by another', async () => {
    const store = mount();
    await flush();
    let releaseFirst!: () => void;
    let releaseSecond!: () => void;
    gates.set('garden', new Promise<void>((resolve) => (releaseFirst = resolve)));
    const named = store.updateRecordType('record-Sighting', { label: 'Bird sighting' });
    const adopted = store.updateRecordType('record-Sighting', { adoption: 'auto' });
    await flush();
    // The first change's reload is held at the list; another load starts, takes over from it, and is held too.
    gates.set('garden', new Promise<void>((resolve) => (releaseSecond = resolve)));
    setPorts({ schemas });
    await flush();
    // The first reload ends without publishing, and the second change starts before anything has.
    releaseFirst();
    await flush();
    releaseSecond();
    expect([await named, await adopted]).toEqual([true, true]);
    const stored = models.get('garden')!.find((s) => s.name === 'Sighting')!;
    expect(stored.version).toBe(3);
    expect(stored.manifest?.entities.Sighting.display?.label).toBe('Bird sighting');
    expect(stored.manifest?.entities.Sighting.adoption).toBe('auto');
  });

  it('keeps a saved change for the next one when the reload after it is superseded and nothing is queued behind it', async () => {
    const store = mount();
    await flush();
    let releaseFirst!: () => void;
    let releaseSecond!: () => void;
    gates.set('garden', new Promise<void>((resolve) => (releaseFirst = resolve)));
    const named = store.updateRecordType('record-Sighting', { label: 'Bird sighting' });
    await flush();
    // Another load takes over from the first reload and is held: nothing newer is published yet.
    gates.set('garden', new Promise<void>((resolve) => (releaseSecond = resolve)));
    setPorts({ schemas });
    await flush();
    releaseFirst();
    expect(await named).toBe(true);
    await flush();
    // The queue for this kind is empty, and a later change starts from what is published: still version 1.
    const adopted = store.updateRecordType('record-Sighting', { adoption: 'auto' });
    releaseSecond();
    expect(await adopted).toBe(true);
    const stored = models.get('garden')!.find((s) => s.name === 'Sighting')!;
    expect(stored.version).toBe(3);
    expect(stored.manifest?.entities.Sighting.display?.label).toBe('Bird sighting');
    expect(stored.manifest?.entities.Sighting.adoption).toBe('auto');
  });

  it('keeps a change that was saved when the hint step after it failed, for the change queued behind it', async () => {
    const store = mount();
    await flush();
    const read = schemas.interpretationHints;
    schemas.interpretationHints = async () => {
      throw new Error('the hint read failed');
    };
    try {
      const [hinted, adopted] = await Promise.all([
        store.updateRecordType('record-Sighting', { hint: 'New words' }),
        store.updateRecordType('record-Sighting', { adoption: 'auto' }),
      ]);
      expect(hinted).toMatchObject({ status: 'refused', why: 'failed' });
      expect(adopted).toBe(true);
    } finally {
      schemas.interpretationHints = read;
    }
    const stored = models.get('garden')!.find((s) => s.name === 'Sighting')!;
    expect(stored.version).toBe(3);
    expect(stored.manifest?.entities.Sighting.interpretationHint).toBe('New words');
    expect(stored.manifest?.entities.Sighting.adoption).toBe('auto');
  });

  it('refuses a change the backend could not install, as an outcome rather than a false that reads as done', async () => {
    const store = mount();
    await flush();
    const install = schemas.installModules;
    schemas.installModules = async () => {
      throw new Error('the backend said no');
    };
    try {
      const answer = await store.updateRecordType('record-Sighting', { adoption: 'auto' });
      expect(isOutcome(answer)).toBe(true);
      expect(answer).toMatchObject({ status: 'refused', why: 'failed' });
    } finally {
      schemas.installModules = install;
    }
  });

  it('puts a hint change through the customization path when the space has customized its hints', async () => {
    const store = mount();
    await flush();
    hints.set('Sighting', { classHint: 'Old words', propHints: {}, customized: true });
    expect(await store.updateRecordType('record-Sighting', { hint: 'New words' })).toBe(true);
    expect(hints.get('Sighting')?.classHint).toBe('New words');
    expect(await store.updateRecordType('record-Sighting', { hint: '  ' })).toBe(true);
    expect(hints.get('Sighting')?.classHint).toBe('');
  });

  it('leaves the customization path alone for a type whose hints are the declaration’s', async () => {
    const store = mount();
    await flush();
    expect(await store.updateRecordType('record-Sighting', { hint: 'New words' })).toBe(true);
    expect(hints.has('Sighting')).toBe(false);
  });

  it('starts a queued change from a newer published definition, not from the one it saved itself', async () => {
    const store = mount();
    await flush();
    let releaseFirst!: () => void;
    let releaseSecond!: () => void;
    gates.set('garden', new Promise<void>((resolve) => (releaseFirst = resolve)));
    const named = store.updateRecordType('record-Sighting', { label: 'Bird sighting' });
    const adopted = store.updateRecordType('record-Sighting', { adoption: 'auto' });
    await flush();
    gates.set('garden', new Promise<void>((resolve) => (releaseSecond = resolve)));
    setPorts({ schemas });
    await flush();
    // The full editor saves a new field while the metadata edit's reload is held: version 3.
    const current = models.get('garden')!.find((s) => s.name === 'Sighting')!;
    const manifest = structuredClone(current.manifest!);
    manifest.entities.Sighting.properties.note = { ...manifest.entities.Sighting.properties.title, required: false };
    models.set('garden', [{ ...current, version: current.version + 1, manifest }]);
    // The editor's reload publishes first; the metadata edit's own, superseded, publishes nothing after it.
    releaseSecond();
    await flush();
    releaseFirst();
    expect([await named, await adopted]).toEqual([true, true]);
    const stored = models.get('garden')!.find((s) => s.name === 'Sighting')!;
    expect(stored.manifest?.entities.Sighting.properties.note).toBeDefined();
    expect(stored.manifest?.entities.Sighting.adoption).toBe('auto');
  });

  it('refuses, and says so, a change queued in a space the person has left before its turn', async () => {
    const store = mount();
    await flush();
    const first = store.updateRecordType('record-Sighting', { label: 'Bird sighting' });
    const second = store.updateRecordType('record-Sighting', { adoption: 'auto' });
    // The first has begun saving (its turn starts a tick later); the person goes to another space.
    await Promise.resolve();
    setDataset(space('orchard'));
    expect(await first).toBe(true);
    expect(await second).toMatchObject({ status: 'refused' });
    expect(toasts).toContain(
      'error: That change to a kind was not saved, because you left its space first. Make it again there.',
    );
    const stored = models.get('garden')!.find((s) => s.name === 'Sighting')!;
    expect(stored.manifest?.entities.Sighting.display?.label).toBe('Bird sighting');
    expect('adoption' in stored.manifest!.entities.Sighting).toBe(false);
  });

  it('refuses a rule that is not one of the three, and a kind that does not stand', async () => {
    const store = mount();
    await flush();
    // Refused outcomes, so a template's `onRefused` runs and its `onSuccess` does not.
    const refusals = [
      await store.updateRecordType('record-Sighting', { adoption: 'sometimes' as never }),
      await store.updateRecordType('record-Lost', { adoption: 'never' }),
      await store.updateRecordType('record-Nowhere', { adoption: 'never' }),
    ];
    for (const answer of refusals) {
      expect(isOutcome(answer)).toBe(true);
      expect(answer).toMatchObject({ status: 'refused' });
    }
    expect(models.get('garden')!.find((s) => s.name === 'Sighting')!.version).toBe(1);
    expect(toasts.length).toBe(3);
  });

  it('offers generation only while the backend has a model', async () => {
    const store = mount();
    await flush();
    expect(store.aiAvailable()).toBe(false);
    llm = true;
    const second = mount();
    await flush();
    expect(second.aiAvailable()).toBe(true);
  });

  it('does not take a slow answer about a backend it has left', async () => {
    let answer!: (available: boolean) => void;
    const store = mount();
    setPorts({ schemas, languageModel: { available: () => new Promise<boolean>((r) => (answer = r)) } });
    await flush();
    setPorts({ schemas, languageModel: { available: async () => false } });
    await flush();
    answer(true);
    await flush();
    expect(store.aiAvailable()).toBe(false);
  });
});
