/**
 * A space's canvas, as behaviour any template can give its `GraphView`: what is on it, where people
 * put it, the lines between them, and the decisions a card asks for.
 *
 * Shared by the workshop and the Coasys space, which drew one canvas twice and drifted: the second
 * had no suggestions, no card toolbar and no connections. Two pieces, both plain props a caller
 * spreads onto its graph:
 *
 * - `canvasSeedOptions` — the `canvas` seed's options: the canvas's own placements over the space's
 *   records, the kinds extraction makes, where each came from, the connections and how this canvas
 *   routes them, which cards are suggestions, and the counts on each card's footer.
 * - `canvasEditing` — every gesture that changes the canvas or what is on it: moving, resizing and
 *   carrying cards, dropping things in, drawing and re-routing lines, undo, deleting, the colour of a
 *   selection, and each card's own toolbar (accept or reject a suggestion, review a suggested change,
 *   colour, shape, content size, delete).
 *
 * What a template does *around* a canvas stays its own: an inspector, lenses over the cards, a tree
 * arrangement. The few points where those meet these gestures are options — what selecting a line
 * just drawn does, what "review" opens, what follows choosing a colour.
 *
 * ## Placements belong to the canvas, members to the space
 *
 * A canvas is a record of its own (a space's `canvas` landmark): the placements are its children, and
 * its cards are read from the space collection's children. So a record anybody files into the space —
 * a call's finds, a note, a task — can be placed without being moved, the same record can sit on two
 * canvases in two places, and the placements never mix into what a feed reads from the space.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { CHANGED, REMOVING, UNCONFIRMED } from './suggestions.ts';

/** The kinds of record extraction can make — what an unplaced card on a canvas can be. */
export const INTERPRETABLE = 'recordTypes.interpretable';

/**
 * How many cards a space's canvas draws at most — its graph's `expansion.maxNodes`, placed and
 * unplaced together. Past it the graph says the budget was reached and draws no more.
 *
 * Set by what drawing them costs, measured on the real card in Chrome: every card is mounted, and
 * zooming in past the point where a card shows its content mounts every card's content at once —
 * about 0.8 ms a card, so 3,000 is a couple of seconds' pause on the way in. Raise it once the graph
 * mounts only what is in view.
 */
export const CANVAS_MAX_CARDS = 3000;

/**
 * How many cards of each kind the canvas reads — the seed's `limit`. Per kind because that is how
 * the seed bounds its reads; generous, so the total above is what binds rather than one busy kind.
 */
export const CANVAS_CARDS_PER_KIND = 1000;

export interface CanvasSeedOptions {
  /** The canvas record — its placements are its own. */
  canvas: SchemaProp;
  /**
   * Where its cards come from: the space collection's children, as a rule. Left out, a canvas draws
   * what it was given: its placements and what is filed inside it.
   */
  members?: { id: SchemaProp; via: string };
  /** Kinds read for the tray beside the interpretable ones: the space's canvas reads `CollectionBlock`, so the canvases filed in it are cards. */
  also?: string[];
}

/** The `canvas` seed's options for a space's canvas — see the module comment. */
export function canvasSeedOptions({ canvas, members, also }: CanvasSeedOptions): Record<string, SchemaProp> {
  return {
    canvas,
    ...(members ? { members } : {}),
    contains: {
      $: also?.length ? `distinct(${INTERPRETABLE}, [${also.map((kind) => `'${kind}'`).join(', ')}])` : INTERPRETABLE,
    },
    // Where each card came from, for a badge or a lens by conversation.
    origin: 'extractedFrom',
    // Which run made each card, for its "by AI" mark — see `GENERATED_BY`.
    madeBy: 'generatedBy',
    connections: 'Relationship',
    // How this canvas draws its lines: which side of a card each end attaches to, and the points one
    // is bent through. Per canvas, like a placement — the same claim elsewhere keeps its own shape.
    routes: 'EdgeRoute',
    /*
      Which cards are suggestions — a whole record a pass staged and nobody has kept — and which are
      agreed records carrying a suggested edit. A staged record answers the canvas's query exactly as a
      kept one does, so this is what lets a card look provisional. See `suggestions.ts`.

      Whether anybody has agreed to a record is a fact about the record, not about the call being
      looked at, so these are unions across calls. Keyed per call, the outgoing call's cards flashed as
      settled for the moment the incoming call's list was being fetched.
    */
    pending: { $: UNCONFIRMED },
    changed: { $: CHANGED },
    // Agreed cards a pass suggests deleting: marked, answered Remove or Keep, and left whole.
    removing: { $: REMOVING },
    // Reactions and replies each card has collected, carried in the reads the seed already makes.
    counts: ['signals', 'responses'],
    limit: CANVAS_CARDS_PER_KIND,
  };
}

