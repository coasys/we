/**
 * A space's own models, kept as the SHACL the executor already stores for them — and nothing else.
 *
 * Saving a model compiles its manifest into a class and installs its SHACL, the path every module
 * entity takes, then writes the annotation links that carry what SHACL cannot say (`shapeCodec.ts`).
 * Listing reads the two back into manifests: the structure from `shapes()`, the annotations from the
 * annotation links, read by predicate for every shape at once. There is no second copy: when other software edits a model's shape, WE
 * reads the edit rather than overwriting it from a document of its own, and a shape holding more than
 * WE's manifest can say reads back as not editable, so a save from WE never drops it.
 *
 * ## Annotations survive an install
 *
 * The executor writes a registered class's own links and keeps every other link on its nodes, so
 * registering the class again — on a switch, or when a release changes it — leaves the annotations
 * where they are. Only a save writes them, diff-first, so a save with nothing to change writes nothing.
 *
 * ## Removing
 *
 * Takes away the annotations, so the space no longer lists the model as one of its own. The SHACL
 * stays: records of the model keep their type and remain readable as what they are.
 */
import { Link, type LinkExpression, LinkQuery, type PerspectiveProxy, type SHACLShape } from '@coasys/ad4m';
import {
  type DatasetHandle,
  type EntityManifest,
  type ShapeInput,
  shapeNamespace,
  type ShapeStore,
  type StoredShape,
} from '@we/backend-shared';

import { compileManifest } from './manifestCompiler';
import {
  ANNOTATION,
  annotationLinks,
  type HeldShape,
  isAnnotation,
  linkKey,
  type LinkLike,
  readShape,
  sameShape,
  shapeNodes,
} from './shapeCodec';
import { IRI_TERM, LINK_BATCH } from './undeclaredReverse';

const proxy = (dataset: DatasetHandle) => dataset as PerspectiveProxy;

type Shaped = { generateSHACL: () => { shape: SHACLShape } };

export interface Ad4mShapeStoreDeps {
  /** Compile a manifest for one dataset, as `SchemaPort.declareInDataset` does. */
  declare: (
    dataset: DatasetHandle,
    manifest: EntityManifest,
    opts: { moduleId: string; namespace?: string },
  ) => Record<string, unknown>;
  /** Install one compiled class's SHACL, as `SchemaPort.ensure` does. */
  ensure: (dataset: DatasetHandle, cls: unknown) => Promise<void>;
  /**
   * The class a relation's target names in this dataset, as `declare` resolves it. A model is
   * installed with its relations to other models resolved, so a rebuild compared with what is stored
   * has to resolve them the same way, or every model linking to another reads as changed.
   */
  resolveExternal?: (dataset: DatasetHandle, name: string) => unknown;
}

/** The module id a model compiles under: its shape id without the scheme, as the host adopts it. */
const moduleIdOf = (shapeId: string) => `shape/${shapeId.replace('we://shapes/', '')}`;

/** The model's class, compiled once for its SHACL — with its relations' targets resolved by `resolve`, where given. */
function compiled(shape: ShapeInput, resolve: (name: string) => unknown = () => undefined): Shaped {
  const classes = compileManifest(shape.manifest, {
    moduleId: moduleIdOf(shape.shapeId),
    namespace: shapeNamespace(shape.shapeId),
    resolveExternal: (name) => resolve(name) as never,
  });
  const cls = classes[shape.name];
  if (!cls) throw new Error(`shapes: the manifest does not declare "${shape.name}"`);
  return cls;
}

/** A model as a save would write it in this dataset. */
export function rebuiltFrom(deps: Ad4mShapeStoreDeps, dataset: DatasetHandle, shape: ShapeInput): HeldShape {
  const rebuilt = compiled(shape, (name) => deps.resolveExternal?.(dataset, name)).generateSHACL().shape;
  return { shape: rebuilt, links: annotationLinks(shape, rebuilt.toLinks()) };
}

