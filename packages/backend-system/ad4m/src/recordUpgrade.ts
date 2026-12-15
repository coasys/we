/**
 * Brings a dataset written before records said their type with `rdf:type` up to date.
 *
 * Until then a record's type was a `we://flag` link holding a name of WE's own (`we://task_block`),
 * and a space's own models kept what SHACL cannot say under `we://` and DASH predicates. Neither is
 * found or read now, so such a dataset opens looking empty.
 *
 * - **Records are only added to.** Each gets the `rdf:type` link a record written today has; the old
 *   link stays. An app from before the change still reads every one it could read.
 * - **A model's definition is written again**, through the same save the model editor uses, and what
 *   the old form kept beside it is removed. An app from before the change stops listing the model. One
 *   other software has changed since is left as it is and counted: a save would drop that change.
 *
 * One member does this for a whole shared dataset, since links sync. What is done already is skipped,
 * so running it again picks up only what an older app has written since.
 *
 * ## Who made a record, and when
 *
 * The engine answers with the author and time of a record's earliest link among those its type reads.
 * That no longer includes the old marker, which was written with the record. While anything else from
 * that moment is left the answer is the same; a record whose every other link has been replaced since
 * answers with whoever replaced the oldest of them. `misdated` counts those before anything is written.
 */
import { Link, type LinkExpression, LinkQuery, Literal, type PerspectiveProxy, SHACLShape } from '@coasys/ad4m';
import {
  CORE_RECORD_NAMESPACE,
  type DatasetHandle,
  type RecordUpgrade,
  type RecordUpgradePort,
  type ShapeInput,
} from '@we/backend-shared';
import { CORE_MANIFEST } from '@we/entities/manifest';

import { classNameOf } from './className';
import { RDF_TYPE } from './iris';
import { type Ad4mShapeStoreDeps, createAd4mShapeStore, declareModel, rebuiltFrom } from './nativeShapes';
import {
  ANNOTATION,
  type HeldShape,
  isAnnotation,
  isOldShapeId,
  type LinkLike,
  nodesOf,
  readShape,
  sameShape,
  shapeNodes,
} from './shapeCodec';

const OLD_TYPE = 'we://flag';
/** A record's marker as a relation's stored query names it. */
const MARKED = /<we:\/\/flag> <([^>]+)>/g;
const DASH = 'http://datashapes.org/dash#';

/** How many links one write carries: a space's records go in many small writes, not one vast one. */
const CHUNK = 250;

const snake = (name: string) => name.replace(/(?<!^)([A-Z])/g, '_$1').toLowerCase();

/** The old marker of every core type. One was not its type's name. */
const CORE_TYPES: ReadonlyMap<string, string> = new Map([
  ...Object.entries(CORE_MANIFEST.entities)
    .filter(([, entity]) => !entity.abstract && entity.typed !== false)
    .map(([name]): [string, string] => [`we://${snake(name)}`, `${CORE_RECORD_NAMESPACE}${name}`]),
  ['we://root', `${CORE_RECORD_NAMESPACE}AgentSettings`],
]);

// ─── A model's definition ─────────────────────────────────────────────────────

/** What the old form wrote on a shape's node, by the key `rec:annotations` holds it under now. */
const OLD_NODE_NOTES: Readonly<Record<string, string>> = {
  'we://icon': 'icon',
  'we://manifest_version': 'manifestVersion',
  'we://extractable': 'extractable',
  'we://blockable': 'blockable',
  'we://composed': 'composed',
  'we://authoring': 'authoring',
  'we://display': 'display',
};

/** The same, on a field's node. */
const OLD_FIELD_NOTES: Readonly<Record<string, string>> = {
  'we://type': 'type',
  'we://options': 'options',
  'we://vocabulary': 'vocabulary',
  'we://control': 'control',
  'we://target': 'target',
  'we://containment_predicate': 'containmentPredicate',
};

/** Statements that moved to another predicate. */
const MOVED: Readonly<Record<string, string>> = {
  'we://append_only': ANNOTATION.appendOnly,
  'we://reverse_of': ANNOTATION.reverseOf,
  'we://polymorphic': ANNOTATION.polymorphic,
};

