/**
 * What is left of the record store's canvas: a card composed onto a canvas, a connection's route on
 * one canvas and its ends, and the writes a tree drop makes.
 *
 * **Placement is membership.** A record is on a canvas because a `Placement` parented to the canvas
 * names it, with its coordinate and its presentation beside it — facts about the pair, not the record,
 * so the same record on two canvases sits and looks differently on each. A template moves, sizes,
 * styles and takes off cards itself, through the canvas operations (`core.placeCards`,
 * `core.styleCards`, `core.clearPlacements`), remembered under the canvas's key in the `history`
 * contract. What stays here is what a template cannot do that way yet.
 *
 * **The undo here is a tree drop's**, scoped to the canvas on screen (`@we/history`'s single stack):
 * the tree part records into it until its drops are operations too. */
import type { InterpretationPort } from '@we/backend-shared';
import { type ContentInput, planPost } from '@we/block-shared';
import { COMPOSE_CARD_POST, EdgeRoute, Placement, type PreviewLayer } from '@we/entities';
import { nodeTypeOf } from '@we/graph-protocol';
import { createHistory, type History } from '@we/history';

import {
  drawnAmong,
  freeSpots,
  type PlacementRow,
  sameSpot,
  type Spot,
  spotOf,
  stillHolds,
  styleBaseline,
} from '../../canvas/placements';
import { rerouteWrite, routeWrite } from '../../edgeRoute';
import { heldFirst, heldRecord } from '../../heldFirst';
import type { Linked, RecordStore } from '../RecordStore';
import type { RecordConnections } from './connections';
import { canvasChildren, entityNamed, type RecordContext, RELATIONSHIP } from './context';

export interface RecordCanvasDeps extends RecordContext {
  connections: Pick<RecordConnections, 'titlesFor'>;
  /** The kinds an interpretation may have written, and whether the lists are whole — read when a call is linked. */
  kinds: Pick<RecordStore, 'interpretable' | 'entitiesLoaded'>;
  /** Where content made on `canvas` lives — see `RecordStore.provideContentHomes`. */
  contentHome: (canvas?: string) => string | undefined;
  /**
   * The interpretation port of the backend, which knows what is still a suggestion. Late-read, as every
   * store reads a port that may not be there yet; nothing is a suggestion where there is none.
   */
  interpretation?: () => InterpretationPort | undefined;
}

/** The kinds of `CollectionBlock` that are places, never cards. */
const PLACE_KINDS = ['call', 'channel', 'board', 'canvas'];

const NONE: Linked = { added: 0, skipped: 0 };

export interface RecordCanvas extends Pick<
  RecordStore,
  | 'createCardOnCanvas'
  | 'canvasHistory'
  | 'undoCanvas'
  | 'redoCanvas'
  | 'linkToSpaceCanvas'
  | 'linkCallToSpaceCanvas'
  | 'anchorOnCanvas'
  | 'rerouteOnCanvas'
  | 'retargetOnCanvas'
> {
  /** What this agent has done to the canvas on screen — for a part whose gestures are undoable too. */
  history: History;
  /**
   * What a card's look is previewed in (`previewCardStyle`): the canvas surface's own preview layer,
   * which the canvas's reads lay over theirs (`GraphHost`) and no other surface or speculation reads.
   */
  canvasPreviews: PreviewLayer;
  /**
   * Write where one card sits — an upsert, guarded by `expect` on a replay — and answer with the move
   * it made, or null when it made none. Records no undo entry: the caller decides whether there is one.
   */
  writePlacement: (
    canvas: string,
    nodeId: string,
    nodeType: string,
    x: number,
    y: number,
    expect?: Spot | null,
  ) => Promise<{ from: Spot | null; to: Spot } | null>;
  /**
   * Patch the placement for one card, guarded by `expect` on a replay, and answer with what each field
   * held before — or undefined where nothing was written.
   */
  stylePlacement: (
    canvas: string,
    nodeId: string,
    patch: Record<string, unknown>,
    expect?: Record<string, unknown>,
  ) => Promise<Record<string, unknown> | undefined>;
}