/** Make a model's classes known in one dataset, writing nothing. */
export function declareModel(deps: Ad4mShapeStoreDeps, dataset: DatasetHandle, shape: ShapeInput) {
  return deps.declare(dataset, shape.manifest, {
    moduleId: moduleIdOf(shape.shapeId),
    namespace: shapeNamespace(shape.shapeId),
  });
}

/** One annotation link as the perspective holds it, with the expression removing it needs. */
interface HeldAnnotation {
  expression: LinkExpression;
  link: LinkExpression['data'];
}

/**
 * Every annotation link in the perspective, by the node it is on.
 *
 * The one way WE reads a shape's annotations, for `list`, `save` and `remove`: one `get` per
 * annotation predicate (a fixed number, see `ANNOTATION`), whatever the number of shapes and
 * properties. Reading each node's links would be one call per node shape and per property shape, and
 * a space with a few saved models held dozens. The caller takes the nodes it wants from the map with
 * {@link onNodes}.
 */
async function readAnnotations(perspective: PerspectiveProxy): Promise<Map<string, HeldAnnotation[]>> {
  const found = await Promise.all(
    Object.values(ANNOTATION).map((predicate) => perspective.get(new LinkQuery({ predicate }))),
  );
  const byNode = new Map<string, HeldAnnotation[]>();
  for (const expression of found.flat()) {
    const held = byNode.get(expression.data.source) ?? [];
    held.push({ expression, link: expression.data });
    byNode.set(expression.data.source, held);
  }
  return byNode;
}

/** The annotations on these nodes. */
const onNodes = (byNode: ReadonlyMap<string, HeldAnnotation[]>, nodes: readonly string[]): HeldAnnotation[] =>
  nodes.flatMap((node) => byNode.get(node) ?? []);

/**
 * A stored shape as `readShape` and `sameShape` take it: its own links, which the registry answers
 * as the shape, the annotations read beside it, and any link of other software on its nodes (see
 * {@link foreignLinks}). `readShape` needs the first two; `sameShape` also needs the last, to tell a
 * shape holding more than WE writes.
 */
function heldShape(shape: SHACLShape, annotations: readonly HeldAnnotation[], foreign: readonly LinkLike[]): HeldShape {
  const links = new Map<string, LinkLike>();
  for (const link of [...(shape.toLinks() as LinkLike[]), ...annotations.map(({ link }) => link), ...foreign])
    links.set(linkKey(link), link);
  return { shape, links: [...links.values()] };
}

/**
 * The links on these shapes' nodes that are neither the shape's own nor an annotation: what other
 * software wrote there. The registry hides a predicate the SDK does not read, so a shape holding one
 * can only be told by its links, and `sameShape` reads it as one a save would change.
 *
 * One SPARQL read names the (node, predicate) pairs on all the nodes at once (shape nodes are IRIs),
 * and only a pair that is not the shape's or an annotation is read as links, through `get`, so a
 * link the read filter leaves out is not counted. The common case is the one call.
 */
async function foreignLinks(perspective: PerspectiveProxy, shapes: readonly SHACLShape[]): Promise<LinkLike[]> {
  const known = new Set<string>();
  const nodes = new Set<string>();
  for (const shape of shapes) {
    for (const node of shapeNodes(shape)) nodes.add(node);
    for (const link of shape.toLinks() as LinkLike[]) known.add(`${link.source}\u0000${link.predicate ?? ''}`);
  }
  const unknown = (link: LinkLike) => !isAnnotation(link) && !known.has(`${link.source}\u0000${link.predicate ?? ''}`);

  const all = [...nodes].filter((node) => IRI_TERM.test(node));
  const pairs = new Map<string, LinkLike>();
  for (let i = 0; i < all.length; i += LINK_BATCH) {
    const values = all
      .slice(i, i + LINK_BATCH)
      .map((node) => `<${node}>`)
      .join(' ');
    const rows: unknown = await perspective.querySparql(
      `SELECT DISTINCT ?s ?p WHERE { VALUES ?s { ${values} } ?s ?p ?o . }`,
    );
    for (const row of Array.isArray(rows) ? (rows as Record<string, unknown>[]) : []) {
      if (typeof row.s !== 'string' || typeof row.p !== 'string') continue;
      const pair = { source: row.s, predicate: row.p, target: '' };
      if (unknown(pair)) pairs.set(`${pair.source}\u0000${pair.predicate}`, pair);
    }
  }
  const confirmed = await Promise.all(
    [...pairs.values()].map((pair) =>
      perspective.get(new LinkQuery({ source: pair.source, predicate: pair.predicate })),
    ),
  );
  return confirmed.flat().map((expression) => expression.data);
}

