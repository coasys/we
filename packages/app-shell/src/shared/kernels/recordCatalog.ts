/**
 * The record catalog: every kind of record a space knows of, worked out from what declares it — which
 * can be made here, which can be shown and how, which classes the space holds and where each came from,
 * and which an interpretation pass may write. Data in, data out — no stores, no reactivity — so a second
 * host can implement it against the recorded vectors beside this file (`vectors/recordCatalog.json`) or
 * run it as is.
 *
 * The inputs are the declarations, as plain data the host reads and hands in:
 *
 * - `core` — WE's own models, and the glyph each is drawn with;
 * - `modules` — the models the registered modules declare;
 * - `shapes` — the models this community defined (a shape whose definition could not stand has no
 *   manifest, or problems);
 * - `typeStyles` — the space's own layer over how each type is laid out (its key, `Space.typeStyles`);
 * - `declared` — the classes the dataset holds, as its schema lists them, whoever put them there;
 * - `vocabularies` — the community's own lists for a property whose declaration names one (a task's
 *   `status` is a slug of one of the space's task states);
 * - `registered` — every model name this host already resolves to a class of its own.
 *
 * **Which name wins.** A community's own model shadows a core one of the same name: whichever is more
 * local wins where the two collide. A class the dataset holds under a name a model here already has is
 * WE's, not the dataset's, since every reader resolves a name to one class — so it is neither listed as
 * foreign nor offered for extraction (`shadowed`, in {@link interpretationCandidatesOf}).
 *
 * **What is WE's rule and lives elsewhere.** A model's label (`modelLabel`), its hue (`kindHue`), how a
 * schema becomes a display (`displayFor`), how a block is made (`creationPath`) and how the space's layer
 * applies (`withPresentation`) are the helpers in the modules named, which the vectors pin through this.
 * The creatable lists are sorted by label, comparing code points rather than in any reader's
 * collation, so every host lists them in the same order: 'Banana' before 'apple', and 'Zebra' before
 * 'Éclair'.
 */
import {
  type EntityManifest,
  type EntityManifestEntry,
  type EntitySchema,
  interpretableEntities,
  namePropertyOf,
} from '@we/backend-shared';

import { kindHue } from '../kindHue';
import { type TypePresentation, withPresentation } from '../shapes/presentation';
import { displayFor, modelLabel, type RecordDisplay, typeLabel } from '../shapes/recordDisplay';
import { type CreationPath, creationPath, type DeclaredField, type FormDeclaration } from './recordForm';

/** WE's own models, and the glyph each is drawn with where it has one of its own. */
export interface CatalogCore {
  entities: Record<string, EntitySchema>;
  icons: Record<string, string>;
}

/** A model a community defined, as the shape store holds it. */
export interface CatalogShape {
  /** The community's own record of the model, where it has one: what its settings name it by. */
  id?: string;
  name: string;
  icon: string;
  description?: string;
  /** Why the shape could not be adopted, empty for a healthy one. */
  problems: string[];
  manifest: EntityManifest | null;
}

export interface RecordCatalogInput {
  core: CatalogCore;
  modules?: Record<string, EntitySchema> | null;
  shapes?: readonly CatalogShape[] | null;
  /** The space's layer of each type's presentation, by type. */
  typeStyles?: Record<string, TypePresentation> | null;
  /** The classes the dataset holds. */
  declared?: readonly EntityManifestEntry[] | null;
  /** The community's own list, by vocabulary name. A name with no list falls back to the declaration. */
  vocabularies?: Record<string, string[]> | null;
  registered?: readonly string[] | null;
}

/** A `we-select` row: the model's name, drawn with its icon and grouped by where it comes from. */
export interface CreatableEntity {
  label: string;
  value: string;
  icon: string;
  /** The palette hue it is drawn in where the community has not chosen a colour — see `kindHue`. */
  hue: string;
  group: string;
  /** What this kind of thing is, in a line — the manifest's `description`, or the shape's. Empty when neither says. */
  description: string;
  /**
   * How it is made. A surface that can only host a form — the record form's type selector — lists
   * the `form` ones; a surface that can open the composer too (a canvas) lists them all.
   */
  via: CreationPath;
}

/** A kind that can be shown, made or not: a creatable row without how it is made. */
export type DisplayableKind = Omit<CreatableEntity, 'via' | 'description'>;