export function createRecordCanvas(deps: RecordCanvasDeps): RecordCanvas {
  const { reactivity, toasts, datasetStore, runOp, connections, contentHome } = deps;

  /** The canvas surface's previews — see `canvasPreviews`. */
  const canvasPreviews = deps.operations.previewLayer();

  /**
   * The placement the canvas draws for a card, and the ones it outranks — as the canvas on screen
   * holds them where it does, so the write after it is drawn on the gesture rather than a round trip
   * later.
   */
  async function drawnPlacement(handle: unknown, canvas: string, nodeId: string) {
    const query = { parent: canvasChildren(canvas) };
    const rows = await heldFirst(deps.operations.predictions, 'Placement', handle, query, () =>
      Placement.findAll(handle, query),
    );
    return drawnAmong(rows as unknown as PlacementRow[], nodeId);
  }

  /**
   * What this agent has done to the canvas on screen, so it can be put back.
   *
   * Scoped to one canvas and cleared when that changes — see `@we/history` for why undo on shared,
   * last-write-wins data is a stack of forward writes rather than a set of snapshots, and why it is
   * private to this agent rather than shared with the space.
   *
   * **Arrangement only.** A move, a resize, a colour, a card taken off the canvas: all of these are
   * scalar upserts on a `Placement`, which the write path already reads before it writes, so the
   * value an undo needs is in hand for nothing. Deleting a *record* is not here and will not be —
   * a delete drops the record's links, a re-create earns a new id, and everything pointing at the old
   * one breaks silently; the host forgets this history after any delete (`core.deleteRecords`).
   */
  const history = createHistory(reactivity.signal);

  /**
   * Compose a card onto a canvas and place it, as one write — `core.composeCard`, which calls
   * `core.createPost` for the card and makes its placement beside it, so the canvas never observes
   * a card that exists but is not yet anywhere. The post is planned as any other (`planPost`), with
   * its blocks' ids derived where that call sits.
   */
  async function createCardOnCanvas(
    editorState: unknown,
    options: { canvas: string; at?: { x: number; y: number } },
  ): Promise<string | undefined> {
    const dataset = datasetStore.currentDataset();
    if (!dataset || !options.canvas) return;
    try {
      const { invocationId, args } = await planPost(dataset.handle, editorState as ContentInput, {
        kind: 'card',
        within: COMPOSE_CARD_POST,
      });
      // `core.composeCard` answers with the card's id.
      const card = await deps.operations.invoke(
        'core.composeCard',
        {
          root: args.root,
          blocks: args.blocks,
          mentions: args.mentions,
          // The card lives wherever this canvas's content lives; its placement is the canvas's own.
          home: contentHome(options.canvas) ?? options.canvas,
          canvas: options.canvas,
          ...(options.at ? { at: options.at } : {}),
        },
        { dataset: dataset.handle, invocationId },
      );
      return typeof card === 'string' ? card : undefined;
    } catch (error) {
      console.error('RecordStore: creating a card on a canvas failed', error);
      toasts.error('Could not add that card.');
    }
  }

  /**
   * One card moved, with the coordinate it had before — which is what makes the move undoable.
   *
   * Read-then-write rather than blind create, because dragging a card twice must not leave two
   * placements for it — and a canvas that accumulated one per drag would slow down in exactly
   * proportion to how much anybody used it. The read is scoped to the canvas's own children: the
   * parent link is what makes a placement belong to a canvas, so asking the canvas is both cheaper and
   * the only phrasing that stays correct when the same record sits on two.
   *
   * The baseline costs nothing: the value an undo would put back is in hand at the moment of writing.
   *
   * `expect` is the concurrency guard, and it is *here* rather than in `@we/history` because this is
   * the only place that reads the current value. An undo says "put it back, if it is still where I
   * left it"; a peer who has moved the card since means the answer is no, and the press does nothing
   * rather than teleporting the card out from under them. Folding the check into the write is what
   * keeps an undo one round trip instead of two.
   */
  async function writePlacement(
    canvas: string,
    nodeId: string,
    nodeType: string,
    x: number,
    y: number,
    expect?: Spot | null,
  ): Promise<{ from: Spot | null; to: Spot } | null> {
    const dataset = datasetStore.currentDataset();
    if (!dataset || !canvas || !nodeId) return null;

    try {
      const { drawn: already } = await drawnPlacement(dataset.handle, canvas, nodeId);
      const before = already ? spotOf(already) : null;

      if (expect !== undefined) {
        const matches = expect === null ? already === undefined : before !== null && sameSpot(before, expect);
        if (!matches) return null;
      }

      // Edited where the canvas draws one, made where it has none, and its duplicates gone, together:
      // the operation finds the placement the canvas draws itself.
      const moved = await runOp<{ from: Record<string, unknown> | null }>(
        'core.placeCard',
        { canvas, node: nodeId, nodeType, fields: { x, y } },
        dataset.handle,
      );
      return { from: moved.from ? spotOf(moved.from) : null, to: { x, y } };
    } catch (error) {
      console.error('RecordStore: placing a record on a canvas failed', error);
      toasts.error('Could not save that position.');
      return null;
    }
  }

  /**
   * Put records on a canvas as well as where they are — "link", never "move": a record can sit on several
   * canvases and nothing is taken off the one it comes from. Each goes at the next free spot, one write
   * (`core.placeCards`). One the canvas already draws is left where it is, which is why this reads the
   * canvas's placements first, for where the new ones go, and asks the operation to add only: it leaves a
   * placement it finds as it is.
   *
   * **A suggestion is never linked.** A record an interpretation pass made and nobody has kept is still a
   * proposal, and a placement on a shared canvas would outlive its being refused. Whether a record is one
   * is decided here, when the write is made and in the dataset the canvas lives in — `proposals` of that
   * dataset, read at that moment — and never from what the caller believed: a pass may have staged the
   * record since the card was drawn. A read that fails links nothing.
   *
   * Says what it did in a toast, and answers with how many it put there and how many suggestions it left.
   */
  async function linkToSpaceCanvas(canvas: string, records: { id: string; entity: string }[]): Promise<Linked> {
    const dataset = datasetStore.currentDataset();
    if (!dataset) return NONE;
    if (!canvas) return noCanvas();
    try {
      return await linkRecords(dataset.handle, canvas, records);
    } catch (error) {
      console.error('RecordStore: linking records to a canvas failed', error);
      toasts.error('Could not link those to the space canvas.');
      return NONE;
    }
  }

  /**
   * Link everything a call holds: every record it extracted and every record placed on its own canvas,
   * read here in full (no page), then linked as {@link linkToSpaceCanvas} links. A place — a call, a
   * channel, a board, a canvas — is never a card. The kinds an interpretation could have written are read
   * here, at the write, from the record catalog; while that is still arriving the list is partial, so
   * nothing is linked until it is whole.
   */
  async function linkCallToSpaceCanvas(canvas: string, call: string): Promise<Linked> {
    const dataset = datasetStore.currentDataset();
    if (!dataset || !call) return NONE;
    if (!canvas) return noCanvas();
    if (!deps.kinds.entitiesLoaded()) {
      toasts.info('This space’s record types are still loading. Try again in a moment.');
      return NONE;
    }
    const entities = deps.kinds.interpretable().filter((kind) => kind !== RELATIONSHIP);
    try {
      const handle = dataset.handle;
      const extracted = await Promise.all(
        [...new Set(entities)].map(async (entity) => {
          const rows = await entityNamed(entity, handle).findAll(handle, {
            parent: { id: call, relation: 'extracted', entity: 'CollectionBlock' },
          });
          return rows.map((row) => ({ row, entity }));
        }),
      );
      const placed = (await Placement.findAll(handle, {
        parent: canvasChildren(call),
        include: { node: true },
      })) as unknown as { nodeType?: string; node?: { id?: string; kind?: string } | string | null }[];
      // The node may come back as a bare URI (an untyped relation): then the stored `nodeType` is the type
      // and the kind is not known. The kind a hydrated node was read as is a fact and the stored one a
      // claim, as the canvas's own reader takes them (`nodeTypeOf`).
      const records = [
        ...extracted.flat().map(({ row, entity }) => ({ id: row.id, entity, kind: row.kind })),
        ...placed.map((p) =>
          typeof p.node === 'string'
            ? { id: p.node, entity: p.nodeType ?? '', kind: undefined }
            : p.node
              ? { id: p.node.id ?? '', entity: nodeTypeOf(p.node) || p.nodeType || '', kind: p.node.kind }
              : { id: '', entity: '', kind: undefined },
        ),
      ]
        .filter((r) => r.id && r.entity && !PLACE_KINDS.includes(String(r.kind)))
        .map(({ id, entity }) => ({ id, entity }));
      return await linkRecords(handle, canvas, records);
    } catch (error) {
      console.error('RecordStore: linking a call to a canvas failed', error);
      toasts.error('Could not link those to the space canvas.');
      return NONE;
    }
  }

  function noCanvas(): Linked {
    toasts.info('This space has no canvas to link to.');
    return NONE;
  }

  /**
   * Of `records`, the ones still in the dataset: one read per kind, by id. A member may have rejected one
   * since the card was drawn, and a placement of it would point at nothing.
   */
  async function stillThere(handle: unknown, records: { id: string; entity: string }[]) {
    const byEntity = new Map<string, string[]>();
    for (const { id, entity } of records) byEntity.set(entity, [...(byEntity.get(entity) ?? []), id]);
    const found = new Set<string>();
    await Promise.all(
      [...byEntity].map(async ([entity, ids]) => {
        const rows = await entityNamed(entity, handle).findAll(handle, { where: { id: ids } });
        for (const row of rows) found.add(row.id);
      }),
    );
    return records.filter((record) => found.has(record.id));
  }

  /** The ids of what the executor of `handle` holds as a suggestion nobody has kept — a `create` proposal. */
  async function stagedIds(handle: unknown): Promise<Set<string>> {
    const port = deps.interpretation?.();
    // No interpretation on this backend: nothing here can be a suggestion.
    if (!port) return new Set();
    const proposals = await port.proposals(handle);
    return new Set(proposals.filter((proposal) => proposal.kind === 'create').map((proposal) => proposal.id));
  }

  /** The write behind both links, in the dataset `handle` — the one the canvas is in. Throws; the callers say so. */
  async function linkRecords(
    handle: unknown,
    canvas: string,
    records: { id: string; entity: string }[],
  ): Promise<Linked> {
    const query = { parent: canvasChildren(canvas) };
    const rows = (await heldFirst(deps.operations.predictions, 'Placement', handle, query, () =>
      Placement.findAll(handle, query),
    )) as unknown as PlacementRow[];
    const there = new Set(rows.map((row) => row.node));
    const unplaced = records.filter(
      (record, i) => record.id && !there.has(record.id) && records.findIndex((r) => r.id === record.id) === i,
    );
    if (!unplaced.length) {
      toasts.info('Those are already on the space canvas.');
      return NONE;
    }
    // One no longer there is neither added nor skipped.
    const fresh = await stillThere(handle, unplaced);
    if (!fresh.length) {
      toasts.info('Those records are no longer there.');
      return NONE;
    }
    const staged = await stagedIds(handle).catch((error: unknown) => {
      console.error('RecordStore: reading the suggestions before linking failed', error);
      return undefined;
    });
    if (!staged) {
      toasts.error('Could not check which of those are still suggestions, so none were linked.');
      return NONE;
    }
    const agreed = fresh.filter((record) => !staged.has(record.id));
    const skipped = fresh.length - agreed.length;
    const waiting = skipped === 1 ? '1 suggestion waits for review.' : `${skipped} suggestions wait for review.`;
    if (!agreed.length) {
      toasts.info(`Nothing linked. ${waiting}`);
      return { added: 0, skipped };
    }
    const spots = freeSpots(rows, agreed.length);
    // `onlyNew`: the operation leaves a card already placed where it is, as it finds the canvas when it runs
    // — a peer may have placed one since the read above — and says how many it added.
    const { added } = await runOp<{ added: number }>(
      'core.placeCards',
      {
        canvas,
        onlyNew: true,
        cards: agreed.map((record, i) => ({ node: record.id, nodeType: record.entity, ...spots[i] })),
      },
      handle,
    );
    if (!added) {
      toasts.info(skipped ? `Nothing linked. ${waiting}` : 'Those are already on the space canvas.');
      return { added: 0, skipped };
    }
    const linked = added === 1 ? 'Linked 1 card to the space canvas.' : `Linked ${added} cards to the space canvas.`;
    toasts.success(skipped ? `${linked} ${waiting}` : linked);
    return { added, skipped };
  }

  /**
   * Patch the placement for one node on one canvas.
   *
   * Refuses rather than creating one, and says so: a node with no placement is an unplaced card in
   * the tray, and a placement minted here would have to invent a position — putting the card at the
   * canvas's origin as a side effect of choosing a colour.
   */
  async function stylePlacement(
    canvas: string,
    nodeId: string,
    patch: Record<string, unknown>,
    expect?: Record<string, unknown>,
  ): Promise<Record<string, unknown> | undefined> {
    const dataset = datasetStore.currentDataset();
    if (!dataset || !canvas || !nodeId || !Object.keys(patch).length) return undefined;
    // A preview of these fields on any placement of the card, which the write takes the place of.
    const previewed = (more: readonly string[]) =>
      [...new Set([...placementsOf(dataset.handle, nodeId), ...more])].flatMap((row) =>
        Object.keys(patch).map((field) => styleKey(row, field)),
      );
    try {
      const { drawn: already, duplicates } = await drawnPlacement(dataset.handle, canvas, nodeId);
      if (!already) {
        canvasPreviews.end(previewed([]));
        toasts.error('Drag this onto the canvas first — how a card looks is saved with where it sits.');
        return undefined;
      }
      // The baseline an undo puts back, costing nothing because the read has already happened.
      const before = styleBaseline(already, patch);

      /*
        The concurrency guard, and the same bargain `writePlacement` strikes for a position.

        A replay says "put this back, if it is still what I left"; a peer who has recoloured the
        card since means the answer is no, and the press leaves their colour alone rather than
        overwriting it. Only a *replay* passes `expect` — a fresh gesture is somebody deciding now,
        and deciding now beats whatever was there.
      */
      if (expect && !stillHolds(already, expect)) {
        canvasPreviews.end(previewed([already.id, ...duplicates]));
        return undefined;
      }

      /*
        The write replaces whatever was previewed of these fields on the card, in the one change that
        draws the write itself: the card goes from the preview to the prediction with no frame of the
        old look between them, on every placement of it.
      */
      await runOp('core.placeCard', { canvas, node: nodeId, fields: patch, create: false }, dataset.handle, {
        replacesPreview: previewed([already.id, ...duplicates]),
        previews: canvasPreviews,
      });
      return before;
    } catch (error) {
      // Nothing was written, so nothing previewed of it stays drawn as though it had been.
      canvasPreviews.end(previewed([]));
      console.error('RecordStore: styling a card on a canvas failed', error);
      toasts.error('Could not save that.');
      return undefined;
    }
  }

  /**
   * Pin which side of a card a connection leaves or arrives on, for this canvas.
   *
   * Takes the graph's `onEdgeAnchor` payload as it arrives, the way `resizeOnCanvas` takes
   * `onNodeResize`'s. An empty `side` clears that end, and a route with neither end pinned and no
   * bends is deleted rather than left as a record saying nothing — the way back has to leave nothing
   * behind, or a canvas accumulates a route per connection anybody ever touched. A route still holding
   * bends is not saying nothing, which is why the test asks about all three.
   *
   * Per canvas, on an `EdgeRoute` parented to it, for the reason a placement is: how a connection is
   * drawn is a fact about a *view*. Putting it on the `Relationship` would make one canvas's tidying
   * follow the connection into every other canvas it appears on.
   */
  async function anchorOnCanvas(canvas: string, payload: unknown): Promise<void> {
    const event = (payload ?? {}) as { recordId?: string; end?: 'source' | 'target'; side?: string };
    const dataset = datasetStore.currentDataset();
    if (!dataset || !canvas || !event.recordId || !event.end) return;
    const side = typeof event.side === 'string' ? event.side : '';

    try {
      const existing = (await EdgeRoute.findAll(dataset.handle, { parent: canvasChildren(canvas) })) as {
        id: string;
        connection?: string;
        sourceAnchor?: string;
        targetAnchor?: string;
        points?: unknown;
      }[];
      const already = existing.find((row) => row.connection === event.recordId);
      // The rule itself lives in `routeWrite`, where it can be tested — every branch of it is a
      // quiet refusal or a rewrite, which is precisely the kind of thing that stops working without
      // anything failing. Discarding somebody's bends is how it stopped working the first time.
      const write = routeWrite(already, event.end, side);

      if (write.action === 'none') return;
      await runOp(
        'core.writeEdgeRoute',
        {
          canvas,
          connection: event.recordId,
          route: already?.id,
          action: write.action,
          ...('fields' in write ? { fields: write.fields } : {}),
        },
        dataset.handle,
      );
    } catch (error) {
      console.error('RecordStore: anchoring a connection on a canvas failed', error);
      toasts.error('Could not save that.');
    }
  }

  /**
   * Move one end of a connection onto a different record.
   *
   * The *claim* changes here, not the view. `anchorOnCanvas` and `rerouteOnCanvas` write to an
   * `EdgeRoute` parented to one canvas, so the same connection shown elsewhere is untouched; this
   * rewrites the `Relationship` itself, so it changes on every canvas, in the knowledge map, and for
   * every member. That is the right answer for "this actually goes there" and it is a different kind
   * of edit from the two beside it — which is why it is its own action rather than a branch inside
   * one of them.
   *
   * The endpoint and its type are written together. `sourceType` is an ordinary property; the
   * endpoint is a to-one relation, written as the one id it points at.
   *
   * That end's **anchor is cleared**, and the waypoints are left alone. A side pinned against the
   * card that used to be there is a decision about something no longer in the picture, and applying
   * it to whatever arrived would be somebody's choice used for a thing they never chose it for. The
   * points are stored in the connection's own frame, so they follow the new geometry rather than
   * becoming litter — see `EdgeWaypoint`.
   */
  async function retargetOnCanvas(canvas: string, payload: unknown): Promise<void> {
    const event = (payload ?? {}) as {
      recordId?: string;
      recordType?: string;
      end?: 'source' | 'target';
      nodeId?: string;
      nodeType?: string;
    };
    const dataset = datasetStore.currentDataset();
    if (!dataset || !event.recordId || !event.end || !event.nodeId || !event.nodeType) return;

    try {
      const entity = event.recordType || RELATIONSHIP;
      const Model = entityNamed(entity, dataset.handle);
      // As the canvas holds the line, so the end moves on the gesture rather than a round trip later.
      const record = await heldRecord<Record<string, unknown>>(
        deps.operations.predictions,
        entity,
        dataset.handle,
        event.recordId,
        () => Model.findOne(dataset.handle, { where: { id: event.recordId } }),
      );
      if (!record) return;

      /*
        The key moves with the end. It names both ends, so left alone it would tell the next extraction
        pass the connection still joins the pair it was drawn between — and a pass reusing that key, as
        its hint asks of the same claim, would write the old end back. Only for a `Relationship`: this
        gesture moves the ends of any record shaped like one, and only that one carries a key.
      */
      const moved = (event.recordType || RELATIONSHIP) === RELATIONSHIP;
      const otherId = record[event.end === 'source' ? 'target' : 'source'];
      const otherType = record[event.end === 'source' ? 'targetType' : 'sourceType'];
      const other = {
        id: typeof otherId === 'string' ? otherId : '',
        type: typeof otherType === 'string' ? otherType : '',
      };
      const to = { id: event.nodeId, type: event.nodeType };
      if (moved) {
        // The end, its type and the key, as one write — `core.retargetConnection`.
        const titles = other.id
          ? event.end === 'source'
            ? await connections.titlesFor(dataset.handle, to, other)
            : await connections.titlesFor(dataset.handle, other, to)
          : {};
        await runOp(
          'core.retargetConnection',
          { connection: event.recordId, end: event.end, node: event.nodeId, nodeType: event.nodeType, ...titles },
          dataset.handle,
        );
      } else {
        /*
          A record shaped like a connection that is not one — a foreign model's — carries no key, so
          its move is an edit of it: the end and its type, as one write. The end as a one-element
          list, the spelling every backend writes a to-one from in an edit.
        */
        await runOp(
          'core.editRecord',
          {
            entity: event.recordType,
            id: event.recordId,
            fields:
              event.end === 'source'
                ? { sourceType: event.nodeType, source: event.nodeId }
                : { targetType: event.nodeType, target: event.nodeId },
          },
          dataset.handle,
        );
      }

      // The anchor for the end that moved, dropped — see the note above. Reusing the same action a
      // person's own clear goes through, so there is one path that knows how to unset one.
      if (canvas) await anchorOnCanvas(canvas, { recordId: event.recordId, end: event.end, side: '' });
    } catch (error) {
      console.error('RecordStore: re-attaching a connection failed', error);
      toasts.error('Could not move that connection.');
    }
  }

  /**
   * Write the whole shape of one connection's route on this canvas — see `rerouteWrite` for why the
   * whole list, and when the route goes. {@link anchorOnCanvas} is the other half of the same record.
   */
  async function rerouteOnCanvas(canvas: string, payload: unknown): Promise<void> {
    const event = (payload ?? {}) as { recordId?: string; points?: unknown };
    const dataset = datasetStore.currentDataset();
    if (!dataset || !canvas || !event.recordId || !Array.isArray(event.points)) return;

    try {
      const existing = (await EdgeRoute.findAll(dataset.handle, { parent: canvasChildren(canvas) })) as {
        id: string;
        connection?: string;
        sourceAnchor?: string;
        targetAnchor?: string;
      }[];
      const already = existing.find((row) => row.connection === event.recordId);
      const write = rerouteWrite(already, event.points);
      if (write.action === 'none') return;
      await runOp(
        'core.writeEdgeRoute',
        {
          canvas,
          connection: event.recordId,
          route: already?.id,
          action: write.action,
          ...('fields' in write ? { fields: write.fields } : {}),
        },
        dataset.handle,
      );
    } catch (error) {
      console.error('RecordStore: rerouting a connection on a canvas failed', error);
      toasts.error('Could not save that.');
    }
  }

  /** The placements of a card this host's reads hold — on any canvas, since a preview shows on every one. */
  function placementsOf(handle: unknown, nodeId: string): string[] {
    return [
      ...new Set(deps.operations.predictions.heldRows('Placement', handle, { node: nodeId }).map((row) => row.id)),
    ];
  }

  return {
    createCardOnCanvas,
    canvasHistory: () => history.state(),
    /*
      Scoped on the way in, every time.

      A canvas passes its own id with the press, so the stack cannot be replaying somewhere the
      reader has left — and `scopeTo` is idempotent, so the overwhelmingly common case (pressing
      undo twice on the same canvas) costs a string comparison.
    */
    undoCanvas: async (canvas: string) => {
      history.scopeTo(canvas);
      await history.undo();
    },
    redoCanvas: async (canvas: string) => {
      history.scopeTo(canvas);
      await history.redo();
    },
    linkToSpaceCanvas,
    linkCallToSpaceCanvas,
    anchorOnCanvas,
    rerouteOnCanvas,
    retargetOnCanvas,
    history,
    canvasPreviews,
    writePlacement,
    stylePlacement,
  };
}

/** The key one placement's preview of one presentation field is drawn under. */
const styleKey = (placement: string, field: string) => `style ${placement} ${field}`;