/**
 * A card's own look on this canvas, as its placement holds it: the box somebody dragged out, the
 * colour, shape and content size its toolbar set. A reference a card cannot answer contributes
 * nothing, so a card nobody has styled falls through to the rules above this one.
 */
export const PLACED_CARD_STYLE = {
  width: { from: 'data.canvasWidth' },
  height: { from: 'data.canvasHeight' },
  color: { from: 'data.canvasColor' },
  cardShape: { from: 'data.canvasCardShape' },
  contentScale: { from: 'data.canvasContentScale' },
};

/**
 * How a suggestion looks, for the end of a `nodeStyle` list so it survives a card's own colour.
 *
 * Faded rather than hidden. The cards are worth seeing as they arrive — that is the point of a canvas
 * beside a live call — and half opacity says "this is not settled yet" without asking anybody to go
 * and look somewhere else first. Dashed as well, as a draft is on a board: the fade alone read as a
 * card with a pale colour rather than as one waiting on somebody. The decision is on the card, in
 * `canvasEditing`'s `nodeActions`.
 *
 * `data.pending`, with the prefix: a bare key reads a node's own field, and anything a seed put in the
 * node's data bag is behind `data.`. Written without it this matched nothing at all, silently.
 *
 * An agreed card with a change suggested is drawn at full strength with an amber edge: the record is
 * not in doubt, only the change is. Amber rather than the accent, which is what a selected card wears.
 */
export const SUGGESTION_STYLES = [
  {
    when: { 'data.pending': true },
    style: { opacity: 0.5, borderStyle: 'dashed', borderColor: 'border-strong', borderWidth: 2 },
  },
  { when: { 'data.changed': true }, style: { borderColor: 'warning-text', borderWidth: 2 } },
  // A card suggested for removal stays whole and says so with a red edge: it is still the record.
  { when: { 'data.removing': true }, style: { borderColor: 'danger-text', borderWidth: 2 } },
];

/** How faint what is out of focus is drawn: there to keep one's bearings by, and clearly not the point. */
export const FOCUS_DIM = 0.1;

/**
 * A focus on a canvas: while `on` holds, whatever `when` matches is dimmed — `when` an expression for a
 * match clause, naming what is *not* in focus. Dimmed rather than hidden, so the canvas keeps its shape
 * and somebody keeps their bearings; naming what to dim rather than what to keep, so whatever the
 * clause does not mention — the fields a chosen card has been opened into — is left whole.
 *
 * An expression for one entry of a `nodeStyle` list (a list of rules, which the graph flattens), placed
 * after `SUGGESTION_STYLES`, so a dimmed suggestion is dimmed rather than half-faded and one in focus
 * keeps its own fade.
 */
export function focusDimWhere(on: string, when: string): SchemaProp {
  return { $: `(${on}) ? [{ when: ${when}, style: { opacity: ${FOCUS_DIM} } }] : []` };
}

/**
 * The usual focus: every card whose `key` is not `value` dimmed — a call's cards (`data.origin`), one
 * person's (`data.author`), the records in a workflow (`data.recordId` against a list).
 */