/**
 * A class the space knows of, where its declaration comes from, and what a form for one reads of it
 * (`FormDeclaration`: its label and glyph, whether it is the community's own, how it is made, and each
 * field and relation as declared) — so a form can be worked out from this list alone.
 */
export interface DeclaredClass extends FormDeclaration {
  name: string;
  source: 'core' | 'module' | 'space' | 'foreign';
  /** One of WE's own structural classes — see {@link WE_PLUMBING_CLASSES}. */
  plumbing: boolean;
  /** Its properties, then its relations, by name. */
  properties: string[];
  /** The property that names an instance, where one does. */
  nameProperty?: string;
  /** How the class asks to be read by an interpretation pass, where it says. */
  interpretationHint?: string;
  /** What a pass reading a call does with one it finds, where it is not the default (`ask`): `auto` or `never`. */
  adoption?: 'auto' | 'never';
  /** For a model the community defined, its own record's id: what the space's settings open it by. */
  shapeId?: string;
  /** For a class another app wrote, the class it is stored as (an IRI), where the backend says. */
  targetClass?: string;
}

export interface RecordCatalog {
  /** One display per kind that can be shown, by name. */
  displays: Record<string, RecordDisplay>;
  /** Every kind that can be shown: what can be made, then what can only be shown. */
  kinds: DisplayableKind[];
  /** What a person can make here: this space's own models first, then WE's. */
  creatable: CreatableEntity[];
  declared: DeclaredClass[];
  /** What an interpretation pass may write here — see {@link interpretationCandidatesOf}. */
  interpretable: string[];
}

/**
 * WE's own structural classes: the space itself, its containers, its settings and vocabularies, how
 * a board is drawn, who holds which role, what a model run did. None of them is something said in a
 * call, so none is offered for extraction — even where a space carries one under a target class WE
 * does not recognise (an older WE wrote it, or another WE-shaped app did), which is how one of these
 * names reaches `foreignInterpretationCandidates` at all.
 *
 * One explicit list, taken from the core manifest rather than worked out by a heuristic: everything
 * in it is a core entity that is not `extractable` (a test holds both). WE's content classes — the
 * blocks, `Topic`, a task — are deliberately absent, so a foreign class named like one of those is
 * reported as `shadowed` rather than dropped without a word.
 */
export const WE_PLUMBING_CLASSES: readonly string[] = [
  // The space and what holds things in it
  'Space',
  'CollectionBlock',
  'SpaceLandmark',
  'Shape',
  // Per-agent and per-space settings
  'AgentSettings',
  'SpacePreference',
  'SpaceTemplatePreference',
  'Template',
  'Theme',
  'BundleListing',
  'ReadMarker',
  'MutedAgent',
  // A person's own copies of their direct conversations
  'Conversation',
  'DirectMessage',
  // Who may do what
  'Policy',
  'Role',
  'RoleGrant',
  'RoleRevocation',
  'Wiring',
  // A community's vocabularies — the kinds, not the things
  'SignalType',
  'TaskState',
  'RelationshipType',
  'InvolvementType',
  // Reactions and parts people have in a record
  'Signal',
  'Involvement',
  // How a board or canvas draws its records
  'Placement',
  'TypeStyle',
  'EdgeRoute',
  // What a model did
  'ModelRun',
  'Amendment',
];

/**
 * Models that can be *shown* but are not content anybody creates from a picker — see
 * {@link displayableKinds}. Every core block is shown as well, whether or not it can be made.
 *
 * `Relationship` is drawn between two things rather than filled in from a picker, and it is read
 * constantly all the same: a line on a canvas is one, and clicking it is exactly the moment somebody
 * wants to read it.
 *
 * The space's vocabulary is made in its settings, never from a picker, and is read in an inspector
 * and on a map of what the space has defined — each as the fields its settings form asks for.
 */
export const DISPLAY_ONLY = [
  'Relationship',
  'SignalType',
  'RelationshipType',
  'TaskState',
  'InvolvementType',
  'Topic',
] as const;

/** Two strings in code-point order — the same on every host, whatever its language. */
const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const coreIcon = (core: CatalogCore, name: string) => core.icons[name] ?? 'cube';

/**
 * WE's own content a person can make, read straight off the core manifest — every block there is a
 * way to make, and how. See `creationPath`.
 *
 * Derived rather than listed, so a block that gains a form appears here with no second edit in a
 * different package — the failure mode a hardcoded table has is that it is correct on the day it is
 * written and silently stale afterwards. And by declaration rather than by name: nothing that is not
 * content needs a flag to stay out.
 */
