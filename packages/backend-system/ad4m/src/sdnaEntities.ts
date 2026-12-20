import { type Ad4mModel, Link, LinkQuery, type PerspectiveProxy, SHACLShape } from '@coasys/ad4m';
import { ModuleSchemasRefused, REC } from '@we/backend-shared';
import { getEntityTargetClass } from '@we/entities';

import { classNameOf } from './className';
import { AD4M_CONTAINMENT_PREDICATE } from './containment';
import {
  AgentSettings,
  Amendment,
  AudioBlock,
  BundleListing,
  CalloutBlock,
  CodeBlock,
  CollectionBlock,
  DividerBlock,
  EdgeRoute,
  EmbedBlock,
  EventBlock,
  FileBlock,
  ImageBlock,
  Involvement,
  InvolvementType,
  LinkBlock,
  LocationBlock,
  ModelRun,
  MutedAgent,
  Placement,
  Policy,
  ReadMarker,
  Relationship,
  RelationshipType,
  Role,
  RoleGrant,
  RoleRevocation,
  Shape,
  Signal,
  SignalType,
  Space,
  SpaceLandmark,
  SpacePreference,
  SpaceTemplatePreference,
  TagBlock,
  TaskBlock,
  TaskState,
  Template,
  TemplateVersion,
  TextBlock,
  Theme,
  Topic,
  TypeStyle,
  VideoBlock,
  WeNode,
  Wiring,
} from './entities';
import { moduleOfModel } from './manifestCompiler';
import { entityNameOfClass } from './recordTypes';
import { rpcStatus } from './rpcStatus';

export { classNameOf };

/**
 * All SDNA models that belong to the we-root system perspective.
 * Centralised here so both AdamStore branches (create vs restore) always
 * register the same complete set.
 */
export const ROOT_MODELS = [
  AgentSettings,
  SpacePreference,
  SpaceTemplatePreference,
  Template,
  // The log of a view's saves, kept where the view is: here for a view in the agent's library.
  TemplateVersion,
  Theme,
  LocationBlock,
  // Per-agent private state. Root-dataset models by definition — written into a space they would
  // sync one agent's read positions, and their mute list, to every member of that community.
  ReadMarker,
  MutedAgent,
  // What a model was asked to do about a root record, such as a template, and what it wrote.
  ModelRun,
  // The editor's chats: a `CollectionBlock` of kind `chat`, its messages `TextBlock`s.
  CollectionBlock,
  TextBlock,
] as const;

/** Marker on the shape node: this shape's hints were tuned by the space and must not be reverted. */
export const HINTS_CUSTOMIZED_PREDICATE = 'we://interpretation_customized';

/**
 * The stored shape of the class `targetClass`, as the executor reads it, or `null` when it has none.
 * Asked by the target class: `shapes()` takes one as well as a name, and a name can be two classes'.
 */
export async function storedShapeOf(p: PerspectiveProxy, targetClass: string): Promise<SHACLShape | null> {
  const found = await p.shapes([targetClass]);
  return found.find((record) => record.shape.targetClass === targetClass)?.shape ?? null;
}

/** A model's declared shape, as `Ad4mModel.registerAll` sends it. */
function declaredShapeOf(model: typeof Ad4mModel): SHACLShape {
  const { shape } = model.generateSHACL() as { shape: SHACLShape | null };
  if (!shape) throw new Error(`Class ${model.name} has no shape: declare it with @Model.`);
  return shape;
}

/**
 * The declared shape with the hints a space tuned put in.
 *
 * Structure comes from the model, as on every registration. Hints come from the stored shape: the
 * class hint, and each property's hint by property name. A property the stored shape does not have
 * keeps its declared hint, because nobody tuned it.
 */
export function withTunedHints(declared: SHACLShape, stored: SHACLShape): SHACLShape {
  const merged = SHACLShape.fromJSON(declared.toJSON());
  if (stored.interpretationHint) merged.interpretationHint = stored.interpretationHint;
  else delete merged.interpretationHint;
  const storedByName = new Map(stored.properties.filter((p) => p.name).map((p) => [p.name!, p]));
  for (const property of merged.properties) {
    const tuned = property.name ? storedByName.get(property.name) : undefined;
    if (!tuned) continue;
    if (tuned.interpretationHint) property.interpretationHint = tuned.interpretationHint;
    else delete property.interpretationHint;
  }
  return merged;
}

/** One caller's request waiting for a round: the shapes it declared, and how to answer it. */
interface RegistrationRequest {
  declared: Map<typeof Ad4mModel, SHACLShape>;
  resolve: (written: string[]) => void;
  reject: (error: unknown) => void;
}

