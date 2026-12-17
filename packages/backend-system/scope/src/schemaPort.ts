/**
 * The schema port over a scope's social DNA.
 *
 * A We manifest entity is a SHAPE definition: `EMIT CREATE(SHAPE …)` installs it into the
 * dataset's scope, `DESCRIBE` reads back what is installed. The correspondence is the mapping the
 * whole backend is built on:
 *
 *   We manifest → SHAPE(NAME e, CLASS iri,
 *                    PROPERTY(NAME p, TYPE t, REQUIRED?, PREDICATE?)…,
 *                    RELATION(NAME r, SHAPE "Target"?, MANY?, ORDERED?, PREDICATE?)…)
 *
 * `TYPE`: string/number/boolean map onto string/float/boolean; `datetime` and `json` ride as
 * `string` (the signals have no TYPE for them — see MAPPING.md). `ordered` maps onto `ORDERED`.
 * `flag`, `polymorphic` and `reverseOf` are client-side manifest facts with no def vocabulary; `reverseOf` relations are
 * never installed at all (they are read views, not statements).
 */
import {
  child,
  children,
  get,
  isRefusal,
  property,
  refusalKind,
  refusalMessage,
  refusalWhat,
  relation,
  type Scope,
  shape,
  t,
  type Tree,
} from '@ad4m-spec/core';
import type {
  DatasetHandle,
  EntityManifest,
  EntityManifestEntry,
  EntityManifestProperty,
  SchemaPort,
} from '@we/backend-shared';
import { CONTAINMENT_PREDICATE, manifestEntries, ModuleSchemasRefused } from '@we/backend-shared';
import { createJsonShapeStore, getEntityForDataset, mergeDynamicEntities, registerEntity } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';

import { compileEntities, type EntityRuntime } from './entities';
import {
  createOp,
  deleteOp,
  emitOps,
  fieldStmt,
  registerSpecs,
  resolvedEntity,
  type ScopeDataset,
  updateOp,
} from './scopeData';

/**
 * A dataset's customized interpretation hints: one `WeHints` instance per entity, ordinary instance
 * data (`ENTITY`, ?`CLASSHINT`, `PROPHINTS` as JSON; symbols are the upper-cased names). Customized = the instance exists.
 */
const HINTS_DEF = shape('WeHints', {
  classIri: 'we://we_hints',
  properties: [property('entity', 'string'), property('classHint', 'string'), property('propHints', 'string')],
});
const HINTS_PATTERN = '/WEHINTS(<e:ENTITY>|<c:CLASSHINT>|<p:PROPHINTS>|.)*';

interface StoredHints {
  id: string;
  classHint?: string;
  propHints: Record<string, string>;
}

async function readHints(dataset: ScopeDataset, entity: string): Promise<StoredHints | undefined> {
  await installMissingDefs(dataset, [{ entity: 'WeHints', def: HINTS_DEF }]);
  const answer = await dataset.scope.send(t('ASK', undefined, t('PATTERN', HINTS_PATTERN)));
  if (isRefusal(answer)) throw new Error(`hints: ${refusalKind(answer)} ${refusalMessage(answer) ?? ''}`);
  for (const match of children(answer, 'MATCH')) {
    const cap = (c: string) => {
      const node = child(match, c);
      return node?.children?.[node.children.length - 1]?.value;
    };
    if (cap('e') !== entity) continue;
    const id = get(match, 'INSTANCE');
    if (typeof id !== 'string') continue;
    let propHints: Record<string, string> = {};
    try {
      propHints = JSON.parse(String(cap('p') ?? '{}')) as Record<string, string>;
    } catch {
      /* a malformed record reads as no prop hints */
    }
    const classHint = cap('c');
    return { id, ...(typeof classHint === 'string' && classHint ? { classHint } : {}), propHints };
  }
  return undefined;
}