export function coreCreatables(core: CatalogCore): CreatableEntity[] {
  return Object.entries(core.entities)
    .flatMap(([name, entity]) => {
      const via = creationPath(entity);
      if (!via) return [];
      return [
        {
          label: typeLabel(name, entity),
          value: name,
          icon: coreIcon(core, name),
          hue: kindHue(name),
          group: 'Built in',
          description: entity.description ?? '',
          via,
        },
      ];
    })
    .sort((a, b) => byCodePoint(a.label, b.label));
}

/** Models this community defined. Healthy ones only — a shape that failed adoption is not queryable. */
export function shapeCreatables(shapes: readonly CatalogShape[]): CreatableEntity[] {
  return shapes
    .filter((shape) => shape.manifest && !shape.problems.length)
    .map((shape) => ({
      label: typeLabel(shape.name, shape.manifest?.entities[shape.name], true),
      value: shape.name,
      icon: shape.icon || 'cube',
      hue: kindHue(shape.name),
      group: 'This space',
      description: shape.description ?? '',
      via: 'form' as const,
    }))
    .sort((a, b) => byCodePoint(a.label, b.label));
}

/**
 * Every model that can be *shown*, which is not the same set as every model that can be *made*.
 *
 * `Relationship` is the case that separated them, and the reason this exists. It is excluded from
 * the creatable list on purpose — a connection is drawn between two things rather than filled in from
 * a picker, so offering it in the "new record" list would be offering a form with two endpoints nobody
 * had chosen. But it is a `WeNode` with a label, a description, comments and signals, and clicking the
 * line that stands for it is exactly the moment somebody wants to read all of that.
 *
 * Deriving one list from the other quietly made "cannot be created here" mean "cannot be displayed",
 * so the inspector showed an empty panel for a connector whose name was drawn on the line beside it.
 * Two questions, two lists — and `CollectionBlock` is the second name it needed: every note on a
 * canvas is one, and every one of them opened that same empty panel.
 *
 * A space's own model named after one of these is left alone: it is already in the creatable list with
 * its own icon and label, and a display derived from the community's shape is the one that should win.
 * The creatable list is handed back as it is when nothing is added.
 */
export function displayableKinds(core: CatalogCore, creatable: CreatableEntity[]): DisplayableKind[] {
  const named = new Set(creatable.map((entity) => entity.value));
  /*
    Every core block too, including the ones there is no way to make — a divider still appears in a
    post, and a quote dropped on a canvas is an embed. The key and the inspector read a kind's name
    and glyph from here.
  */
  const blocks = Object.entries(core.entities)
    .filter(([, entity]) => entity.blockable)
    .map(([name]) => name);
  const extra = [...new Set([...DISPLAY_ONLY, ...blocks])]
    .filter((name) => !named.has(name) && core.entities[name])
    .map((name) => ({
      label: typeLabel(name, core.entities[name]),
      value: name,
      icon: coreIcon(core, name),
      hue: kindHue(name),
      group: 'Built in',
    }));
  return extra.length ? [...creatable, ...extra] : creatable;
}

/** The schema behind a model's name, and whether every property of it belongs to the author. */
export interface KindSchema {
  schema: EntitySchema;
  authorable: boolean;
  icon: string;
  label: string;
}

/**
 * The schema behind a name, and whether every property of it belongs to the author.
 *
 * A community shape carries its own manifest and is authorable in full; a core entity is offered
 * only the fields it declared. Shapes are consulted first so a space that names a model after one
 * of WE's own gets its own, which is the same precedence the graph host uses in reverse and for
 * the same reason — whichever is more local should win where the two can collide.
 */
export function kindSchemaOf(
  core: CatalogCore,
  shapes: readonly CatalogShape[],
  entity: string,
): KindSchema | undefined {
  const shape = shapes.find((row) => row.name === entity && row.manifest);
  const fromShape = shape?.manifest?.entities[entity];
  if (fromShape)
    return {
      schema: fromShape,
      authorable: true,
      icon: shape?.icon || 'cube',
      label: typeLabel(entity, fromShape, true),
    };

  const own = core.entities[entity];
  if (own) return { schema: own, authorable: false, icon: coreIcon(core, entity), label: typeLabel(entity, own) };
  return undefined;
}