/** Statements under the predicate they have now, whose value was JSON in a string. */
const KEPT: ReadonlySet<string> = new Set([
  ANNOTATION.shapeId,
  ANNOTATION.recordDescription,
  ANNOTATION.version,
  ANNOTATION.forkedFrom,
  ANNOTATION.description,
  ANNOTATION.abstract,
  ANNOTATION.default,
  ANNOTATION.order,
]);

const CONTROL_OF_EDITOR: Readonly<Record<string, string>> = {
  [`${DASH}TextAreaEditor`]: 'textarea',
  [`${DASH}DatePickerEditor`]: 'date',
  [`${DASH}DateTimePickerEditor`]: 'datetime',
  [`${DASH}URIEditor`]: 'url',
};
const EDITOR = `${DASH}editor`;
const ROLE = `${DASH}propertyRole`;
const DISPLAY_ORDER = 'we://display_order';

const OLD_PREDICATES: ReadonlySet<string> = new Set([
  ...Object.keys(OLD_NODE_NOTES),
  ...Object.keys(OLD_FIELD_NOTES),
  ...Object.keys(MOVED),
  EDITOR,
  ROLE,
  DISPLAY_ORDER,
  `${DASH}composite`,
]);

/** An old value: JSON in a string. Undefined for one that is not. */
function oldValue(target: string): unknown {
  try {
    const raw: unknown = Literal.fromUrl(target).get();
    return typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
  } catch {
    return undefined;
  }
}

/** A model held the old way, as the one reader reads it: the same statements in today's terms. */
export function inTodaysTerms({ shape, links }: HeldShape, types: ReadonlyMap<string, string>): HeldShape {
  const { shapeUri, fields } = nodesOf(shape.toLinks());
  const out: LinkLike[] = [];
  const notes = new Map<string, Record<string, unknown>>();
  const note = (source: string, key: string, value: unknown) =>
    notes.set(source, { ...notes.get(source), [key]: value });
  const say = (source: string, predicate: string, value: unknown) =>
    out.push({ source, predicate, target: Literal.from(value).toUrl() });

  const fieldOf = new Map([...fields].map(([field, node]) => [node, field]));
  const display: { title?: string; summary?: string; media?: string } = {};
  const keyFields: { field: string; order: number }[] = [];
  const displayOrder = new Map(
    links.filter((l) => l.predicate === DISPLAY_ORDER).map((l) => [l.source, Number(oldValue(l.target))]),
  );

  for (const link of links) {
    const { source, target } = link;
    const predicate = link.predicate ?? '';
    const key = source === shapeUri ? OLD_NODE_NOTES[predicate] : OLD_FIELD_NOTES[predicate];
    const value = oldValue(target);
    if (key) note(source, key, value);
    else if (MOVED[predicate]) say(source, MOVED[predicate], value);
    else if (KEPT.has(predicate)) say(source, predicate, value);
    else if (predicate === ANNOTATION.extends && typeof value === 'string')
      // Read back by its local name alone; the save that follows writes the parent's own IRI.
      out.push({ source, predicate, target: `${CORE_RECORD_NAMESPACE}${value}` });
    else if (predicate === EDITOR) note(source, 'control', CONTROL_OF_EDITOR[target]);
    else if (predicate === ROLE) {
      const field = fieldOf.get(source);
      if (!field) continue;
      if (target === `${DASH}LabelRole`) display.title = field;
      else if (target === `${DASH}DescriptionRole`) display.summary = field;
      else if (target === `${DASH}DepictionRole`) display.media = field;
      else if (target === `${DASH}KeyInfoRole`) keyFields.push({ field, order: displayOrder.get(source) ?? 0 });
    } else if (!OLD_PREDICATES.has(predicate)) out.push(link);
  }
  if (!notes.get(shapeUri)?.display && (Object.keys(display).length || keyFields.length)) {
    const listed = keyFields.sort((a, b) => a.order - b.order).map((k) => k.field);
    note(shapeUri, 'display', { ...display, ...(listed.length ? { fields: listed } : {}) });
  }
  for (const [source, held] of notes) say(source, ANNOTATION.annotations, held);

  return { shape: typeStated(shape, types), links: out };
}

interface Statement {
  predicate?: string;
  target?: string;
  value?: string;
}

