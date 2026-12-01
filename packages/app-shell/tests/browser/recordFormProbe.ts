/**
 * The three ways to draw a form that makes a record, mounted over the same kind, for a case that
 * measures one against another.
 *
 * - `store`: the record store's form (`recordFormModal`), its draft held by `recordStore`.
 * - `held`: the kit's template-held form (`heldRecordForm`), its draft in the template's own locals.
 * - `component`: a `RecordForm` node, drawn by the host as the held form in a pass of its own.
 *
 * All three are drawn over one real composition: the record store built over the in-memory backend
 * with the kind declared as a space's own model, so `entities.declared` is what the record catalog
 * kernel works out from that declaration, and every form draws the same rows from it. They share the
 * one bag, built at the chrome tier, since the store form is chrome and only the bag's grants decide
 * what the other two may call. Saves run for real, through the declared operation, and land at once.
 *
 * Nothing here reaches into the forms: a case types into them through the page, as a person would.
 */
import { withPredictedReads } from '@shared/predictedBindings';
import { buildTemplateBag, CHROME_TIER } from '@shared/registries/templateSurface';
import { hostSourceBag } from '@shared/sources';
import { createRecordStore, type RecordStore } from '@shared/stores/RecordStore';
import { drawRecordForm } from '@solid/components/RecordFormHost';
import { componentRegistry } from '@solid/registries/componentRegistry';
import { createInMemoryBackendPorts, runInMemoryTransaction } from '@we/backend-inmemory';
import { RecordFormHostContext } from '@we/components/solid';
import { getEntity, registerTransactionRunner } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { solidReactivity } from '@we/reactivity-solid';
import type { SchemaNode } from '@we/schema-shared';
import { RenderSchema } from '@we/schema-solid';
import { heldRecordForm, recordFormLocals, recordFormModal } from '@we/template-kit';
import { createComponent } from 'solid-js';
import { render } from 'solid-js/web';

// The field guide's own models, as its cartridge declares them. Imported by path: the app shell does
// not depend on the cartridges, and a copy here would drift from what the field guide ships.
import { shape } from '../../../templates/cartridges/src/cartridge.ts';
import { sightingShape, speciesShape } from '../../../templates/cartridges/src/field-guide/model.ts';
import { createFileTable } from '../../src/shared/fileTable';
import { createBrowserPlatform } from '../../src/shared/platform/browser';
import { testOperations, testPredictions } from '../support/operations';

const ME = 'did:me';
const DATASET = 'ds-record-form';
const HOME = 'record-form-home';

export type FormWay = 'store' | 'held' | 'component';
export type FormKind = 'sighting' | 'twenty' | 'sixty';

/**
 * A kind of `size` fields in the mix a community's model tends to have: mostly short text, `name`
 * first and a long `notes` second, then numbers, a closed vocabulary and a switch spread through it.
 */
function syntheticShape(name: string, size: number) {
  const properties: Record<string, Record<string, unknown>> = {
    name: { type: 'string', required: true },
    notes: { type: 'string', control: 'textarea' },
  };
  for (let i = 2; i < size; i += 1) {
    const slot = i % 10;
    if (slot === 3 || slot === 7) properties[`amount${i}`] = { type: 'number' };
    else if (slot === 5 && i % 20 === 5)
      properties[`choice${i}`] = { type: 'string', options: ['one', 'two', 'three'] };
    else if (slot === 9 && i % 20 === 9) properties[`flag${i}`] = { type: 'boolean' };
    else properties[`detail${i}`] = { type: 'string' };
  }
  return shape(name, { icon: 'cube', description: `${size} fields.`, title: 'name', properties });
}

const SHAPES = {
  sighting: { entity: 'Sighting', shapes: [sightingShape, speciesShape], nameField: 'title' },
  twenty: { entity: 'Twenty', shapes: [syntheticShape('Twenty', 20)], nameField: 'name' },
  sixty: { entity: 'Sixty', shapes: [syntheticShape('Sixty', 60)], nameField: 'name' },
} as const;

let dispose: (() => void) | undefined;
let store: RecordStore | undefined;
/** The mounted dataset, for reading back what a save stored. */
let currentHandle: unknown;

/** What a mounted form is about, for the case to address its rows by. */
export interface MountedForm {
  entity: string;
  /** The label of the row a name is typed into, and of the long-text row. */
  nameLabel: string;
  notesLabel: string;
  /** How many field rows the kind declares — what the case says it measured. */
  fields: number;
}

