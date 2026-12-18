/**
 * RecordStore — creating one instance of a model, whatever the model turns out to be.
 *
 * The counterpart to {@link ShapeStore}, and deliberately not part of it. That store is about
 * *defining* a model: an occasional, deliberate, admin-shaped act performed by whoever is shaping a
 * community's vocabulary. This one is about *using* one, which is an everyday act performed by
 * everybody. They share a manifest and nothing else — different audiences, different lifetimes, and
 * a wizard whose draft is a list of field declarations has nothing in common with a form whose
 * draft is a list of values.
 *
 * ## Its parts
 *
 * Templates read one `recordStore`; behind it are five jobs, each a factory of its own in
 * `./records/`, composed here:
 *
 * - **kinds** — what a name means here and the space's key over how each kind is laid out, and over
 *   them the **catalog** (`./records/catalog.ts`): what can be made and shown here and how, which
 *   templates read as the `entities` contract.
 * - **connections** — a line drawn before its write lands, and the dedup key every connection carries.
 * - **canvas** — where each card sits and how it looks, routes, cards taken off, and the undo history.
 * - **tree** — a card dragged within a canvas read as a hierarchy, written as the structure it means.
 * - **drops** — something dragged in from elsewhere, copied or quoted into the space on screen.
 *
 * What is left here is the one surface over them, where content lives (lent by the space store), and
 * an inspector's edit of one field.
 *
 * ## Why it does not create posts
 *
 * A post is composed, not filled in: it is a `CollectionBlock` holding a tree of blocks, authored
 * through `BlockComposer`, which produces a serialized document rather than a set of field values.
 * A surface that offers both should offer the composer for that case and this for the rest — one
 * entry point, two bodies. Folding a document editor into a generated form would serve neither.
 */
import type { InterpretationPort } from '@we/backend-shared';
import type { PreviewLayer } from '@we/entities';
import type { HistoryState } from '@we/history';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import { type BringInItem } from '../bringIn';
import { hostSlot } from '../hostSlot';
import type { HostSteps } from '../invokeOperation';
import { type CreatableEntity, type DeclaredClass } from '../kernels/recordCatalog';
import { type TypePresentation } from '../shapes/presentation';
import { fieldEditValue, type RecordDisplay } from '../shapes/recordDisplay';
import { type Spine } from '../sources/treeSpines';
import type { Toasts } from '../toasts';
import { createRecordCanvas } from './records/canvas';
import type { SpaceModel } from './records/catalog';
import { createRecordConnections } from './records/connections';
import { operationRunner, type RecordContext, type RecordDatasets, RELATIONSHIP } from './records/context';
import { createRecordDrops } from './records/drops';
import { createRecordKinds } from './records/kinds';
import { createRecordTree } from './records/tree';
import type { SessionStore } from './SessionStore';
import type { ShapeStore } from './ShapeStore';

/** Where content lives in the space on screen — see `RecordStore.provideContentHomes`. */
export interface ContentHomes {
  forCanvas: (canvas: string) => string;
  root: () => string;
}