/**
 * A shape with each marker it names stated as the type it meant: its own, in what finds, creates and
 * deletes a record; and the targets' of its relations, in what reads them. A shape that marked no
 * record still states no type.
 */
function typeStated(shape: SHACLShape, types: ReadonlyMap<string, string>): SHACLShape {
  const json = shape.toJSON() as unknown as {
    properties: { path: string; has_value?: string; getter?: string; conformance_conditions?: Statement[] }[];
    constructor_actions?: Statement[];
    destructor_actions?: Statement[];
  };
  const typeOf = (marker: string) => types.get(marker) ?? marker;
  const restated = (statement: Statement): Statement =>
    statement.predicate === OLD_TYPE
      ? {
          ...statement,
          predicate: RDF_TYPE,
          ...(statement.target !== undefined ? { target: typeOf(statement.target) } : {}),
          ...(statement.value !== undefined ? { value: typeOf(statement.value) } : {}),
        }
      : statement;
  return SHACLShape.fromJSON({
    ...json,
    properties: json.properties.map((p) => ({
      ...p,
      ...(p.path === OLD_TYPE ? { path: RDF_TYPE } : {}),
      ...(p.path === OLD_TYPE && p.has_value !== undefined ? { has_value: typeOf(p.has_value) } : {}),
      ...(p.getter !== undefined
        ? { getter: p.getter.replace(MARKED, (_, m: string) => `<${RDF_TYPE}> <${typeOf(m)}>`) }
        : {}),
      ...(p.conformance_conditions ? { conformance_conditions: p.conformance_conditions.map(restated) } : {}),
    })),
    ...(json.constructor_actions ? { constructor_actions: json.constructor_actions.map(restated) } : {}),
    ...(json.destructor_actions ? { destructor_actions: json.destructor_actions.map(restated) } : {}),
  } as never);
}

// ─── A dataset ────────────────────────────────────────────────────────────────

const pair = (source: string, target: string) => `${source}\u0000${target}`;

/** Each type marker a dataset's registered shapes name or could have named, and the class it meant. */
function typesOf(shapes: readonly SHACLShape[]): Map<string, string> {
  const types = new Map(CORE_TYPES);
  for (const shape of shapes) {
    const iri = shape.targetClass;
    if (!iri) continue;
    const name = classNameOf(iri);
    const namespace = iri.slice(0, iri.length - name.length);
    // An app's type was marked with its class IRI, or with its name in snake case in that namespace or
    // in the one its fields are in.
    const fields = namespace.replace(/^we:\/\/(?!module\/)/, 'we://module/');
    types.set(iri, iri);
    for (const marker of [`${namespace}${snake(name)}`, `${fields}${snake(name)}`])
      if (!types.has(marker)) types.set(marker, iri);
  }
  // What a shape itself says its marker was decides over either guess.
  for (const shape of shapes) {
    const flag = (shape.toJSON() as { properties: { path: string; has_value?: string }[] }).properties.find(
      (p) => p.path === OLD_TYPE && p.has_value,
    );
    if (flag?.has_value && shape.targetClass) types.set(flag.has_value, shape.targetClass);
  }
  return types;
}

interface Pending extends RecordUpgrade {
  links: { link: Link; status: LinkExpression['status'] }[];
  models: ShapeInput[];
  /** The old form's links beside those models. */
  stale: LinkExpression[];
}

