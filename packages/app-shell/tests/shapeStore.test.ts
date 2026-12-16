/**
 * shapeStore: the space's models read and adopted on a switch, the wizard's draft and its guards,
 * a save, and the hint editor.
 *
 * Plain store tests, run once under each engine (Solid, the test port, Vue). The backend is a
 * stand-in schema port that keeps models in a map and records what it installs.
 */
import type { EntityHintState, EntityManifest, StoredShape } from '@we/backend-shared';
import type { ReactivityPort, Setter } from '@we/reactivity';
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
  let setRevision: Setter<number>;
  /** The dataset store re-reading the space's schemas after a peer's write: it bumps its revision. */
  let revisions = 0;
  const announce = () => setRevision(++revisions);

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
    const [revision, writeRevision] = reactivity.signal(0);
    setRevision = writeRevision;
    revisions = 0;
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
            schemasRevision: revision,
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

  it('picks up a model that arrives after the space was opened, with no switch', async () => {
    const store = mount();
    await flush();
    expect(store.spaceDefined().map((s) => s.name)).toEqual(['Sighting', 'Lost']);

    // Another member installed a bundle: its model reaches this executor as synced links.
    models.set('garden', [
      ...models.get('garden')!,
      {
        id: 'record-Task',
        name: 'Task',
        description: '',
        icon: '',
        shapeId: 'we://shapes/task-uuid',
        version: 1,
        forkedFrom: '',
        manifest: manifestOf('Task'),
        editable: true,
      },
    ]);
    announce();
    await flush();

    expect(store.spaceDefined().map((s) => s.name)).toEqual(['Sighting', 'Lost', 'Task']);
    expect(installed).toContain('Task');
    expect(store.shapesLoaded()).toBe(true);
  });

  it('stays loaded while it reads a change, and reads once more for changes that land during the read', async () => {
    const store = mount();
    await flush();
    let release!: () => void;
    gates.set('garden', new Promise((r) => (release = r)));
    announce();
    await flush();
    // The models already on screen are not taken away while the new read is out.
    expect(store.shapesLoaded()).toBe(true);
    expect(store.spaceDefined().map((s) => s.name)).toContain('Sighting');

    models.set('garden', []);
    announce();
    announce();
    gates.delete('garden');
    release();
    await flush();
    expect(store.spaceDefined()).toEqual([]);
  });

  it('never applies a read for the space it left', async () => {
    const store = mount();
    await flush();
    let release!: () => void;
    gates.set('garden', new Promise((r) => (release = r)));
    announce();
    await flush();

    models.set('orchard', []);
    setDataset(space('orchard'));
    await flush();

    release();
    await flush();
    expect(store.spaceDefined()).toEqual([]);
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

  it('keeps the name pickers and the expanded rows in step with the draft', async () => {
    const store = mount();
    await flush();
    store.openRecordTypeEditor();
    store.addProperty();
    const [row] = store.draft()!.members;
    expect(store.expandedMembers()).toEqual([row.rowId]);
    store.setMemberField(row.rowId, 'name', 'title');
    store.commitDraft();
    expect(store.identityOptions()).toEqual([
      { label: 'None', value: 'none' },
      { label: 'title', value: row.rowId },
    ]);
    store.setDraftField('name', 'Book');
    expect(store.draftNameMember()).toBe(row.rowId);
    expect(store.nameOptions()[0].label).toBe('Work it out (title)');
    store.setInterpretable(true);
    expect(store.interpretationNeedsIdentity()).toBe(true);
    store.setIdentityMember(row.rowId);
    expect(store.interpretationNeedsIdentity()).toBe(false);
    store.removeMember(row.rowId);
    expect(store.draft()?.identityMember).toBe('');
    expect(store.expandedMembers()).toEqual([]);
  });

  it('saves a new model: installs it, stores it, enrols it, and reads the list again', async () => {
    const enrolled: string[] = [];
    const store = mount();
    store.provideInterpretationEnroller(async (entity) => void enrolled.push(entity));
    await flush();
    store.openRecordTypeEditor();
    store.setDraftField('name', 'Recipe');
    store.addProperty();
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

  it('refuses a name the space already uses, and says so', async () => {
    const store = mount();
    await flush();
    store.openRecordTypeEditor();
    store.setDraftField('name', 'Sighting');
    store.addProperty();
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