export interface RecordStore {
  /**
   * Models a person can create an instance of here — this space's own first, then WE's own. Templates
   * read it, like every list of kinds here, under the `entities` contract.
   *
   * Built in the store because a schema can `$map` a store array into options but cannot merge two
   * sources and group them, and because the answer changes with the space: a community that has
   * defined three models should see three more entries than one that has defined none.
   */
  creatable: Accessor<CreatableEntity[]>;
  /**
   * How to show an instance of each model a person can create here, keyed by entity name — the
   * read-side counterpart of the record form (`kernels/recordForm.ts`), derived from the same declarations.
   *
   * What lets a template render a record of a type it was not written for: `displays[type]` says
   * which property is the title, which the summary, which the picture, and which fields to list
   * and how. A community shape defined this morning renders in a feed that has never heard of it,
   * which is the whole point — a content type that is manifest + fragments needs no component.
   */
  displays: Accessor<Record<string, RecordDisplay>>;
  /**
   * Every class the space knows of, each once and from where its name resolves — its own models, WE's,
   * the modules', then the classes the dataset holds that none of those names — with its properties,
   * the property naming an instance, and whether it is one of WE's own structural classes (a Space, a
   * setting, a community's vocabularies), which a list of what a space has defined leaves out.
   */
  declared: Accessor<DeclaredClass[]>;
  /**
   * The space's own models as it keeps them, one that cannot be adopted included, with why — what
   * `declared` leaves out, since a broken model is no kind of record.
   */
  spaceDefined: Accessor<SpaceModel[]>;
  /** WE's own classes whose declaration says how a pass is to read them, so a space may tune those words. */
  hintable: Accessor<string[]>;
  /**
   * The kinds an interpretation pass may write here: core vocabulary that declares itself extractable,
   * the space's models that do, then the classes it already held.
   *
   * Candidacy, not a decision. Which of these a call actually looks for is two layers down: the
   * space names its defaults (`spaceStore.interpretationTargets`) and a call may add or remove for
   * itself. Read this to offer a choice, and to *display* findings — a card should show a record
   * somebody interpreted an hour ago even if the target has since been switched off.
   */
  interpretable: Accessor<string[]>;
  /**
   * The space's own models and the classes it holds have answered. Core vocabulary is in the lists at
   * once; the rest arrive a few round trips later, so until this is true a list may be missing members
   * that are coming.
   */
  entitiesLoaded: Accessor<boolean>;
  /**
   * Every kind of record that can be shown here — what can be made, then every core block and the
   * kinds read without being made (a drawn connection, the space's vocabulary) — each with its name,
   * glyph and hue. The list a canvas colours its cards from: `creatable` leaves out a quote
   * dropped in from the Pocket, which is still a card.
   */
  kinds: Accessor<Omit<CreatableEntity, 'via' | 'description'>[]>;
  /**
   * SpaceStore supplies the lists a *community* owns, for a property whose declaration names one —
   * see `vocabulary` on a property, and `offeredTaskStates`.
   *
   * Injected rather than read: the answer lives on records in the space, and SpaceStore is composed
   * after this one. Unset, every display falls back to the declaration's own `options`.
   */
  provideVocabularies: (resolve: (vocabulary: string) => string[] | undefined) => () => void;
  /**
   * The id of the space on screen's own record, '' outside a space or before it is read — what the
   * space's key (`Space.typeStyles`) is scoped to. Injected by the store that holds the record, which
   * is composed after this one.
   */
  provideSpaceRecord: (read: () => string) => () => void;
  /**
   * Where content lives — injected by the store that knows the space's structure.
   *
   * A canvas holds its cards by containment, but a space canvas cannot work that way: what it shows is everything top-level in the space, read
   * from the space collection, and a card hidden inside the canvas record would be on no feed, no
   * board and no other canvas. So `forCanvas` answers where content made on a canvas goes (the space
   * collection, for the space's canvas; the canvas itself otherwise), and `root` where content with
   * no other home goes. Unset, a canvas holds its own cards and loose content has no parent.
   */
  provideContentHomes: (homes: ContentHomes) => () => void;