/** The payload `declare` hands back and `ensure`/`install*` consume: one entity's SHAPE def. */
export interface ShapePayload {
  entity: string;
  def: Tree;
  /** The module this entity was declared under — groups a flat payload list back into modules. */
  moduleId?: string;
}

const TYPE_MAP = { string: 'string', number: 'float', boolean: 'boolean', datetime: 'string', json: 'string' } as const;

/** `we://post_title` — the snake-case predicate leaf every backend mints the same way. */
const snakeCase = (s: string) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[\s-]+/g, '_')
    .toLowerCase();

interface DefOpts {
  moduleId?: string;
  predicates?: Record<string, string>;
}

/**
 * The predicate a field binds on the wire: declared, then the caller's override, then minted under
 * the module's subtree (the same rule `@we/backend-ad4m`'s compiler follows — identical predicates
 * keep adapter-stored instances readable by either backend).
 */
function predicateOf(
  entity: string,
  field: string,
  spec: { predicate?: string; containment?: boolean },
  opts?: DefOpts,
): string | undefined {
  return (
    spec.predicate ??
    // A containment relation is `we://child` on every backend — see CONTAINMENT_PREDICATE.
    (spec.containment ? CONTAINMENT_PREDICATE : undefined) ??
    opts?.predicates?.[`${entity}.${field}`] ??
    (opts?.moduleId ? `we://module/${opts.moduleId}/${snakeCase(field)}` : undefined)
  );
}

/** A manifest entity as a SHAPE definition tree (reverse relations dropped, per the file note). */
export function defTree(manifest: EntityManifest, name: string, opts?: DefOpts): Tree {
  const entity = resolvedEntity(manifest, name);
  return shape(name, {
    classIri: entity.flag
      ? entity.flag.value
      : opts?.moduleId
        ? `we://module/${opts.moduleId}/${snakeCase(name)}`
        : undefined,
    properties: Object.entries(entity.properties).map(([propName, p]) =>
      property(propName, TYPE_MAP[p.type], {
        // Deliberately no `required`: WE's `required` is a contract-level semantic (write-checks,
        // authoring), not a store invariant — the conformance surface itself creates records that
        // omit required fields. A REQUIRED child would make the scope refuse what the contract
        // allows, so the def carries name/type/predicate only, and required-ness stays in the
        // entries() and the manifest a Shape record stores.
        ...(predicateOf(name, propName, p, opts) !== undefined
          ? { predicate: predicateOf(name, propName, p, opts) }
          : {}),
      }),
    ),
    relations: Object.entries(entity.relations)
      .filter(([, r]) => !r.reverseOf)
      .map(([relName, r]) =>
        relation(relName, r.target || undefined, {
          many: r.cardinality !== 'one',
          ordered: r.cardinality !== 'one' && r.ordered === true,
          ...(predicateOf(name, relName, r, opts) !== undefined
            ? { predicate: predicateOf(name, relName, r, opts) }
            : {}),
        }),
      ),
    ...(entity.interpretationHint !== undefined ? { hint: entity.interpretationHint } : {}),
  });
}

/** `DESCRIBE` → the SHAPE def trees a dataset's social DNA carries. */
/**
 * The backend's own bookkeeping shapes (hint customisations, workflows): instance data the port
 * keeps, never a record type of the space — so not in what the space's social DNA reads as.
 */
export const INTERNAL_SHAPES = new Set(['WeHints', 'WeWorkflow', 'WeWorkflowItem']);

export async function describeDefs(scope: Scope, withInternal = false): Promise<Tree[]> {
  const answer = await scope.send(t('DESCRIBE'));
  if (isRefusal(answer)) {
    throw new Error(`DESCRIBE refused: ${refusalKind(answer)} ${refusalWhat(answer)} ${refusalMessage(answer) ?? ''}`);
  }
  const dna = child(answer, 'SOCIAL_DNA');
  const defs = dna ? children(dna, 'SHAPE') : [];
  return withInternal ? defs : defs.filter((d) => !INTERNAL_SHAPES.has(get(d, 'NAME') as string));
}

