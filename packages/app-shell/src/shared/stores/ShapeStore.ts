/**
 * ShapeStore — the models a space carries, and their editing surfaces.
 *
 * Owns three things:
 *
 * 1. **The adoption rail.** On every switch into a WE space, the space's models are read through its
 *    backend's `SchemaPort.shapes` (a `Shape` record per model by default), validated through the
 *    same gate module manifests pass (`validateManifest`, against core vocabulary + sibling shapes
 *    + foreign entities — `shapeViewsOf`), compiled and registered *for that dataset only*, and
 *    their schema installed into the space — after which
 *    `$query { entity: "<ShapeName>" }`, derived forms and extraction all work through machinery
 *    that already existed. Where each model is kept — a manifest document, or the backend's own
 *    schema read back as one — is the store's; everything here speaks in manifests.
 *
 * 2. **The shape wizard's draft.** Form state lives here rather than in `$localState` because the
 *    rows are structured, interdependent and validated as a whole (the `modelAdminStore.aiForm`
 *    precedent). Both authoring frontends — the structured editor and the LLM flow — fill this
 *    same draft; everything from the draft down is one code path.
 *
 * 3. **The hint editor.** Per-space tuning of interpretation hints, for core vocabulary (TaskBlock,
 *    EventBlock) and space shapes alike, through `SchemaPort.interpretationHints` — with the
 *    customized/reset lifecycle that decides whether release improvements still flow.
 *
 * Written against the reactivity port. The rules each job applies — which models stand, what may
 * be interpreted, what the generate button would do, what a hint editor opens on — are plain
 * functions beside it in `shared/shapes/`; this file decides when they are asked.
 */
import type { ModelDefinition } from '@we/agent-tools';
import {
  type Adoption,
  ADOPTIONS,
  type DatasetHandle,
  type EntityManifest,
  ModuleSchemasRefused,
  type ShapeInput,
  shapeNamespace,
  type ShapeStore as ShapeStorage,
  trace,
  validateManifest,
} from '@we/backend-shared';
import { createJsonShapeStore, getRegisteredEntityNames, Shape } from '@we/entities';
import { latest } from '@we/module-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';
import { type ActionOutcome, type BundleRecordType, refused } from '@we/schema-shared';

import { generateShapeDraft as runShapeGeneration, type ShapeGenerationTransport } from '../ai/shapeGeneration';
import { liveHostNames } from '../bundles/hostNames';
import { bundleTypeIri, requiredRecordTypeProblems, storedTypeIri } from '../bundles/requiredRecordTypes';
import { distinctSignal } from '../distinctSignal';
import { hostSlot } from '../hostSlot';
import { interpretationCandidatesOf } from '../kernels/recordCatalog';
import type { PlatformPort } from '../platform/port';
import {
  declaredHintsOf,
  type HintEditorState,
  hintEditorStateOf,
  hintEntitiesOf,
  type HintEntityView,
} from '../shapes/hintEditor';
import {
  additiveViolations,
  authoredFields,
  draftCopiedFrom,
  draftFromDefinition,
  draftMemberOfKind,
  draftToManifest,
  emptyShapeDraft,
  type GeneratedOutput,
  isFieldKind,
  manifestToDraft,
  type ShapeDraft,
  type ShapeDraftFieldKind,
  type ShapeDraftMember,
  storedNameOf,
  syncDerived,
} from '../shapes/shapeDraft';
import {
  draftHasWork,
  draftNameMemberOf,
  generatedOutputOf,
  type GenerateIntent,
  generateIntentOf,
  generationPrompt,
  landGeneratedFields,
} from '../shapes/shapeWizard';
import {
  CORE_CATALOG,
  knownEntityNames as knownEntityNamesOf,
  type RelationshipTargetOption,
  relationshipTargetOptions,
  shapeViewsOf,
  type SpaceShapeView,
} from '../shapes/spaceShapes';
import type { Toasts } from '../toasts';
import type { DatasetStore } from './DatasetStore';
import type { SessionStore } from './SessionStore';

/** What `ShapeStore.updateRecordType` may change: a key left out stays as it is. */
export interface RecordTypeChanges {
  label?: string;
  icon?: string;
  description?: string;
  hint?: string;
  adoption?: Adoption;
}

export interface ShapeStore {
  // State
  /** The models this space carries, adoption problems included. */
  spaceDefined: Accessor<SpaceShapeView[]>;
  /** The backend has answered for the current space — empty means "none", not "not asked yet". */
  shapesLoaded: Accessor<boolean>;
  /** The wizard's draft, null while the wizard is closed. */
  draft: Accessor<ShapeDraft | null>;
  /** The Shape record being edited, null when the draft is a new model. */
  editingId: Accessor<string | null>;
  /** Wizard-facing validation errors from the last save attempt. */
  draftErrors: Accessor<string[]>;
  /** A save is in flight. */
  savingDraft: Accessor<boolean>;
  /** AI generation is available — the agent has a Claude API key configured. */
  aiAvailable: Accessor<boolean>;
  /** A generation is in flight. */
  generating: Accessor<boolean>;
  /** Entities offering hint tuning here: core interpretable vocabulary plus this space's shapes. */
  hintableTypes: Accessor<HintEntityView[]>;
  /**
   * What an interpretation pass could write in a dataset that may not be the one on screen — the
   * candidacy `recordStore.interpretable` lists for the space on screen: its shapes and
   * its foreign classes read through the handle, so a call asking about its own space while
   * another is up narrows by the rule the live list does. Async — both are a read.
   *
   * `installed` names the foreign classes the dataset holds: present whether or not this session
   * has registered them, which the read deliberately does not.
   */
  interpretationCandidatesFor(dataset: DatasetHandle): Promise<{ candidates: string[]; installed: string[] }>;
  /** Options for the relationship target picker — `{ label, value }`, grouped and labelled. */
  relationshipTargets: Accessor<RelationshipTargetOption[]>;
  /**
   * The row id of the field that will name a record of the open draft — the one chosen (its "Its
   * name" tag), or else the one worked out from the fields. Empty when no field qualifies.
   */
  draftNameMember: Accessor<string>;
  /** The hint editor's state, null while closed. */
  hintEditor: Accessor<HintEditorState | null>;
  /** The hint editor is loading or saving. */
  hintBusy: Accessor<boolean>;
  /**
   * SpaceStore supplies "add this model to the space's default interpretation targets".
   *
   * Lent rather than read, because SpaceStore owns the `Space` record and is built *after* this
   * store.
   *
   * Used on save and nowhere else, which is what makes the imported case behave: a shape that
   * arrives already marked extractable — copied, forked, synced from a peer — becomes a *candidate*
   * this space can switch on, not a target that starts writing into it unasked.
   */
  provideInterpretationEnroller: (enrol: (entity: string) => Promise<void>) => () => void;