/** A class the dataset holds, as a schema: its scalar properties, shown in the order its schema lists them. */
function foreignSchemaOf(entry: EntityManifestEntry): EntitySchema {
  const scalars = entry.properties.filter((p) => p.relatedEntity === undefined);
  const properties = Object.fromEntries(
    scalars.map((p) => [p.name, { type: p.type === 'uri' ? ('string' as const) : p.type }]),
  );
  return { properties, relations: {}, display: { fields: Object.keys(properties) } };
}

/**
 * Displays for the classes the dataset already had — every one its schema lists from other apps, which is
 * also every one a call may extract into — beside the ones `known` holds.
 *
 * No WE model says how to show one, so its scalar properties are listed as its schema names them —
 * without this an accepted record of one is an empty card, and opening the class from the schema lists
 * nothing readable. Display only: nothing here makes one creatable or placeable. WE's own structural
 * classes are left out, as is any class `known` already shows.
 */
export function foreignDisplays(
  entries: readonly EntityManifestEntry[],
  known: Readonly<Record<string, RecordDisplay>>,
): Record<string, RecordDisplay> {
  const out: Record<string, RecordDisplay> = {};
  const plumbing = new Set<string>(WE_PLUMBING_CLASSES);
  for (const entry of entries) {
    if (known[entry.name] || out[entry.name] || plumbing.has(entry.name)) continue;
    out[entry.name] = displayFor({
      entity: entry.name,
      label: modelLabel(entry.name),
      icon: 'cube',
      schema: foreignSchemaOf(entry),
      authorable: false,
    });
  }
  return out;
}

/**
 * Classes a space already has — registered by another app, or by hand — that a call may extract into.
 *
 * WE offers its own extractable vocabulary and the shapes a community adopted in WE. A space can also
 * hold classes WE did not write, and the backend extracts into those just as well: it resolves a class
 * by name from the space's own schema, with no WE model involved, and reads an interpretation hint where
 * the class has one and goes without where it does not. So every such class is offered — a space's
 * schema is the community's to point a call at, not WE's to filter. A class that carries a class-level
 * hint sorts first: it says how it should be read, so it is the likelier thing to want. WE's own
 * plumbing ({@link WE_PLUMBING_CLASSES}) is never offered.
 *
 * A foreign class named like a class WE already offers or defines is **not** offered. Every reader
 * resolves a name to one class, and for a shared name that is WE's — so a chip with that name would
 * extract into WE's class, not the one the space registered. Reported as `shadowed` so the caller can
 * say so, rather than merged in silence.
 *
 * `adopted` are the shapes this community defined in WE. Their stored schema reads as foreign too (no
 * WE model is registered globally for them), but they are offered — or not — by their own manifest's
 * `extractable`, so they are skipped here without a word.
 */
export function foreignInterpretationCandidates(
  foreign: readonly { name: string; interpretationHint?: string }[],
  { taken, adopted }: { taken: Iterable<string>; adopted: Iterable<string> },
): { offered: string[]; shadowed: string[] } {
  const takenNames = new Set(taken);
  const skipped = new Set([...adopted, ...WE_PLUMBING_CLASSES]);
  const hinted = new Set<string>();
  const unhinted = new Set<string>();
  const shadowed = new Set<string>();
  for (const { name, interpretationHint } of foreign) {
    if (skipped.has(name)) continue;
    if (takenNames.has(name)) shadowed.add(name);
    else (interpretationHint?.trim() ? hinted : unhinted).add(name);
  }
  for (const name of hinted) unhinted.delete(name);
  return { offered: [...[...hinted].sort(), ...[...unhinted].sort()], shadowed: [...shadowed].sort() };
}

/**
 * What could be interpreted in a space: core vocabulary that declares itself interpretable, then the
 * shapes the community adopted, then the classes the space already had.
 *
 * Core first because those are the entities every space has, so a list that grows as a community
 * defines models reads as an addition rather than a reshuffle. A shape with adoption problems is
 * excluded by `manifest` being null — an entity that is not queryable cannot be minted into either,
 * and offering it would produce a pass that fails on a name the backend has no shape for.
 *
 * The space's own classes come last, so WE's own read first: every class WE did not write, apart
 * from WE's own plumbing, those carrying an interpretation hint first — see
 * {@link foreignInterpretationCandidates}. One the name of which is already taken (`registered`: core
 * and every entity this host resolves) is `shadowed`, not offered.
 *
 * Deduplicated, because a space may name a shape after core vocabulary: the registry prefers the
 * native class, so the two names resolve to one class and requesting it twice would put the same
 * shape in the prompt twice at the community's expense.
 *
 * A subject class whose adoption rule is `never` is no candidate: a call is not asked to look for it, so no
 * proposal appears for it. `auto` stays a candidate; the executor writes it as a record.
 *
 * Candidacy is which models may be extracted into, not which names the registry happens to resolve:
 * an adopted model whose manifest is not extractable resolves all the same.
 */