export function focusDim(on: string, key: string, value: string): SchemaProp {
  return focusDimWhere(on, `{ '${key}': { not: (${value}) } }`);
}

/** One scope a lens can be in: when it holds, and which cards are outside it. */
export interface LensScope {
  /** An expression: whether this scope is the one on screen. */
  on: string;
  /**
   * Expressions for match clauses naming the cards outside the scope, any of which puts a card
   * outside. Several where one clause cannot say it — the clauses have no `OR`.
   */
  rest: string[];
}

/**
 * A scope lens over a canvas: what is in scope stays, and what is outside it is dimmed, hidden, or
 * left as it is.
 *
 * `mode` is an expression answering `'dim'`, `'hide'`, or anything else for leaving the rest as it
 * is, so the caller decides where the choice lives — the address, a preference on the device. At
 * most one scope should hold at a time; where several do, the first decides what is hidden.
 *
 * Answers the two halves a canvas takes: `dimmed`, entries for a `nodeStyle` list (after
 * `SUGGESTION_STYLES`, as `focusDim` is), and `hideWhere`, for the canvas seed. Both are written from
 * the same clauses, so a lens that dims and one that hides cannot disagree about which cards are the
 * rest. Hiding dims too: the canvas reads again without the hidden cards, and with the fade switched
 * off at the press they would flash back to full strength in between.
 */
export function scopeLens({ scopes, mode }: { scopes: LensScope[]; mode: string }): {
  dimmed: SchemaProp[];
  hideWhere: SchemaProp;
} {
  const fading = `((${mode}) == 'dim' || (${mode}) == 'hide')`;
  const hidden = scopes.reduceRight(
    (otherwise, scope) => `(${scope.on}) ? [${scope.rest.join(', ')}] : ${otherwise}`,
    'null',
  );
  return {
    dimmed: scopes.flatMap((scope) => scope.rest.map((rest) => focusDimWhere(`(${scope.on}) && ${fading}`, rest))),
    hideWhere: { $: `(${mode}) == 'hide' ? (${hidden}) : null` },
  };
}

export interface CanvasEditingOptions {
  /** The canvas record every gesture writes against. */
  canvas: SchemaProp;
  /**
   * What "Review pending change" on a card does. A suggested change is answered where there is room
   * to read old against new — an inspector, the record's own page — not on a clipped card.
   */
  onReview: SchemaProp;
  /**
   * What "Inspect" on a card's toolbar does — the card's menu entry for what a double-click does, for
   * a reader who would rather press a button. Absent, the toolbar has no such entry.
   */
  onInspect?: SchemaProp;
  /**
   * What Escape does while the canvas has focus and nothing in it is being typed into: put the
   * inspector away. Absent, the canvas leaves the key alone.
   */
  onEscape?: SchemaProp;
  /** What follows a line being drawn: `result` is the new connection's id, empty if it failed. */
  afterConnect?: SchemaProp[];
  /** What follows a colour being chosen for a card — the workshop turns its lenses off. */
  afterColour?: SchemaProp[];
  /**
   * An expression, true while the canvas is read as a tree. A drop in the tree is still the record
   * store's (`arrangeOnTree`) and kept in its own undo, so undo there presses that one.
   */
  treeOn?: string;
  /**
   * A canvas that only arranges what it holds, as one call's graph does: nothing is dropped in or
   * carried off, and no line is routed by hand. Every gesture it offers is a contract's, so a portable
   * template can draw it beside another canvas.
   */
  contained?: boolean;
}