async function pendingIn(dataset: DatasetHandle, deps: Ad4mShapeStoreDeps): Promise<Pending> {
  const perspective = dataset as PerspectiveProxy;
  const [marked, typed, ids, registered] = await Promise.all([
    perspective.get(new LinkQuery({ predicate: OLD_TYPE })),
    perspective.get(new LinkQuery({ predicate: RDF_TYPE })),
    perspective.get(new LinkQuery({ predicate: ANNOTATION.shapeId })),
    perspective.shapes(),
  ]);
  const shapes = registered.map(({ shape }) => shape);

  const types = typesOf(shapes);
  const done = new Set(typed.map(({ data }) => pair(data.source, data.target)));
  const links: Pending['links'] = [];
  let unknown = 0;
  for (const { data, status } of marked) {
    const iri = types.get(data.target);
    if (!iri) {
      unknown += 1;
      continue;
    }
    const key = pair(data.source, iri);
    if (done.has(key)) continue;
    done.add(key);
    links.push({ link: new Link({ source: data.source, predicate: RDF_TYPE, target: iri }), status });
  }

  const old = new Set(ids.filter(({ data }) => isOldShapeId(data)).map(({ data }) => data.source));
  const read: { model: ShapeInput; held: HeldShape; links: LinkExpression[] }[] = [];
  for (const shape of shapes.filter((s) => old.has(s.nodeShapeUri))) {
    const onIt = (
      await Promise.all(shapeNodes(shape).map((source) => perspective.get(new LinkQuery({ source }))))
    ).flat();
    const held = inTodaysTerms({ shape, links: onIt.map((l) => l.data) }, types);
    const model = readShape(held);
    if (model) read.push({ model, held, links: onIt });
  }
  // All of them known before any is compared or saved: one may relate to another.
  for (const { model } of read) declareModel(deps, dataset, model);
  const whole = read.filter(({ model, held }) => keepsAll(deps, dataset, model, held));

  return {
    records: links.length,
    types: whole.length,
    changedElsewhere: read.length - whole.length,
    unknown,
    misdated: links.length ? await misdated(perspective, new Set(links.map(({ link }) => link.source))) : 0,
    links,
    models: whole.map(({ model }) => model),
    stale: whole.flatMap(({ links: onIt }) => onIt.filter(({ data }) => OLD_PREDICATES.has(data.predicate ?? ''))),
  };
}

/** Whether saving a model writes back all its shape says, so nothing other software added is dropped. */
function keepsAll(deps: Ad4mShapeStoreDeps, dataset: DatasetHandle, model: ShapeInput, held: HeldShape): boolean {
  try {
    const rebuilt = rebuiltFrom(deps, dataset, model);
    // The structure alone: what is kept beside it was read in one form and is written in another.
    const links = [...held.links.filter((link) => !isAnnotation(link)), ...rebuilt.links];
    return sameShape({ shape: held.shape, links }, rebuilt);
  } catch {
    return false;
  }
}

/** How many of these records would answer with another author or time without their old marker. */
async function misdated(perspective: PerspectiveProxy, records: ReadonlySet<string>): Promise<number> {
  const first = new Map<string, { any: LinkExpression; kept?: LinkExpression }>();
  const earlier = (a: LinkExpression, b: LinkExpression | undefined) =>
    !b || Date.parse(String(a.timestamp)) < Date.parse(String(b.timestamp)) ? a : b;
  for (const link of await perspective.get(new LinkQuery({}))) {
    const { source, predicate } = link.data;
    if (!records.has(source)) continue;
    const held = first.get(source);
    first.set(source, {
      any: earlier(link, held?.any),
      kept: predicate === OLD_TYPE ? held?.kept : earlier(link, held?.kept),
    });
  }
  // Written together, the marker and the fields are moments apart; that is the same time to a reader.
  const SAME_WRITE_MS = 5_000;
  return [...first.values()].filter(
    ({ any, kept }) =>
      !kept ||
      kept.author !== any.author ||
      Date.parse(String(kept.timestamp)) - Date.parse(String(any.timestamp)) > SAME_WRITE_MS,
  ).length;
}

const countsOf = ({ records, types, changedElsewhere, unknown, misdated: late }: Pending): RecordUpgrade => ({
  records,
  types,
  changedElsewhere,
  unknown,
  misdated: late,
});

export function createAd4mRecordUpgradePort(deps: Ad4mShapeStoreDeps): RecordUpgradePort {
  const shapes = createAd4mShapeStore(deps);
  return {
    async check(dataset) {
      return countsOf(await pendingIn(dataset, deps));
    },

    async run(dataset) {
      const perspective = dataset as PerspectiveProxy;
      const pending = await pendingIn(dataset, deps);
      // The models first: a record is read through its type, so a type is there before its records are.
      for (const model of pending.models) await shapes.save(dataset, model);
      if (pending.stale.length) await perspective.removeLinks(pending.stale);
      for (const status of new Set(pending.links.map((l) => l.status))) {
        const links = pending.links.filter((l) => l.status === status).map((l) => l.link);
        for (let at = 0; at < links.length; at += CHUNK)
          await perspective.addLinks(links.slice(at, at + CHUNK), status ?? 'shared');
      }
      return countsOf(pending);
    },
  };
}