export function interpretationCandidatesOf(
  core: CatalogCore,
  shapes: readonly { name: string; manifest: EntityManifest | null; problems?: readonly string[] }[],
  foreign: readonly { name: string; interpretationHint?: string }[],
  registered: readonly string[],
): { candidates: string[]; shadowed: string[] } {
  const { offered, shadowed } = foreignInterpretationCandidates(foreign, {
    taken: [...Object.keys(core.entities), ...registered],
    adopted: shapes.map((shape) => shape.name),
  });
  return {
    candidates: [
      ...new Set([
        ...interpretableEntities({ version: '', entities: core.entities }),
        // Not one that could not be adopted: the space has no model of it, so nothing could be read
        // or written as it — the rule `shapeCreatables` and `declaredClasses` keep.
        ...shapes.flatMap((shape) =>
          shape.manifest && !shape.problems?.length
            ? interpretableEntities(shape.manifest).filter(
                (name) => shape.manifest?.entities[name]?.adoption !== 'never',
              )
            : [],
        ),
        ...offered,
      ]),
    ],
    shadowed,
  };
}

/** The names of the community vocabularies the given models' properties draw their values from. */
export function vocabulariesNamed(core: CatalogCore, shapes: readonly CatalogShape[]): string[] {
  const schemas = [
    ...Object.values(core.entities),
    ...shapes.flatMap((shape) => Object.values(shape.manifest?.entities ?? {})),
  ];
  const names = new Set<string>();
  for (const schema of schemas) {
    for (const property of Object.values(schema.properties)) if (property.vocabulary) names.add(property.vocabulary);
  }
  return [...names].sort();
}

/** A property's declaration as a form reads it: only the keys a form needs, and only those set. */
function declaredField(property: EntitySchema['properties'][string]): DeclaredField {
  return {
    type: property.type,
    ...(property.required ? { required: true } : {}),
    ...(property.default !== undefined ? { default: property.default } : {}),
    ...(property.options?.length ? { options: [...property.options] } : {}),
    ...(property.format ? { format: property.format } : {}),
    ...(property.control ? { control: property.control } : {}),
  };
}

/** How a class looks and whether its fields are the author's, which the declaration alone does not say. */
interface ClassLook {
  label: string;
  icon: string;
  authorable: boolean;
}

function declaredClass(
  name: string,
  source: DeclaredClass['source'],
  schema: EntitySchema,
  look: ClassLook,
): DeclaredClass {
  const nameProperty = namePropertyOf(schema);
  const hint = schema.interpretationHint?.trim();
  return {
    name,
    source,
    plumbing: WE_PLUMBING_CLASSES.includes(name),
    properties: [...Object.keys(schema.properties), ...Object.keys(schema.relations ?? {})],
    ...(nameProperty ? { nameProperty } : {}),
    ...(hint ? { interpretationHint: hint } : {}),
    ...(schema.adoption === 'auto' || schema.adoption === 'never' ? { adoption: schema.adoption } : {}),
    label: look.label,
    icon: look.icon,
    authorable: look.authorable,
    blockable: schema.blockable === true,
    composed: schema.composed === true,
    authoring: schema.authoring?.fields ? [...schema.authoring.fields] : null,
    fields: Object.fromEntries(Object.entries(schema.properties).map(([key, value]) => [key, declaredField(value)])),
    relations: Object.fromEntries(
      Object.entries(schema.relations ?? {}).map(([key, value]) => [
        key,
        { target: value.target ?? '', many: value.cardinality === 'many' },
      ]),
    ),
  };
}

/**
 * Every class the space knows of, each once and from where its name resolves: this community's models
 * (a shadowed core model goes with it), WE's own, the modules', then what the dataset holds that none
 * of those names — each group by name, in code-point order.
 */