/** Mount one way of drawing the form over one kind, over a fresh dataset. */
export async function recordFormProbe(way: FormWay, kind: FormKind): Promise<MountedForm> {
  dispose?.();
  dispose = undefined;
  testPredictions.clear();
  const { entity, shapes, nameField } = SHAPES[kind];
  const entities = Object.assign({}, ...shapes.map((s) => s.manifest.entities)) as Record<string, never>;
  const ports = createInMemoryBackendPorts(
    { selfId: () => ME },
    {
      agent: { id: ME, unlocked: true },
      datasets: [{ id: DATASET, name: 'Record forms' }],
      entities: { ...CORE_MANIFEST, entities: { ...CORE_MANIFEST.entities, ...entities } },
    },
  );
  const handle = (await ports.lifecycle.get(DATASET))!.handle;
  currentHandle = handle;
  // Writes land as they are made: another case may have left the runner holding them.
  registerTransactionRunner((ds, fn) => runInMemoryTransaction(ds, fn));
  await (
    getEntity('CollectionBlock') as unknown as {
      create(d: unknown, f: Record<string, unknown>, o?: Record<string, unknown>): Promise<unknown>;
    }
  ).create(handle, { kind: 'space' }, { id: HOME });

  const views = shapes.map((s, i) => ({
    id: `shape-${i}`,
    name: s.name,
    description: s.description,
    icon: s.icon,
    shapeId: `shape-${i}`,
    version: 1,
    forkedFrom: '',
    propertyCount: Object.keys((Object.values(s.manifest.entities)[0] as { properties?: object }).properties ?? {})
      .length,
    problems: [],
    manifest: s.manifest,
    editable: true,
  }));

  const disposeStore = solidReactivity.root(() => {
    store = createRecordStore({
      operations: testOperations,
      reactivity: solidReactivity,
      toasts: { info: () => 0, success: () => 0, warning: () => 0, error: () => 0 },
      sessionStore: { me: () => ({ did: ME }) } as never,
      datasetStore: {
        currentDataset: () => ({ id: DATASET, handle, name: 'Record forms' }),
        currentDatasetEntities: () => [],
        currentDatasetEntitiesLoaded: () => true,
        datasets: () => [],
      } as never,
      shapeStore: { spaceShapes: () => views as never, shapesLoaded: () => true },
      files: createFileTable(createBrowserPlatform()),
    });
  });

  const bindings = withPredictedReads(
    ports.dataBindings({
      currentDataset: () => handle,
      currentDatasetEntities: () => [],
      profiles: () => [],
      profileFor: () => undefined,
      fetchProfile: async () => undefined,
      ephemeral: ports.ephemeral,
    } as never),
    testPredictions,
  );
  const stores = {
    ...bindings,
    $me: { did: ME },
    $sources: hostSourceBag(),
    recordStore: store,
    spaceStore: { currentSpace: { id: DATASET, root: HOME }, mutedDids: [], members: [] },
    profileStore: { profiles: [] },
    ops: {
      run: (name: string, params?: Record<string, unknown>) =>
        testOperations.invoke(name, params ?? {}, { dataset: handle, invoker: ME }),
      previewLayer: () => testOperations.previewLayer(),
    },
  };
  const bag = buildTemplateBag(stores, { grants: CHROME_TIER });

  // What the form made, drawn where a case can see it arrive: the save is over when this counts it.
  const made: SchemaNode = {
    type: 'we-text',
    props: { id: 'record-form-made' },
    children: [{ $: "'made ' + count(local.madeRecords)" }],
  };
  const form: SchemaNode =
    way === 'store'
      ? recordFormModal()
      : way === 'held'
        ? heldRecordForm({ entityPicker: false })
        : { type: 'RecordForm', props: { entity, modal: true } };
  const locals = recordFormLocals();
  locals.recordForm = { type: 'object', initial: { entity } };
  const node: SchemaNode = {
    type: 'Column',
    props: { width: '100%' },
    ...(way === 'held' ? { $localState: locals } : {}),
    $queries: { madeRecords: { entity, select: ['id'] } },
    children: [made, form],
  };

  const host = document.getElementById('mount') as HTMLElement;
  host.innerHTML = '';
  host.style.width = '640px';
  const unmount = render(
    () =>
      createComponent(RecordFormHostContext.Provider, {
        value: drawRecordForm,
        get children() {
          return RenderSchema({ node, stores: bag, registry: componentRegistry } as never) as never;
        },
      }),
    host,
  );
  if (way === 'store') store!.openRecordForm(entity);
  dispose = () => {
    unmount();
    disposeStore();
    store = undefined;
  };

  const own = shapes[0].manifest.entities[entity as never] as { properties: Record<string, unknown> };
  const label = (n: string) => n.charAt(0).toUpperCase() + n.slice(1);
  return {
    entity,
    nameLabel: label(nameField),
    notesLabel: 'Notes',
    fields: Object.keys(own.properties).length,
  };
}