/** Every registered shape in the perspective, by its node shape. */
async function shapesByNode(perspective: PerspectiveProxy): Promise<Map<string, SHACLShape>> {
  const registered = await perspective.shapes();
  return new Map(registered.map(({ shape }) => [shape.nodeShapeUri, shape]));
}

/** Make a model's annotations say what `shape` says: add what is missing, remove what is stale. */
async function writeAnnotations(perspective: PerspectiveProxy, shape: ShapeInput): Promise<void> {
  const shacl = compiled(shape).generateSHACL().shape;
  const desired = annotationLinks(shape, shacl.toLinks());
  const desiredKeys = new Set(desired.map(linkKey));
  const stored = onNodes(await readAnnotations(perspective), shapeNodes(shacl));
  const storedKeys = new Set(stored.map(({ link }) => linkKey(link)));
  const stale = stored.filter(({ link }) => !desiredKeys.has(linkKey(link)));
  const missing = desired.filter((l) => !storedKeys.has(linkKey(l)));
  if (stale.length) await perspective.removeLinks(stale.map(({ expression }) => expression));
  if (missing.length) await perspective.addLinks(missing.map((l) => new Link(l)));
}

export function createAd4mShapeStore(deps: Ad4mShapeStoreDeps): ShapeStore {
  async function install(dataset: DatasetHandle, shape: ShapeInput): Promise<string> {
    const classes = declareModel(deps, dataset, shape);
    for (const cls of Object.values(classes)) await deps.ensure(dataset, cls);
    return compiled(shape).generateSHACL().shape.nodeShapeUri;
  }

  return {
    async list(dataset) {
      const perspective = proxy(dataset);
      const [annotations, registered] = await Promise.all([readAnnotations(perspective), shapesByNode(perspective)]);
      // A marked node with no registered shape is an annotation the class outlived: nothing to list.
      const shapeUris = [...annotations.entries()]
        .filter(([, held]) => held.some(({ link }) => link.predicate === ANNOTATION.shapeId))
        .map(([node]) => node)
        .filter((uri) => registered.has(uri));
      const foreign = await foreignLinks(
        perspective,
        shapeUris.map((uri) => registered.get(uri)!),
      );
      const shapes = shapeUris.map((shapeUri): StoredShape | null => {
        const stored = registered.get(shapeUri)!;
        const held = heldShape(
          stored,
          onNodes(annotations, shapeNodes(stored)),
          foreign.filter((link) => shapeNodes(stored).includes(link.source)),
        );
        let read;
        try {
          read = readShape(held);
        } catch (error) {
          console.warn(`ad4m: the stored model at ${shapeUri} could not be read`, error);
          return null;
        }
        if (!read) return null;
        const { shapeUri: id, manifest, ...record } = read;
        let editable = false;
        try {
          editable = sameShape(held, rebuiltFrom(deps, dataset, { ...record, manifest }));
        } catch {
          // A manifest that does not compile again is one saving would change.
        }
        return { id, ...record, manifest, editable };
      });
      return shapes.filter((shape): shape is StoredShape => shape !== null);
    },

    async save(dataset, shape) {
      const shapeUri = await install(dataset, shape);
      await writeAnnotations(proxy(dataset), shape);
      return shapeUri;
    },

    async remove(dataset, id) {
      const perspective = proxy(dataset);
      const stored = (await shapesByNode(perspective)).get(id);
      const nodes = stored ? shapeNodes(stored) : [id];
      const annotations = onNodes(await readAnnotations(perspective), nodes);
      if (annotations.length) await perspective.removeLinks(annotations.map(({ expression }) => expression));
    },
  };
}