/** The shape names a dataset already carries — `NAME` child of each described def. */
const namesOf = (defs: Tree[]): Set<string> =>
  new Set(defs.map((d) => get(d, 'NAME') as string).filter((n): n is string => typeof n === 'string'));

/**
 * Emit the defs the dataset does not already hold — the idempotent half of every install call.
 * Returns the entity names newly installed.
 */
export async function installMissingDefs(dataset: ScopeDataset, defs: ShapePayload[]): Promise<string[]> {
  const existing = namesOf(await describeDefs(dataset.scope, true));
  const ops = defs.filter((d) => !existing.has(d.entity)).map((d) => t('CREATE', undefined, d.def));
  if (!ops.length) return [];
  await emitOps(dataset, ops);
  return defs.filter((d) => !existing.has(d.entity)).map((d) => d.entity);
}

/** One entity's manifest → a ShapePayload, or null for an abstract entity (nothing to install). */
function payloadOf(manifest: EntityManifest, name: string, opts?: DefOpts): ShapePayload | null {
  const entity = resolvedEntity(manifest, name);
  if (entity.abstract) return null;
  return {
    entity: name,
    def: defTree(manifest, name, opts),
    ...(opts?.moduleId !== undefined ? { moduleId: opts.moduleId } : {}),
  };
}

const payloadsOf = (manifest: EntityManifest, names?: readonly string[], opts?: DefOpts): ShapePayload[] =>
  (names ?? Object.keys(manifest.entities))
    .map((name) => payloadOf(manifest, name, opts))
    .filter((p): p is ShapePayload => p !== null);