/** A schema value as an expression's text: an expression's own, or a literal quoted. */
function expressionOf(value: SchemaProp): string {
  if (value && typeof value === 'object' && '$' in value && typeof value.$ === 'string') return `(${value.$})`;
  return JSON.stringify(value).replace(/"/g, "'");
}

/** The key a canvas's acts are undone under, as an expression: one stack per canvas. */
export function canvasUndoKey(canvas: SchemaProp): string {
  return `'canvas:' + ${expressionOf(canvas)}`;
}

/**
 * Undo and redo on a canvas: its key in the `history` contract, or, while it is read as a tree, the
 * record store's own undo, which a tree drop is still kept in. What a button and the graph's own
 * Ctrl/Cmd+Z both press.
 */
export function canvasUndo(canvas: SchemaProp, treeOn?: string) {
  const key = canvasUndoKey(canvas);
  const press = (direction: 'undo' | 'redo'): SchemaProp => {
    const keyed = { $invoke: `history.${direction}`, args: [{ $: key }] };
    if (!treeOn) return keyed;
    const store = { $invoke: `weApp.content.${direction}Canvas`, args: [canvas] };
    return { $if: { condition: { $: treeOn }, then: store, else: keyed } };
  };
  // What the buttons show reads the keyed history alone: the tree's own stack is pressed, not read.
  const state = (field: 'canUndo' | 'canRedo' | 'undoLabel' | 'redoLabel', empty: string) =>
    `(history.of[${key}].${field} ?? ${empty})`;
  return {
    undo: press('undo'),
    redo: press('redo'),
    canUndo: state('canUndo', 'false'),
    canRedo: state('canRedo', 'false'),
    undoLabel: state('undoLabel', "''"),
    redoLabel: state('redoLabel', "''"),
  };
}

/**
 * Undo and redo as two buttons, for a canvas's bar or toolbar beside the keys.
 *
 * The keys work only while the canvas has focus: a click into the inspector moves focus away, and the
 * key press after it goes nowhere. The buttons work wherever focus is, and they show that the canvas
 * remembers. Disabled rather than hidden, and titled with what a press puts back: a control that
 * comes and goes as you work is harder to aim at than one that greys.
 */
export function canvasUndoButtons(undo: ReturnType<typeof canvasUndo>, size?: 'sm'): SchemaNode[] {
  const button = (word: 'Undo' | 'Redo', label: string, can: string, press: SchemaProp, icon: string): SchemaNode => ({
    type: 'we-tooltip',
    props: {
      placement: 'bottom',
      content: { $: `${label} ? '${word} ' + ${label} : 'Nothing to ${word.toLowerCase()}'` },
    },
    children: [
      {
        type: 'we-button',
        props: {
          ...(size ? { size } : {}),
          variant: 'ghost',
          square: true,
          label: word,
          disabled: { $: `!${can}` },
          onClick: press,
        },
        children: [{ type: 'we-icon', props: { name: icon } }],
      },
    ],
  });
  return [
    button('Undo', undo.undoLabel, undo.canUndo, undo.undo, 'arrow-counter-clockwise'),
    button('Redo', undo.redoLabel, undo.canRedo, undo.redo, 'arrow-clockwise'),
  ];
}

/**
 * Deleting records on a canvas, for everyone, as one act: `ops.core.deleteRecords`, destructive, so
 * the host asks once for the whole selection rather than a dialog per card. `records` is an
 * expression for a list of `{ recordId, recordType }`.
 *
 * Under the canvas's undo key. A delete is not undoable, and a run that deletes what it cannot put
 * back forgets the key it was asked to record under, since an older entry there names a card that is
 * gone. Deleted any other way (`record.delete`), the canvas's undo kept its entries, and "undo move
 * card" moved the placement of a card nobody could see. So every delete a canvas offers goes through
 * here, the inspector's beside it included (`InspectorPanelOptions.deleteRecords`). While the canvas
 * is read as a tree its drops are undone by the host's own stack, which the host forgets after any
 * delete.
 */
export function canvasDelete(canvas: SchemaProp): (records: string) => SchemaProp {
  const key = canvasUndoKey(canvas);
  return (records) => ({
    $invoke: 'ops.core.deleteRecords',
    args: [
      {
        $: `{ records: ${records}.filter(r, r.recordId && r.recordType).map(r, { entity: r.recordType, id: r.recordId }) }`,
      },
      { $: `{ history: ${key}, label: 'delete' }` },
    ],
  });
}

/** A connection drawn on a canvas, as `ops.core.connectRecords` takes it: its ends, and their titles for its key. */
const CONNECT_NOW =
  '{ source: event.sourceId, sourceType: event.sourceType, target: event.targetId, targetType: event.targetType, sourceTitle: event.sourceLabel, targetTitle: event.targetLabel }';

/** The style fields a card's toolbar sets on its placement — the action's id is the field. */
const STYLE_FIELDS = "['color', 'cardShape', 'contentScale']";

/** Every gesture that changes the canvas or what is on it — see the module comment. */
export function canvasEditing({
  canvas,
  onReview,
  onInspect,
  onEscape,
  afterConnect = [],
  afterColour = [],
  treeOn,
  contained,
}: CanvasEditingOptions) {
  const C = expressionOf(canvas);
  const KEY = canvasUndoKey(canvas);
  const undo = canvasUndo(canvas, treeOn);
  const deleteNow = canvasDelete(canvas);
  /** A card's look, previewed while a control moves and written once it settles, under one key per card and field. */
  const STYLE_FIELDS_OF = (nodes: string, field: string, value: string) =>
    `{ canvas: ${C}, nodes: ${nodes}, fields: put({}, ${field}, ${value} ? ${value} : null) }`;
  return {
    /*
      A line drawn between two cards is a `Relationship` written at once, with no form in front of it:
      the gesture is the intent, and the words are added where the line is read. What follows (opening
      the line somewhere it can be named) is the caller's, with `result` the new connection's id.

      Keyed by the two ends' titles, as the graph labels them, with no label yet: the key a connection
      gets everywhere (`connectionKey`), so a pass extracting the same claim finds this one.
    */
    onEdgeCreate: {
      $if: {
        condition: { $: 'event.sourceId && event.targetId' },
        then: {
          $invoke: 'ops.core.connectRecords',
          args: [{ $: CONNECT_NOW }],
          onSuccess: afterConnect,
        },
      },
    },
    /*
      A drop, written against the *canvas* rather than the record: a coordinate is a fact about the
      pair. Every card the gesture moved — a selection, a fold's contents — in one write, so one undo
      puts the whole drag back. A card only an opening put here is not among them.
    */
    onNodeDragEnd: {
      $if: {
        condition: { $: 'count(event.cards) > 0' },
        then: {
          $invoke: 'ops.core.placeCards',
          args: [
            {
              $: `{ canvas: ${C}, cards: event.cards.map(c, { node: c.recordId, nodeType: c.recordType, x: c.x, y: c.y }) }`,
            },
            {
              $: `{ history: ${KEY}, label: count(event.cards) > 1 ? 'move ' + count(event.cards) + ' cards' : 'move card' }`,
            },
          ],
        },
      },
    },
    /*
      A size, with the position that travels with it: resizing from one edge holds the other still,
      which moves the centre a card is drawn from. A card nobody has placed is placed by it, as by a
      drop — `styleCards` would refuse it.
    */
    onNodeResize: {
      $if: {
        condition: { $: 'event.recordId && event.width && event.height' },
        then: {
          $invoke: 'ops.core.placeCard',
          args: [
            {
              $: `{ canvas: ${C}, node: event.recordId, nodeType: event.recordType, fields: put(put({ width: round(event.width), height: round(event.height) }, 'x', event.x), 'y', event.y) }`,
            },
            { $: `{ history: ${KEY}, label: 'resize card' }` },
          ],
        },
      },
    },
    ...(contained
      ? {}
      : {
          /*
            Routing a line by hand: which side of a card an end attaches to, and the points it is bent
            through. Both land on an `EdgeRoute` parented to this canvas — how a claim is drawn is a fact
            about a view. Dropping an end on another card re-attaches the line, which changes the claim.
          */
          onEdgeAnchor: { $invoke: 'weApp.content.anchorOnCanvas', args: [canvas, { $: 'event' }] },
          onEdgeReroute: { $invoke: 'weApp.content.rerouteOnCanvas', args: [canvas, { $: 'event' }] },
          onEdgeRetarget: { $invoke: 'weApp.content.retargetOnCanvas', args: [canvas, { $: 'event' }] },
          // Something dragged in from the Pocket, or from anywhere else, lands where it was dropped.
          onDrop: { $invoke: 'weApp.content.dropOnCanvas', args: [canvas, { $: 'event' }] },
          // Cards can be carried off the canvas — into the Pocket, and from there into any other space.
          carry: true,
        }),
    /*
      Delete on whatever is selected — see `deleteNow`. A line the same way, so it vanishes on the
      press.
    */
    onDeleteSelection: [
      {
        $if: {
          condition: { $: 'count(event.records)' },
          then: deleteNow('event.records'),
        },
      },
      {
        $if: {
          condition: { $: "event.kind == 'edge' && event.recordId" },
          then: deleteNow('[{ recordId: event.recordId, recordType: event.recordType }]'),
        },
      },
    ],
    /*
      Undo over this canvas's arrangement — a move, a resize, a colour, a card taken off — replayed as
      new forward writes, whole or not at all, so a peer rearranging the same canvas loses nothing.
    */
    ...(onEscape ? { onEscape } : {}),
    onUndo: undo.undo,
    onRedo: undo.redo,
    // What a selection of several offers: recolour them, or delete them.
    selectionActions: [
      { id: 'color', control: 'color', title: 'Colour', value: { from: 'data.canvasColor' } },
      { id: 'delete', icon: 'trash', title: 'Delete', tone: 'danger' },
    ],
    onSelectionAction: [
      {
        $if: {
          condition: { $: "event.action == 'delete'" },
          then: deleteNow('event.records'),
        },
      },
      // Previewed as the colour is browsed and written once on Apply — never a write per card per frame.
      {
        $if: {
          condition: { $: "event.action == 'color' && event.preview" },
          then: {
            $invoke: 'ops.core.styleCards',
            args: [
              { $: STYLE_FIELDS_OF('event.records.map(r, r.recordId)', "'color'", 'event.value') },
              { $: `{ preview: 'colour ' + ${C} }` },
            ],
          },
        },
      },
      {
        $if: {
          condition: { $: "event.action == 'color' && !event.preview" },
          then: {
            $invoke: 'ops.core.styleCards',
            args: [
              { $: STYLE_FIELDS_OF('event.records.map(r, r.recordId)', "'color'", 'event.value') },
              {
                $: `{ replacesPreview: 'colour ' + ${C}, history: ${KEY}, label: 'restyle ' + count(event.records) + ' cards' }`,
              },
            ],
          },
        },
      },
    ],
    /*
      A card's own toolbar. A suggestion offers the decision and nothing else: Accept or Reject, on the
      card that raised the question. A suggested change offers Review. A settled card offers how it
      looks — colour, shape, content size, as host controls reading the placement — and Delete, which a
      suggestion does not: discarding resolves a suggestion, deleting would leave its staged overlay
      behind. `{ exists: false }` because the seed writes `pending` only on the cards it applies to.
      A node standing for a group of cards (`kind: 'cluster'`, see the seed's `group`) offers neither
      content size nor Delete: it draws no content, and Delete would delete the record behind it.
    */
    nodeActions: [
      ...(onInspect
        ? [{ id: 'inspect', icon: 'sidebar-simple', title: 'Inspect', when: { kind: { not: 'cluster' } } }]
        : []),
      { id: 'accept', icon: 'check', title: 'Accept', when: { 'data.pending': true }, tone: 'positive' },
      { id: 'reject', icon: 'x', title: 'Reject', when: { 'data.pending': true }, tone: 'danger' },
      { id: 'review', icon: 'pencil-simple-line', title: 'Review pending change', when: { 'data.changed': true } },
      // A suggested removal: Remove deletes the record, Keep drops the suggestion.
      { id: 'removeRecord', icon: 'trash', title: 'Remove', when: { 'data.removing': true }, tone: 'danger' },
      { id: 'keepRecord', icon: 'check', title: 'Keep', when: { 'data.removing': true }, tone: 'positive' },
      {
        id: 'color',
        control: 'color',
        title: 'Colour',
        value: { from: 'data.canvasColor' },
        when: { 'data.pending': { exists: false } },
      },
      {
        id: 'cardShape',
        control: 'shape',
        title: 'Shape',
        value: { from: 'data.canvasCardShape' },
        when: { 'data.pending': { exists: false } },
      },
      {
        id: 'contentScale',
        control: 'scale',
        title: 'Content size',
        value: { from: 'data.canvasContentScale' },
        when: { 'data.pending': { exists: false }, kind: { not: 'cluster' } },
      },
      {
        id: 'delete',
        icon: 'trash',
        title: 'Delete',
        when: { 'data.pending': { exists: false }, kind: { not: 'cluster' } },
        tone: 'danger',
      },
    ],
    onNodeAction: [
      { $if: { condition: { $: "event.action == 'review'" }, then: onReview } },
      ...(onInspect ? [{ $if: { condition: { $: "event.action == 'inspect'" }, then: onInspect } }] : []),
      {
        $if: {
          condition: { $: "event.action == 'accept'" },
          /*
            Kept, and only that. Accepting says the record is agreed; where it sits is a separate act:
            a card nobody placed stays in the tray until somebody drags it onto the canvas.
          */
          then: { $invoke: 'modules.transcribe.acceptProposal', args: [{ $: 'event.recordId' }] },
        },
      },
      {
        $if: {
          condition: { $: "event.action == 'reject'" },
          then: { $invoke: 'modules.transcribe.rejectProposal', args: [{ $: 'event.recordId' }] },
        },
      },
      // The two answers to a suggested removal: the same accept and reject, which delete or keep the record.
      {
        $if: {
          condition: { $: "event.action == 'removeRecord'" },
          then: { $invoke: 'modules.transcribe.acceptProposal', args: [{ $: 'event.recordId' }] },
        },
      },
      {
        $if: {
          condition: { $: "event.action == 'keepRecord'" },
          then: { $invoke: 'modules.transcribe.rejectProposal', args: [{ $: 'event.recordId' }] },
        },
      },
      /*
        Under the canvas's undo key, as a selection's delete is (`canvasDelete`). Always the keyed
        delete, even while the canvas is read as a tree: a card's menu never forgot the tree's undo
        (it was `record.delete`), and the store's delete is a WE-only member the template would
        otherwise use once more.
      */
      {
        $if: {
          condition: { $: "event.action == 'delete'" },
          then: canvasDelete(canvas)('[{ recordId: event.recordId, recordType: event.recordType }]'),
        },
      },
      // The three presentation controls: a moving control previews without writing; a settled one writes.
      {
        $if: {
          condition: { $: `event.action in ${STYLE_FIELDS} && event.preview` },
          then: {
            $invoke: 'ops.core.styleCards',
            args: [
              { $: STYLE_FIELDS_OF('[event.recordId]', 'event.action', 'event.value') },
              { $: "{ preview: 'style ' + event.recordId + ' ' + event.action }" },
            ],
          },
        },
      },
      {
        $if: {
          condition: { $: `event.action in ${STYLE_FIELDS} && !event.preview` },
          then: {
            $invoke: 'ops.core.styleCards',
            args: [
              { $: STYLE_FIELDS_OF('[event.recordId]', 'event.action', 'event.value') },
              {
                $: `{ replacesPreview: 'style ' + event.recordId + ' ' + event.action, history: ${KEY}, label: 'restyle card' }`,
              },
            ],
          },
        },
      },
      ...(afterColour.length
        ? [{ $if: { condition: { $: "event.action == 'color' && !event.preview" }, then: afterColour } }]
        : []),
    ],
  } satisfies Record<string, SchemaProp>;
}