  /**
   * Put something dragged in from elsewhere onto a canvas, where it landed.
   *
   * Takes the graph's `onDrop` payload as it arrives. A placement is the canvas's membership, so this
   * is `core.placeCard` with two refusals in front of
   * it: a record from another space, which this canvas cannot draw because its seed reads this
   * dataset; and a thing that is not a record here at all — an agent, a space — which has no card
   * to be. Both say so rather than placing a coordinate for nothing.
   */
  dropOnCanvas: (
    canvas: string,
    payload: {
      entity: string;
      id: string;
      dataset?: string;
      x: number;
      y: number;
      label?: string;
      within?: BringInItem['within'];
      preview?: BringInItem['preview'];
    },
  ) => Promise<void>;
  /**
   * Take whatever a drop carried into the space on screen, as posts — the `dropped` event's detail
   * straight from a `we-drop-zone` around a feed.
   *
   * A copy for the author's own things, a quote for anybody else's — see `shared/bringIn.ts`, which
   * holds the table. Things already in this space are left alone. Each new post offers an undo.
   */
  bringIn: (payload: { items?: BringInItem[] } | undefined) => Promise<void>;
  /**
   * The host's work around the record operations, for every caller — registered by `wireHost`.
   *
   * `core.editRecord`: before, a value from a control is made the kind its field declares (a number
   * input hands back a string, a switch a boolean, a picker its `{ detail }`), and a number that
   * reads as none is not written; after, the keys quoting what changed are brought in line — a
   * connection's label and both ends' titles are in its key, so relabelling one or renaming a record
   * it joins would otherwise leave a key describing a claim nobody makes, and the next
   * interpretation pass reads the tree from those keys. `core.deleteRecords`: after, the tree drops'
   * undo is forgotten, since an entry naming a deleted record cannot be put back.
   */
  hostSteps: Record<string, HostSteps>;
  /**
   * Whether the canvas on screen has anything to undo or redo, and what — `{ canUndo, canRedo,
   * undoLabel, redoLabel }`.
   *
   * Gate a control on `canUndo` rather than hiding it: a greyed key with a tooltip naming what it
   * would put back says more about the state of the canvas than an absence does.
   */
  canvasHistory: Accessor<HistoryState>;
  /**
   * Put back the last thing this agent did to the arrangement of **this** canvas.
   *
   * Arrangement only — a move, a resize, a colour, a card taken off. It is replayed as a **new
   * write** rather than as a rollback, so a peer's changes in between are not discarded, and a card
   * a peer has moved since is skipped rather than dragged back out from under them. See
   * `@we/history` for why that is the only honest shape on shared data.
   *
   * **The canvas is an argument rather than something the store is told about separately**, and
   * that is the whole of the scoping. Undo is about what the reader can see, so replaying a move
   * onto a canvas they navigated away from is the most confusing thing the key could do — and a
   * separate "point the stack here" action is one a template can forget to wire, with no symptom
   * until somebody switches canvas and presses the key. Passing it at the point of use cannot be
   * forgotten, because there is nothing else to pass.
   */
  undoCanvas: (canvas: string) => Promise<void>;
  /** Do again what `undoCanvas` put back, on the same terms and with the same argument. */
  redoCanvas: (canvas: string) => Promise<void>;
  /**
   * Pin which side of a card a connection leaves or arrives on, for this canvas. Takes the graph's
   * `onEdgeAnchor` payload as it arrives.
   *
   * An empty `side` clears that end, and a route with neither end pinned and no bends is deleted — so
   * the way back out leaves nothing behind. The bends survive a clear either way: one record holds
   * both, and letting go of a side says nothing about the shape somebody drew. Per canvas, like a
   * placement: how a connection is drawn is a fact about a view, and the same connection on somebody
   * else's canvas is unaffected.
   */
  anchorOnCanvas: (canvas: string, payload: unknown) => Promise<void>;
  /**
   * Put records on a canvas as well as where they are, each at the next free spot, one write. A record
   * the canvas already draws is left where it is, and one that is still a suggestion nobody has kept is
   * left off — decided at the write, in the canvas's own dataset, whatever the caller thought. Says what
   * it did in a toast and answers with how many it put there and how many suggestions it left. The wording
   * is "link", never "move": a record can sit on several canvases, and nothing is taken off the one it
   * comes from.
   */
  linkToSpaceCanvas: (canvas: string, records: { id: string; entity: string }[]) => Promise<Linked>;
  /**
   * {@link linkToSpaceCanvas} for a whole call: every record it extracted and every record placed on its
   * canvas, read in full at the write — not the rows a screen holds. The kinds an interpretation could
   * have written are read by the write itself, from the record catalog once it is whole.
   */
  linkCallToSpaceCanvas: (canvas: string, call: string) => Promise<Linked>;
  /**
   * Write the shape of one connection's route on this canvas. Takes the graph's `onEdgeReroute`
   * payload as it arrives.
   *
   * The whole list of points, in the edge's own frame, so a bend keeps its proportions when either
   * card moves. An empty list straightens the line, and a route with no points and no anchors left
   * is deleted.
   */
  rerouteOnCanvas: (canvas: string, payload: unknown) => Promise<void>;
  /**
   * Move one end of a connection onto a different record. Takes the graph's `onEdgeRetarget` payload.
   *
   * Unlike the two above, this changes the **claim** rather than how one canvas draws it: the
   * relationship now says something different, everywhere it is shown. That end's anchor is cleared,
   * since a side pinned against the card that used to be there decides nothing about the one that
   * arrived; the waypoints stay, being stored in the connection's own frame.
   */
  retargetOnCanvas: (canvas: string, payload: unknown) => Promise<void>;
  /**
   * Move a card to another place in a tree, from the graph's `onNodeArrange` payload.
   *
   * The counterpart of `core.placeCards` for a canvas being read as a hierarchy: there a drag writes a
   * coordinate, and here it writes the structure the layout reads. `relationshipTypeId` says which kind
   * of connection the tree follows — the community's own vocabulary, and the reader's current choice of
   * spine, neither of which the store can know.
   *
   * Dropping a card ON another makes it a child of it; dropping it BESIDE one reorders it there, which
   * writes a rank on the placement; dropping it in the unconnected area takes it out of its tree.
   *
   * Three things it refuses, each with a toast saying why: a drop that would put a card inside itself,
   * a drop beside a tree's own root (which would detach it as a side effect — the unconnected area is
   * where that is explicit), and taking out a connection people have commented on or reacted to, since
   * removing a parental claim means deleting the record and there is no reversible spelling of that.
   */
  arrangeOnTree: (canvas: string, spine: Spine | string, payload: unknown) => Promise<void>;
  /**
   * The canvas surface's preview layer: what a tree drop's ranks are drawn into, and what a canvas's reads
   * lay over theirs (`GraphHost`). Host wiring, never a template's.
   */
  canvasPreviews: PreviewLayer;
  /**
   * Say how every record of one type is laid out in this space — a card's title, summary, picture
   * and listed fields, a field's control, the fields its form asks for — over the model's own.
   * Only what `presentation` sets is overridden; `null` puts the type back to the model's. The
   * colour the type has in the space's key is kept. See `shared/shapes/presentation.ts`.
   */
  setSpaceTypePresentation: (spaceId: string, nodeType: string, presentation: TypePresentation | null) => Promise<void>;
  /**
   * Compose a card onto a canvas, and record where it sits — as one write.
   *
   * The composer's counterpart to a record form made on a canvas, and one action rather than two
   * because two would be two commits. Anything watching the data layer sees every commit, so a card written first and
   * positioned second is a card the canvas draws unpositioned and then moves.
   *
   * `at` omitted — the toolbar's "Card", which names no point — creates the card and no placement,
   * so it lands in the tray. That is the honest answer to "nobody said where", and the tray is where
   * it is recoverable from.
   *
   * Answers with the new card's id, so a caller can connect it; undefined when nothing was written.
   */
  createCardOnCanvas: (
    editorState: unknown,
    options: { canvas: string; at?: { x: number; y: number } },
  ) => Promise<string | undefined>;
}