/** Install each module's payloads in a batch of its own, collecting refusals per module. */
async function installModuleBatch(
  dataset: ScopeDataset,
  payloads: readonly unknown[],
): Promise<{ moduleId: string; reason: string }[]> {
  const byModule = new Map<string, ShapePayload[]>();
  for (const payload of payloads as ShapePayload[]) {
    const id = payload.moduleId ?? payload.entity;
    byModule.set(id, [...(byModule.get(id) ?? []), payload]);
  }
  const refused: { moduleId: string; reason: string }[] = [];
  for (const [moduleId, defs] of byModule) {
    try {
      await installMissingDefs(dataset, defs);
    } catch (error) {
      refused.push({ moduleId, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  return refused;
}

/**
 * The scope's DESCRIBE as neutral manifest entries, for shapes no declared manifest explains —
 * the read half of `foreignSchemas`.
 */
function foreignEntriesFromDefs(defs: Tree[], known: Set<string>): EntityManifestEntry[] {
  const out: EntityManifestEntry[] = [];
  for (const def of defs) {
    const name = get(def, 'NAME') as string | undefined;
    if (!name || known.has(name)) continue;
    const targetClass = (get(def, 'CLASS') as string | undefined) ?? '';
    const properties: EntityManifestProperty[] = [];
    for (const p of children(def, 'PROPERTY')) {
      const propName = get(p, 'NAME') as string;
      const specType = get(p, 'TYPE') as string | undefined;
      properties.push({
        name: propName,
        predicate: (get(p, 'PREDICATE') as string | undefined) ?? `${targetClass}#${propName}`,
        type: specType === 'boolean' ? 'boolean' : specType === 'integer' || specType === 'float' ? 'number' : 'string',
        isCollection: false,
        required: child(p, 'REQUIRED') !== undefined,
        writable: true,
      });
    }
    for (const r of children(def, 'RELATION')) {
      const relName = get(r, 'NAME') as string;
      const target = get(r, 'SHAPE') as string | undefined;
      properties.push({
        name: relName,
        predicate: (get(r, 'PREDICATE') as string | undefined) ?? `${targetClass}#${relName}`,
        type: 'uri',
        isCollection: child(r, 'MANY') !== undefined,
        required: false,
        writable: true,
        ...(target !== undefined ? { relatedEntity: target } : {}),
      });
    }
    out.push({ name, targetClass, properties });
  }
  return out;
}

/**
 * The scope-backed schema port. `declare` compiles a manifest into entity classes and SHAPE
 * payloads; the installs emit those payloads into the dataset's scope where the shape is missing.
 */
export function createScopeSchemaPort(runtime: EntityRuntime): SchemaPort {
  const registry = runtime.registry;

  // Declared hint defaults by entity, captured at declare time (they are the manifest's); a
  // dataset's customizations are `WeHints` instances in it (see `readHints`).
  /** The manifest each declared entity came from — `ensure` builds a class's def from it. */
  const manifestOf = new Map<string, EntityManifest>();
  const declaredHints = new Map<string, { classHint?: string; propHints: Record<string, string> }>();

  const seedDeclaredHints = (manifest: Parameters<SchemaPort['declare']>[0]) => {
    for (const [name, entity] of Object.entries(manifest.entities)) {
      const propHints: Record<string, string> = {};
      for (const [property, spec] of Object.entries(entity.properties)) {
        if (spec.interpretationHint) propHints[property] = spec.interpretationHint;
      }
      declaredHints.set(name, {
        ...(entity.interpretationHint ? { classHint: entity.interpretationHint } : {}),
        propHints,
      });
    }
  };

  const datasetOf = (handle: DatasetHandle): ScopeDataset => {
    const entry = handle as ScopeDataset | undefined;
    if (!entry || typeof entry !== 'object' || !('scope' in entry)) {
      throw new Error('scope schema port needs the dataset handle the lifecycle minted — use `.handle`');
    }
    return entry;
  };

  /** The known set: every entity a declare ever named, core included. */
  const declaredNames = () => new Set(registry.keys());

  const compileAndRegister = (manifest: EntityManifest, dataset?: ScopeDataset) => {
    registerSpecs(manifest, registry);
    for (const name of Object.keys(manifest.entities)) manifestOf.set(name, manifest);
    const compiled = compileEntities(manifest, runtime);
    if (dataset) {
      mergeDynamicEntities(dataset.uuid, compiled);
    } else {
      for (const [name, cls] of Object.entries(compiled)) registerEntity(name, cls as never);
    }
    return compiled;
  };

  return {
    installRoot: async (dataset) => {
      // The root dataset's configuration entities are the same def vocabulary as a space's — the
      // contract splits them by which dataset the host installs them into, not by content.
      await installMissingDefs(datasetOf(dataset), payloadsOf(CORE_MANIFEST));
    },

    installSpace: async (dataset, moduleSchemas) => {
      const ds = datasetOf(dataset);
      await installMissingDefs(ds, payloadsOf(CORE_MANIFEST));
      const refused = await installModuleBatch(ds, moduleSchemas);
      if (refused.length) throw new ModuleSchemasRefused(refused);
    },

    installModules: async (dataset, moduleSchemas) => {
      const refused = await installModuleBatch(datasetOf(dataset), moduleSchemas);
      if (refused.length) throw new ModuleSchemasRefused(refused);
    },

    /**
     * Bring a dataset's space schemas up to date: defs it never had are emitted. A def that
     * *changed* cannot be replaced — the signals have no SHAPE-update op — so refreshSpace
     * installs the missing and honestly cannot upgrade the stale (MAPPING.md).
     */
    refreshSpace: (dataset) => installMissingDefs(datasetOf(dataset), payloadsOf(CORE_MANIFEST)),

    /**
     * `schema` is what `declare` handed back (a ShapePayload) — or, as the shell passes it, the
     * registered entity class itself: its def is built from the manifest that declared it.
     */
    ensure: async (dataset, schema) => {
      const payload = schema as Partial<ShapePayload> & { entityName?: string; name?: string };
      if (payload.def && payload.entity) {
        await installMissingDefs(datasetOf(dataset), [payload as ShapePayload]);
        return;
      }
      const name = payload.entityName ?? (typeof schema === 'function' ? payload.name : undefined);
      const manifest = name
        ? (manifestOf.get(name) ?? (CORE_MANIFEST.entities[name] ? CORE_MANIFEST : undefined))
        : undefined;
      const resolved = name && manifest ? payloadOf(manifest, name) : null;
      if (!resolved) throw new Error(`ensure: no shape for ${name ?? 'this schema'}`);
      await installMissingDefs(datasetOf(dataset), [resolved]);
    },

    // Shape docs persist as `Shape` records through the entities themselves — the store's file
    // property needs its Shape def first, which the ensure installs.
    shapes: createJsonShapeStore(async (dataset) => {
      await installMissingDefs(datasetOf(dataset), payloadsOf(CORE_MANIFEST, ['Shape']));
    }),

    hasCoreSchema: async (dataset) => {
      const names = namesOf(await describeDefs(datasetOf(dataset).scope));
      return [...new Set(payloadsOf(CORE_MANIFEST).map((p) => p.entity))].every((n) => names.has(n));
    },

    hasAnySchema: async (dataset) => (await describeDefs(datasetOf(dataset).scope)).length > 0,

    foreignSchemas: async (dataset) => {
      const ds = datasetOf(dataset);
      const defs = await describeDefs(ds.scope);
      // A shape declared for another dataset (a module's, through declareInDataset) and held here
      // too: this dataset gets its class as well, from the manifest that declared it.
      const manifests = new Set<EntityManifest>();
      for (const name of namesOf(defs)) {
        const manifest = manifestOf.get(name);
        if (manifest && !getEntityForDataset(name) && !getEntityForDataset(name, ds)) manifests.add(manifest);
      }
      for (const manifest of manifests) mergeDynamicEntities(ds.uuid, compileEntities(manifest, runtime));
      const entries = foreignEntriesFromDefs(defs, declaredNames());
      // Adopt them: each foreign shape becomes a synthesised entity in this dataset's registry.
      for (const entry of entries) {
        const manifest: EntityManifest = {
          version: 'foreign',
          entities: {
            [entry.name]: {
              properties: Object.fromEntries(
                entry.properties
                  .filter((p) => p.type !== 'uri')
                  .map((p) => [
                    p.name,
                    { type: p.type === 'number' ? 'number' : p.type === 'boolean' ? 'boolean' : 'string' },
                  ]),
              ),
              relations: Object.fromEntries(
                entry.properties
                  .filter((p) => p.type === 'uri')
                  .map((p) => [
                    p.name,
                    { target: p.relatedEntity ?? '', cardinality: p.isCollection ? 'many' : 'one' },
                  ]),
              ),
              namespace: entry.targetClass.replace(/[^:/#]+$/, ''),
            },
          },
        };
        registerSpecs(manifest, registry);
        const compiled = compileEntities(manifest, runtime);
        mergeDynamicEntities(ds.uuid, compiled);
      }
      return entries;
    },

    foreignEntries: async (dataset) =>
      foreignEntriesFromDefs(await describeDefs(datasetOf(dataset).scope), declaredNames()),

    declare: (manifest, opts) => {
      seedDeclaredHints(manifest);
      for (const name of Object.keys(manifest.entities)) manifestOf.set(name, manifest);
      compileAndRegister(manifest);
      return Object.fromEntries(
        Object.keys(manifest.entities)
          .map((name) => [name, payloadOf(manifest, name, opts)])
          .filter((entry): entry is [string, ShapePayload] => entry[1] !== null),
      );
    },

    /**
     * The neutral projection with this backend's bindings applied: declared predicates and
     * overrides as-is, and the module-subtree minted predicates `declare` writes into the SHAPE
     * defs — so a `via` resolved against these entries names what the wire holds.
     */
    entries: (manifest, opts) => {
      const entries = manifestEntries(manifest, { parents: CORE_MANIFEST });
      for (const entry of entries) {
        const entity = resolvedEntity(manifest, entry.name);
        for (const prop of entry.properties) {
          prop.predicate = predicateOf(entry.name, prop.name, { predicate: prop.predicate }, opts) ?? prop.predicate;
        }
        // A member the manifest names but mints no predicate for gets the module's minted one —
        // manifestEntries skipped it for lacking `predicate`, which is exactly the case this rule covers.
        for (const [field, spec] of Object.entries(entity.properties)) {
          if (!entry.properties.some((p) => p.name === field)) {
            const predicate = predicateOf(entry.name, field, spec, opts);
            if (predicate) {
              entry.properties.push({
                name: field,
                predicate,
                type: spec.type === 'number' ? 'number' : spec.type === 'boolean' ? 'boolean' : 'string',
                isCollection: false,
                required: spec.required ?? false,
                writable: true,
              });
            }
          }
        }
        for (const [field, spec] of Object.entries(entity.relations)) {
          if (!entry.properties.some((p) => p.name === field)) {
            const predicate = predicateOf(entry.name, field, spec, opts);
            if (predicate) {
              entry.properties.push({
                name: field,
                predicate,
                type: 'uri',
                isCollection: spec.cardinality === 'many',
                required: false,
                writable: true,
                ...(spec.target ? { relatedEntity: spec.target } : {}),
              });
            }
          }
        }
      }
      return entries;
    },

    declareInDataset: (dataset, manifest, opts) => {
      seedDeclaredHints(manifest);
      compileAndRegister(manifest, datasetOf(dataset));
      return Object.fromEntries(
        Object.keys(manifest.entities)
          .map((name) => [name, payloadOf(manifest, name, opts)])
          .filter((entry): entry is [string, ShapePayload] => entry[1] !== null),
      );
    },

    interpretationHints: async (dataset, entity) => {
      const declared = declaredHints.get(entity);
      if (!declared) return null;
      const custom = await readHints(dataset as ScopeDataset, entity);
      return custom
        ? {
            ...(custom.classHint !== undefined ? { classHint: custom.classHint } : {}),
            propHints: custom.propHints,
            customized: true,
          }
        : {
            ...(declared.classHint !== undefined ? { classHint: declared.classHint } : {}),
            propHints: { ...declared.propHints },
            customized: false,
          };
    },

    setInterpretationHints: async (dataset, entity, hints) => {
      const declared = declaredHints.get(entity);
      if (!declared) throw new Error(`setInterpretationHints: no declared entity "${entity}"`);
      const ds = dataset as ScopeDataset;
      const stored = await readHints(ds, entity);
      const current: { classHint?: string; propHints: Record<string, string> } = stored
        ? {
            ...(stored.classHint !== undefined ? { classHint: stored.classHint } : {}),
            propHints: { ...stored.propHints },
          }
        : {
            ...(declared.classHint !== undefined ? { classHint: declared.classHint } : {}),
            propHints: { ...declared.propHints },
          };
      if (hints.classHint !== undefined) {
        if (hints.classHint) current.classHint = hints.classHint;
        else delete current.classHint;
      }
      for (const [name, hint] of Object.entries(hints.propHints ?? {})) {
        if (hint) current.propHints[name] = hint;
        else delete current.propHints[name];
      }
      const fields = [
        fieldStmt('ENTITY', entity),
        fieldStmt('CLASSHINT', current.classHint ?? ''),
        fieldStmt('PROPHINTS', JSON.stringify(current.propHints)),
      ];
      await emitOps(ds, [
        stored ? updateOp(stored.id, { set: fields }) : createOp('WeHints', `urn:uuid:${crypto.randomUUID()}`, fields),
      ]);
    },

    resetInterpretationHints: async (dataset, entity) => {
      const stored = await readHints(dataset as ScopeDataset, entity);
      if (stored) await emitOps(dataset as ScopeDataset, [deleteOp(stored.id)]);
    },
  };
}