/** Unmount whatever the probe drew. */
export function recordFormProbeDispose(): void {
  dispose?.();
  dispose = undefined;
}

// ── What a case reads and drives ────────────────────────────────────────────

type Control = HTMLInputElement | HTMLTextAreaElement;
type LitHost = HTMLElement & { updateComplete?: Promise<unknown> };

/** The row a form draws under `label`. */
function rowOf(label: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('we-form-field')].find(
    (f) => (f as unknown as { label?: string }).label === label,
  );
}

/** The text control inside a row: the primitive, and the native box inside its shadow root. */
function controlOf(label: string): { host: LitHost; inner: Control } | undefined {
  const host = rowOf(label)?.querySelector<LitHost>('we-input, we-textarea');
  const inner = host?.shadowRoot?.querySelector<Control>('input, textarea');
  return host && inner ? { host, inner } : undefined;
}

/** The element that has focus, followed down through every shadow root on the way. */
function deepActive(): Element | null {
  let at: Element | null = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
}

/** The control focused last by `recordFormFocus`, which every later check compares with. */
let focused: Control | undefined;

/** Focus a row's text control with the caret at the end of what it holds. Answers whether it could. */
export function recordFormFocus(label: string): boolean {
  const control = controlOf(label);
  if (!control) return false;
  control.inner.focus();
  const end = control.inner.value.length;
  control.inner.setSelectionRange(end, end);
  focused = control.inner;
  return deepActive() === control.inner;
}

/** Whether focus is still on that same node, where its caret is, and what it holds. */
export function recordFormCaret(): { same: boolean; at: number | null; end: number | null; value: string } {
  const active = deepActive() as Control | null;
  return {
    same: Boolean(focused) && active === focused,
    at: active && 'selectionStart' in active ? active.selectionStart : null,
    end: active && 'selectionEnd' in active ? active.selectionEnd : null,
    value: focused?.value ?? '',
  };
}

/** What a row's text control holds. */
export function recordFormValue(label: string): string | null {
  return controlOf(label)?.inner.value ?? null;
}

/** Whether the form drew a row by that label at all. */
export function recordFormHasRow(label: string): boolean {
  return Boolean(rowOf(label));
}

/** Report a pick from a control the way it reports one: its `change`, carrying the value. */
export function recordFormPick(selector: string, detail: unknown): boolean {
  const el = document.querySelector(selector);
  if (!el) return false;
  el.dispatchEvent(new CustomEvent('change', { detail, bubbles: true, composed: true }));
  return true;
}

/*
  Row mounts, counted by watching for `we-form-field` elements arriving and leaving.

  Each mutation is put down to the key being pressed when it happened: a capturing `keydown` on the
  window numbers the presses, so a press's own work and whatever it scheduled are counted to it. A row
  is the edited one when it holds the focused control, or carries the edited row's label.
*/
let watcher: MutationObserver | undefined;
let keyIndex = -1;
let counting = false;
let editedLabel = '';
const perKey = new Map<number, { edited: number; other: number }>();
// The browser's own press only: a primitive passes a key on as an event of its own, which is not one.
const onKey = (e: Event) => {
  if (counting && e instanceof KeyboardEvent) keyIndex += 1;
};

/** Start counting row mounts per key press, the edited row named by its label. */
export function recordFormRowsStart(label: string): void {
  recordFormRowsStop();
  perKey.clear();
  keyIndex = -1;
  editedLabel = label;
  counting = true;
  window.addEventListener('keydown', onKey, true);
  const tally = (node: Node) => {
    if (!(node instanceof Element)) return;
    const rows = [...(node.matches('we-form-field') ? [node] : []), ...node.querySelectorAll('we-form-field')];
    for (const row of rows) {
      const edited =
        (row as unknown as { label?: string }).label === editedLabel || (focused ? row.contains(focusedHost()) : false);
      const at = perKey.get(keyIndex) ?? { edited: 0, other: 0 };
      if (edited) at.edited += 1;
      else at.other += 1;
      perKey.set(keyIndex, at);
    }
  };
  watcher = new MutationObserver((records) => {
    for (const r of records) {
      r.addedNodes.forEach(tally);
      r.removedNodes.forEach(tally);
    }
  });
  watcher.observe(document.getElementById('mount') as HTMLElement, { childList: true, subtree: true });
}