/** What a link did: cards put on the canvas, and suggestions left off it. */
export interface Linked {
  added: number;
  skipped: number;
}

export interface RecordStoreDeps {
  reactivity: ReactivityPort;
  toasts: Toasts;
  /** Who writes — every write runs as the signed-in agent. */
  sessionStore: Pick<SessionStore, 'me' | 'ownDids'>;
  datasetStore: RecordDatasets;
  /** The space's own models, which it offers forms and displays for beside WE's, and whether they have answered. */
  shapeStore: Pick<ShapeStore, 'spaceDefined' | 'shapesLoaded'>;
  /** How the composition runs declared operations, and the predictions its reads hold. */
  operations: RecordContext['operations'];
  /** The backend's interpretation port, read when a link is written; none where the backend has none. */
  interpretation?: () => InterpretationPort | undefined;
}

export function createRecordStore(deps: RecordStoreDeps): RecordStore {
  const { reactivity, toasts } = deps;
  const datasetStore = deps.datasetStore;
  const session = deps.sessionStore;
  const { operations } = deps;
  const runOp = operationRunner(operations);
  const context = { reactivity, toasts, sessionStore: session, datasetStore, operations, runOp };

  const kinds = createRecordKinds({ ...context, shapeStore: deps.shapeStore });
  const { displays, titleField } = kinds;
  const connections = createRecordConnections({ ...context, kinds });
  const { rekeyConnection } = connections;

  const contentHomes = hostSlot<ContentHomes>();
  /** Where content made on `canvas` lives — or, with no canvas, content with no other home. See `provideContentHomes`. */
  const contentHome = (canvas?: string): string | undefined =>
    canvas ? (contentHomes.get()?.forCanvas(canvas) ?? canvas) : contentHomes.get()?.root() || undefined;

  const onCanvas = createRecordCanvas({
    ...context,
    connections,
    kinds,
    contentHome,
    interpretation: deps.interpretation,
  });
  const tree = createRecordTree({ ...context, shapeStore: deps.shapeStore, kinds, connections, canvas: onCanvas });
  const drops = createRecordDrops({ ...context, kinds, canvas: onCanvas, contentHome });

  /** A value a control handed over, as the kind its field declares; `undefined` where nothing should be written. */
  const declaredValue = (entity: string, field: string, value: unknown): unknown => {
    const kind = displays()[entity]?.fields.find((row) => row.name === field)?.kind;
    const unwrapped = value !== null && typeof value === 'object' && 'detail' in value ? value.detail : value;
    return kind === 'number' || kind === 'boolean' ? fieldEditValue(kind, unwrapped) : unwrapped;
  };

  const hostSteps: Record<string, HostSteps> = {
    'core.editRecord': {
      prepare: (args) => {
        const entity = args?.entity;
        const fields = args?.fields;
        if (typeof entity !== 'string' || !fields || typeof fields !== 'object' || Array.isArray(fields)) return args;
        const typed: Record<string, unknown> = {};
        for (const [field, value] of Object.entries(fields as Record<string, unknown>)) {
          const next = declaredValue(entity, field, value);
          // A cleared field is written as none; a number that reads as none is left as it was.
          if (next !== undefined || value === undefined || value === null) typed[field] = next;
        }
        return { ...args, fields: typed };
      },
      landed: async (args, _result, { dataset }) => {
        const entity = args?.entity;
        const id = args?.id;
        const fields = (args?.fields ?? {}) as Record<string, unknown>;
        if (typeof entity !== 'string' || typeof id !== 'string') return;
        if (entity === RELATIONSHIP && 'label' in fields) await rekeyConnection(id);
        else if (titleField(entity) in fields) await connections.rekeyConnectionsOf(dataset, id);
      },
    },
    /*
      Forget the tree drops' undo: an entry naming a deleted record would replay into nothing, or put
      a card nobody can open back on the canvas. A lost undo stack is the smaller surprise.
    */
    'core.deleteRecords': { landed: () => onCanvas.history.clear() },
  };

  /*
    One surface over the parts. The tree and the drops hand back public members only, so they are
    spread; the kinds, the connections and the canvas also lend the other parts what they
    need, so only their public members are named here.
  */
  const store: RecordStore = {
    ...tree,
    ...drops,
    creatable: kinds.creatable,
    displays,
    kinds: kinds.kinds,
    declared: kinds.declared,
    spaceDefined: kinds.spaceDefined,
    hintable: kinds.hintable,
    interpretable: kinds.interpretable,
    entitiesLoaded: kinds.entitiesLoaded,
    provideVocabularies: kinds.provideVocabularies,
    provideSpaceRecord: kinds.provideSpaceRecord,
    setSpaceTypePresentation: kinds.setSpaceTypePresentation,
    hostSteps,
    createCardOnCanvas: onCanvas.createCardOnCanvas,
    canvasHistory: onCanvas.canvasHistory,
    undoCanvas: onCanvas.undoCanvas,
    redoCanvas: onCanvas.redoCanvas,
    canvasPreviews: onCanvas.canvasPreviews,
    linkToSpaceCanvas: onCanvas.linkToSpaceCanvas,
    linkCallToSpaceCanvas: onCanvas.linkCallToSpaceCanvas,
    anchorOnCanvas: onCanvas.anchorOnCanvas,
    rerouteOnCanvas: onCanvas.rerouteOnCanvas,
    retargetOnCanvas: onCanvas.retargetOnCanvas,
    provideContentHomes: contentHomes.provide,
  };

  return store;
}