/** The requests of one perspective that no round has taken yet, and whether a round is under way. */
interface RegistrationQueue {
  pending: RegistrationRequest[];
  running: boolean;
}

/** Per perspective proxy (the SDK keeps one per perspective). Held weakly, so a closed perspective's queue goes with it. */
const registrationQueues = new WeakMap<PerspectiveProxy, RegistrationQueue>();

/**
 * Register these models' shapes, and answer the entities the executor wrote for them.
 *
 * **Requests close together on one perspective share a round.** A space open starts many callers
 * (the install of WE's models, each module as it starts, `ensureEntityRegistered` for one model
 * each), and one round per caller cost one marker read, one `registerShapes` and a containment read
 * each, nearly all of them answered `written: []`. A request waits for the end of the current tick,
 * and for any round already running on its perspective; everything waiting then goes as one round
 * ({@link registerRound}): one marker read, one `registerShapes`, at most one containment read.
 * A request never skips its registration for having been sent before: the executor decides what
 * changed. The promise settles only after the executor holds the shapes, as before, so a caller can
 * query straight after.
 *
 * **A refused round names who it refused.** The executor refuses a whole call when one shape in it
 * is refused (a 400), writing nothing from it, and cannot say whose shape it was. So a refused round
 * of several requests is tried again request by request, each as a round of its own: the request
 * that is refused rejects with the executor's error, and the others are in. `installModuleSdna`
 * sends one request per module, so this is how it learns which module the executor refused. A
 * failure that is not a 400 is not a refusal, and rejects every request of the round as it is.
 */
async function registerModels(p: PerspectiveProxy, models: readonly (typeof Ad4mModel)[]): Promise<string[]> {
  // A model with no shape rejects its own caller, before the round it would have joined.
  const declared = new Map<typeof Ad4mModel, SHACLShape>();
  for (const model of models) {
    if (!Object.prototype.hasOwnProperty.call(model, 'builtinUri')) declared.set(model, declaredShapeOf(model));
  }
  if (declared.size === 0) return [];

  let queue = registrationQueues.get(p);
  if (!queue) registrationQueues.set(p, (queue = { pending: [], running: false }));
  const waiting = queue;
  return new Promise<string[]>((resolve, reject) => {
    waiting.pending.push({ declared, resolve, reject });
    if (!waiting.running) {
      waiting.running = true;
      // After this tick's other requests, so they go in the same round.
      void Promise.resolve().then(() => drainRegistrations(p, waiting));
    }
  });
}

/** Run rounds on one perspective until no request is waiting. */
async function drainRegistrations(p: PerspectiveProxy, queue: RegistrationQueue): Promise<void> {
  try {
    while (queue.pending.length > 0) {
      const round = queue.pending.splice(0);
      await settleRound(p, round);
    }
  } finally {
    queue.running = false;
  }
}

/** One round for these requests, falling back to a round per request when the executor refuses it. */
async function settleRound(p: PerspectiveProxy, round: RegistrationRequest[]): Promise<void> {
  try {
    const written = await registerRound(p, round);
    for (const request of round) request.resolve(namesWritten(p, written, request, round));
  } catch (error) {
    if (round.length > 1 && rpcStatus(error) === 400) {
      for (const request of round) {
        try {
          request.resolve(namesWritten(p, await registerRound(p, [request]), request, [request]));
        } catch (own) {
          request.reject(own);
        }
      }
      return;
    }
    for (const request of round) request.reject(error);
  }
}

/**
 * Register the shapes of these requests in one `registerShapes` call, and answer the target class
 * IRIs (or, from an older executor, names) the executor wrote.
 *
 * The executor compares each shape with the one it stores and writes only the differences, so this
 * is safe to call on every start and on every space switch, from any number of peers. It answers
 * once the executor reads the new shapes, so a query can run straight after.
 *
 * **Tuned hints.** The executor counts `ad4m://interpretation_hint` as part of a shape. A space that
 * tuned its hints (the `we://interpretation_customized` marker on the shape node) would lose them to
 * the declared shape's hints on the next switch. So the marker is read first, **in every round**:
 * a peer can tune hints at any time, and a marker set kept from an earlier round would revert the
 * tuning. In the common case there is none, and the declared shapes go as they are. A marked shape
 * goes with its stored hints put in: see {@link withTunedHints}. The marker is a link of WE's own,
 * which the executor keeps when it rewrites a shape.
 */