/** The host element of the focused control, which is what sits in a row's light DOM. */
function focusedHost(): Element | null {
  const root = focused?.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

/** Stop counting; answers the presses counted and the row mounts put down to them. */
export function recordFormRowsStop(): { keys: number; edited: number; other: number; worstOther: number } {
  watcher?.takeRecords();
  watcher?.disconnect();
  watcher = undefined;
  counting = false;
  window.removeEventListener('keydown', onKey, true);
  let edited = 0;
  let other = 0;
  let worstOther = 0;
  for (const at of perKey.values()) {
    edited += at.edited;
    other += at.other;
    worstOther = Math.max(worstOther, at.other);
  }
  return { keys: keyIndex + 1, edited, other, worstOther };
}

/**
 * What one keystroke costs, `count` times over: a character put into the row's control and its
 * `input` dispatched, timed from the dispatch to the end of the work it set off — the renderer's,
 * which runs inside the event, and the primitive's update a microtask later. Each press waits for a
 * frame first, as typing does, so the page has drawn the last one. Long animation frames seen while
 * it ran are reported beside it, as a check on the timing.
 */
export async function recordFormKeystrokes(
  label: string,
  count: number,
): Promise<{
  times: number[];
  /** The press after which the control was no longer on the page — redrawn — or -1. */
  detachedAt: number;
  loaf: { frames: number; worst: number; blocking: number } | null;
}> {
  const control = controlOf(label);
  if (!control) throw new Error(`no text control in the row "${label}"`);
  const { host, inner } = control;
  inner.focus();
  const frames: PerformanceEntry[] = [];
  let observer: PerformanceObserver | undefined;
  if (PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) {
    observer = new PerformanceObserver((list) => frames.push(...list.getEntries()));
    observer.observe({ type: 'long-animation-frame', buffered: false });
  }
  const times: number[] = [];
  let detachedAt = -1;
  for (let i = 0; i < count; i += 1) {
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    const ch = String.fromCharCode(97 + (i % 26));
    const t0 = performance.now();
    inner.value += ch;
    inner.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: ch }));
    await Promise.resolve();
    await host.updateComplete;
    times.push(performance.now() - t0);
    // A control redrawn by the press is not the one the next is timed into: stop, and say so.
    if (!inner.isConnected) {
      detachedAt = i;
      break;
    }
  }
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  observer?.disconnect();
  const loaf = observer
    ? {
        frames: frames.length,
        worst: Math.max(0, ...frames.map((f) => f.duration)),
        blocking: frames.reduce(
          (n, f) => n + ((f as unknown as { blockingDuration?: number }).blockingDuration ?? 0),
          0,
        ),
      }
    : null;
  return { times, detachedAt, loaf };
}

/**
 * Press Create, and time it to the record being drawn: the count of the kind's records the mounted
 * node shows going up. Answers the milliseconds, or null when it was not drawn within `limit`.
 */
export async function recordFormSave(limit = 10000): Promise<number | null> {
  const button = [...document.querySelectorAll<HTMLElement>('we-button')].find(
    (b) => b.textContent?.trim() === 'Create',
  );
  const inner = button?.shadowRoot?.querySelector('button');
  const shown = document.getElementById('record-form-made');
  if (!inner || !shown) return null;
  const before = shown.textContent;
  const t0 = performance.now();
  return new Promise((resolve) => {
    const done = (ms: number | null) => {
      watch.disconnect();
      clearTimeout(timer);
      resolve(ms);
    };
    const watch = new MutationObserver(() => {
      if (shown.textContent !== before) done(performance.now() - t0);
    });
    watch.observe(shown, { childList: true, subtree: true, characterData: true });
    const timer = setTimeout(() => done(null), limit);
    inner.click();
  });
}

/** The records of the mounted kind that were made, as stored. */
export async function recordFormStored(entity: string): Promise<Record<string, unknown>[]> {
  const model = getEntity(entity) as unknown as { findAll(d: unknown): Promise<Record<string, unknown>[]> };
  return currentHandle ? model.findAll(currentHandle) : [];
}