  // Actions — wizard
  /** Open the wizard: empty for a new model, or pre-filled from a stored shape's definition. */
  openRecordTypeEditor: (shapeRecordId?: string) => void;
  cancelWizard: () => void;
  /** Set a top-level draft field: 'name' | 'description' | 'icon' | 'classHint'. */
  setDraftField: (field: 'name' | 'description' | 'icon' | 'classHint', value: string) => void;
  /**
   * Name the draft in plain words ("Book recommendation"). On a new kind the stored name follows
   * (`BookRecommendation`) until somebody sets that by hand; an existing kind's stored name is fixed,
   * so only what people read changes.
   */
  setDraftLabel: (words: string) => void;
  /**
   * Where the wizard is: `start` asks what the kind is and offers the ways in (describe it, start
   * from one already here, or pick its first field); `fill` is the field list. A stored kind opens
   * on `fill`.
   */
  draftStage: Accessor<'start' | 'fill'>;
  /**
   * Leave the start: `blank` with nothing added, `describe` to have the fields suggested from the
   * name and description, or a field kind to open with one field of it.
   */
  startDraft: (door: 'blank' | 'describe' | ShapeDraftFieldKind) => void;
  /** Leave the start with the fields of a kind already in this space (by its record id). */
  startDraftFrom: (shapeRecordId: string) => void;
  /** Add a field of a kind and open it. */
  addField: (kind: ShapeDraftFieldKind) => void;
  /** Choose which member is the interpretation dedup key; 'none' (or '') clears it. */
  setIdentityMember: (rowId: string) => void;
  /**
   * Choose which member names an instance; 'none' (or '') returns it to being worked out.
   *
   * Deliberately a second picker rather than a reuse of the identity one: a dedup key may be a
   * composite nobody would recognise (an event's is its title and day glued together), and a name
   * is what a card, a graph caption and a drag chip all show.
   */
  setNameMember: (rowId: string) => void;
  /**
   * Whether an AI extraction pass may write instances of the open draft — its own action rather
   * than a `setDraftField` case because the value is a boolean and the field takes strings.
   */
  setInterpretable: (on: boolean) => void;
  removeMember: (rowId: string) => void;
  /** Set one field of one member row; `options` accepts a comma-separated string. */
  setMemberField: (rowId: string, field: keyof ShapeDraftMember, value: string | boolean) => void;
  /** Apply a drag-reorder from the row ids in their new order. */
  reorderMembers: (rowIds: string[]) => void;
  /**
   * Each member's default-value picker entries, keyed by row.
   *
   * Read with `$find` on `rowId` rather than off `$member` itself: the row object is deliberately
   * mutated in place while typing (so the input keeps focus), which means anything hanging off it
   * cannot be reactive. Reading through the store is, so the picker follows the values as they are
   * committed without the row having to re-render.
   */
  memberOptions: Accessor<{ rowId: string; options: { label: string; value: string }[] }[]>;
  /** Row ids whose detail panel is open — hints, defaults and options live behind it. */
  expandedMembers: Accessor<string[]>;
  /** Open or close one member's detail panel. */
  toggleMemberExpanded: (rowId: string) => void;
  /**
   * Publish in-place edits to the draft signal.
   *
   * Typed fields are mutated without touching the signal so the input keeps focus, which leaves
   * anything *derived* from them stale — the default picker for a `select` reads the options being
   * typed a field away. Call this where an edit is finished (a blur) rather than on every keystroke.
   */
  commitDraft: () => void;
  /** Replace the whole draft — the LLM flow's entry point into the shared review path. */
  replaceDraft: (draft: ShapeDraft) => void;
  /**
   * Generate a draft from a plain-language description and land it in the open wizard for review.
   * Never adopts anything itself: generation proposes, the human saves.
   */
  /**
   * Generate a whole draft from free prose — every field, name and hints included. No wizard
   * control is wired to this any more (the typed route is {@link generateFields}); it stays
   * because it is the engine a spoken route needs: transcription in, the same review form out.
   */
  generateShapeDraft: (description: string) => Promise<void>;
  /**
   * Generate the draft's members from what its author already wrote — name, description, AI hint.
   * The complement of {@link generateShapeDraft}: that flow starts from prose and replaces the
   * whole draft; this one respects the fields the author typed and fills in the structure.
   */
  generateFields: () => Promise<void>;
  /**
   * What the generate button would do right now — label it from this, and disable it on 'none'.
   *
   * 'generate' and 'regenerate' run immediately; 'replace' would discard hand-written rows, so it
   * raises {@link confirmReplaceFields} instead. Route the button through
   * {@link requestGenerateFields}, which makes that choice itself.
   */
  generateIntent: Accessor<GenerateIntent>;
  /** Generate, or ask first when the click would discard work. The button's own entry point. */
  requestGenerateFields: () => void;
  /** Whether the "replace the fields below?" confirmation is showing. */
  confirmReplaceFields: Accessor<boolean>;
  /** Dismiss that confirmation, keeping the fields as they are. */
  cancelReplaceFields: () => void;
  /**
   * Close the wizard, asking first when there is work to lose.
   *
   * Wired to the modal's own `close`, so a click on the backdrop goes through it too — that being
   * the way a half-written model actually got thrown away.
   */
  requestCloseWizard: () => void;
  /** Whether the "discard this?" confirmation is showing. */
  confirmDiscard: Accessor<boolean>;
  /** Keep editing — dismiss the confirmation without closing. */
  cancelDiscard: () => void;
  /** Validate, store and adopt the draft. Errors land in `draftErrors`; success closes the wizard. */
  saveShapeDraft: () => Promise<void>;
  /**
   * Define a new kind of record in the space on screen, from a plain definition rather than the
   * wizard's draft — what the assistant's `define_model` calls. The same checks and the same save
   * as the wizard's; answers the model's name, and throws with the reasons where it cannot.
   */
  defineModel: (definition: ModelDefinition) => Promise<string>;
  /**
   * Add fields and links to a kind this space defined, answering its name. Adding only: what is there
   * is how the records already made are found, so nothing is renamed, retyped or taken away.
   */
  extendModel: (definition: ModelDefinition) => Promise<string>;
  /**
   * Write record types a bundle brings into a space — the one on screen, or the joined dataset
   * `datasetId` names — and adopt them, skipping any the space already has under the same IRI.
   * `required` is what the bundle's templates name by IRI and do not bring (`meta.requires.recordTypes`):
   * a space that does not hold each under its name is refused before anything is written. Resolves
   * with why each could not be added (empty when all were). The caller decides who may: this is
   * wiring, not template API.
   */
  addRecordTypes: (
    bundleId: string,
    types: readonly BundleRecordType[],
    datasetId?: string,
    required?: Readonly<Record<string, string>>,
  ) => Promise<string[]>;
  /** Delete a shape record. Its installed shape and data remain in the space (uninstall semantics are deliberate). */
  deleteRecordType: (shapeRecordId: string) => Promise<void>;

  /**
   * Change what a record type of the space says about itself, without opening its editor: what a
   * person reads it as (`label`), its `icon`, its `description`, the words a pass reading a
   * conversation is told about it (`hint`), and what that pass does with one it finds (`adoption`:
   * `ask`, `auto` or `never`). A key left out stays as it is; an empty `label` or `hint` takes the
   * words away. The fields, the name and the predicates are not touched. Raises the shape's version.
   * Resolves `true` when the shape was written, and a refused outcome when it was not (a shape this
   * host cannot write back, one that is not the space's, an invalid word, a backend that failed) —
   * the reason is toasted, and a template's `onRefused` runs where its `onSuccess` does not.
   */
  updateRecordType: (shapeRecordId: string, changes: RecordTypeChanges) => Promise<true | ActionOutcome>;

  // Actions — hints
  openRecordTypeHints: (entity: string) => Promise<void>;
  closeHintEditor: () => void;
  /**
   * Whether the open hint editor holds unsaved edits — what a discard guard reads.
   *
   * A store rather than a `$localState` expression, because the rows come from the model's
   * declaration and the draft is held here with them: a schema has no set of local names it could
   * test. A record form, whose values a template holds in one object local, asks the same question
   * with `recordFormChanged` instead.
   */
  hintEditorDirty: () => boolean;
  /** key is 'class' for the class hint, or a property's name. */
  setHintDraft: (key: string, value: string) => void;
  saveHintEditor: () => Promise<void>;
  /** Back to the declaration's hints; release improvements flow again. */
  resetHintEditor: () => Promise<void>;
}

/** What the shape store reads of the dataset store: the space on screen, and the classes it already had. */
export type ShapeDatasets = Pick<
  DatasetStore,
  'currentDataset' | 'isWeSpace' | 'currentDatasetEntities' | 'currentDatasetEntitiesLoaded' | 'datasets'
>;

export interface ShapeStoreDeps {
  reactivity: ReactivityPort;
  toasts: Pick<Toasts, 'success' | 'error'>;
  sessionStore: Pick<SessionStore, 'backendPorts'>;
  datasetStore: ShapeDatasets;
  /** The clock loads are traced on, and a new model's id. */
  platform: Pick<PlatformPort, 'elapsed' | 'randomId'>;
}