async function registerRound(p: PerspectiveProxy, round: readonly RegistrationRequest[]): Promise<string[]> {
  // One shape per model, though several requests name it.
  const declared = [...new Map(round.flatMap((request) => [...request.declared])).values()];

  const marked = new Set(
    (await p.get(new LinkQuery({ predicate: HINTS_CUSTOMIZED_PREDICATE }))).map((link) => link.data.source),
  );
  let shapes = declared;
  if (marked.size > 0) {
    const stored = await p.shapes([
      ...new Set(declared.flatMap((shape) => (shape.targetClass ? [shape.targetClass] : []))),
    ]);
    const tuned = new Map(
      stored
        .filter((record) => marked.has(record.shape.nodeShapeUri) && record.shape.targetClass)
        .map((record) => [record.shape.targetClass!, record.shape]),
    );
    shapes = declared.map((shape) => {
      const storedShape = shape.targetClass ? tuned.get(shape.targetClass) : undefined;
      return storedShape ? withTunedHints(shape, storedShape) : shape;
    });
  }

  const { written } = await p.registerShapes(shapes);
  await declareContainment(p, shapes);
  return written;
}

/**
 * The entities of `written` that are this request's, by entity name.
 *
 * The executor names each class it wrote by its target class IRI (two classes may share a name).
 * The port answers entity names: the name the class is registered under in WE, or, for a class not
 * registered yet (the registry fills when the backend's ports are made), the name of the class it
 * sent. An executor that answered names passes through as it is. In a round of several requests, a
 * class another request sent is that request's to report.
 */
function namesWritten(
  p: PerspectiveProxy,
  written: readonly string[],
  request: RegistrationRequest,
  round: readonly RegistrationRequest[],
): string[] {
  const classesOf = (r: RegistrationRequest) => new Set([...r.declared.values()].map((shape) => shape.targetClass));
  const sent = classesOf(request);
  const others = new Set(round.filter((r) => r !== request).flatMap((r) => [...classesOf(r)]));
  return written
    .filter((key) => sent.has(key) || !others.has(key))
    .map((key) => {
      const name = entityNameOfClass(key, p);
      return name === key && sent.has(key) ? classNameOf(key) : name;
    });
}

/** `has_child rdfs:subPropertyOf rec:part`: what makes this backend's containment predicate readable as containment. */
export const CONTAINMENT_DECLARATION = {
  source: AD4M_CONTAINMENT_PREDICATE,
  predicate: 'http://www.w3.org/2000/01/rdf-schema#subPropertyOf',
  target: REC.part,
} as const;

/**
 * Say, once per perspective, that `has_child` is containment: `has_child rdfs:subPropertyOf rec:part`.
 *
 * The Records spec's RDF reading marks a containment relation by its predicate being a sub-property
 * of `rec:part`, so a reader that knows nothing of this backend can tell a record's parts from what
 * it merely points at. Written beside the first shapes that hold anything through `has_child`, read
 * first so a second registration writes nothing. Once seen or written for a perspective, it is
 * remembered for the session, so a later round reads nothing.
 */
async function declareContainment(p: PerspectiveProxy, shapes: readonly SHACLShape[]): Promise<void> {
  if (!shapes.some((shape) => shape.properties.some((property) => property.path === AD4M_CONTAINMENT_PREDICATE)))
    return;
  if (containmentDeclared.has(p)) return;
  if ((await p.get(new LinkQuery(CONTAINMENT_DECLARATION))).length === 0)
    await p.add(new Link({ ...CONTAINMENT_DECLARATION }));
  containmentDeclared.add(p);
}

/**
 * The perspectives this session has seen carry the containment declaration, or has written it to.
 * Only a positive answer is kept: a declaration is never taken away by WE, and a read that found
 * none is not a fact to remember. Held weakly, so a closed perspective's proxy goes with it.
 */
const containmentDeclared = new WeakSet<PerspectiveProxy>();

/**
 * Whether a model's class is registered in the perspective, with a shape the executor can read. A
 * read; it writes nothing.
 *
 * Asked through `shapes()`, the same registry every model query resolves its class from, so "yes"
 * here means a query for the model can run.
 */
export async function isEntityRegistered(p: PerspectiveProxy, model: typeof Ad4mModel): Promise<boolean> {
  const targetClass = getEntityTargetClass(model);
  return targetClass ? (await storedShapeOf(p, targetClass)) !== null : false;
}

/** Register one model. See {@link registerModels}. */
export async function ensureEntityRegistered(p: PerspectiveProxy, model: typeof Ad4mModel): Promise<void> {
  await registerModels(p, [model]);
}

/**
 * Registers all root SDNA models on the given perspective. Safe to call on every boot: an unchanged
 * shape writes nothing.
 */
