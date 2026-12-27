/**
 * A space's own models, kept as the SHACL the executor already stores for them — and nothing else.
 *
 * Saving a model compiles its manifest into a class and installs its SHACL, the path every module
 * entity takes, then writes the annotation links that carry what SHACL cannot say (`shapeCodec.ts`).
 * Listing reads the two back into manifests: the structure and every link on the shape's nodes, the
 * annotations among them, in one `shapes(…, { links: true })` call. There is no second copy: when other software edits a model's shape, WE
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
} from './shapeCodec';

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

/**
 * A class as the perspective holds it, read in one `shapes(…, { links: true })` call: the shape, and
 * every link on its nodes — its own, WE's annotations and what other software wrote there. The
 * registry hides a predicate the SDK does not read, so a shape holding one can only be told by its
 * links, and `sameShape` reads it as one a save would change.
 */
interface StoredClass {
  held: HeldShape;
  /** The links as the perspective holds them, with the expression removing one needs. */
  expressions: LinkExpression[];
}

async function readClasses(perspective: PerspectiveProxy, names?: string[]): Promise<StoredClass[]> {
  const registered = await perspective.shapes(names, { links: true });
  return registered.map(({ shape, links = [] }) => {
    const unique = new Map<string, LinkLike>();
    for (const { data } of links) unique.set(linkKey(data), data);
    return { held: { shape, links: [...unique.values()] }, expressions: links };
  });
}

/** The annotation links of a stored class, as the expressions removing them needs. */
const annotationsOf = ({ expressions }: StoredClass): LinkExpression[] =>
  expressions.filter(({ data }) => isAnnotation(data));

/** Make a model's annotations say what `shape` says: add what is missing, remove what is stale. */
async function writeAnnotations(perspective: PerspectiveProxy, shape: ShapeInput): Promise<void> {
  const shacl = compiled(shape).generateSHACL().shape;
  const desired = annotationLinks(shape, shacl.toLinks());
  const desiredKeys = new Set(desired.map(linkKey));
  // The class is registered before its annotations are written, so its stored links are there to read:
  // those on the stored shape's nodes, which may be nodes the new shape no longer has.
  const stored = (await readClasses(perspective, shacl.targetClass ? [shacl.targetClass] : undefined))
    .filter(({ held }) => held.shape.nodeShapeUri === shacl.nodeShapeUri)
    .flatMap(annotationsOf);
  const storedKeys = new Set(stored.map(({ data }) => linkKey(data)));
  const stale = stored.filter(({ data }) => !desiredKeys.has(linkKey(data)));
  const missing = desired.filter((l) => !storedKeys.has(linkKey(l)));
  if (stale.length) await perspective.removeLinks(stale);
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
      // A marked node with no registered shape is an annotation the class outlived: nothing to list.
      const classes = (await readClasses(proxy(dataset))).filter(({ held }) =>
        held.links.some((link) => link.source === held.shape.nodeShapeUri && link.predicate === ANNOTATION.shapeId),
      );
      const shapes = classes.map(({ held }): StoredShape | null => {
        let read;
        try {
          read = readShape(held);
        } catch (error) {
          console.warn(`ad4m: the stored model at ${held.shape.nodeShapeUri} could not be read`, error);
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
      // The id is the node shape, which does not name its class: one read of every class finds it.
      const stored = (await readClasses(perspective)).find(({ held }) => held.shape.nodeShapeUri === id);
      // A class gone since the list leaves its annotations on the node itself: they go too, or a
      // class registered there again would bring the model back.
      const annotations = stored
        ? annotationsOf(stored)
        : (await perspective.get(new LinkQuery({ source: id }))).filter(({ data }) => isAnnotation(data));
      if (annotations.length) await perspective.removeLinks(annotations);
    },
  };
}