function declaredClasses(input: RecordCatalogInput): DeclaredClass[] {
  const out: DeclaredClass[] = [];
  const named = new Set<string>();
  const add = (
    source: DeclaredClass['source'],
    entries: [string, EntitySchema][],
    look: (name: string, schema: EntitySchema) => ClassLook,
  ) => {
    for (const [name, schema] of entries.sort(([a], [b]) => byCodePoint(a, b))) {
      if (named.has(name)) continue;
      named.add(name);
      const shapeId = source === 'space' ? shapeIds.get(name) : undefined;
      out.push({ ...declaredClass(name, source, schema, look(name, schema)), ...(shapeId ? { shapeId } : {}) });
    }
  };
  const shapeIcons = new Map((input.shapes ?? []).map((shape) => [shape.name, shape.icon]));
  const shapeIds = new Map((input.shapes ?? []).flatMap((shape) => (shape.id ? [[shape.name, shape.id]] : [])));
  // A community's model is named as its author named it, as `kindSchemaOf` names it.
  add(
    'space',
    (input.shapes ?? []).flatMap((shape): [string, EntitySchema][] => {
      const schema = shape.manifest && !shape.problems.length ? shape.manifest.entities[shape.name] : undefined;
      return schema ? [[shape.name, schema]] : [];
    }),
    (name, schema) => ({
      label: typeLabel(name, schema, true),
      icon: shapeIcons.get(name) || 'cube',
      authorable: true,
    }),
  );
  const builtIn = (name: string, schema: EntitySchema): ClassLook => ({
    label: typeLabel(name, schema),
    icon: coreIcon(core, name),
    authorable: false,
  });
  const { core } = input;
  add('core', Object.entries(core.entities), builtIn);
  add('module', Object.entries(input.modules ?? {}), builtIn);
  const taken = new Set([...named, ...(input.registered ?? []), ...(input.shapes ?? []).map((shape) => shape.name)]);
  const foreign = (input.declared ?? []).filter((entry) => !taken.has(entry.name));
  for (const entry of [...foreign].sort((a, b) => byCodePoint(a.name, b.name))) {
    if (taken.has(entry.name)) continue;
    taken.add(entry.name);
    const schema = foreignSchemaOf(entry);
    const nameProperty = entry.nameProperty || namePropertyOf(schema);
    const hint = entry.interpretationHint?.trim();
    // Nothing here makes one: a held class is shown, never offered a form.
    out.push({
      ...declaredClass(entry.name, 'foreign', schema, {
        label: modelLabel(entry.name),
        icon: 'cube',
        authorable: false,
      }),
      properties: entry.properties.map((property) => property.name),
      ...(nameProperty ? { nameProperty } : {}),
      ...(hint ? { interpretationHint: hint } : {}),
      ...(entry.targetClass ? { targetClass: entry.targetClass } : {}),
    });
  }
  return out;
}

/** The whole catalog, from the space's declarations. */
export function recordCatalog(input: RecordCatalogInput): RecordCatalog {
  const { core } = input;
  const shapes = input.shapes ?? [];
  const typeStyles = input.typeStyles ?? {};
  const vocabularies = input.vocabularies ?? {};

  // This space's own first: a community that has modelled its vocabulary means those models, and
  // WE's built-ins are the fallback rather than the headline.
  const creatable = [...shapeCreatables(shapes), ...coreCreatables(core)];
  const kinds = displayableKinds(core, creatable);

  /*
    One display per kind that can be shown, from the same declarations the forms come from, with the
    space's layer over the model's own presentation. Then a class the space already had, which no WE
    model says how to show — see `foreignDisplays`.
  */
  const displays: Record<string, RecordDisplay> = {};
  for (const kind of kinds) {
    const found = kindSchemaOf(core, shapes, kind.value);
    if (!found) continue;
    displays[kind.value] = displayFor({
      entity: kind.value,
      label: kind.label,
      icon: found.icon,
      schema: withPresentation(found.schema, typeStyles[kind.value]),
      authorable: found.authorable,
      vocabularyFor: (vocabulary) => vocabularies[vocabulary],
    });
  }

  return {
    displays: { ...displays, ...foreignDisplays(input.declared ?? [], displays) },
    kinds,
    creatable,
    declared: declaredClasses(input),
    interpretable: interpretationCandidatesOf(core, shapes, input.declared ?? [], input.registered ?? []).candidates,
  };
}