export async function installRootSdna(p: PerspectiveProxy): Promise<void> {
  // Configuration only. Agent-scoped module entities install into the personal space, beside the
  // content they belong with — see `SYSTEM_DATASET_NAMES` in the app shell.
  await registerModels(p, [...ROOT_MODELS]);
}

/**
 * All SDNA models that belong to a WE space perspective.
 * Centralised here so both SpaceStore and AdamStore can reference the same
 * list without creating a circular dependency.
 */
export const SPACE_MODELS = [
  Space,
  // The shape *catalogue* — Shape records are how a space carries its own content models, so the
  // entity that holds them installs into every space alongside Space itself.
  Shape,
  // Connections members draw between records. A space model rather than a root one: a relationship
  // is a claim made *to* a community, argued with in its comments and weighted by its signals, and
  // one held privately would be a note to self wearing the shape of a shared statement.
  Relationship,
  // The kinds of connection this community makes — its own vocabulary, alongside SignalType, which
  // is the same idea for reactions.
  RelationshipType,
  /*
    And the subjects it talks about — the third member of that family, and it was missing.

    Declared in the manifest, generated as a class, exported, listed in the core manifest, rendered
    by a section of space settings, and never registered here — so `getEntity('Topic')` threw and
    every visit to Vocabulary raised "Model Topic is not available in this perspective". The section
    was complete and the model it queries did not exist as far as the renderer was concerned.

    A space model rather than a root one, for `RelationshipType`'s reason: what a community is about
    is a claim made *to* that community, and one held privately would be a note to self wearing the
    shape of a shared term.
  */
  Topic,
  // Where things sit on a board. Shared for the same reason: a board everyone sees arranged
  // differently is not a board, it is everyone's own sketch of one.
  Placement,
  // And how a board draws each kind of thing — the board's own vocabulary of colour, which is
  // shared for exactly the reason its arrangement is.
  TypeStyle,
  // Which record plays which part in this space — its canvas, say. Shared: a role is how every
  // member's template finds the same record, so one held privately would point each member at a
  // different canvas.
  SpaceLandmark,
  // How a board draws its connections. Shared with the arrangement it is part of: a line somebody
  // routed clear of the cards is tidying everyone can see, and a board where each member's
  // connectors take a different path is the same non-board as one where the cards move per member.
  EdgeRoute,
  /*
    That a call was read, and how it went.

    Shared, because the reading is the community's: a pass any member starts spends the node's
    budget and writes into everyone's space, so "this was read twice and failed once" is a fact
    about the call rather than about whoever happened to be watching. Private, it would answer
    differently for every member, and for most of them not at all.
  */
  ModelRun,
  /*
    A change a pass suggested to a record that already existed, and somebody kept.

    Shared for the same reason the pass is, and one step more so: an amendment is the record of a
    *decision*, and the decision was taken on everyone's behalf — the value it applied is in the
    space for every member to read, so the account of where that value came from has to be too.
    Private, a member would see the record change with no explanation that anybody else could see
    either.
  */
  Amendment,
  Template,
  // The log of a view's saves, kept where the view is: here for a view of the space, where every member reads it.
  TemplateVersion,
  Theme,
  // An app listed in the marketplace, which is a space: beside the templates and themes listed there.
  BundleListing,
  WeNode,
  AudioBlock,
  CalloutBlock,
  CodeBlock,
  CollectionBlock,
  DividerBlock,
  EmbedBlock,
  EventBlock,
  FileBlock,
  ImageBlock,
  LinkBlock,
  LocationBlock,
  Signal,
  SignalType,
  TagBlock,
  TaskBlock,
  TaskState,
  TextBlock,
  VideoBlock,
  /*
    A person's part in a record, and the community's words for the kinds of part there are.

    Shared, both of them, for `Relationship`'s reason: "Sarah is reviewing this" is a claim made to
    the community, and an RSVP held privately would be a note to self about an event everyone else
    is planning around.
  */
  Involvement,
  InvolvementType,
  /*
    The standings people hold across the space, and who holds them. Shared: a moderator is a fact
    about the community, and a grant held privately would make nobody one.
  */
  Role,
  RoleGrant,
  RoleRevocation,
  /*
    The space's rules, a version per record. Shared, for the same reason: rules one member kept to
    themselves would govern nobody.
  */
  Policy,
  /*
    Which of the space's roles and kinds of involvement fill each app's slots, a version per record.
    Shared, for the policy's reason: a wiring one member kept would decide nobody's agreement.
  */
  Wiring,
] as const;

/**
 * Registers all space SDNA models on the given perspective, then the modules' models. Safe to call
 * on every join, and from many peers on one shared perspective: an unchanged shape writes nothing.
 */