export function createShapeStore(deps: ShapeStoreDeps): ShapeStore {
  const { reactivity, toasts, platform } = deps;
  const { memo, effect, untrack, batch, onCleanup } = reactivity;
  const session = deps.sessionStore;
  const datasetStore = deps.datasetStore;
  // Every write skips a value the signal already holds, so a reader wakes only for a change.
  const signal = <T>(initial: T) => distinctSignal(reactivity, initial);

  const [loadedShapes, setLoadedShapes] = signal<SpaceShapeView[]>([]);
  const [shapesDone, setShapesDone] = signal(false);
  /*
    The dataset the shapes above were read for. Every read of them goes through it: the list and
    "loaded" belong to the space they were read in, and a switch makes them the old space's at once.
    Without it they stayed the last space's until the new read began — and whichever ran first after
    a switch, a query or the effect that starts that read, decided whether a template asked the new
    space for the old space's models (four "Model … is not available in this dataset" toasts on
    joining a space from a space with conversation classes). The dataset store keys its entities the
    same way (`entitiesReadFor`).
  */
  const [shapesReadFor, setShapesReadFor] = signal<string | null>(null);
  const NO_SHAPES: SpaceShapeView[] = [];
  const readForCurrent = () => shapesReadFor() === (datasetStore.currentDataset()?.id ?? null);
  const spaceDefined = memo<SpaceShapeView[]>(() => (readForCurrent() ? loadedShapes() : NO_SHAPES));
  const shapesLoaded = memo(() => shapesDone() && readForCurrent());
  /** Publish what a load found, for the dataset it was read in. */
  const setSpaceShapes = (views: SpaceShapeView[], uuid: string | undefined) =>
    batch(() => {
      setLoadedShapes(views);
      setShapesReadFor(uuid ?? null);
    });
  const setShapesLoaded = setShapesDone;
  const [shapeDraft, setShapeDraft] = signal<ShapeDraft | null>(null);
  const [draftStage, setDraftStage] = signal<'start' | 'fill'>('fill');
  /**
   * The stored name was set by hand, so the plain-words name no longer writes it. A plain variable:
   * nothing draws from it, and it is read only when the plain-words name changes.
   */
  let storedNameSet = false;

  /**
   * The draft as it was when the wizard opened, serialised — for the discard guard on an *edit*.
   *
   * A plain variable rather than a signal: nothing renders from it, and it is read once, at the
   * moment somebody tries to close. Null for a new model, which has no "before" to compare with.
   */
  let openedDraft: string | null = null;
  const [editingShapeId, setEditingShapeId] = signal<string | null>(null);
  const [draftErrors, setDraftErrors] = signal<string[]>([]);
  const [savingDraft, setSavingShape] = signal(false);
  const [hintEditor, setHintEditor] = signal<HintEditorState | null>(null);

  /** The hint editor as it was when it opened, serialised — see `hintEditorDirty`. */
  let openedHints: string | null = null;
  const [hintBusy, setHintBusy] = signal(false);
  const [generating, setGenerating] = signal(false);
  const [expandedMembers, setExpandedMembers] = signal<string[]>([]);
  const [confirmDiscard, setConfirmDiscard] = signal(false);
  const [confirmReplaceFields, setConfirmReplaceFields] = signal(false);
  /**
   * What generation last put into the draft, or null if it never has: its own words for each
   * top-level field it answered (empty where the author's own survived), and a signature of the rows.
   *
   * This is what separates the author's intent from the machine's output, and both halves of the
   * generate flow turn on it. The rows decide whether a re-run is "try again" or "throw away what I
   * wrote". The words decide what a re-run is even *about*: prompting with a description generation
   * wrote itself feeds the last answer back in as though it were a request, which is how renaming a
   * model and pressing Regenerate returned something half about the old subject.
   */
  const [lastGenerated, setLastGenerated] = signal<GeneratedOutput | null>(null);

  const memberOptions = memo(() =>
    (shapeDraft()?.members ?? []).map((m) => ({ rowId: m.rowId, options: m.defaultOptions })),
  );

  /*
    The backend's own model — the node the community runs on, same as transcription, extraction and
    the template editor. There was a fallback to an Anthropic key the agent had pasted into the
    editor; nothing has set that key since the editor moved onto the backend's model.
  */
  const [aiAvailable, setBackendLlm] = signal(false);
  effect(() => {
    const port = session.backendPorts()?.languageModel;
    if (!port) {
      setBackendLlm(false);
      return;
    }
    // Only the backend still connected answers: a slow answer from the one before it would say
    // whether a model is there on a node this session has left.
    let asking = true;
    onCleanup(() => (asking = false));
    void port
      .available()
      .then((available) => asking && setBackendLlm(available))
      .catch(() => asking && setBackendLlm(false));
  });

  /** The transport a generation should run on right now, or null while the backend has no model. */
  function generationTransport(): ShapeGenerationTransport | null {
    const port = session.backendPorts()?.languageModel;
    return aiAvailable() && port ? { kind: 'backend', port } : null;
  }

  /*
    Filled in by SpaceStore, which owns the `Space` record and is built after this store — see
    `provideInterpretationEnroller`. Unset until it does, and a save before then simply does not enrol.
  */
  const interpretationEnroller = hostSlot<(entity: string) => Promise<void>>();

  const schemas = () => session.backendPorts()?.schemas;
  const handle = () => datasetStore.currentDataset()?.handle;
  /** Where this backend keeps the space's models: its own store, or a `Shape` record each. */
  const jsonShapes = createJsonShapeStore(async (dataset) => {
    await schemas()?.ensure(dataset, Shape);
  });
  const storage = (): ShapeStorage => schemas()?.shapes ?? jsonShapes;

  const hintableTypes = memo<HintEntityView[]>(() => hintEntitiesOf(spaceDefined()));

  /*
    The same rule read through a handle rather than the signals a switch fills — SpaceStore's
    off-screen collection reads ask about the collection's own dataset, which may not be the one
    on screen. Its shapes are listed and validated as `loadShapes` validates them — a manifest
    that could not stand is no candidate — and `foreignEntries` answers the classes it already
    had. The read is the pure one: `foreignSchemas` *registers* what it finds, which on some
    backends replaces the dataset's registry of synthesised classes — adopted shapes' compiled
    classes included — and an ask about a dataset nobody is adopting into must not take its classes
    apart as the price of asking.
  */
  async function interpretationCandidatesFor(
    dataset: DatasetHandle,
  ): Promise<{ candidates: string[]; installed: string[] }> {
    // `loadShapes` publishes no adopted shapes for a dataset that is not a WE space, so neither
    // does this: a stored shape document there is no candidate on screen and none off it. The
    // foreign read still answers a stored shape's class, though, so its name is kept out of the
    // foreign candidates instead of being offered as though the space had brought it.
    const weSpace = (await schemas()?.hasCoreSchema(dataset)) === true;
    const [stored, allForeign] = await Promise.all([
      storage().list(dataset),
      schemas()?.foreignEntries(dataset) ?? Promise.resolve([]),
    ]);
    const records = weSpace ? stored : [];
    const storedNames = new Set(stored.map((record) => record.name));
    const foreign = weSpace ? allForeign : allForeign.filter((m) => !storedNames.has(m.name));
    const shapes = shapeViewsOf(
      records,
      foreign.map((m) => m.name),
    );
    return {
      candidates: interpretationCandidatesOf(CORE_CATALOG, shapes, foreign, getRegisteredEntityNames()).candidates,
      installed: allForeign.map((m) => m.name),
    };
  }

  const relationshipTargets = memo<RelationshipTargetOption[]>(() =>
    relationshipTargetOptions(spaceDefined(), datasetStore.currentDatasetEntities()),
  );

  const draftNameMember = memo<string>(() => draftNameMemberOf(shapeDraft()));

  /** Entity names a shape may legitimately reference: core + foreign + this space's other shapes. */
  const knownEntityNames = (excludeShapeRecordId?: string) =>
    knownEntityNamesOf(spaceDefined(), datasetStore.currentDatasetEntities(), excludeShapeRecordId);

  // ── The adoption rail ─────────────────────────────────────────────────────────

  /**
   * Compile a stored model and install its schema into the space.
   *
   * Every class the model declares goes in one install, which the backend takes or refuses whole: a
   * refused model leaves none of its classes behind. Rejects with the backend's reason.
   *
   * `install: false` declares the runtime classes only, for a model whose stored schema says more
   * than its manifest can (`StoredShape.editable` false): the stored shape is already registered —
   * it is where the manifest was read from — and installing the compiled one would write the
   * reduced schema over it.
   */
  async function adoptShape(shape: ShapeInput, dataset = handle(), install = true): Promise<void> {
    const ports = schemas();
    if (!ports || !dataset) return;
    const view = { name: shape.name, shapeId: shape.shapeId.replace('we://shapes/', '') };
    const manifest = shape.manifest;
    const started = platform.elapsed();
    const classes = ports.declareInDataset(dataset, manifest, {
      moduleId: `shape/${view.shapeId}`,
      namespace: shapeNamespace(shape.shapeId),
    });
    const declared = platform.elapsed();
    try {
      if (install) await ports.installModules(dataset, Object.values(classes));
    } catch (err) {
      // The model is the only module in the call, so the refusal's reason is the model's.
      if (err instanceof ModuleSchemasRefused) throw new Error(err.refused.map((r) => r.reason).join('; '));
      throw err;
    }
    trace('shapes', 'adopt', {
      name: view.name,
      classes: Object.keys(classes).length,
      declareMs: Math.round(declared - started),
      ensureMs: Math.round(platform.elapsed() - declared),
    });
  }

  /** The newest `loadShapes` — see `current` inside it. */
  const shapesLoad = latest();

  async function loadShapes(): Promise<void> {
    const ports = schemas();
    const dataset = handle();
    const uuid = datasetStore.currentDataset()?.id;
    // Only the newest load publishes. Saving a model reloads while an earlier load can still be
    // adopting, and that one finishing first showed the older list and called it whole.
    const loadIsLatest = shapesLoad.begin();
    const current = () => loadIsLatest() && untrack(datasetStore.currentDataset)?.id === uuid;
    if (!ports || !dataset || !datasetStore.isWeSpace()) {
      batch(() => {
        setSpaceShapes([], uuid);
        setShapesLoaded(true);
      });
      return;
    }
    setShapesLoaded(false);
    const started = platform.elapsed();
    let step = started;
    const lap = () => {
      const now = platform.elapsed();
      const ms = Math.round(now - step);
      step = now;
      return ms;
    };
    try {
      const records = await storage().list(dataset);
      trace('shapes', 'records', { space: uuid, count: records.length, ms: lap() });
      if (!current()) return; // navigated away, or reloaded, while loading

      const views = shapeViewsOf(
        records,
        untrack(datasetStore.currentDatasetEntities).map((m) => m.name),
      );
      trace('shapes', 'validated', { space: uuid, ms: lap() });
      const adopted = new Set<string>();
      for (const view of views) {
        if (!view.manifest || view.problems.length || adopted.has(view.name)) continue;
        adopted.add(view.name);
        try {
          await adoptShape({ ...view, manifest: view.manifest }, dataset, view.editable);
        } catch (err) {
          view.problems = [`adoption failed: ${err instanceof Error ? err.message : String(err)}`];
        }
      }
      trace('shapes', 'ready', {
        space: uuid,
        models: adopted.size,
        adoptMs: lap(),
        totalMs: Math.round(platform.elapsed() - started),
        sincePageStartMs: Math.round(platform.elapsed()),
      });
      if (current()) setSpaceShapes(views, uuid);
    } catch (err) {
      console.error('ShapeStore: loading space shapes failed', err);
      if (current()) setSpaceShapes([], uuid);
    } finally {
      if (current()) setShapesLoaded(true);
    }
  }

  effect(() => {
    // Re-runs on every dataset switch, when the space's WE-ness settles, and on a new backend.
    const dataset = datasetStore.currentDataset();
    void datasetStore.isWeSpace();
    void session.backendPorts();
    /*
      And not before the space's own classes have been read. A model is checked against them (a
      relation to the space's `Message`), and the list of them is emptied on a switch rather than left
      as the last space's. Checked before it arrived, a valid model failed as naming an unknown class,
      was not adopted, and nothing checked it again. Until then the space's models read as not loaded,
      so a query over them waits.
    */
    if (dataset && !datasetStore.currentDatasetEntitiesLoaded()) return;
    untrack(() => void loadShapes());
  });

  // ── Wizard actions ────────────────────────────────────────────────────────────

  function openRecordTypeEditor(shapeRecordId?: string): void {
    // A schema $invoke with no declared args passes the DOM event as the first argument, so
    // anything but a real id means "new model" — without this, the New button arrived carrying a
    // MouseEvent and the wizard refused to open.
    const recordId = typeof shapeRecordId === 'string' && shapeRecordId ? shapeRecordId : undefined;
    if (!recordId) {
      const draft = emptyShapeDraft();
      // A new model starts from nothing, and the field tests below are what judge it — no snapshot.
      openedDraft = null;
      // Batched: two separate writes mount the wizard with nothing expanded and then expand it, so
      // the starter row played its opening animation every time the modal was opened. Together they
      // are one update, and the row is simply open from the first frame.
      storedNameSet = false;
      batch(() => {
        resetGenerationState();
        setEditingShapeId(null);
        setDraftStage('start');
        setShapeDraft(draft);
        // The one starter row opens: it is about to be filled in.
        setExpandedMembers(draft.members.map((m) => m.rowId));
      });
      return;
    }
    const view = untrack(spaceDefined).find((s) => s.id === recordId);
    if (!view?.manifest) {
      resetGenerationState();
      toasts.error('This shape has no readable definition to edit.');
      return;
    }
    const draft = manifestToDraft(view.name, view.manifest, { description: view.description, icon: view.icon });
    // What it looked like on open, so the guard can ask whether anything actually changed. See
    // `draftHasWork`.
    openedDraft = JSON.stringify(draft);
    batch(() => {
      resetGenerationState();
      setEditingShapeId(recordId);
      setDraftStage('fill');
      setShapeDraft(draft);
      // A stored model opens collapsed — the list is there to be read before it is edited.
      setExpandedMembers([]);
    });
  }

  /**
   * What opening the wizard clears, whatever it opens on: the last save's errors, and the record of
   * what generation wrote — nothing in a freshly opened draft was generated yet, so every word in it
   * is the author's, including a stored model's own description.
   */
  function resetGenerationState(): void {
    setDraftErrors([]);
    setLastGenerated(null);
    setConfirmReplaceFields(false);
  }

  function requestCloseWizard(): void {
    // Evaluated on the click rather than memoised: rows are mutated in place without touching the
    // signal (see the note below `cancelWizard`), so nothing would notify a memo.
    const work = untrack(() => draftHasWork(shapeDraft(), editingShapeId() ? { opened: openedDraft } : null));
    if (work) setConfirmDiscard(true);
    else cancelWizard();
  }

  function cancelDiscard(): void {
    setConfirmDiscard(false);
  }

  function cancelWizard(): void {
    batch(() => {
      setConfirmDiscard(false);
      setConfirmReplaceFields(false);
      setShapeDraft(null);
      setEditingShapeId(null);
      setDraftErrors([]);
      setExpandedMembers([]);
      setLastGenerated(null);
    });
  }

  /*
    Typed-input edits mutate the draft IN PLACE, deliberately without touching the signal.

    The renderer keys $each rows by object reference and captures context refs as plain values, so
    replacing the draft (or a row) on every keystroke remounts the very input being typed in — the
    caret drops after each character. Nothing needs the re-render: the DOM already shows the typed
    text, and save() reads the mutated draft. Reactivity is reserved for edits that change what a
    row *renders* (type, switches, reference target) and for structural edits (add/remove rows),
    which replace objects and accept the remount — there is no caret to lose in a select.
  */
  function setDraftField(field: 'name' | 'description' | 'icon' | 'classHint', value: string): void {
    const draft = untrack(shapeDraft);
    /*
      Published, not mutated in place. In-place mutation is the *member rows'* concession — they
      live in an $each keyed by object identity, where replacing a row remounts it and drops input
      focus. These fields are ordinary controlled inputs outside any keyed loop, and mutating
      silently left every reactive reader stale: the generate button stayed disabled after a name
      was typed, then enabled when adding a row happened to republish the signal.
    */
    if (!draft) return;
    if (field === 'name') storedNameSet = true;
    setShapeDraft({ ...draft, [field]: value });
  }

  function setDraftLabel(words: string): void {
    const draft = untrack(shapeDraft);
    if (!draft) return;
    const derived = untrack(editingShapeId) || storedNameSet ? draft.name : storedNameOf(words);
    // A label only where it says something the stored name does not: "Venue" stored as `Venue`
    // needs none, and one kept anyway would outlive a later rename of the stored name.
    const label = words.trim() && words.trim() !== derived ? words : '';
    setShapeDraft({ ...draft, name: derived, label });
  }

  function startDraft(door: 'blank' | 'describe' | ShapeDraftFieldKind): void {
    const draft = untrack(shapeDraft);
    if (!draft) return;
    if (door === 'describe') {
      setDraftStage('fill');
      requestGenerateFields();
      return;
    }
    batch(() => {
      setDraftStage('fill');
      if (isFieldKind(door)) {
        const row = draftMemberOfKind(door);
        setShapeDraft({ ...draft, members: [...draft.members, row] });
        setExpandedMembers([row.rowId]);
      }
    });
  }

  function startDraftFrom(shapeRecordId: string): void {
    const draft = untrack(shapeDraft);
    const view = untrack(spaceDefined).find((s) => s.id === shapeRecordId);
    if (!draft || !view?.manifest) return;
    const source = manifestToDraft(view.name, view.manifest, { description: view.description, icon: view.icon });
    batch(() => {
      setDraftStage('fill');
      setShapeDraft(draftCopiedFrom(draft, source));
      setExpandedMembers([]);
    });
  }

  function addField(kind: ShapeDraftFieldKind): void {
    if (isFieldKind(kind)) appendMember(draftMemberOfKind(kind));
  }

  function setIdentityMember(rowId: string): void {
    const draft = untrack(shapeDraft);
    // '' is the "None" option, and the only way to clear it.
    if (draft) setShapeDraft({ ...draft, identityMember: rowId === 'none' ? '' : rowId });
  }

  function setNameMember(rowId: string): void {
    const draft = untrack(shapeDraft);
    // 'none' here is "work it out" rather than "there isn't one": the name is then worked out (`draftNameMember`).
    if (draft) setShapeDraft({ ...draft, nameMember: rowId === 'none' ? '' : rowId });
  }

  function setInterpretable(on: boolean): void {
    const draft = untrack(shapeDraft);
    if (draft) setShapeDraft({ ...draft, extractable: on });
  }

  /** Append a row and open it — you added it in order to fill it in. */
  function appendMember(row: ShapeDraftMember): void {
    const draft = untrack(shapeDraft);
    if (!draft) return;
    batch(() => {
      setShapeDraft({ ...draft, members: [...draft.members, row] });
      setExpandedMembers([...untrack(expandedMembers), row.rowId]);
    });
  }

  function toggleMemberExpanded(rowId: string): void {
    const open = untrack(expandedMembers);
    setExpandedMembers(open.includes(rowId) ? open.filter((id) => id !== rowId) : [...open, rowId]);
  }

  function commitDraft(): void {
    const draft = untrack(shapeDraft);
    if (draft) setShapeDraft({ ...draft });
  }

  function removeMember(rowId: string): void {
    const draft = untrack(shapeDraft);
    if (!draft) return;
    batch(() => {
      setShapeDraft({
        ...draft,
        members: draft.members.filter((m) => m.rowId !== rowId),
        // A dangling identity would be refused at save with an error about a row that is no longer
        // on screen, which reads as a bug rather than a consequence. Same for the naming property.
        identityMember: draft.identityMember === rowId ? '' : draft.identityMember,
        nameMember: draft.nameMember === rowId ? '' : draft.nameMember,
      });
      setExpandedMembers(untrack(expandedMembers).filter((id) => id !== rowId));
    });
  }

  /** Member fields edited by typing — updated in place so the input keeps focus (see note above). */
  const TYPED_MEMBER_FIELDS: ReadonlySet<keyof ShapeDraftMember> = new Set(['name', 'hint', 'defaultValue', 'options']);

  function setMemberField(rowId: string, field: keyof ShapeDraftMember, value: string | boolean | number): void {
    const draft = untrack(shapeDraft);
    const row = draft?.members.find((m) => m.rowId === rowId);
    if (!draft || !row) return;
    // `we-number-input` reports a number where the draft holds text — every default is stored as
    // typed and coerced once, at lowering, by the property's declared type.
    const next = typeof value === 'number' ? String(value) : value;

    if (TYPED_MEMBER_FIELDS.has(field)) {
      (row as unknown as Record<string, unknown>)[field] = next;
      // Options are typed in place like any other text, but the default picker is built from them,
      // so the derived list is kept in step here and published on blur (see `commitDraft`).
      if (field === 'options') syncDerived(row);
      return;
    }
    // Discrete fields change what the row renders (conditional inputs), so this path replaces the
    // row to trigger it — the spread carries any silently-mutated text along.
    setShapeDraft({
      ...draft,
      members: draft.members.map((m) => (m.rowId === rowId ? syncDerived({ ...m, [field]: next }) : m)),
    });
  }

  /**
   * Apply a drag-reorder, given the row ids in their new order (what `we-sortable` reports).
   *
   * Order is not cosmetic: it is the declaration order the stored manifest carries, and it will be
   * the field order of the derived creation form. Ids the event does not mention keep their relative
   * position at the end, so a partial or stale report can never drop a row.
   */
  function reorderMembers(rowIds: string[]): void {
    const draft = untrack(shapeDraft);
    if (!draft || !Array.isArray(rowIds)) return;
    const byId = new Map(draft.members.map((m) => [m.rowId, m]));
    const ordered = rowIds.map((id) => byId.get(id)).filter((m): m is ShapeDraftMember => Boolean(m));
    const missing = draft.members.filter((m) => !rowIds.includes(m.rowId));
    setShapeDraft({ ...draft, members: [...ordered, ...missing] });
  }

  function replaceDraft(draft: ShapeDraft): void {
    batch(() => {
      setShapeDraft(draft);
      setDraftErrors([]);
    });
  }

  /** Ask for a draft, with what the space already names, and land it through `land`. */
  async function generate(prompt: string, failure: string, land: (generated: ShapeDraft) => void): Promise<void> {
    const transport = untrack(generationTransport);
    if (!transport) return;
    batch(() => {
      setGenerating(true);
      setDraftErrors([]);
    });
    try {
      const { draft, remainingProblems } = await untrack(() =>
        runShapeGeneration(prompt, {
          transport,
          existingEntities: knownEntityNames(editingShapeId() ?? undefined),
          referenceTargets: relationshipTargets().map((t) => t.value),
        }),
      );
      batch(() => {
        land(draft);
        if (remainingProblems.length) setDraftErrors(remainingProblems);
      });
    } catch (err) {
      console.error(`ShapeStore: ${failure} failed`, err);
      setDraftErrors([`Generation failed: ${err instanceof Error ? err.message : String(err)}`]);
    } finally {
      setGenerating(false);
    }
  }

  async function generateShapeDraft(description: string): Promise<void> {
    if (!untrack(generationTransport) || !description.trim()) return;
    // Editing keeps the record's name and predicates — generation only replaces a NEW draft
    // wholesale; on an edit it would orphan storage keys, so it is offered only for new models.
    await generate(description, 'shape generation', (draft) => {
      replaceDraft(draft);
      // Closed, like the typed route: a collapsed row shows its hint, so what was generated can
      // be read without every card standing open.
      setExpandedMembers([]);
      // Every word of it is the machine's — this route replaces the draft outright, so there is
      // no authored field to protect from the next run.
      setLastGenerated(generatedOutputOf(draft));
    });
  }

  const generateIntent = memo<GenerateIntent>(() => generateIntentOf(shapeDraft(), lastGenerated()));

  /**
   * The button's own entry point: generate now, or ask first when the click would discard work.
   *
   * The question is asked here rather than in the template because only the store can tell a
   * proposal nobody has touched from rows somebody typed — and asking about the former would train
   * the answer out of anyone before they met the latter.
   */
  function requestGenerateFields(): void {
    // Computed fresh rather than read from the memo: member rows mutate in place (the focus
    // concession), so the memo can be a keystroke stale.
    if (untrack(() => generateIntentOf(shapeDraft(), lastGenerated())) === 'replace') setConfirmReplaceFields(true);
    else void generateFields();
  }

  function cancelReplaceFields(): void {
    setConfirmReplaceFields(false);
  }

  async function generateFields(): Promise<void> {
    const draft = untrack(shapeDraft);
    // Computed fresh rather than read from the memo, as above — and a stale intent here decides
    // whether rows somebody just typed are replaced without asking.
    if (!draft || !untrack(generationTransport) || generateIntentOf(draft, untrack(lastGenerated)) === 'none') return;
    setConfirmReplaceFields(false);
    const authored = authoredFields(draft, untrack(lastGenerated));
    await generate(generationPrompt(draft, authored), 'field generation', (generated) => {
      const current = untrack(shapeDraft);
      if (!current) return;
      const landed = landGeneratedFields(current, generated, authored);
      replaceDraft(landed.draft);
      // Left closed: a collapsed row shows its hint, so the generated hints can be read without
      // eight expanded cards standing between the author and the Save button.
      setExpandedMembers([]);
      setLastGenerated(landed.last);
    });
  }

  /**
   * Validate, store and adopt a draft — the wizard's save and the assistant's `define_model` alike,
   * so a kind of record an agent defines meets exactly the rules one a person defines does. Answers
   * the model's name, or why it could not be saved (and which rows the reasons are about).
   */
  async function storeDraft(
    draft: ShapeDraft,
    dataset: DatasetHandle,
    existing: SpaceShapeView | undefined,
    known: string[],
  ): Promise<{ ok: true; name: string } | { ok: false; errors: string[]; rows?: string[] }> {
    const shapeUuid = existing?.shapeId.replace('we://shapes/', '') || platform.randomId();
    const lowered = draftToManifest(draft, shapeUuid);
    if (!lowered.ok) return { ok: false, errors: lowered.errors, rows: lowered.rows };
    const entityName = Object.keys(lowered.manifest.entities)[0];
    if (!existing && known.includes(entityName)) {
      return { ok: false, errors: [`"${entityName}" already names a shape here — pick another name.`] };
    }
    if (existing && entityName !== existing.name) {
      return { ok: false, errors: ['Renaming a shape is not supported yet — its name is how existing data is found.'] };
    }
    const gate = validateManifest(lowered.manifest, { externalEntities: known });
    if (!gate.valid) return { ok: false, errors: gate.errors.map((e) => `${e.path}: ${e.message}`) };
    if (existing?.manifest) {
      const violations = additiveViolations(existing.manifest, gate.manifest);
      if (violations.length) return { ok: false, errors: violations };
    }

    const shape: ShapeInput = {
      name: entityName,
      description: draft.description,
      icon: draft.icon,
      shapeId: `we://shapes/${shapeUuid}`,
      version: existing ? existing.version + 1 : 1,
      forkedFrom: existing?.forkedFrom ?? '',
      manifest: gate.manifest,
    };
    // Installed before the record is saved, so a model the backend refuses leaves no record that
    // every later visit would fail to adopt.
    await adoptShape(shape, dataset);
    await storage().save(dataset, shape, existing?.id);
    /*
      Ticking the switch is the space's decision, so it does not need making twice.

      `extractable` on the entity is candidacy — it travels with the definition, so a fork of this
      model lands elsewhere as something that space may switch on. Enrolling it in *this* space's
      defaults is a separate fact, and asking for it separately would be the two-affordances-for-
      one-intent problem: whoever ticked the box in this wizard is the community, saying yes, now.

      Best-effort. The model is saved and adopted by this point, so a failure here is one setting
      that did not stick, not a lost definition — and the space's own settings can fix it.
    */
    if (draft.extractable) {
      try {
        await interpretationEnroller.get()?.(entityName);
      } catch (err) {
        console.warn('ShapeStore: could not add the new model to this space’s extraction targets', err);
      }
    }
    await loadShapes();
    return { ok: true, name: entityName };
  }

  async function saveShapeDraft(): Promise<void> {
    const draft = untrack(shapeDraft);
    const dataset = untrack(handle);
    if (!draft || !dataset) return;
    const editingId = untrack(editingShapeId);
    const existing = editingId ? untrack(spaceDefined).find((s) => s.id === editingId) : undefined;
    const known = untrack(() => knownEntityNames(editingId ?? undefined));

    batch(() => {
      setSavingShape(true);
      setDraftErrors([]);
    });
    try {
      const saved = await storeDraft(draft, dataset, existing, known);
      if (!saved.ok) {
        batch(() => {
          setDraftErrors(saved.errors);
          // Open whatever the complaint is about: a message naming a field the reader cannot see
          // reads as a bug in the form rather than a mistake in the model.
          if (saved.rows?.length) setExpandedMembers([...new Set([...untrack(expandedMembers), ...saved.rows])]);
        });
        return;
      }
      cancelWizard();
      toasts.success(existing ? `Shape "${saved.name}" updated` : `Shape "${saved.name}" created`);
    } catch (err) {
      console.error('ShapeStore: saving shape failed', err);
      setDraftErrors([err instanceof Error ? err.message : String(err)]);
    } finally {
      setSavingShape(false);
    }
  }

  async function defineModel(definition: ModelDefinition): Promise<string> {
    const dataset = untrack(handle);
    if (!dataset) throw new Error('There is no space open to add a kind of record to.');
    const saved = await storeDraft(
      draftFromDefinition(definition),
      dataset,
      undefined,
      untrack(() => knownEntityNames()),
    );
    if (!saved.ok) throw new Error(saved.errors.join(' '));
    return saved.name;
  }

  async function extendModel(definition: ModelDefinition): Promise<string> {
    const dataset = untrack(handle);
    if (!dataset) throw new Error('There is no space open to change a kind of record in.');
    const existing = untrack(spaceDefined).find((shape) => shape.name === definition.name);
    if (!existing?.manifest) throw new Error(`This space did not define ${definition.name}, so it cannot be added to.`);
    const draft = manifestToDraft(existing.name, existing.manifest, existing);
    const added = draftFromDefinition(definition).members;
    const held = new Set(draft.members.map((member) => member.name));
    const again = added.filter((member) => held.has(member.name)).map((member) => member.name);
    if (again.length) throw new Error(`${existing.name} already has ${again.join(', ')}.`);
    const saved = await storeDraft(
      {
        ...draft,
        ...(definition.description ? { description: definition.description } : {}),
        members: [...draft.members.filter((member) => member.name), ...added],
      },
      dataset,
      existing,
      untrack(() => knownEntityNames(existing.id)),
    );
    if (!saved.ok) throw new Error(saved.errors.join(' '));
    return saved.name;
  }

  async function addRecordTypes(
    bundleId: string,
    types: readonly BundleRecordType[],
    datasetId?: string,
    required: Readonly<Record<string, string>> = {},
  ): Promise<string[]> {
    const current = untrack(datasetStore.currentDataset);
    const target = datasetId ? untrack(datasetStore.datasets).find((d) => d.id === datasetId) : current;
    const ports = untrack(schemas);
    if (!target || !ports) return ['There is no space open to add them to'];
    const dataset = target.handle;
    const onScreen = target.id === current?.id;
    const problems: string[] = [];
    /*
      What the space already has: the loaded list for the space on screen, once it has been read.
      Otherwise its own records say — a space not on screen has no loaded list, and the one on screen
      reads as empty until its read lands, which would save a second record of a type it holds.
    */
    const loaded = onScreen && untrack(shapesLoaded);
    let present: Map<string, { name: string; shapeId?: string; manifest?: EntityManifest | null }>;
    // With nothing to add or check there is nothing to compare, and no read to make.
    if (!types.length && !Object.keys(required).length) {
      present = new Map();
    } else if (loaded) {
      present = new Map(untrack(spaceDefined).map((shape) => [shape.name, shape]));
    } else {
      present = new Map((await storage().list(dataset)).map((shape) => [shape.name, shape]));
    }
    const names = types.map((type) => type.name);
    /*
      What a type may name besides WE's own: read from the same place as `present`. The space on
      screen's loaded catalog once it has loaded; otherwise the target space's own records and its
      own classes, never another space's live state. Without the classes, a type with a relation to
      the space's `Message` was refused as naming an unknown class.
    */
    const ownClasses = loaded || !types.length ? [] : ((await ports.foreignEntries(dataset).catch(() => [])) ?? []);
    /*
      What the app's templates name by IRI and do not bring (`meta.requires.recordTypes`): the space must
      hold each under its name, or the app's sections would read another kind of record. Checked
      before anything is adopted, so a space that cannot hold the app is left exactly as it was.
    */
    const missing = requiredRecordTypeProblems(required, {
      // What this host brings: WE's own types and its modules', each under its declarer's namespace.
      core: new Map(Object.entries(liveHostNames(() => false).recordTypes)),
      space: new Map([...present.values()].map((shape) => [shape.name, storedTypeIri(shape)])),
      bundle: new Map(types.map((type) => [type.name, bundleTypeIri(bundleId, type)])),
    });
    if (missing.length) return missing;
    const adopted: ShapeInput[] = [];
    let refused = false;
    for (const type of types) {
      // Recognised by where it came from, so a second install or set-up adds nothing twice.
      const shapeId = `we://shapes/bundle/${bundleId}/${type.name}`;
      const already = present.get(type.name);
      if (already) {
        // One type when the IRIs agree, whoever brought it: two apps using one vocabulary share it.
        if (already.shapeId !== shapeId && storedTypeIri(already) !== bundleTypeIri(bundleId, type))
          problems.push(`it already has a kind of record called "${type.name}" that this app did not bring`);
        continue;
      }
      const known = loaded
        ? untrack(() => knownEntityNames())
        : [...knownEntityNamesOf([], ownClasses), ...present.keys()];
      const gate = validateManifest(type.manifest, {
        externalEntities: [...known, ...names.filter((name) => name !== type.name)],
      });
      if (!gate.valid) {
        problems.push(`"${type.name}" is not a valid definition — ${gate.errors[0]?.message}`);
        continue;
      }
      const shape: ShapeInput = {
        name: type.name,
        description: type.description ?? '',
        icon: type.icon ?? 'shapes',
        shapeId,
        version: 1,
        forkedFrom: '',
        manifest: gate.manifest,
      };
      // Adopted as `loadShapes` adopts it on every later visit. A type the backend refuses — a
      // shape URI another app's class already holds, say — is a problem to show, like an invalid
      // definition, not an error thrown out of the middle of the set.
      try {
        await adoptShape(shape, dataset);
        adopted.push(shape);
      } catch (err) {
        refused = true;
        problems.push(`"${type.name}" could not be added — ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    /*
      Records only once the backend took every type. A record is what the space lists, and adopts
      on every visit, so records written beside a refused type would leave the app half in the
      space: some of its kinds of record there, one missing, and set-up reported as failed. The
      shapes the backend did take stay registered, which shows nowhere and costs nothing on the next
      try: an unchanged shape writes nothing.
    */
    if (refused) return problems;
    for (const shape of adopted) await storage().save(dataset, shape);
    if (onScreen) await loadShapes();
    return problems;
  }

  /** The change in flight for each subject class, by dataset and record: the next one for it waits behind it. */
  const recordTypeEdits = new Map<string, Promise<unknown>>();
  /**
   * The subject class as the last change in the queue saved it, by the same key. The next change starts from it
   * rather than from `spaceDefined`: the reload after a save publishes nothing when a newer load has
   * taken over, and a change that started from the older list would write that list's subject class again.
   */
  const savedRecordTypes = new Map<string, ReturnType<typeof spaceDefined>[number]>();

  /**
   * Change a subject class: its name, icon, sentence or adoption rule, each as the person makes it.
   *
   * Two changes to one subject class in quick succession (a name saved on blur, then an adoption click) both
   * start from the subject class as it was and write the same next version, so the later write dropped the
   * earlier change. Changes to one subject class therefore run one after another, and each reads the subject class
   * when its turn comes, after the one before has saved and the shapes are loaded again.
   */
  function updateRecordType(shapeRecordId: string, changes: RecordTypeChanges): Promise<true | ActionOutcome> {
    const spaceId = untrack(datasetStore.currentDataset)?.id ?? '';
    const key = `${spaceId}\u0000${shapeRecordId}`;
    const turn = (recordTypeEdits.get(key) ?? Promise.resolve()).then(() =>
      applyRecordTypeChange(spaceId, shapeRecordId, changes),
    );
    const settled = turn.catch(() => undefined);
    recordTypeEdits.set(key, settled);
    void settled.then(() => {
      if (recordTypeEdits.get(key) !== settled) return;
      recordTypeEdits.delete(key);
      // Kept until a load has published it: an empty queue does not mean `spaceDefined` holds the saved
      // definition (a newer load may not have published yet), and the next change reads the higher version.
      const saved = savedRecordTypes.get(key);
      const published = untrack(spaceDefined).find((s) => s.id === shapeRecordId);
      if (!saved || (published && published.version >= saved.version)) savedRecordTypes.delete(key);
    });
    return turn;
  }

  async function applyRecordTypeChange(
    spaceId: string,
    shapeRecordId: string,
    changes: RecordTypeChanges,
  ): Promise<true | ActionOutcome> {
    const dataset = untrack(handle);
    if (!dataset) return refused('unavailable', 'This space is not open.');
    /** Said to the person, and answered as a refusal so the template's `onRefused` runs. */
    const refuse = (why: string, message: string) => {
      toasts.error(message);
      return refused(why, message);
    };
    // The subject classes read here are the space on screen's. A change asked for in another space, which the
    // person left while an earlier change was saving, is refused by name rather than looked for here.
    if ((untrack(datasetStore.currentDataset)?.id ?? '') !== spaceId) {
      return refuse(
        'left-space',
        'That change to a kind was not saved, because you left its space first. Make it again there.',
      );
    }
    const key = `${spaceId}\u0000${shapeRecordId}`;
    /*
      The definition a newer write left, whoever wrote it: this queue's own last save while no load has
      published since, the published one once it has caught up or the full editor has saved past it. The
      higher version is the later write, and a tie is the published one, which has been read back.
    */
    const published = untrack(spaceDefined).find((s) => s.id === shapeRecordId);
    const saved = savedRecordTypes.get(key);
    const existing = saved && (!published || saved.version > published.version) ? saved : published;
    const entity = existing?.manifest?.entities[existing.name];
    if (!existing?.manifest || !entity) {
      return refuse('not-found', 'That kind is not one this space can change.');
    }
    if (!existing.editable) {
      return refuse('not-editable', 'Another app wrote this kind in a way WE cannot write back, so it stays as it is.');
    }
    if (changes.adoption !== undefined && !(ADOPTIONS as readonly string[]).includes(changes.adoption)) {
      return refuse('invalid', 'A call can ask first, add by itself or never find a kind.');
    }
    const next = { ...entity };
    if (changes.adoption !== undefined) {
      // Asking is what a subject class does when it says nothing, so it is written as nothing.
      if (changes.adoption === 'ask') delete next.adoption;
      else next.adoption = changes.adoption;
    }
    if (changes.hint !== undefined) {
      if (changes.hint.trim()) next.interpretationHint = changes.hint.trim();
      else delete next.interpretationHint;
    }
    if (changes.label !== undefined) {
      const display = { ...next.display };
      if (changes.label.trim()) display.label = changes.label.trim();
      else delete display.label;
      if (Object.keys(display).length) next.display = display;
      else delete next.display;
    }
    const manifest = { ...existing.manifest, entities: { ...existing.manifest.entities, [existing.name]: next } };
    const known = untrack(() => knownEntityNames(existing.id));
    const gate = validateManifest(manifest, { externalEntities: known });
    if (!gate.valid) {
      return refuse('invalid', `That change was refused: ${gate.errors[0]?.message ?? 'not a valid kind'}`);
    }
    const shape: ShapeInput = {
      name: existing.name,
      description: changes.description ?? existing.description,
      icon: changes.icon ?? existing.icon,
      shapeId: existing.shapeId,
      version: existing.version + 1,
      forkedFrom: existing.forkedFrom,
      manifest: gate.manifest,
    };
    let committed = false;
    try {
      // Installed before the record is saved, as `storeDraft` does, so a refusal leaves no record behind.
      await adoptShape(shape, dataset);
      await storage().save(dataset, shape, existing.id);
      // Recorded before any further I/O: the definition is stored from here, whatever the hint step does.
      savedRecordTypes.set(key, { ...existing, ...shape, manifest: gate.manifest });
      committed = true;
      /*
        A space that has customized this class's hints keeps its own over the declaration (the
        backend registers the stored hint, not the declared one), so a hint changed here goes through
        the customization path, where it is written and kept. Only for a class that is marked: an
        unmarked one takes the declaration, which the save above carried.
      */
      if (changes.hint !== undefined) {
        const ports = untrack(schemas);
        const stored = await ports?.interpretationHints(dataset, existing.name);
        if (stored?.customized)
          await ports!.setInterpretationHints(dataset, existing.name, { classHint: changes.hint.trim() });
      }
      await loadShapes();
      return true;
    } catch (err) {
      console.error('ShapeStore: changing a record type failed', err);
      // A change that was stored but could not be finished is still stored: the state is read again.
      if (committed) await loadShapes().catch(() => undefined);
      return refuse('failed', 'Changing that kind failed.');
    }
  }

  async function deleteRecordType(shapeRecordId: string): Promise<void> {
    const dataset = untrack(handle);
    if (!dataset) return;
    try {
      await storage().remove(dataset, shapeRecordId);
      toasts.success('Shape removed. Existing entries keep their data.');
      await loadShapes();
    } catch (err) {
      console.error('ShapeStore: deleting shape failed', err);
      toasts.error('Removing the shape failed.');
    }
  }

  // ── Hint editor actions ───────────────────────────────────────────────────────

  async function openRecordTypeHints(entity: string): Promise<void> {
    const ports = untrack(schemas);
    const dataset = untrack(handle);
    if (!ports || !dataset) return;
    setHintBusy(true);
    try {
      const declared = declaredHintsOf(entity, untrack(spaceDefined));
      const editor = hintEditorStateOf(entity, declared, await ports.interpretationHints(dataset, entity));
      // What it looked like on open, so closing can tell an edit from a read. See `hintEditorDirty`.
      openedHints = JSON.stringify(editor);
      setHintEditor(editor);
    } catch (err) {
      console.error('ShapeStore: reading hints failed', err);
      toasts.error('Could not read this shape’s hints.');
    } finally {
      setHintBusy(false);
    }
  }

  function closeHintEditor(): void {
    openedHints = null;
    setHintEditor(null);
  }

  /**
   * Whether the hint editor holds anything that would be lost by closing.
   *
   * ## Why it needed one at all
   *
   * The hint editor is a modal full of textareas and it was the one draft surface in the app with
   * **no** guard: a backdrop click or Escape threw away every hint somebody had written, silently.
   * The wizard beside it guards, the record form guards, the theme editor autosaves — this one just
   * lost the work.
   *
   * Compared against a snapshot rather than tested for content, for the reason the other two
   * guards learned the hard way: every row opens pre-filled with the declared hint, so "holds
   * something" is true of an editor nobody has touched, and a dialog that always fires is one
   * people stop reading.
   *
   * Evaluated on the click rather than memoised: hint text is mutated in place, deliberately (see
   * `setHintDraft`), so nothing would notify a memo.
   */
  function hintEditorDirty(): boolean {
    const editor = untrack(hintEditor);
    if (!editor || openedHints === null) return false;
    return JSON.stringify(editor) !== openedHints;
  }

  function setHintDraft(key: string, value: string): void {
    // In-place for the same reason as setDraftField: every hint is a typed textarea, and nothing
    // rendered derives from hint text — save() reads the mutated editor state.
    const editor = untrack(hintEditor);
    if (!editor) return;
    if (key === 'class') {
      editor.classHint = value;
    } else {
      const row = editor.rows.find((r) => r.name === key);
      if (row) row.hint = value;
    }
  }

  async function saveHintEditor(): Promise<void> {
    const ports = untrack(schemas);
    const dataset = untrack(handle);
    const editor = untrack(hintEditor);
    if (!ports || !dataset || !editor) return;
    setHintBusy(true);
    try {
      await ports.setInterpretationHints(dataset, editor.entity, {
        classHint: editor.classHint,
        propHints: Object.fromEntries(editor.rows.map((row) => [row.name, row.hint])),
      });
      setHintEditor(null);
      toasts.success(`Hints for ${editor.entity} saved for this space`);
    } catch (err) {
      console.error('ShapeStore: saving hints failed', err);
      toasts.error('Saving hints failed.');
    } finally {
      setHintBusy(false);
    }
  }

  async function resetHintEditor(): Promise<void> {
    const ports = untrack(schemas);
    const dataset = untrack(handle);
    const editor = untrack(hintEditor);
    if (!ports || !dataset || !editor) return;
    setHintBusy(true);
    try {
      await ports.resetInterpretationHints(dataset, editor.entity);
      toasts.success(`Hints for ${editor.entity} reset to defaults`);
      await openRecordTypeHints(editor.entity);
    } catch (err) {
      console.error('ShapeStore: resetting hints failed', err);
      toasts.error('Resetting hints failed.');
    } finally {
      setHintBusy(false);
    }
  }

  const store: ShapeStore = {
    spaceDefined,
    shapesLoaded,
    draft: shapeDraft,
    editingId: editingShapeId,
    draftErrors,
    savingDraft,
    aiAvailable,
    generating,
    hintableTypes,
    interpretationCandidatesFor,
    provideInterpretationEnroller: interpretationEnroller.provide,
    relationshipTargets,
    draftNameMember,
    hintEditor,
    hintBusy,
    openRecordTypeEditor,
    cancelWizard,
    setDraftField,
    setDraftLabel,
    draftStage,
    startDraft,
    startDraftFrom,
    addField,
    setIdentityMember,
    setNameMember,
    setInterpretable,
    removeMember,
    setMemberField,
    reorderMembers,
    memberOptions,
    expandedMembers,
    toggleMemberExpanded,
    commitDraft,
    replaceDraft,
    generateShapeDraft,
    generateFields,
    generateIntent,
    requestGenerateFields,
    confirmReplaceFields,
    cancelReplaceFields,
    requestCloseWizard,
    confirmDiscard,
    cancelDiscard,
    saveShapeDraft,
    defineModel,
    extendModel,
    addRecordTypes,
    deleteRecordType,
    updateRecordType,
    openRecordTypeHints,
    closeHintEditor,
    hintEditorDirty,
    setHintDraft,
    saveHintEditor,
    resetHintEditor,
  };

  return store;
}
