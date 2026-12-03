/**
 * What is left of the record store's canvas: a card composed onto a canvas, a connection's route on
 * one canvas and its ends, a kind's colour, records deleted, and the writes a tree drop makes.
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
import { type ContentInput, planPost } from '@we/block-shared';
import { COMPOSE_CARD_POST, EdgeRoute, Placement, type PreviewLayer } from '@we/entities';
import { PLACEMENT_UNSET } from '@we/graph-expanders';
import { createHistory, type History } from '@we/history';

import {
  colorValue,
  drawnAmong,
  type PlacementRow,
  sameSpot,
  type Spot,
  spotOf,
  stillHolds,
  styleBaseline,
} from '../../canvas/placements';
import { rerouteWrite, routeWrite } from '../../edgeRoute';
import { heldFirst, heldRecord } from '../../heldFirst';
import type { RecordStore } from '../RecordStore';
import type { RecordConnections } from './connections';
import { canvasChildren, entityNamed, type RecordContext, RELATIONSHIP } from './context';

export interface RecordCanvasDeps extends RecordContext {
  connections: Pick<RecordConnections, 'titlesFor'>;
  /** Where content made on `canvas` lives — see `RecordStore.provideContentHomes`. */
  contentHome: (canvas?: string) => string | undefined;
}

export interface RecordCanvas extends Pick<
  RecordStore,
  | 'createCardOnCanvas'
  | 'deleteRecords'
  | 'canvasHistory'
  | 'undoCanvas'
  | 'redoCanvas'
  | 'anchorOnCanvas'
  | 'rerouteOnCanvas'
  | 'retargetOnCanvas'
  | 'setTypeColor'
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
  const { reactivity, toasts, datasetStore, sessionStore, runOp, connections, contentHome } = deps;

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
   * one breaks silently. `deleteRecords` says as much in the host's own confirmation.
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
  ): Promise<void> {
    const dataset = datasetStore.currentDataset();
    if (!dataset || !options.canvas) return;
    const invoker = sessionStore.me()?.did;
    try {
      if (!invoker) throw new Error('core.composeCard: nobody is signed in');
      const { invocationId, args } = await planPost(dataset.handle, editorState as ContentInput, {
        kind: 'card',
        within: COMPOSE_CARD_POST,
      });
      await deps.operations.invoke(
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
        { dataset: dataset.handle, invoker, invocationId },
      );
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
      const Model = entityNamed(entity);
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

  async function setTypeColor(canvas: string, nodeType: string, color: unknown): Promise<void> {
    const dataset = datasetStore.currentDataset();
    if (!dataset || !canvas || !nodeType) return;
    // The same sentinel a card's own colour uses, and for the same reason: `''` cannot be stored, so
    // without it a type could be given a colour and never have it taken away.
    const value = colorValue(color);

    try {
      // An upsert against the canvas's own children, exactly as a placement is: the parent link is
      // what makes a style belong to a canvas, and colouring a type twice must not leave two records
      // disagreeing about it. Nothing to clear that was never set, so a clear makes no style where
      // there is none.
      await runOp(
        'core.colorCanvasType',
        { canvas, nodeType, color: value, create: value !== PLACEMENT_UNSET },
        dataset.handle,
      );
    } catch (error) {
      console.error('RecordStore: colouring a type on a canvas failed', error);
      toasts.error('Could not save that colour.');
    }
  }

  /**
   * Delete several records, for everyone, as one act.
   *
   * The whole reason this exists rather than a template looping `record.delete`: the host's
   * confirmation is modal and phrased per record, so a loop stacks one dialog per card. This is
   * marked `destructive` like any other delete, so the host raises **one** question — and
   * `describeDestructive` counts what is in the list, which is the number somebody about to answer
   * it actually needs.
   *
   * **Not undoable, and deliberately outside the history.** A delete removes the record's links; a
   * re-create earns a new id, so every relation pointing at the old record breaks with nothing to
   * say it did. Taking a card *off a canvas* is the reversible neighbour of this and is what the
   * Delete key does; this is the one a person has to ask for.
   *
   * One write (`core.deleteRecords`), so a canvas of peers sees the set go at once rather than
   * thinning out over a second — and so a failure part-way leaves nothing half-done.
   */
  async function deleteRecords(records: { recordId?: string; recordType?: string }[] | undefined): Promise<void> {
    const dataset = datasetStore.currentDataset();
    const rows = (records ?? []).filter((row) => row?.recordId && row.recordType);
    if (!dataset || !rows.length) return;

    // Drawn gone at once, connections among them included: the host draws an invoked operation's
    // deletes before they land. What stays here is the undo history, which only this store holds.
    try {
      await runOp(
        'core.deleteRecords',
        { records: rows.map((row) => ({ entity: row.recordType, id: row.recordId })) },
        dataset.handle,
      );
      /*
        Anything undone-able that mentioned these is now a lie.

        A move entry naming a record that no longer exists would replay into nothing — or worse,
        write a placement for a deleted record and put a card nobody can open back on the canvas. The
        cheap, correct answer is to forget the arrangement history rather than to filter it: a delete
        is rare, and a lost undo stack is a smaller surprise than an undo that resurrects a ghost.
      */
      history.clear();
    } catch (error) {
      console.error('RecordStore: deleting records failed', error);
      toasts.error('Could not delete those.');
    }
  }

  return {
    createCardOnCanvas,
    deleteRecords,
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
    anchorOnCanvas,
    rerouteOnCanvas,
    retargetOnCanvas,
    setTypeColor,
    history,
    canvasPreviews,
    writePlacement,
    stylePlacement,
  };
}

/** The key one placement's preview of one presentation field is drawn under. */
const styleKey = (placement: string, field: string) => `style ${placement} ${field}`;