export async function installSpaceSdna(p: PerspectiveProxy, moduleEntities: readonly unknown[] = []): Promise<void> {
  await registerModels(p, SPACE_MODELS);
  await installModuleSdna(p, moduleEntities);
}

/**
 * Install the shapes of every registered feature module into a perspective.
 *
 * Separate from `installSpaceSdna` because the two have different lifetimes. WE's own models are
 * installed once, when a space is created or first joined — after which `switchPerspective` skips
 * reinstalling them (it only installs into a perspective with *no* SDNA at all, so a foreign
 * perspective is never silently converted into a WE space).
 *
 * A module's shapes cannot follow that rule, because a module can be enabled **after** a space
 * already exists. So this runs on every switch into a WE space. Without it, enabling a module leaves
 * every existing space unable to query its entities: "No SHACL shape stored for class X", from a
 * perspective that looks healthy. The executor writes nothing for a shape it already holds.
 *
 * **One request per module, sent together, and none shared with WE's own models.** The modules go
 * to the executor as one round (see `registerModels`): one marker read and one `registerShapes`.
 * The executor refuses a whole call — writing nothing from it — when one shape in it is refused: two
 * shapes for one target class, or a shape URI another class already holds. (A class whose name
 * another app's class has is not refused: the executor addresses each by its target class.) A round
 * the executor refuses is tried again module by module, so a single module doing that leaves every
 * other module registered. Each module is tried,
 * and when some were refused this rejects afterwards with {@link ModuleSchemasRefused} naming them;
 * the others are in. A class not compiled from a module manifest (one written by hand) counts as a
 * module of its own, under its class name.
 *
 * **Only a confirmed refusal counts as refused.** The executor answers a refused batch as a 400
 * (`WsRpcError::bad_request` wraps every error `register_shapes` returns). Anything else — the
 * marker read timing out, a lost registration response — is the install failing, not the schema
 * being refused: whether it wrote anything is unknown, and saying "refused, wrote nothing" would be
 * a claim nobody made. So a non-400 error propagates at once, and the handlers that log a
 * `ModuleSchemasRefused` and continue rethrow it instead.
 *
 * The models arrive as an argument rather than being read from the module registry. The registry is
 * the host's, and a backend adapter reaching up into it would be the one edge that inverts this
 * package's dependency direction — everything else here is imported *by* the shell, not from it.
 * The caller already holds the registry, so passing `moduleRegistry.models()` costs nothing.
 */
export async function installModuleSdna(p: PerspectiveProxy, moduleEntities: readonly unknown[] = []): Promise<void> {
  const byModule = new Map<string, (typeof Ad4mModel)[]>();
  for (const model of moduleEntities as (typeof Ad4mModel)[]) {
    const id = moduleOfModel(model) ?? model.name;
    byModule.set(id, [...(byModule.get(id) ?? []), model]);
  }
  const refused: { moduleId: string; reason: string }[] = [];
  // One request per module, all at once: they go to the executor as one round, and `registerModels`
  // tries a refused round again request by request, so a rejection here is that module's own.
  const settled = await Promise.allSettled([...byModule.values()].map((models) => registerModels(p, models)));
  const moduleIds = [...byModule.keys()];
  settled.forEach((result, i) => {
    if (result.status === 'fulfilled') return;
    // A 400 is the executor's answer to the batch itself — the only failure that is certainly a
    // refusal. The reads before it fail 500-or-worse, and an unanswered call is 408 or 503.
    const error: unknown = result.reason;
    if (rpcStatus(error) !== 400) throw error;
    refused.push({ moduleId: moduleIds[i], reason: error instanceof Error ? error.message : String(error) });
  });
  if (refused.length) throw new ModuleSchemasRefused(refused);
}

/**
 * Bring an existing WE space's stored core shapes up to date with the models this build declares.
 *
 * Needed because `installSpaceSdna` does not run on a space that already has WE's SDNA — that skip
 * is what stops a foreign dataset being silently converted into a WE space. Without this, a change
 * to WE's own models would reach newly created spaces only: a *property* added to a model would drop
 * its writes, and a *model* added outright would fail every query with "No SHACL shape stored for
 * class X".
 *
 * One `registerShapes` call. The executor decides what changed and writes only that; a space whose
 * shapes are current costs the call and writes nothing.
 *
 * Returns the classes it wrote, for logging, by entity name (`registerModels` maps the target class
 * IRIs the executor answers with).
 */
export async function refreshSpaceSdna(p: PerspectiveProxy): Promise<string[]> {
  return registerModels(p, SPACE_MODELS);
}
