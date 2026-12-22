/**
 * A kanban board whose columns are records, and whose membership is still a query.
 *
 * ## The one decision everything follows from
 *
 * **State is a fact about the work; position is a fact about the pair.** A task's `status` is read
 * by every surface in WE; where it sits on *this* board is nobody else's business. So a column is
 * two things at once, and the split is deliberate:
 *
 * - **What is in it** comes from the task's `status` matching the column's `slug`. A query, so work
 *   arrives on its own — an extraction pass writes three tasks and no board writes at all, and they
 *   appear on every board that has a column for that state, including one made tomorrow.
 * - **Where each card sits** is the column's ordered `arranges`. Position hints over a membership
 *   defined elsewhere, which is the same relationship AD4M's ordering entries have to the links they
 *   order, one level up.
 *
 * A column is therefore *a saved query with an arrangement*, which is the sentence to keep in mind
 * when this looks like a hybrid. Pure containment — a card is in To-do because To-do holds a link to
 * it — is the obvious alternative and it is the one that breaks: membership then has to be
 * maintained per board forever, a board made tomorrow is empty until somebody backfills it, and its
 * failure mode is a task that is *invisible* rather than one that is visibly misfiled.
 *
 * ## Where the working out happens
 *
 * Not here. Which cards a column shows, in what order, what is left over and what the heading says
 * are one call to `arrangedBoard`, a function the host registers — see its docblock for the rules
 * and for why they moved out of the expression layer. This fragment is arrangement: three
 * subscriptions in, an `$each` over the columns it answers with, a card per row.
 *
 * ## Two kinds of column
 *
 * | | Bound (`slug` set) | Local lane (`slug` empty) |
 * |---|---|---|
 * | Membership | the query above, plus its arrangement | arrangement only |
 * | Dropping a card | writes `status` — every board follows | writes one link — this board only |
 * | New matching work | arrives on its own | never arrives on its own |
 *
 * A lane is how somebody organises without imposing: "Thursday", "Waiting on Ana". Never filling
 * itself is the price of claiming no shared meaning, and it is the right price. A lane that turns
 * out to matter is promoted by naming it in Settings → Vocabulary, which makes it a slug.
 *
 * ## Any record, not only tasks
 *
 * `entity` and `card` let a board arrange something other than `TaskBlock`. A board of records with
 * no state field is a board of lanes, which is the containment kanban — the showcase's Boards
 * template is one, over composed posts. The same fragment, because a lane-only board *is* the
 * special case where nothing binds; see `lanesOnly`.
 */
import { field, formModal, sectionLabel } from '@we/schema-kit';
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { involvementToggle } from './involvementToggle.ts';
import { modelMark } from './modelMark.ts';
import { groupedToggle, peopleFilter } from './peopleFilter.ts';
import { signalDisplay } from './signalDisplay.ts';
import {
  answerButton,
  suggestedChanges,
  suggestionsToggle,
  UNCONFIRMED,
  withoutHiddenSuggestions,
} from './suggestions.ts';

/** The board record, hydrated one level: its columns, its own arrangement, what it gathers. */
const BOARD = 'first(local.board)';

/**
 * The board, worked out — the one call the whole fragment reads from.
 *
 * `local.board` supplies the column order, `local.columns` their contents, `local.pool` everything
 * in scope, and the community's states supply names and shapes for headings. One string, reused, so
 * every reader agrees on the answer; each use is its own memo, and the function is cheap.
 */
/*
  `records` less what nobody has kept, while the reader has hidden it — see `suggestions.ts`. Filtered
  before the board is worked out rather than after, so every count, the Unplaced column and the people
  filter agree about what is on the board.
*/
const VIEW = `arrangedBoard({ board: first(local.board), columns: local.columns, records: ${withoutHiddenSuggestions('local.pool')}, states: boardStates.list, involvements: local.involvements, kinds: vocabulary.involvementKinds, people: local.boardPeople, show: local.boardGrouped ? 'rows' : (local.boardShow == 'hide' ? 'hide' : 'dim'), awaitingMe: local.boardAwaiting, me: identity.ownDids, runs: workflows.runs[boardStates.flow], start: boardStates.start, only: local.boardOnlySource ? first(local.boardOnlySource).extracted : null, onlyShow: local.boardOnlyShow })`;

/**
 * The states a column's heading is read against, as the column operations take them: a bound column
 * given its state's own name stores no title, so its heading follows the vocabulary.
 */
const COLUMN_STATES = 'boardStates.offered';

/** A name a board is given — a flow's, an entity's — as written, or as an expression answering with one. */
export type NameOrExpr = string | { $: string };

/** The name as an expression: a written one quoted, an expression in brackets. */
const nameExpr = (name: NameOrExpr): string => (typeof name === 'string' ? `'${name}'` : `(${name.$})`);

/**
 * What the board's columns stand for, bound once over the whole board as `boardStates` (a `$single`),
 * so every part of it reads the one answer: the space's task states, or one flow's states.
 *
 * - `list`: the states, as `arrangedBoard` reads them — slug, name, and how many approvals a move in needs.
 * - `offered`: what a new column may be bound to, as the column operations take them.
 * - `flow`: the workflow a card is moved through, for a column bound to a state; empty for none, where
 *   a drop writes the card's `status`.
 * - `start`: where a record no run places stands — a flow's first state, since a flow has a record it
 *   has not seen start there. Empty for task states, where a task's `status` says.
 * - `tasks`: whether a new card is a task, so the add modal offers to make one.
 */
function boardStatesOf(opts: TaskBoardOptions): string {
  if (!opts.flow) {
    return "{ list: vocabulary.taskStates, offered: vocabulary.offeredTaskStates.map(s, { slug: s.slug, name: s.name }), flow: vocabulary.taskFlow, start: '', tasks: true }";
  }
  const flow = nameExpr(opts.flow);
  const steps = `(workflows.details[${flow}].steps ?? [])`;
  const entity = opts.entity ?? 'TaskBlock';
  const tasks = typeof entity === 'string' ? String(entity === 'TaskBlock') : `${nameExpr(entity)} == 'TaskBlock'`;
  /*
    What each step counts as, for a heading's shape: a flow's first step is work not started, a step
    nothing leaves is finished, and every step between is under way. A flow says no more than that.
  */
  const semantic = `s.final ? 'done' : s.name == first(${steps}).name ? 'open' : 'active'`;
  return `{ list: ${steps}.map(s, { slug: s.name, name: s.label, approvals: s.approvals, approverKind: s.approverKind, semantic: ${semantic} }), offered: ${steps}.map(s, { slug: s.name, name: s.label }), flow: ${flow}, start: first(${steps}).name ?? '', tasks: ${tasks} }`;
}

/**
 * Who is on each card — the `involvement` host function over the board's own involvement query.
 *
 * Read by the card for its faces and its assign menu. The board's filtering reads the same rows
 * through `arrangedBoard`, so a card is never dimmed for somebody its faces say is on it.
 */
const PEOPLE = 'involvement({ rows: local.involvements, types: vocabulary.involvementKinds, me: identity.ownDids })';

/** What the card in scope carries of it: `{ people, responsible, reviewing, pairs, … }`, or nothing. */
const ON = (as: string) => `${PEOPLE}.byNode[${as}.id]`;

/** What the column in scope shows and how its heading reads — see `ColumnContents`. */
const CELL = `${VIEW}.contents[col.id]`;

/*
  What a theme can set on a board, as two components: `components['board-column']`, a column's trough,
  with `variants.lane` for a lane; and `components['board-card']`, a card, with `selected` for the
  chosen one. The column takes `fill`, `border`, `borderStyle`, `radius`, `padding` and `gap`; the
  card `border`, `radius`, `padding` (and `paddingX`, across, where it differs) and `gap`, and
  `selected.border` and `selected.shadow` — its fill stays the surface role, so a theme's surface
  image still paints it. Each falls back to the board's own look, so a theme that sets none draws the
  board as it always was.
*/
/** One key of a board's part, the theme's where it sets it: `var(--we-theme-board-column-fill, …)`. */
const themed = (part: 'column' | 'card' | 'band', key: string, fallback: string, variant?: string): string =>
  `var(--we-theme-board-${part}${variant ? `--${variant}` : ''}-${key}, ${fallback})`;

/**
 * The board's own keys, as `components.board`: `gap` between its columns, and where the board fills its
 * page (`TaskBoardOptions.fill`) the columns' inset from the page, `padding` (and `paddingX` across,
 * where that differs).
 */
const COLUMNS_GAP = 'var(--we-theme-board-gap, var(--we-space-400))';
const FILL_PADDING_Y = 'var(--we-theme-board-padding, var(--we-space-400))';
const FILL_PADDING_X = 'var(--we-theme-board-padding-x, var(--we-theme-board-padding, var(--we-space-400)))';
/** The same two for the board a row per person as bands (`TaskBoardOptions.personBands`): `components['board-rows']`. */
const ROWS_GAP = `var(--we-theme-board-rows-gap, ${COLUMNS_GAP})`;
const ROWS_PADDING_Y = `var(--we-theme-board-rows-padding, ${FILL_PADDING_Y})`;

/**
 * A column's key as a value: a lane's own where the theme gives lanes one (`board-column.variants.lane`),
 * so for a column that may be a lane it is an expression over the column in scope.
 */
function columnKey(key: string, fallback: string, lane: boolean): SchemaProp {
  const plain = themed('column', key, fallback);
  return lane ? { $: `${CELL}.lane ? '${themed('column', key, plain, 'lane')}' : '${plain}'` } : plain;
}

/** A column's frame: its fill, border, corners and inset. `lane` where the column in scope may be a lane. */
function columnFrame(lane: boolean): Record<string, SchemaProp> {
  const style = columnKey('border-style', 'solid', lane);
  const colour = columnKey('border', 'var(--we-role-border)', lane);
  const part = (value: SchemaProp) => (typeof value === 'string' ? `'${value}'` : `(${(value as { $: string }).$})`);
  return {
    bg: columnKey('fill', 'var(--we-role-surface-sunken)', lane),
    border: lane
      ? { $: `'1px ' + ${part(style)} + ' ' + ${part(colour)}` }
      : `1px ${style as string} ${colour as string}`,
    r: themed('column', 'radius', 'var(--we-radius-400)'),
    p: themed('column', 'padding', 'var(--we-space-300)'),
  };
}

/** Between a column's heading and its cards, and from one card to the next. */
const COLUMN_GAP = themed('column', 'gap', 'var(--we-theme-peers-gap, var(--we-space-300))');
const CARD_GAP = themed('column', 'gap', 'var(--we-space-300)');

/**
 * The container a gathering board draws from, as a record id — or nothing.
 *
 * `gathers` names either the Space record or a container's. The space's own board narrows to
 * nothing, since its scope *is* the space; a container's board narrows to that container; a board
 * that gathers nothing has no anchor, and its pool is the whole space so the add-card picker can
 * bring anything in. An empty anchor is what the renderer reads as "do not narrow".
 */
const ANCHOR = `(${BOARD}.gathers && ${BOARD}.gathers != spaceSettings.currentSpace.id) ? ${BOARD}.gathers : ''`;

/**
 * What `ops.core.makeSpaceBoard` takes to open the space's own board — its `board` landmark — making
 * it if the space has none: a board gathering from the space collection, with a column for each state
 * the community offers, in its order. Answers the board's id either way, so a button calling it opens
 * what it asked for without knowing which happened. Call it from a press, never on mount: making a
 * board writes records into a space everybody shares.
 */
export const SPACE_BOARD_ARGS =
  "merge({ space: spaceSettings.currentSpace.id, title: 'Everything', states: distinct(vocabulary.offeredTaskStates.map(s, s.slug).filter(s, s)) }, spaceSettings.currentSpace.root ? { root: spaceSettings.currentSpace.root } : {})";

/** The landmark naming a flow's board, as an expression, from the flow's name as one: `flow:<name>`. */
export const FLOW_BOARD_LANDMARK = (flow: string): string => `'flow:' + ${flow}`;

/**
 * What `ops.core.makeSpaceBoard` takes to open one flow's board — the board its `flow:<name>` landmark
 * names — making it if there is none: titled as the flow is, with a column for each of the flow's
 * steps, in order. `flow` is an expression for the flow's summary (`workflows.list`'s
 * `{ name, label, steps }`). A press, never a mount, as for the space's board.
 *
 * It gathers from the whole space, not the space collection: a flow's records are wherever they were
 * made (an action item under the call that named it), and a board gathering from the collection
 * showed only its children. So no `root`, which would also file the board there.
 */
export const flowBoardArgs = (flow: string): string =>
  `{ space: spaceSettings.currentSpace.id, title: ${flow}.label, states: ${flow}.steps.map(s, s.name), landmark: ${FLOW_BOARD_LANDMARK(`${flow}.name`)} }`;

/**
 * Where a task made in the column in scope starts — `{ asks, state }`: the column's state, or, where
 * that state asks for agreement, the first that asks for nothing (see `entryFor`).
 */
const ENTRY = 'entryFor({ to: col.slug, states: boardStates.list, enabled: !!boardStates.flow })';

/** The state the column with this id is bound to, or nothing for a lane — for a drop, which names only ids. */
const slugOf = (column: string) => `find(local.columns, { id: ${column} }).slug`;

/**
 * The target column's whole order with a dropped card in it, where the reader put it.
 *
 * `we-sortable` reports the order of the cards the zone shows. A column showing all of itself hands
 * over its whole order and this is that list. One showing part of itself — people hidden, or one
 * person's row — would otherwise send every card the reader could not see to the bottom of the
 * column, for everybody. So the card is seated in the column's whole order (`arrangedBoard`'s
 * `contents[column].order`) straight after the card it was dropped under, or before the one it was
 * dropped above when it lands first, and every card the reader could not see keeps its place. A drop
 * that does not report the card puts it at the end.
 *
 * The whole order is read once and bound as `w` by mapping a list of one — the board is worked out
 * in one call, and naming it three times would work it out three times.
 */
function dropOrder(to: string, card: string, shown: string): string {
  const at = `indexOf(${shown}, ${card})`;
  const seated =
    `!(${card} in ${shown}) ? concat(w, [${card}]) : ${at} > 0 ? insertAfter(w, ${shown}[${at} - 1], ${card}) : ` +
    `count(${shown}) > 1 ? insertAt(w, indexOf(w, ${shown}[1]), ${card}) : concat(w, [${card}])`;
  return `first([${VIEW}.contents[${to}].order.filter(i, i != ${card})].map(w, ${seated}))`;
}

/**
 * Move a card into a column — a drop, the move menu, or bringing existing work in. Each argument is an
 * expression, read when the handler fires: `from` the column it leaves (`''` for none), `to` the one it
 * joins, `card` the card, and `ids` the target's whole order with the card where it landed (omit to
 * append).
 *
 * **Where the space's states ask for agreement, a column bound to a state asks the task workflow**
 * (`workflows.move` through `boardStates.flow`), the one way a task's state changes then: where the
 * state asks for agreement the drop asks, nothing moves, and the card says it is waiting; once the
 * move has happened the card's state is its run's, and `core.moveCard`, chained on it with `keepState`,
 * puts the card where it was dropped without writing a state. **Otherwise** — a lane, or a space whose states ask for nothing — the drop is
 * `core.moveCard` alone, which writes a bound column's state and the card's place together, takes the
 * card out of the column it leaves as a move, so it is never asked about, and from Unplaced or a
 * picker (`from` `''`) only places it.
 */
function moveIntoColumn(m: { from: string; to: string; card: string; ids?: string }): Record<string, unknown> {
  const ids = m.ids ? `, ids: ${m.ids}` : '';
  const place = {
    $invoke: 'ops.core.moveCard',
    args: [{ $: `{ to: ${m.to}, from: ${m.from}, card: ${m.card}${ids} }` }],
  };
  // After a move through the workflow the card's state is its run's: the place is written, not the state.
  const placeOnly = {
    $invoke: 'ops.core.moveCard',
    args: [{ $: `{ to: ${m.to}, from: ${m.from}, card: ${m.card}${ids}, keepState: true }` }],
  };
  return {
    $if: {
      condition: { $: `${slugOf(m.to)} && boardStates.flow` },
      then: {
        $invoke: 'workflows.move',
        args: [{ $: 'boardStates.flow' }, { $: m.card }, { $: slugOf(m.to) }],
        // Placed once it has moved: a move waiting for agreement or refused ends pending or refused.
        onSuccess: [placeOnly],
      },
      else: place,
    },
  };
}

/** What a drop reports, as {@link moveIntoColumn} takes it. `from` is the zone left, or `''` for one that is no column. */
const dropped = (from: string) =>
  moveIntoColumn({
    from,
    to: 'arg.detail.to',
    card: 'arg.detail.id',
    ids: dropOrder('arg.detail.to', 'arg.detail.id', 'arg.detail.ids'),
  });

export interface TaskCardOptions {
  /** Controls shown at the end of the card's meta row — usually {@link moveTaskMenu}. */
  actions?: SchemaNode;
  /**
   * The move the card is waiting on, as an expression — `arrangedBoard(…).workflow[card.id]`, which is
   * nothing unless the space's states ask for agreement and somebody has asked to move this card.
   * Draws where it is asking to go and how close it is, with Approve for somebody whose approval
   * would count and Withdraw for somebody who asked.
   */
  waiting?: string;
  /**
   * The workflows the card's record is going through, other than the board's own, as an expression —
   * `workflows.byRecord[card.id]` less the board's own flow (`boardStates.flow`). One small chip each, naming the workflow and where the record
   * stands in it, so a card going through a review says so on the board. Omit for none.
   */
  workflows?: string;
  /** Context key the card reads. Defaults to `'card'`, which is what {@link taskBoard} binds. */
  as?: string;
  /**
   * When to show the card's state on it — an expression, evaluated per row. Omit for never.
   *
   * A bound column *is* the state, so a badge there would repeat the column's own heading on every
   * card. The two places it is worth showing are the ones where the column says nothing about it: a
   * **lane**, which claims no state and deliberately leaves a card's alone, and the **unplaced**
   * column, whose whole meaning is "no column here names this card's state". Those are exactly the
   * cards whose state is otherwise invisible.
   */
  showState?: string;
  /**
   * Whether this card came out of a conversation without a run naming it — an expression, per row.
   * A card a model made carries the mark anyway (`modelMark`, from `GENERATED_BY`); this widens it to
   * what a standing watch extracts, which no run marks yet. Omit where nothing on the board is extracted.
   *
   * Not the author, which is what this used to show, as a name in the card's own heading type. On an
   * extracted task the author is whichever member's node happened to run the pass — not who proposed
   * the work — so a name there claimed something false, and was the most prominent person on the card
   * besides. A small mark says what is true; who ran the pass is in the people hovercard, with the
   * rest of where the card came from.
   */
  extracted?: string;
  /**
   * Mark a card extraction **made** and nobody has kept — an expression, per row.
   *
   * A staged record is in the graph, so it answers the board's query exactly as an accepted one does;
   * without this a suggestion was indistinguishable from a decision. Drawn provisional — dashed,
   * faded, "suggested" — with Keep and Discard. Only for records a pass created: an agreed record with
   * a change suggested is not in doubt and is drawn with `suggestions` instead. See {@link UNCONFIRMED}.
   */
  pending?: string;
  /**
   * Show the changes a pass suggested to this card, if it is an agreed record carrying any — as
   * old → new lines, each applied or dismissed alone. See `suggestedChanges`.
   */
  suggestions?: boolean;
  /**
   * The card's fill, as an expression evaluated per row. Defaults to `surface`.
   *
   * For a board that colours its cards by some rule of its own — the workshop's key colours a task
   * by its state or by its kind, and a card the reader has coloured on the canvas keeps that colour
   * here. A colour is the one thing about a card's look a caller can sensibly have an opinion on
   * without redrawing the card, so it is an option rather than a reason to supply `card`. The
   * expression should answer `'surface'` where the rule has nothing to say.
   */
  bg?: SchemaProp;
  /** Draw the card faded — an expression, per row. For a people filter in `dim`; see `arrangedBoard`. */
  dimmed?: string;
  /**
   * Who is on the card, and a menu to change it.
   *
   * The entity whose kinds the menu offers — `TaskBlock` on a task board — by name, or as an
   * expression answering with one. Omit for a card with no people on it. Needs the board's
   * involvement query in scope, which `taskBoard` declares.
   */
  peopleOf?: NameOrExpr;
  /**
   * Pressing the card selects it — see {@link TaskBoardOptions.select}. Omit for a card that is not
   * selectable.
   */
  select?: CardSelection;
  /**
   * Show what the card has collected — reactions by type, and the reply count. Off by default.
   *
   * Counts, never controls. A board card is dense and draggable, so a row of buttons on each would
   * compete with the gesture the card exists for; what a card owes the reader is that a conversation
   * is happening on it, and selecting the card opens that conversation in the inspector. Silent for
   * a card nobody has touched, so a quiet board gains no furniture at all.
   *
   * Needs hydrated `signals` on the row and `local.signalTypes` above it. {@link taskBoard} declares
   * both when its own `social` is set — this option is for a caller drawing its own cards.
   */
  social?: boolean;
}

/**
 * What the board knows about the card in scope, as expressions, for a page drawing its own card
 * (`TaskBoardOptions.card`): put them in {@link boardCardFrame} and the card fades, lights and asks
 * as the board's own does.
 */
export interface BoardCardState {
  /** Whether the people filter fades the card. */
  dimmed: string;
  /** Whether extraction made the card and nobody has kept it. */
  pending: string;
  /** The move the card is waiting on, if any — see {@link TaskCardOptions.waiting}. */
  waiting: string;
  /** The column the card is in, as an expression for its id; `''` in Unplaced. */
  from: string;
  /** Pressing the card selects it, where the board selects. */
  select?: CardSelection;
}

/** How a card is selected: which card is, and what pressing one does. */
export interface CardSelection {
  /** An expression for the id of the selected card, or empty — `navigation.params.card`. */
  selected: string;
  /**
   * What pressing a card does, with the card in scope under its context key. Usually writes where
   * `selected` reads, and clears it when the card pressed is the one already selected.
   */
  onSelect: SchemaProp;
}

/**
 * Every record with anything staged on it, of either kind — the transcribe module's list, by id.
 *
 * A module namespace resolves to nothing where the module is not installed, and a map over nothing
 * is an empty list, so a board on a deployment without extraction marks nothing and asks nothing.
 *
 * Both kinds together, which is almost never the question: a card is provisional only if a pass
 * *made* it ({@link UNCONFIRMED}), and an agreed card with a change suggested ({@link CHANGED}) is not.
 * Kept for a surface that genuinely asks "is anything waiting on this record".
 */
// The transcribe module's list, so a template placing a board with suggestion controls depends on
// that module and should declare it: `meta.requires.modules: ['transcribe']`. See `suggestions.ts`.
export const PENDING = 'modules.transcribe.pendingIds';

/** What a card's frame needs to know: see {@link boardCardFrame}. */
export interface BoardCardFrame {
  /** The card's context key. */
  as: string;
  /** The room between what the card holds, where the theme sets none. */
  gap: string;
  select?: CardSelection;
  /** Faded for the people filter, as an expression — see {@link TaskCardOptions.dimmed}. */
  dimmed?: string;
  /** Drawn provisional, as an expression — see {@link TaskCardOptions.pending}. */
  pending?: string;
  /** The card's fill — see {@link TaskCardOptions.bg}. */
  bg?: SchemaProp;
}

/**
 * A board card's frame: its fill, corners, inset and edge, selected, suggested and dimmed — every card
 * on a board, the board's own or one a page draws for itself (`TaskBoardOptions.card`), so they read
 * as one kind of thing and a theme's `components['board-card']` reaches all of them.
 */
export function boardCardFrame(opts: BoardCardFrame): Record<string, SchemaProp> {
  const pending = opts.pending ?? 'false';
  const selected = opts.select ? `(${opts.as}.id == ${opts.select.selected})` : 'false';
  const edge = themed('card', 'border', 'var(--we-role-border)');
  return {
    width: '100%',
    gap: themed('card', 'gap', `var(--we-theme-${opts.gap}-gap, var(--we-space-200))`),
    // The surface role by name, so a theme's surface image still paints it.
    bg: opts.bg ?? 'surface',
    r: themed('card', 'radius', 'var(--we-radius-300)'),
    // `padding` down and across, `paddingX` across where it differs: a padding is one length a side.
    py: themed('card', 'padding', 'var(--we-space-300)'),
    px: themed('card', 'padding-x', themed('card', 'padding', 'var(--we-space-300)')),
    /*
      A suggestion looks like one: dimmed, with a dashed edge, the way the canvas draws it. A
      selected card takes the accent — what selected means everywhere else, and in the people filter
      beside it — as its border and a one-pixel ring outside it, which together read as two pixels
      without the border growing and nudging the column. A theme may light it differently
      (`selected.border`, `selected.shadow`).
    */
    border: {
      $: `${selected} ? '1px solid ${themed('card', 'selected-border', 'var(--we-role-accent)')}' : (${pending}) ? '1px dashed border-strong' : '1px solid ${edge}'`,
    },
    ring: { $: `${selected} ? '${themed('card', 'selected-shadow', '0 0 0 1px var(--we-role-accent)')}' : ''` },
    ...(opts.select ? { cursor: 'pointer', onClick: opts.select.onSelect } : {}),
    /*
      Faded further for a card the people filter does not match. Well below a suggestion's 0.75, so
      the two never read as one state; above zero, so the board's shape is still legible through it,
      which is the whole reason dimming is the default.
    */
    opacity: { $: `(${opts.dimmed ?? 'false'}) ? 0.35 : (${pending}) ? 0.75 : 1` },
    transition: 'opacity 200 ease-in-out',
  };
}

/**
 * One task, as a card.
 *
 * Shows what triage needs and no more; the rest belongs on the task's own page. `priority` shows
 * only when it is not the default, or a board is a wall of "medium".
 */
export function taskCard(opts: TaskCardOptions = {}): SchemaNode {
  const as = opts.as ?? 'card';
  const pending = opts.pending ?? 'false';
  return {
    type: 'Column',
    props: boardCardFrame({ ...opts, as, gap: 'related' }),
    children: [
      {
        type: 'Row',
        props: { gap: 'related', ay: 'start', ax: 'between', width: '100%' },
        children: [
          // The title gives up room; the badge never does — a badge squeezed onto three lines reads
          // as three words.
          {
            type: 'we-text',
            props: { fontWeight: 'semibold', flex: '1 1 auto', minWidth: '0' },
            children: [{ $: `${as}.title` }],
          },
          {
            type: '$if',
            props: {
              condition: { $: pending },
              then: {
                type: 'we-tooltip',
                props: { content: 'Interpretation proposed this — pending acceptance' },
                children: [
                  {
                    type: 'we-badge',
                    props: {
                      size: 'xs',
                      variant: 'solid',
                      tone: 'warning',
                      // Solid, as the recording badges are: a soft warning reads as decoration, and
                      // this is the one thing on the card that asks for a decision.
                    },
                    children: ['suggested'],
                  },
                ],
              },
            },
          },
        ],
      },
      {
        type: '$if',
        props: {
          condition: { $: `${as}.description` },
          then: {
            type: 'we-text',
            props: { fontSize: '200', color: 'text-muted', truncate: true },
            children: [{ $: `${as}.description` }],
          },
        },
      },
      ...(opts.waiting ? [waitingLine(opts.waiting, as)] : []),
      ...(opts.workflows ? [workflowChips(opts.workflows)] : []),
      {
        type: 'Row',
        props: { gap: 'related', ay: 'center' },
        children: [
          {
            type: '$if',
            props: {
              condition: { $: `${as}.priority != 'medium'` },
              then: {
                type: 'we-badge',
                props: { size: 'xs', tone: { $: `${as}.priority == 'high' ? 'danger' : ''` } },
                children: [{ $: `${as}.priority` }],
              },
            },
          },
          {
            type: '$if',
            props: {
              condition: { $: `${as}.dueDate` },
              then: {
                type: 'we-text',
                props: { fontSize: '200', color: 'text-muted' },
                children: [{ $: `${as}.dueDate` }],
              },
            },
          },
          // Without people, the name a conversation said is still the words that were said.
          ...(opts.peopleOf
            ? []
            : [
                {
                  type: '$if',
                  props: {
                    condition: { $: `${as}.assignee` },
                    then: {
                      type: 'we-text',
                      props: { fontSize: '200', color: 'text-muted' },
                      children: [{ $: '`@${' + as + '.assignee}`' }],
                    },
                  },
                } as SchemaNode,
              ]),
          /*
            Where the card came from, on the mark that makes a reader ask.

            It used to be the last line of the people hovercard, which is about who is on the work — a
            different question. The sparkle is what says this card is unusual, so it is where the answer
            is. A card somebody added by hand has nothing unusual to explain, and says nothing.
          */
          modelMark({ as, ...(opts.extracted ? { extracted: opts.extracted } : {}) }),
          // The card's state, where the caller says the column does not already give it away.
          {
            type: '$if',
            props: {
              condition: { $: `(${opts.showState ?? 'false'}) && ${as}.status` },
              then: {
                type: 'we-tooltip',
                props: { content: 'The state this work is in — a lane does not change it' },
                children: [
                  {
                    type: 'we-badge',
                    props: { size: 'xs' },
                    children: [
                      {
                        $: `find(vocabulary.taskStates, { slug: ${as}.status }).name ?? ${as}.status`,
                      },
                    ],
                  },
                ],
              },
            },
          },
          {
            type: 'Row',
            // `300` between the controls and the faces: at `100` a stack and a button read as touching.
            props: { ml: 'auto', gap: 'peers', ay: 'center' },
            children: [
              // First in the group, so the counts sit left of anything that can be pressed — they are
              // the one thing here that is a reading rather than a control.
              /*
                What people have made of this card, as a reading rather than a control.

                `compact` and `readOnly`: a board card is dragged, so a row of live controls on it is
                furniture competing with the gesture the card exists for — and the counts are the
                part somebody scanning a column actually wants. Used types only, which is what
                `compact` does by default; the card's own page has them all.

                The reply count that used to sit beside these went with `activitySummary`. It is a
                count of comments rather than of reactions, and a fragment named for signals has no
                business carrying one — the card draws it itself, with the same mark the feed uses.
              */
              ...(opts.social
                ? [
                    signalDisplay({
                      record: as,
                      as: `${as}Sum`,
                      mode: 'compact',
                      size: 'xs',
                      readOnly: true,
                      inline: true,
                    }),
                    {
                      type: '$if',
                      props: {
                        condition: { $: `count(${as}.responses)` },
                        then: {
                          type: 'CountMark',
                          props: {
                            icon: 'chat-circle',
                            count: { $: `count(${as}.responses)` },
                            size: 'xs',
                            label: 'Comments',
                          },
                        },
                      },
                    } as SchemaNode,
                  ]
                : []),
              /*
                Keep and Discard, on the card, where the work is — the same two the canvas offers and
                the same actions behind them. Neither asks first: keeping writes what was proposed,
                discarding removes something nobody agreed to, and a dialog in front of either is a
                question about a question. Deleting an accepted card stays where it was, on the
                card's own page, behind the host's confirmation.
              */
              {
                type: '$if',
                props: {
                  condition: { $: pending },
                  then: {
                    type: 'Row',
                    props: { gap: 'tight', ay: 'center' },
                    // Drawn as the canvas draws them: a raised circle, the glyph in the success or
                    // danger role, filling with that role's surface under the pointer. The theme's
                    // accent says "primary action"; a tick that means "yes, this" is green everywhere
                    // else in the app.
                    children: [
                      answerButton({
                        tone: 'success',
                        label: 'Accept',
                        onClick: { $invoke: 'modules.transcribe.acceptProposal', args: [{ $: `${as}.id` }] },
                      }),
                      answerButton({
                        tone: 'danger',
                        label: 'Reject — removes it',
                        onClick: { $invoke: 'modules.transcribe.rejectProposal', args: [{ $: `${as}.id` }] },
                      }),
                    ],
                  },
                },
              },
              ...(opts.actions ? [opts.actions] : []),
              // Last, at the card's right edge — where every board puts whoever is on the work.
              ...(opts.peopleOf ? [cardPeople(as, opts.peopleOf, opts.bg ? undefined : 'var(--we-role-surface)')] : []),
            ],
          },
        ],
      },
      /*
        Last, under a rule: what a pass suggests changing about this agreed card. The card above it is
        drawn exactly as it is, since nothing about the record is in doubt — only the change is.
      */
      ...(opts.suggestions ? [suggestedChanges({ record: as })] : []),
    ],
  };
}

/**
 * The faces on a card, which are also how to change them.
 *
 * ## The one person-shaped thing on a card is whoever is on the work
 *
 * Every board that has settled this puts the assignee at the right end of the card and nobody else
 * on its face: the creator is history, and belongs where history is kept. So: assignees, then
 * reviewers, as two stacks side by side — the stack the call bar and every roster in WE draw. A
 * reviewer wears an amber ring (the `tone` the host function gives each part), drawn inside the face
 * so a ringed face is the size of the rest; no second glyph.
 *
 * ## Pressing the faces opens the picker
 *
 * Rather than a separate icon beside them: the thing you want to change is the thing you press, and a
 * card with nobody on it shows a dashed empty face in the same place, so unowned work is visible
 * while scanning and assigning it is one press. Both stacks are one trigger — two would leave a card
 * with no reviewer nothing to press to ask for one. The picker is `involvementMenu`.
 *
 * ## Hovering a stack says what that stack is
 *
 * A face alone names a person and not why they are there. Each stack has its own hovercard — the
 * assignees' lists who is doing it, the reviewers' who is checking it — rather than one card over
 * both, so what a reader points at is what they are told about. Where the card came from is not here:
 * that is about the card, and is on its interpreted mark.
 */
/** How a page's own card draws its faces — see {@link cardFaces}. */
export interface CardFacesLook {
  /** A face with no picture shows the person's initials, where it would show generated art. */
  initials?: boolean;
  /** Words beside the empty face of a card nobody is on — "Nobody yet". */
  nobody?: string;
  /** The faces' size: `xs` unless set. */
  size?: string;
}

/**
 * The faces on a card, and the menu to change them, for a page drawing its own card
 * (`TaskBoardOptions.card`) — the board's own, so assigning works the same on every card. Needs the
 * board's involvement query in scope, which `taskBoard` declares.
 */
export const cardFaces = (as: string, entity: NameOrExpr, look: CardFacesLook = {}): SchemaNode =>
  cardPeople(as, entity, undefined, look);

function cardPeople(as: string, entity: NameOrExpr, edge?: string, look: CardFacesLook = {}): SchemaNode {
  const on = ON(as);
  const faces = `${on}.people.filter(p, !p.reflexive)`;
  const doing = `${on}.people.filter(p, !p.reflexive && p.semantic != 'reviewing')`;
  const checking = `${on}.people.filter(p, !p.reflexive && p.semantic == 'reviewing')`;
  const face = (did: string) => `find(identity.profiles, { did: ${did} })`;

  /** A tooltip whose content is nodes — see `peopleTooltip` for why the slot is on a native div. */
  const hovercard = (content: SchemaNode[], trigger: SchemaNode): SchemaNode => ({
    type: 'we-tooltip',
    props: { placement: 'top' },
    children: [
      {
        type: 'div',
        slot: 'content',
        children: [
          { type: 'Column', props: { gap: 'peers', minWidth: '160px', textAlign: 'left' }, children: content },
        ],
      },
      trigger,
    ],
  });

  /** One stack's people, under the name of each part they hold — usually one part, in the community's words. */
  const roster = (people: string): SchemaNode => ({
    type: '$each',
    props: {
      items: { $: `vocabulary.involvementKinds.filter(k, count(${people}.filter(p, p.kind == k.slug)))` },
      as: 'part',
    },
    children: [
      {
        type: 'Column',
        props: { gap: 'tight' },
        children: [
          sectionLabel({ label: { $: 'part.name' } }),
          {
            type: '$each',
            props: { items: { $: `${people}.filter(p, p.kind == part.slug)` }, as: 'holder' },
            children: [
              {
                type: 'Row',
                props: { gap: 'related', ay: 'center' },
                children: [
                  {
                    // A stack of one, so the ring comes from the same tone the card's stack uses.
                    type: 'AvatarStack',
                    props: {
                      size: 'xs',
                      avatars: { $: `[{ image: ${face('holder.did')}.avatar, hash: holder.did, tone: holder.tone }]` },
                    },
                  },
                  {
                    type: 'we-text',
                    props: {
                      fontSize: '200',
                      text: { $: `holder.did in identity.ownDids ? 'You' : ${face('holder.did')}.name` },
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });

  const stack = (people: string, max: number): SchemaNode => ({
    type: '$if',
    props: {
      condition: { $: `count(${people})` },
      then: hovercard([roster(people)], {
        type: 'AvatarStack',
        props: {
          size: look.size ?? 'xs',
          max,
          ...(edge ? { edge } : {}),
          avatars: {
            $: `${people}.map(p, { image: ${face('p.did')}.avatar, hash: p.did, ${look.initials ? `initials: ${face('p.did')}.name, fill: 'vivid', ` : ''}tone: p.tone })`,
          },
        },
      }),
    },
  });

  return {
    type: 'DropdownMenu',
    props: {
      triggerTitle: 'Who is on this',
      size: 'xs',
      itemSize: 'sm',
      placement: 'bottom-end',
      searchable: true,
      searchPlaceholder: 'Find a member',
      items: {
        $: `involvementMenu({ node: ${as}.id, entity: ${nameExpr(entity)}, rows: local.involvements, types: vocabulary.offeredInvolvementKinds, members: identity.memberDids, profiles: identity.profiles, me: identity.ownDids, said: ${as}.assignee })`,
      },
      // A toggle reports the state it had before the press; "Assign to me" carries none, which reads as on.
      onSelect: involvementToggle(`${as}.id`, 'arg.id', 'arg.kind', '!arg.checked'),
    },
    children: [
      {
        type: '$if',
        props: {
          condition: { $: `count(${faces})` },
          /*
            Two stacks, not one: who is doing it, then who is checking it. One stack drew somebody in
            both parts once — a stack shows each person once — so being assigned *and* reviewing read
            as only one of them without hovering. Three doers and two checkers before a count, so a
            busy card does not grow wide. Edged in the card's own colour where the card is plain; a
            board with its own card colours gets no edge rather than a wrong one.
          */
          then: {
            type: 'Row',
            props: { gap: 'related', ay: 'center' },
            children: [stack(doing, 3), stack(checking, 2)],
          },
          // Nobody on it: a dashed empty face where the faces would be, which is also the way in.
          else: hovercard(
            [
              {
                type: 'we-text',
                props: {
                  fontSize: '200',
                  text: {
                    $: `${as}.assignee ? \`Nobody yet — the conversation named “\${${as}.assignee}”\` : 'Nobody is on this yet'`,
                  },
                },
              },
            ],
            // A dashed empty face, the size of a real one, so an unowned card reads as a place a person goes.
            // The colour and its hover on a row the icon inherits from: an icon has no hover state of its own.
            {
              type: 'Row',
              props: {
                color: 'text-faint',
                hoverProps: { color: 'text-muted' },
                ...(look.nobody ? { gap: 'tight', ay: 'center' } : {}),
              },
              children: [
                {
                  type: 'we-icon',
                  props: {
                    name: look.nobody ? 'user-circle' : 'user-circle-dashed',
                    size: look.nobody ? 'sm' : 'var(--we-avatar-size-xs)',
                  },
                },
                ...(look.nobody
                  ? [{ type: 'we-text', props: { fontSize: '100' }, children: [look.nobody] } as SchemaNode]
                  : []),
              ],
            },
          ),
        },
      },
    ],
  };
}

/**
 * The menu that moves a card to another column.
 *
 * The keyboard path beside dragging, and the only way out of the unplaced column, which has no drop
 * zone to drag into. It offers this board's columns rather than the space's states, because those
 * are two different lists once a board owns its columns.
 *
 * One `onSelect` rather than a handler per item: the rows come from data, an expression yields
 * values, and a handler nested in a mapped object would be stored as the object rather than
 * resolved. The chosen row arrives as `arg`, carrying the target column's id.
 *
 * `from` is the column the card leaves, as an expression — `'col.id'` inside a column, `"''"` from
 * Unplaced, which has no placement to undo. `as` is the card's context key.
 */
export function moveTaskMenu(from: string, as = 'card'): SchemaNode {
  return {
    type: 'DropdownMenu',
    props: {
      triggerIcon: 'arrows-left-right',
      triggerTitle: 'Move this card',
      size: 'xs',
      items: { $: `${VIEW}.choices.map(k, { id: k.id, label: \`Move to \${k.label}\` })` },
      onSelect: moveIntoColumn({ from, to: 'arg.id', card: `${as}.id` }),
    },
  };
}

export interface TaskBoardOptions {
  /** The board's record id, as an expression. */
  boardId: SchemaProp;
  /**
   * Pick out what one record produced — its `extracted` relation — dimming or hiding the rest.
   *
   * The "this call" lens on a space's board. `record` is the producer, as an expression (empty
   * narrows nothing); `param` is the address parameter holding the mode, `dim` or `hide`, so the
   * lens is shared with whatever else on the page reads it and survives a link. Applied beside the
   * people filter, each in its own mode, and a heading counts what matches both.
   */
  onlyFrom?: { record: Record<string, unknown>; param: string };
  /**
   * More controls for the board's header row, after the people filter and the suggestions switch —
   * a template's own view controls, such as the control for `onlyFrom`.
   */
  controls?: SchemaNode[];
  /** Shown when there is no work here at all. */
  empty: SchemaNode;
  /** Whether a card was interpreted from a conversation, as an expression over `card` — see {@link TaskCardOptions.extracted}. */
  extracted?: string;
  /** Each card's fill, as an expression over `card` — see {@link TaskCardOptions.bg}. */
  bg?: SchemaProp;
  /**
   * What the board arranges. Defaults to `TaskBlock`, the one record with a `status` a column can
   * bind to. Anything else makes every column a lane — say so with `lanesOnly` — unless `flow` names
   * states for its columns. A name, or an expression answering with one, for a board drawing
   * whichever flow the address names.
   */
  entity?: NameOrExpr;
  /**
   * Bind the columns to one flow's states, by the flow's name, rather than the space's task states:
   * a column shows the records the flow has in its state, a record the flow has not seen stands in its
   * first, and dropping a card asks the flow to move it, so a state that asks for agreement asks. For
   * any `entity` the flow moves — an action item through Delivery, a topic through its flow.
   *
   * The add modal of a board of anything but tasks only brings in records that exist: making one is
   * the record's own business (a form, a call's interpretation), not a column's.
   *
   * A name, or an expression answering with one (`{ $: 'navigation.params.flow' }`).
   */
  flow?: NameOrExpr;
  /**
   * Draw what each card has collected — see {@link TaskCardOptions.social}.
   *
   * Declares what that needs as well as switching it on: the pool hydrates `signals`, and the board
   * hoists one `SignalType` subscription for every card on it rather than one per card. A board
   * supplying its own `card` gets those two and draws the counts itself.
   */
  social?: boolean;
  /** Draw a chip for each workflow a card's record is going through — see {@link TaskCardOptions.workflows}. */
  workflows?: boolean;
  /** Extra conditions on the pool — `{ kind: 'post' }` for a board of composed cards. */
  where?: Record<string, unknown>;
  /**
   * How one card is drawn. Receives the context key the row is bound to, and what the board knows
   * about the card that a page's own card should still say — see {@link BoardCardState}. Defaults to
   * {@link taskCard} with a move menu, which is right for a `TaskBlock` and for nothing else.
   */
  card?: (as: string, state: BoardCardState) => SchemaNode;
  /** How wide a column is, and how short it may be — `300px` and `240px` unless set. */
  columnSize?: { width?: string; minHeight?: string };
  /**
   * How a column's heading reads. `caps`, the default: the state's glyph, its name in small capitals
   * in the state's colour, the count at the far end, and its add and options buttons. `plain`: a
   * dot for how far along the state is, its name in the words' own weight, and the count in a pill
   * beside it; a lane a pin and a "lane" pill; the buttons only under the pointer.
   */
  headings?: 'caps' | 'plain';
  /**
   * An "Add" row at the foot of a column, in place of the heading's `+`: on the `first` column only
   * — where a flow's work starts — or on `every` one.
   */
  addRow?: 'first' | 'every';
  /**
   * What "Add" does, in place of opening the column's add modal: for a board of a record with its
   * own form — the record form, opened on the board's kind. The modal names a task, so a board of any
   * other kind left it empty.
   */
  onAdd?: SchemaProp;
  /**
   * How many cards a finished column (a state nothing leaves, or `done`) shows before the rest
   * fold into "+ 3 more", which shows them. Omit to show every card.
   */
  foldFinished?: number;
  /**
   * Rows by person drawn as bands: the headings once across the top as words, then a framed band per
   * person with a cell per column sharing the width, an empty cell a dashed outline. Omit for a gutter
   * of names beside fixed-width cells.
   */
  personBands?: boolean;
  /**
   * The board fills its page edge to edge: its controls in a band across the top with a rule under
   * it, and the columns under that scrolling on their own, each inset by the page's gutter. Omit for
   * a board that sits inside a page's own padding.
   */
  fill?: boolean;
  /**
   * What the `+` on a column opens. Mounted inside each column with `col` in scope and a boolean
   * `local.addOpen` the button sets; close by setting it false. Defaults to a modal that names a new
   * task or brings in one that exists. A board of another record supplies its own — the showcase
   * opens the composer and puts what it wrote at the end of the column with `ops.core.moveCard`.
   */
  addCardModal?: SchemaNode;
  /**
   * Every column is a lane: no state to bind to, so no state picker when adding one, no state
   * shapes on headings, no Unplaced column, and no "lane" badge on every heading of a board where
   * that is the only kind. The containment kanban, as a special case of this one.
   */
  lanesOnly?: boolean;
  /**
   * Who is on the work: faces and an assign menu on every card, and a filter above the board that
   * dims, hides, or lays the board out a row per person.
   *
   * The chosen people ride in the address as `?who=`, so a link can say "look at what Ana is on"; how
   * the rest are drawn is remembered per device, since that is a way of reading rather than a thing
   * being pointed at. Off by default — a board of posts has nobody assigned to anything.
   */
  people?: boolean;
  /**
   * A switch above the board that puts away what extraction made and nobody has kept, with how many
   * there are. Agreed cards with a change suggested always show. The choice rides in the address as
   * `?suggestions=hide`, shared with any other page about the same call — see `suggestions.ts`.
   *
   * Every board already draws those records as provisional; this only lets a reader hide them. Offer
   * it wherever extraction can write onto the board.
   */
  suggestions?: boolean;
  /**
   * Pressing a card selects it, and the selected card is drawn in the accent.
   *
   * The board does not know what selection is *for* — the workshop's inspector reads it from the
   * address, which is also what the canvas writes — so the caller says where the selection lives and
   * what pressing a card does. Omit for a board with nothing to show a selected card in.
   */
  select?: CardSelection;
}

/**
 * Adding a card to the column somebody pressed `+` on — a new one, or work that already exists.
 *
 * Both, in one modal, because a curated board that could only hold work *born on it* would be nearly
 * as useless as one that showed everything: you could never build a sprint board out of a backlog.
 * The picker offers anything in scope this board does not already hold.
 *
 * The Pocket would be the nicer route for moving several cards between boards, and is deliberately
 * closed to a template: `modules.pocket.gather` is chrome-only, because the Pocket writes to the
 * agent's own root dataset and a space template arriving from a stranger must not be able to file
 * things there or enumerate what somebody keeps. The interaction it leaves open — a button that
 * opens the panel, and the person drags the card in themselves — needs the drag arbitration
 * `we-draggable` and `we-sortable` do not yet have, since both claim `pointerdown`. So: a picker.
 */
const addTaskModal: SchemaNode = formModal({
  open: { $: 'local.addOpen' },
  close: { $setLocal: 'addOpen', value: false },
  // Names the column, so a modal opened from the wrong `+` is obvious before anything is typed.
  title: { $: `\`Add to \${${CELL}.label}\`` },
  size: 'sm',
  localState: {
    addTitle: { type: 'string', initial: '' },
    addExisting: { type: 'string', initial: '' },
  },
  children: [
    // A new card is a task; a board of another record only brings in what exists.
    {
      type: '$if',
      props: {
        condition: { $: 'boardStates.tasks' },
        then: field({ name: 'addTitle', label: 'What needs doing?', placeholder: 'Ship the docs' }),
      },
    },
    /*
      Offered only when there is something to offer.

      "Or bring in work that already exists" over an empty dropdown reads as a control that is
      broken rather than one with nothing to do — and on a new space with one board that is the
      normal state, since everything made here is already on it.
    */
    {
      type: '$if',
      props: {
        condition: { $: `count(${VIEW}.available)` },
        then: {
          type: 'we-form-field',
          props: {
            label: {
              $: "boardStates.tasks ? 'Or bring in work that already exists' : 'Bring in one that is here already'",
            },
          },
          children: [
            {
              type: 'we-select',
              props: {
                placeholder: 'Nothing selected',
                searchable: true,
                value: { $: 'local.addExisting' },
                // Anything in scope this board is not already SHOWING — the whole space for a
                // made board, and a call's work for a call's board.
                options: { $: `${VIEW}.available.map(t, { label: t.title, value: t.id })` },
                onChange: { $setLocal: 'addExisting', value: { $: 'event.detail' } },
              },
            },
          ],
        },
      },
    },
  ],
  disabled: { $: '!local.addTitle && !local.addExisting' },
  submitLabel: 'Add',
  /*
    One or the other. Bringing in an existing card is a *move into this column* — the same action a
    drag makes, so it moves the card into the state the column names, exactly as dropping it there
    would. Creating one is `core.addTaskToColumn`, which parents it to the board's anchor as well so
    every other scoped surface finds it.

    A column whose state asks for agreement cannot be the state a task is born in — that would be a
    way round the question. So the task starts where `entryFor` says and asks for this column's state
    as soon as it exists. It is arranged into this column all the same: until the move happens that is
    a hint the board passes over (a card a column lists whose state is not the column's is drawn by
    its state), and once it happens the card is where it was made, at the column's end.
  */
  submit: {
    $if: {
      condition: { $: 'local.addExisting' },
      then: moveIntoColumn({ from: "''", to: 'col.id', card: 'local.addExisting' }),
      else: {
        $invoke: 'ops.core.addTaskToColumn',
        args: [
          {
            $: `{ column: col.id, title: local.addTitle, status: ${ENTRY}.state, anchor: ${ANCHOR} }`,
          },
        ],
        onSuccess: [
          {
            $if: {
              condition: { $: `${ENTRY}.asks` },
              then: {
                $invoke: 'workflows.move',
                args: [{ $: 'boardStates.flow' }, { $: 'result' }, { $: 'col.slug' }],
              },
            },
          },
        ],
      },
    },
  },
});

/** Renaming a column — the label on this board. Its slug, which is its meaning, is untouched. */
const renameModal: SchemaNode = formModal({
  open: { $: 'local.renameOpen' },
  close: { $setLocal: 'renameOpen', value: false },
  title: 'Rename column',
  size: 'sm',
  localState: { renameTitle: { type: 'string', initial: { $: `${CELL}.label` } } },
  children: [field({ name: 'renameTitle', label: 'Column name', placeholder: 'In review' })],
  disabled: { $: '!trim(local.renameTitle)' },
  submitLabel: 'Rename',
  submit: {
    $invoke: 'ops.core.renameBoardColumn',
    args: [{ column: { $: 'col.id' }, name: { $: 'local.renameTitle' }, states: { $: COLUMN_STATES } }],
    onSuccess: [{ $setLocal: 'renameOpen', value: false }],
  },
});

/** The draggable box around a card: a native div, because that is what `we-sortable` reads. */
function draggable(card: SchemaNode, as: string): SchemaNode {
  /*
    A component's non-event props are assigned as DOM *properties*, so the `data-we-id` attribute
    `we-sortable` looks for would never exist on one. This div is also the box the drag geometry
    measures, hence the explicit width.
  */
  return {
    type: 'div',
    props: { 'data-we-id': { $: `${as}.id` }, style: { width: '100%', cursor: 'grab' } },
    children: [card],
  };
}

/** The default card for a column of this board — see `taskCard`. */
/**
 * The workflows a card's record is going through, one chip each — the workflow, and where the record stands
 * in it. Warning-toned when a move is waiting or the record is stuck, since those are what somebody
 * might act on; quiet otherwise.
 */
function workflowChips(workflows: string): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: `count(${workflows} ?? [])` },
      then: {
        type: 'Row',
        props: { gap: 'tight', wrap: true },
        children: [
          {
            type: '$each',
            props: { items: { $: `${workflows} ?? []` }, as: 'inWorkflow' },
            children: [
              {
                type: 'we-badge',
                props: {
                  size: 'sm',
                  tone: { $: "inWorkflow.waiting || inWorkflow.stalled ? 'warning' : ''" },
                },
                children: [
                  {
                    type: 'Row',
                    props: { gap: 'tight', ay: 'center' },
                    children: [
                      { type: 'we-icon', props: { name: 'flow-arrow', size: 'xs' } },
                      {
                        $: 'inWorkflow.stateLabel ? `${inWorkflow.label} · ${inWorkflow.stateLabel}` : inWorkflow.label',
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    },
  };
}

/**
 * What a card waiting on a move says: where it is asking to go, how many of the approvals it needs it
 * has, whose they are, and the one thing the viewer can do about it.
 *
 * The move is bound once by a one-row `$each` rather than read in each child, because the expression
 * behind it works the whole board out — one evaluation per card, not one per word on the card.
 *
 * The card does not move until the move happens, so this line is the whole of what a drop into such
 * a column changes — which is why it is drawn in the warning role rather than as a quiet caption: it
 * is the answer to "why is my card still here?".
 */
function waitingLine(waiting: string, as: string): SchemaNode {
  const stateName = 'find(boardStates.list, { slug: wait.to }).name ?? wait.to';
  const kindName = 'find(vocabulary.involvementKinds, { slug: wait.approverKind }).name ?? wait.approverKind';
  return {
    type: '$each',
    props: { items: { $: `[${waiting}].filter(w, w)` }, as: 'wait' },
    children: [
      {
        type: 'Row',
        // A line of status inside the card, not something to press: the surface family's corners. With
        // the control family's it became a pill under a theme with pill buttons, and wrapped as one.
        props: { gap: 'related', ay: 'center', wrap: true, bg: 'warning-soft', r: 'surface', px: '200', py: '100' },
        children: [
          { type: 'we-icon', props: { name: 'hourglass', size: 'xs', color: 'warning-text' } },
          {
            type: 'we-text',
            props: { fontSize: '200', flex: '1 1 auto', minWidth: '0' },
            children: [
              {
                $: `\`To \${${stateName}} · \${wait.counted} of \${wait.needs}\${wait.approverKind ? ' ' + lower(${kindName}) : ''}\``,
              },
            ],
          },
          {
            type: 'AvatarStack',
            props: {
              avatars: {
                $: 'wait.approvers.map(d, { image: find(identity.profiles, { did: d }).avatar, hash: d })',
              },
              max: 3,
              size: 'xs',
            },
          },
          {
            type: '$if',
            props: {
              condition: { $: 'wait.canApprove' },
              then: {
                type: 'we-button',
                props: {
                  size: 'xs',
                  variant: 'solid',
                  // Agreeing is asking for the same move, so it is exactly what dragging the card there would do.
                  onClick: {
                    $invoke: 'workflows.move',
                    args: [{ $: 'boardStates.flow' }, { $: `${as}.id` }, { $: 'wait.to' }],
                  },
                },
                children: ['Approve'],
              },
            },
          },
          {
            type: '$if',
            props: {
              condition: { $: 'wait.mine' },
              then: {
                type: 'we-button',
                props: {
                  size: 'xs',
                  variant: 'ghost',
                  onClick: {
                    $invoke: 'workflows.withdraw',
                    args: [{ $: 'boardStates.flow' }, { $: `${as}.id` }],
                  },
                },
                children: ['Withdraw'],
              },
            },
          },
        ],
      },
    ],
  };
}

function boardCard(opts: TaskBoardOptions, showState: string, from: string): SchemaNode {
  return opts.card
    ? opts.card('card', {
        dimmed: `card.id in ${VIEW}.dimmed`,
        pending: `card.id in (${UNCONFIRMED})`,
        waiting: `${VIEW}.workflow[card.id]`,
        from,
        ...(opts.select ? { select: opts.select } : {}),
      })
    : taskCard({
        actions: moveTaskMenu(from),
        waiting: `${VIEW}.workflow[card.id]`,
        extracted: opts.extracted,
        bg: opts.bg,
        showState,
        pending: `card.id in (${UNCONFIRMED})`,
        suggestions: true,
        dimmed: `card.id in ${VIEW}.dimmed`,
        ...(opts.select ? { select: opts.select } : {}),
        ...(opts.people ? { peopleOf: opts.entity ?? 'TaskBlock' } : {}),
        ...(opts.social ? { social: true } : {}),
        ...(opts.workflows
          ? { workflows: '(workflows.byRecord[card.id] ?? []).filter(w, w.workflow != boardStates.flow)' }
          : {}),
      });
}

/**
 * The cards of one column, in a drop zone. Shared by every column, bound or lane, and by every cell of
 * a board laid out a row per person.
 *
 * `cell` is an expression for what to draw — `{ arranged, unarranged }` — and `group` says which zones
 * trade cards. A whole column trades with every column; a person's cell only with that person's
 * other cells, so dragging moves work between states and never between people, which is a menu's
 * job and a different claim.
 */
function columnCards(opts: TaskBoardOptions, cell: string, group: SchemaProp, fold?: number): SchemaNode {
  const card = boardCard(opts, `${CELL}.lane`, 'col.id');
  /*
    A finished column folded to its first few cards (`foldFinished`): the arranged ones first, then as
    many of the rest as there is room for. `local.unfolded` is the column's own, set by "+ 3 more".
  */
  const folded = fold === undefined ? 'false' : `${FINISHED} && !local.unfolded`;
  const arranged =
    fold === undefined ? `${cell}.arranged` : `(${folded}) ? filter(${cell}.arranged, {}, ${fold}) : ${cell}.arranged`;
  const unarranged =
    fold === undefined
      ? `${cell}.unarranged`
      : `(${folded}) ? (count(${cell}.arranged) >= ${fold} ? [] : filter(${cell}.unarranged, {}, ${fold} - count(${cell}.arranged))) : ${cell}.unarranged`;
  return {
    type: 'we-sortable',
    props: {
      // The zone is the column's **record id**, which is what makes a drop a two-line write: the
      // event says which zone the card landed in and which it left, and the move names both ends by them.
      zone: { $: 'col.id' },
      group,
      gap: CARD_GAP,
      /*
        The zone has to be the whole trough. A drop target is hit-tested by its own bounding
        rectangle, so a sortable holding nothing is a zero-height rectangle and nothing can be
        dropped into it — which is exactly the column you most need to drop into, an empty one.
      */
      flex: '1',
      width: '100%',
      /*
        The column's whole order goes with the drop, as `order`. A column showing all of
        itself hands over the same list and nothing changes; one showing part — people hidden, or one
        person's row — would otherwise send every card it is not showing to the bottom, for everybody.
      */
      onReorder: {
        $invoke: 'ops.core.arrangeColumn',
        args: [{ $: `{ column: col.id, ids: arg.detail, order: ${VIEW}.contents[col.id].order }` }],
      },
      /*
        `ids` is the order the target zone shows, with the card already at the index it was dropped
        at — so a cross-column drop seats it where the pointer put it (`dropOrder`). Without it the
        move can only append, which is what "move to that column" means from the menu and not what a
        drag means.
      */
      onMoved: dropped('arg.detail.from'),
    },
    // Two loops, one continuous run of items: the arranged cards in their order, then whatever the
    // column's state gathers that nobody has placed.
    children: [
      { type: '$each', props: { items: { $: arranged }, as: 'card' }, children: [draggable(card, 'card')] },
      { type: '$each', props: { items: { $: unarranged }, as: 'card' }, children: [draggable(card, 'card')] },
    ],
  };
}

/** Whether the column in scope is a finished state's: one nothing leaves, or `done`. */
const FINISHED = `${CELL}.semantic == 'done'`;

/** "+ 3 more" under a folded column, showing the rest. See `TaskBoardOptions.foldFinished`. */
function foldRow(fold: number): SchemaNode {
  const rest = `${CELL}.shown - ${fold}`;
  return {
    type: '$if',
    props: {
      condition: { $: `${FINISHED} && !local.unfolded && ${rest} > 0` },
      then: footRow({ $: `\`+ \${${rest}} more\`` }, { $setLocal: 'unfolded', value: true }),
    },
  };
}

/** "Add" at a column's foot, opening the column's add modal — on the first column or on each. */
function addRow(which: 'first' | 'every', onAdd?: SchemaProp): SchemaNode {
  const row = footRow('Add', onAdd ?? { $setLocal: 'addOpen', value: true }, 'plus');
  return which === 'every'
    ? row
    : { type: '$if', props: { condition: { $: `col.id == first(${VIEW}.columns).id` }, then: row } };
}

/** A quiet row at a column's foot — "Add", "+ 3 more" — in the faint words, lit under the pointer. */
function footRow(label: SchemaProp, onClick: SchemaProp, icon?: string): SchemaNode {
  return {
    type: 'we-button',
    props: {
      variant: 'bare',
      width: '100%',
      ax: 'start',
      gap: 'tight',
      px: '150',
      py: '150',
      r: 'item',
      fontSize: '150',
      color: 'text-faint',
      hoverProps: { color: 'text-muted', bg: 'item-hover' },
      onClick,
    },
    children: [...(icon ? [{ type: 'we-icon', props: { name: icon } } as SchemaNode] : []), label as string],
  };
}

/**
 * A column's heading: its state's shape and name, how many cards it holds, and its controls.
 *
 * The count reads "2/5" while people are chosen — how many the chosen people are on, of how many
 * there are — in every mode, since that is the question the filter was opened to ask.
 */
function columnHeading(opts: TaskBoardOptions): SchemaNode {
  if (opts.headings === 'plain') return plainHeading(opts);
  return {
    type: 'Row',
    props: { gap: 'related', ay: 'center', width: '100%' },
    children: [
      // The state's shape — the community's icon, or the one its semantic implies. A lane
      // stands for no state and so has none.
      ...(opts.lanesOnly
        ? []
        : [
            {
              type: '$if',
              props: {
                condition: { $: `!${CELL}.lane` },
                then: {
                  type: 'we-icon',
                  props: { name: { $: `${CELL}.icon` }, size: 'xs', color: { $: `${CELL}.color` } },
                },
              },
            },
          ]),
      {
        type: 'we-text',
        props: {
          variant: 'footnote',
          uppercase: true,
          truncate: true,
          // A lane claims no shared meaning, so it takes no state colour.
          color: { $: `${CELL}.color` },
        },
        children: [{ $: `${CELL}.label` }],
      },
      // Says which columns propagate and which do not, at the only moment it matters — and
      // not on a board where every column is a lane, where it would say nothing.
      ...(opts.lanesOnly
        ? []
        : [
            {
              type: '$if',
              props: {
                condition: { $: `${CELL}.lane` },
                then: {
                  type: 'we-tooltip',
                  props: { content: 'A lane on this board only — dropping a card here changes no state' },
                  children: [
                    {
                      type: 'we-badge',
                      props: {
                        size: 'xs',
                      },
                      children: ['lane'],
                    },
                  ],
                },
              },
            },
          ]),
      {
        type: 'we-text',
        props: {
          variant: 'footnote',
          color: 'text-muted',
          ml: 'auto',
          text: { $: `${CELL}.matched != ${CELL}.count ? \`\${${CELL}.matched}/\${${CELL}.count}\` : ${CELL}.count` },
        },
      },
      columnAddButton,
      columnMenu(opts),
    ],
  };
}

/** The heading's `+`, opening the column's add modal. */
const columnAddButton: SchemaNode = {
  type: 'we-tooltip',
  props: { content: { $: `\`Add a card to \${${CELL}.label}\`` } },
  children: [
    {
      type: 'we-button',
      props: {
        label: { $: `\`Add a card to \${${CELL}.label}\`` },
        variant: 'ghost',
        size: 'xs',
        square: true,
        onClick: { $setLocal: 'addOpen', value: true },
      },
      children: [{ type: 'we-icon', props: { name: 'plus' } }],
    },
  ],
};

/** The heading's options: rename the column, or remove it. */
function columnMenu(opts: TaskBoardOptions): SchemaNode {
  return {
    type: 'DropdownMenu',
    props: {
      triggerIcon: 'dots-three',
      triggerTitle: 'Column options',
      size: 'xs',
      items: [
        { id: 'rename', label: 'Rename' },
        { id: 'remove', label: 'Remove column', tone: 'danger' },
      ],
      onSelect: [
        {
          $if: {
            condition: { $: "arg.id == 'rename'" },
            then: { $setLocal: 'renameOpen', value: true },
            // Removing takes the column record and nothing else: the cards keep their
            // state, so they reappear in another column bound to it or in Unplaced. It deletes
            // a record the board points at, so the host asks first.
            else: {
              $invoke: 'ops.core.removeBoardColumn',
              args: [{ board: opts.boardId, column: { $: 'col.id' } }],
            },
          },
        },
      ],
    },
  };
}

/**
 * How far along a state is, as a dot: a ring for work not started, half filled for work under way,
 * filled for finished — in the faint words, the accent and success. Drawn rather than a glyph, so it
 * stays a 9px dot whatever the icon set.
 */
export function stateDot(semantic: string): SchemaNode {
  const role = `${semantic} == 'done' ? 'success' : ${semantic} == 'active' ? 'accent' : 'text-faint'`;
  return {
    type: 'Row',
    props: {
      width: '9px',
      height: '9px',
      flexShrink: '0',
      r: 'pill',
      overflow: 'hidden',
      border: { $: `'2px solid ' + (${role})` },
      bg: { $: `${semantic} == 'done' ? 'success' : ''` },
    },
    // Under way: the left half filled.
    children: [
      {
        type: '$if',
        props: {
          condition: { $: `${semantic} == 'active'` },
          then: { type: 'Row', props: { width: '50%', height: '100%', bg: 'accent' } },
        },
      },
    ],
  };
}

/**
 * A `plain` heading (`TaskBoardOptions.headings`): the dot, the name in the words' own weight, and
 * the count in a pill beside it; a lane's pin and "lane" pill. The add and options buttons show
 * only under the pointer, so a board read rather than arranged is its words.
 */
function plainHeading(opts: TaskBoardOptions): SchemaNode {
  return {
    type: 'Row',
    /*
      As tall as the buttons that come up under the pointer, so they arrive without pushing the cards
      down; the name truncates to make way for them rather than wrapping.
    */
    props: {
      gap: 'related',
      ay: 'center',
      width: '100%',
      // The buttons' height inside the heading's own padding (`pt` and `pb` below).
      minHeight: 'calc(var(--we-component-height-xs) + var(--we-space-50) + var(--we-space-100))',
      px: '100',
      pt: '50',
      pb: '100',
    },
    children: [
      {
        type: '$if',
        props: {
          condition: { $: `${CELL}.lane` },
          then: { type: 'we-icon', props: { name: 'push-pin', size: '400' } },
          else: stateDot(`${CELL}.semantic`),
        },
      },
      {
        type: 'we-text',
        props: { fontWeight: 'semibold', minWidth: '0', truncate: true },
        children: [{ $: `${CELL}.label` }],
      },
      {
        type: 'we-badge',
        props: { variant: 'soft', size: 'xs', flexShrink: '0' },
        children: [
          // The whole count: the band's readout already says how many the chosen people are on.
          { $: `${CELL}.count` },
        ],
      },
      {
        type: 'Row',
        props: { ml: 'auto', gap: 'tight', ay: 'center', flexShrink: '0' },
        children: [
          ...(opts.lanesOnly
            ? []
            : [
                {
                  type: '$if',
                  props: {
                    condition: { $: `${CELL}.lane` },
                    then: {
                      type: 'we-tooltip',
                      props: { content: 'A lane on this board only — dropping a card here changes no state' },
                      children: [{ type: 'we-badge', props: { size: 'xs' }, children: ['lane'] }],
                    },
                  },
                } as SchemaNode,
              ]),
          {
            type: 'Row',
            // Out of the way until the pointer is on the column, so at rest they take none of the name's room.
            props: { gap: 'tight', ay: 'center', display: 'none', groupHoverProps: { display: 'flex' } },
            children: [...(opts.addRow ? [] : [columnAddButton]), columnMenu(opts)],
          },
        ],
      },
    ],
  };
}

/** One column: its heading and controls, and the cards in it. */
function column(opts: TaskBoardOptions): SchemaNode {
  return {
    type: 'div',
    /*
      The column is an item of the board's own sortable, so it carries the id that one drags by — and
      the *whole* column drags, not a grip on its heading.

      No `data-we-handle`, because nesting already arbitrates: the cards' sortable sits inside this
      element and claims the press through `dragSession` before this one sees it. So pressing a card
      drags the card, and pressing anywhere else — the heading, the padding, the empty trough below
      the cards — drags the column. A handle was narrower than that and, worse, invisible: nothing on
      screen said the heading could be dragged at all, which is what `cursor: grab` now says.
    */
    props: { 'data-we-id': { $: 'col.id' }, style: { flex: '0 0 auto', cursor: 'grab' } },
    children: [
      {
        type: 'Column',
        // One per column, because the modals are inside the `$each` — which is also what makes
        // per-column state possible without a name per column, since `$localState` names are fixed
        // when a schema is written and the columns are data.
        $localState: {
          addOpen: { type: 'boolean', initial: false },
          renameOpen: { type: 'boolean', initial: false },
          ...(opts.foldFinished === undefined ? {} : { unfolded: { type: 'boolean', initial: false } }),
        },
        props: {
          /*
            A column has to read as a *trough* even when empty, or a board with one card in it looks
            like a card with a stray heading. Sunken is right here and the cards inside it are
            `surface`: the column is the one place on the route genuinely recessed into the page.
          */
          width: opts.columnSize?.width ?? '300px',
          minHeight: opts.columnSize?.minHeight ?? '240px',
          gap: COLUMN_GAP,
          ...columnFrame(!opts.lanesOnly),
          ay: 'start',
          // The heading's buttons show under the pointer, where the heading is `plain`.
          ...(opts.headings === 'plain' ? { hoverGroup: true } : {}),
        },
        children: [
          columnHeading(opts),
          opts.addCardModal ?? addTaskModal,
          renameModal,
          columnCards(opts, CELL, 'board-cards', opts.foldFinished),
          ...(opts.foldFinished === undefined ? [] : [foldRow(opts.foldFinished)]),
          ...(opts.addRow ? [addRow(opts.addRow, opts.onAdd)] : []),
        ],
      },
    ],
  };
}

/** Work no column here claims — shown only when there is some, and cleared by dragging out of it. */
function unplacedColumn(opts: TaskBoardOptions): SchemaNode {
  const card = boardCard(opts, 'true', "''");
  return {
    type: '$if',
    props: {
      condition: { $: `count(${VIEW}.unplaced)` },
      then: {
        type: 'Column',
        props: {
          width: '300px',
          minHeight: '240px',
          flex: '0 0 auto',
          gap: 'peers',
          bg: 'surface-sunken',
          border: '1px dashed border-strong',
          r: '400',
          p: '300',
          ay: 'start',
        },
        children: [
          {
            type: 'Row',
            props: { gap: 'related', ay: 'center', width: '100%' },
            children: [
              {
                type: 'we-text',
                props: { variant: 'footnote', uppercase: true, color: 'warning-text' },
                children: ['Unplaced'],
              },
              {
                type: 'we-text',
                props: { variant: 'footnote', color: 'text-muted', ml: 'auto', text: { $: `count(${VIEW}.unplaced)` } },
              },
            ],
          },
          {
            type: 'we-text',
            props: { fontSize: '200', color: 'text-muted' },
            children: [
              'This board has no column for the state these are in. Move them somewhere it does, or give them one.',
            ],
          },
          /*
            A column for the state, in one click. The state was named after this board was made, or
            somebody wrote it through another surface; either way the work is real and the board can
            simply grow to fit it. Offered here rather than fanned out to every board when a state is
            named, because a board somebody made is theirs to shape.
          */
          {
            type: '$each',
            props: { items: { $: `${VIEW}.unplacedStates` }, as: 'state' },
            children: [
              {
                type: 'we-button',
                props: {
                  variant: 'soft',
                  size: 'xs',
                  width: '100%',
                  onClick: {
                    $invoke: 'ops.core.addBoardColumn',
                    args: [
                      {
                        board: opts.boardId,
                        name: { $: 'state.name' },
                        slug: { $: 'state.slug' },
                        states: { $: COLUMN_STATES },
                      },
                    ],
                  },
                },
                children: [
                  { type: 'we-icon', props: { name: 'plus' } },
                  { type: 'we-text', children: [{ $: '`Add a column for ${state.name}`' }] },
                ],
              },
            ],
          },
          /*
            A zone you can drag *out* of and never into.

            `locked` refuses incoming drops while leaving the press that starts a drag alone, which is
            exactly the asymmetry this column wants: there is no state to drop *into* here, so taking
            a card would mean taking it and doing nothing. Dragging a card *out* is the rescue, and
            without it the only way out was the menu, which puts a card at the end of its new column
            and needs a second drag to place it. The card's menu stays for the keyboard.
          */
          {
            type: 'we-sortable',
            props: {
              zone: 'unplaced',
              group: 'board-cards',
              locked: true,
              gap: 'var(--we-space-300)',
              width: '100%',
              flex: '1',
              /*
                The drop is reported on the zone the card *left*, so this column needs its own
                handler — its events do not bubble to a shared one above, which is what stops a card
                drag rewriting the board's columns.

                No `from`, given literally rather than forwarded: `arg.detail.from` is this zone's
                *name*, and a name is not a record id — the backend would try to parse it as an IRI
                and refuse the whole query. There is nothing to unlink anyway: a card here has no
                placement to undo. What matters is the target, which arranges the card and — being a
                bound column — writes its state.
              */
              onMoved: dropped("''"),
            },
            children: [
              {
                type: '$each',
                props: { items: { $: `${VIEW}.unplaced` }, as: 'card' },
                children: [draggable(card, 'card')],
              },
            ],
          },
        ],
      },
    },
  };
}

/**
 * The way to add a column: a square "+" just after the last one.
 *
 * Where the column it makes will appear, which is what every board that has settled this does, and
 * which is why it is not in the controls above the board — those are about how the board is read, and
 * this changes what the board is. It used to sit under the board with a sentence about states and
 * lanes; the sentence is the add-column form's to say, where somebody is choosing between the two.
 *
 * `pt` lines it up with a column's heading, which sits inside the trough's own padding.
 */
function addColumnButton(pt: string, quiet = false): SchemaNode {
  return {
    type: 'Column',
    // Quiet: out of sight until the pointer reaches it, for a board read more than arranged.
    props: { pt, flexShrink: '0', ...(quiet ? { opacity: 0, hoverProps: { opacity: 1 } } : {}) },
    children: [
      {
        type: 'we-tooltip',
        props: { content: 'Add column' },
        children: [
          {
            type: 'we-button',
            props: {
              variant: 'soft',
              size: 'xs',
              square: true,
              label: 'Add column',
              onClick: { $setLocal: 'addColumnOpen', value: true },
            },
            children: [{ type: 'we-icon', props: { name: 'plus' } }],
          },
        ],
      },
    ],
  };
}

/**
 * A column's heading on its own, for a board laid out a row per person — where the cards live in the
 * rows below and the heading is drawn once, above all of them.
 *
 * Still an item of the columns' sortable, so a column is dragged by its heading here exactly as it is
 * by its whole trough on an ordinary board.
 */
function columnHead(opts: TaskBoardOptions): SchemaNode {
  return {
    type: 'div',
    props: { 'data-we-id': { $: 'col.id' }, style: { flex: '0 0 auto', cursor: 'grab' } },
    children: [
      {
        type: 'Column',
        $localState: {
          addOpen: { type: 'boolean', initial: false },
          renameOpen: { type: 'boolean', initial: false },
        },
        props: {
          width: '300px',
          bg: 'surface-sunken',
          border: '1px solid border',
          r: '400',
          /* pinned: board column's inset */ px: '300',
          /* pinned: board column's inset */ py: '200',
        },
        children: [columnHeading(opts), opts.addCardModal ?? addTaskModal, renameModal],
      },
    ],
  };
}

/** The key of the row for work nobody is on, as `arrangedBoard` names it. */
const NOBODY = "'nobody'";

/**
 * The board laid out a row per person: the headings once across the top, then a band per person — and
 * one for work nobody is on — crossing every column.
 *
 * A card several people are on is in each of their rows, which is true, and is why each band says its
 * own count rather than a share of the column's. Each band's cells trade cards only with each other,
 * so a drag changes state and never who is on the work; the card's own menu does that, as the claim
 * it is.
 *
 * The gutter is a fixed width so every band's cells line up under the headings, which a board of
 * 300px columns needs more than it needs the space.
 */
function personRows(opts: TaskBoardOptions): SchemaNode {
  const gutter = '180px';
  const name = 'find(identity.profiles, { did: person }).name';
  return {
    type: 'Column',
    props: { gap: 'peers', ay: 'start' },
    children: [
      {
        type: 'Row',
        props: { gap: 'group', ay: 'start' },
        children: [
          { type: 'div', props: { style: { width: gutter, flex: '0 0 auto' } } },
          {
            type: 'we-sortable',
            props: {
              direction: 'horizontal',
              zone: 'columns',
              group: 'board-columns',
              gap: 'var(--we-space-400)',
              ay: 'start',
              onReorder: {
                $invoke: 'ops.core.reorderBoardColumns',
                args: [{ board: opts.boardId, ids: { $: 'arg.detail' } }],
              },
            },
            children: [
              { type: '$each', props: { items: { $: `${VIEW}.columns` }, as: 'col' }, children: [columnHead(opts)] },
            ],
          },
          addColumnButton('200'),
        ],
      },
      {
        type: '$each',
        props: { items: { $: `${VIEW}.rows` }, as: 'person' },
        children: [
          {
            type: 'Row',
            props: { gap: 'group', ay: 'stretch' },
            children: [
              {
                type: 'Row',
                props: {
                  width: gutter,
                  flex: '0 0 auto',
                  gap: 'peers',
                  ay: 'start',
                  /* pinned: aligns the label with the first card */ pt: '300',
                },
                children: [
                  {
                    type: '$if',
                    props: {
                      condition: { $: `person == ${NOBODY}` },
                      then: { type: 'we-icon', props: { name: 'user-circle-dashed', size: 'md', color: 'text-faint' } },
                      else: {
                        type: 'we-avatar',
                        props: {
                          size: 'sm',
                          image: { $: 'find(identity.profiles, { did: person }).avatar' },
                          hash: { $: 'person' },
                        },
                      },
                    },
                  },
                  {
                    type: 'Column',
                    props: { flex: '1', minWidth: '0' },
                    children: [
                      {
                        type: 'we-text',
                        props: {
                          fontWeight: 'semibold',
                          truncate: true,
                          text: {
                            $: `person == ${NOBODY} ? 'Nobody yet' : person in identity.ownDids ? ${name} + ' (you)' : ${name}`,
                          },
                        },
                      },
                      {
                        type: 'we-text',
                        props: {
                          variant: 'footnote',
                          color: 'text-muted',
                          text: {
                            $: `\`\${${VIEW}.rowCounts[person]} \${plural(${VIEW}.rowCounts[person], 'card', 'cards')}\``,
                          },
                        },
                      },
                    ],
                  },
                ],
              },
              {
                type: 'Row',
                props: { gap: 'group', ay: 'stretch' },
                children: [
                  {
                    type: '$each',
                    props: { items: { $: `${VIEW}.columns` }, as: 'col' },
                    children: [
                      {
                        type: 'Column',
                        props: {
                          width: '300px',
                          minHeight: '120px',
                          flex: '0 0 auto',
                          gap: 'peers',
                          bg: 'surface-sunken',
                          border: '1px solid border',
                          r: '400',
                          p: '300',
                          ay: 'start',
                        },
                        children: [
                          columnCards(opts, `${VIEW}.cells[person][col.id]`, { $: "'board-cards-' + person" }),
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}

/**
 * The board a row per person as bands (`TaskBoardOptions.personBands`): the headings once across the
 * top, words only, then a framed band per person — their face, name and count over a cell per column —
 * with the columns sharing the width between them, so every band's cells sit under their heading. A
 * cell nobody's work is in is a dashed outline of where a card would go.
 *
 * What a theme can set, as `components['board-band']`: `fill`, `border`, `radius`, `padding` and `gap`
 * (between the band's head and its cells), each falling back to the board's columns' own look; and as
 * `components['board-rows']`, `gap` (between bands, and from one cell to the next) and `padding` (the
 * inset from the page where the board fills it), falling back to the board's own.
 */
function personBands(opts: TaskBoardOptions): SchemaNode {
  const name = 'find(identity.profiles, { did: person }).name';
  const cell = `${VIEW}.cells[person][col.id]`;
  const gap = themed('band', 'gap', CARD_GAP);
  const cols = (child: SchemaNode, extra: Record<string, SchemaProp> = {}): SchemaNode => ({
    type: 'Row',
    props: { width: '100%', gap: ROWS_GAP, ay: 'stretch', ...extra },
    children: [{ type: '$each', props: { items: { $: `${VIEW}.columns` }, as: 'col' }, children: [child] }],
  });
  return {
    type: 'Column',
    props: { width: '100%', gap: ROWS_GAP },
    children: [
      // The headings, inset as the bands' cells are so each sits over its own.
      cols(
        {
          type: 'Row',
          props: { flex: '1 1 0', minWidth: '0', gap: 'related', ay: 'center', px: '100' },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: `${CELL}.lane` },
                then: { type: 'we-icon', props: { name: 'push-pin', size: '400' } },
                else: stateDot(`${CELL}.semantic`),
              },
            },
            {
              type: 'we-text',
              props: { fontWeight: 'semibold', minWidth: '0', truncate: true },
              children: [{ $: `${CELL}.label` }],
            },
          ],
        },
        { px: `calc(${themed('band', 'padding', themed('column', 'padding', 'var(--we-space-300)'))} + 1px)` },
      ),
      {
        type: '$each',
        props: { items: { $: `${VIEW}.rows` }, as: 'person' },
        children: [
          {
            type: 'Column',
            props: {
              width: '100%',
              gap,
              bg: themed('band', 'fill', themed('column', 'fill', 'var(--we-role-surface-sunken)')),
              border: `1px solid ${themed('band', 'border', 'var(--we-role-border)')}`,
              r: themed('band', 'radius', themed('column', 'radius', 'var(--we-radius-400)')),
              p: themed('band', 'padding', themed('column', 'padding', 'var(--we-space-300)')),
            },
            children: [
              {
                type: 'Row',
                props: { gap: 'related', ay: 'center', px: '100' },
                children: [
                  {
                    type: '$if',
                    props: {
                      condition: { $: `person == ${NOBODY}` },
                      then: { type: 'we-icon', props: { name: 'user-circle-dashed', size: 'md', color: 'text-faint' } },
                      else: {
                        type: 'we-avatar',
                        props: {
                          size: 'xs',
                          fill: 'vivid',
                          image: { $: 'find(identity.profiles, { did: person }).avatar' },
                          initials: { $: name },
                          hash: { $: 'person' },
                        },
                      },
                    },
                  },
                  {
                    type: 'we-text',
                    props: {
                      fontWeight: 'semibold',
                      truncate: true,
                      text: {
                        $: `person == ${NOBODY} ? 'Nobody yet' : person in identity.ownDids ? ${name} + ' (you)' : ${name}`,
                      },
                    },
                  },
                  {
                    type: 'we-text',
                    props: {
                      variant: 'footnote',
                      color: 'text-faint',
                      text: {
                        $: `${VIEW}.rowCounts[person] + ' ' + plural(${VIEW}.rowCounts[person], 'card', 'cards')`,
                      },
                    },
                  },
                ],
              },
              cols({
                type: 'Column',
                props: {
                  flex: '1 1 0',
                  minWidth: '0',
                  r: themed('card', 'radius', 'var(--we-radius-300)'),
                  // Outlined either way, so a cell holding cards is as wide as an empty one beside it.
                  border: {
                    $: `'1px dashed ' + (count(${cell}.arranged) + count(${cell}.unarranged) ? 'transparent' : 'var(--we-role-border)')`,
                  },
                },
                children: [columnCards(opts, cell, { $: "'board-cards-' + person" })],
              }),
            ],
          },
        ],
      },
    ],
  };
}

/** Adding a column — a state everybody shares, or a lane of this board's own. */
/**
 * "Waiting on me" — draw only the cards whose waiting move this agent's approval would help.
 *
 * Offered only where it can find something: in a space whose states ask for agreement, and while a
 * card is waiting on the viewer or the filter is on. A toggle reading "0" on every board of a space
 * that never asks for anything would be furniture.
 */
function awaitingToggle(): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: `boardStates.flow && (count(${VIEW}.awaiting) > 0 || local.boardAwaiting)` },
      then: {
        type: 'Row',
        props: { gap: 'related', ay: 'center' },
        children: [
          {
            type: 'we-button',
            props: {
              size: 'sm',
              variant: { $: "local.boardAwaiting ? 'soft' : 'ghost'" },
              onClick: { $toggleLocal: 'boardAwaiting' },
            },
            children: [
              { type: 'we-icon', props: { name: 'seal-check' } },
              { $: `\`Waiting on me · \${count(${VIEW}.awaiting)}\`` },
            ],
          },
        ],
      },
    },
  };
}

function addColumnModal(opts: TaskBoardOptions): SchemaNode {
  return formModal({
    open: { $: 'local.addColumnOpen' },
    close: { $setLocal: 'addColumnOpen', value: false },
    title: 'New column',
    size: 'sm',
    localState: {
      columnName: { type: 'string', initial: '' },
      /*
        Empty means a lane. The picker offers the space's states this board does not yet have, so
        the ordinary case — "this board should also show Blocked" — is one choice rather than a name
        somebody has to spell the same way twice.
      */
      columnSlug: { type: 'string', initial: '' },
    },
    children: [
      ...(opts.lanesOnly
        ? []
        : [
            {
              type: 'we-form-field',
              props: {
                label: 'A state everyone shares',
                description:
                  'Cards dropped here change state on every board. Leave empty for a lane on this board only.',
              },
              children: [
                {
                  type: 'we-select',
                  props: {
                    placeholder: 'A lane on this board only',
                    value: { $: 'local.columnSlug' },
                    options: { $: `${VIEW}.unboundStates.map(s, { label: s.name, value: s.slug })` },
                    // Naming the state names the column, so the common case needs one choice, not two.
                    onChange: [
                      { $setLocal: 'columnSlug', value: { $: 'event.detail' } },
                      {
                        $setLocal: 'columnName',
                        value: { $: 'find(boardStates.list, { slug: event.detail }).name' },
                      },
                    ],
                  },
                },
              ],
            },
          ]),
      field({
        name: 'columnName',
        label: 'Column name',
        placeholder: opts.lanesOnly ? 'In progress' : 'Waiting on Ana',
      }),
    ],
    disabled: { $: '!trim(local.columnName)' },
    submitLabel: 'Add column',
    submit: {
      $invoke: 'ops.core.addBoardColumn',
      args: [
        {
          board: opts.boardId,
          name: { $: 'local.columnName' },
          // No slug is a lane; an empty one is sent as none rather than stored.
          slug: { $: 'local.columnSlug ? local.columnSlug : null' },
          states: { $: COLUMN_STATES },
        },
      ],
      onSuccess: [{ $setLocal: 'addColumnOpen', value: false }],
    },
  });
}

/**
 * What a board shows while it is being asked for — a spinner, at a column's height so the board does
 * not jump when it arrives.
 *
 * Exported so a surface that gates on *whether there is a board* can show the same thing while that
 * question is still open. The Workshop's kanban route showed "this call has no board yet" for the
 * frames before the call record had answered, then this spinner, then the board: two loading states
 * that looked like three, one of them asserting something false. Sharing the node makes the handoff
 * invisible — same spinner, same place, until the board is there.
 */
export const taskBoardLoading: SchemaNode = {
  type: 'Column',
  props: { width: '100%', minHeight: '240px', ax: 'center', ay: 'center' },
  children: [{ type: 'we-animated-icon', props: { name: 'spinner', size: 'lg' } }],
};

export function taskBoard(opts: TaskBoardOptions): SchemaNode {
  return {
    // What the columns stand for, read by every part of the board — see `boardStatesOf`.
    type: '$single',
    props: { item: { $: boardStatesOf(opts) }, as: 'boardStates' },
    children: [board(opts)],
  };
}

function board(opts: TaskBoardOptions): SchemaNode {
  return {
    type: 'Column',
    props: opts.fill ? { width: '100%', flex: '1', minHeight: '0' } : { width: '100%', gap: 'peers' },
    $localState: {
      addColumnOpen: { type: 'boolean', initial: false },
      /*
        Declared on every board, so the one expression every list reads can always name them; a board
        without `people` simply never changes them, and `arrangedBoard` filters nothing for nobody.
        The people ride in the address and the mode stays on the device — see `TaskBoardOptions.people`.
      */
      boardPeople: { type: 'array', initial: [], ...(opts.people ? { syncParam: 'who' } : {}) },
      boardShow: { type: 'string', initial: 'dim', ...(opts.people ? { persist: 'board.show' } : {}) },
      // A row per person, or one board — its own choice now, beside rather than inside dim and hide.
      boardGrouped: { type: 'boolean', initial: false, ...(opts.people ? { persist: 'board.grouped' } : {}) },
      // Only the cards waiting on this agent's approval. Ephemeral: a board opened later should show
      // everything, and a shared link must not arrive filtered to somebody else's queue.
      boardAwaiting: { type: 'boolean', initial: false },
      // The `onlyFrom` lens's mode, read from the address so every page reading the lens agrees.
      boardOnlyShow: { type: 'string', initial: '', ...(opts.onlyFrom ? { syncParam: opts.onlyFrom.param } : {}) },
    },
    /*
      Three subscriptions for the whole board, read together through `arrangedBoard`.

      `board` and `columns` bring the structure back — the order from one, the contents from the
      other; `arrangedBoard`'s docblock says why two. `pool` is the membership side: everything in
      scope, narrowed to what the board gathers from where that is a container.
    */
    $queries: {
      /*
        What the record behind `onlyFrom` produced — its `extracted` ids, on its one row. Asked only
        when there is a record to ask about: an absent id would be pruned and widen the read.
      */
      // Declared on every board, so the one expression every list reads can always name it; a board
      // without `onlyFrom` never asks it anything.
      boardOnlySource: {
        entity: 'CollectionBlock',
        where: { id: opts.onlyFrom?.record ?? '' },
        limit: 1,
        when: opts.onlyFrom?.record ?? { $: 'false' },
      },
      /*
        The board, hydrated one level. A second hop through a polymorphic relation cannot be
        hydrated — the ORM does not know what class the columns are until it has read them — which is
        why a column's cards are ids here and resolved against the pool.
      */
      board: {
        entity: 'CollectionBlock',
        where: { id: opts.boardId as Record<string, unknown> },
        include: { children: true },
        limit: 1,
      },
      /* The columns as records of their own, so a change to one is a change this query is watching. */
      columns: {
        entity: 'CollectionBlock',
        where: { kind: 'column' },
        scope: { anchor: 'CollectionBlock', via: 'children', anchorId: opts.boardId as Record<string, unknown> },
      },
      /*
        Everything in scope, unbounded. A limit here was the one place this design broke its own
        rule: the card past it did not land in Unplaced, it vanished. A board that has outgrown one
        subscription wants paging, which is a different feature; until then, all of it.
      */
      pool: {
        entity: opts.entity ?? 'TaskBlock',
        ...(opts.where && { where: opts.where }),
        // Hydrated only where the cards draw them: an include nobody reads is rows of links fetched
        // for every card on the board. `responses` needs none — a relation's own ids arrive anyway,
        // which is what lets a reply count cost nothing.
        ...(opts.social && { include: { signals: true } }),
        scope: { anchor: 'CollectionBlock', via: 'children', anchorId: { $: ANCHOR } },
        order: { createdAt: 'asc' },
        /*
          Not asked until the board has answered. The anchor is read off the board record, and an
          unresolved anchor is pruned — which widens the query to the whole space. Without this the
          pool ran once unscoped, drew everybody's work, and re-ran narrowed a frame later.
        */
        when: { $: 'answered(local.boardStatus)' },
      },
      /*
        Who is on what, space-wide. Not scoped to the pool: an involvement is not a child of anything,
        and the rows are a person's deliberate claims, so there are as many as people have made. Never
        asked on a board without `people`, which leaves it empty and every card undimmed.
      */
      /*
        Also asked where the space's states ask for agreement: whose approval counts toward a state
        can be "whoever holds this kind on the card", and without the rows a board would count nobody.
      */
      involvements: {
        entity: 'Involvement',
        // A flow's states may ask for agreement too, so a board of them always asks.
        ...(opts.people || opts.flow ? {} : { when: { $: 'vocabulary.taskFlow' } }),
      },
      /*
        What this community reacts with, for the counts on every card — one subscription for the
        board. Declared here rather than by the route, so a board that draws them cannot be placed
        without them: the reads resolve to nothing, every count reads zero, and nothing says why.
      */
      ...(opts.social ? { signalTypes: { entity: 'SignalType', subscribe: true } } : {}),
    },
    children: [
      addColumnModal(opts),
      /*
        The board's header: who, then whether suggestions show — in that order, the second after the
        other controls. One wrapping row, so the switch sits beside the people filter while there is
        room and drops under it when there is not.
      */
      awaitingToggle(),
      ...(opts.people || opts.suggestions || opts.controls?.length ? [boardHeader(opts)] : []),
      opts.fill
        ? {
            type: 'Column',
            props: {
              width: '100%',
              flex: '1',
              minHeight: '0',
              overflow: 'auto',
              py: opts.personBands
                ? { $: `local.boardGrouped ? '${ROWS_PADDING_Y}' : '${FILL_PADDING_Y}'` }
                : FILL_PADDING_Y,
              px: FILL_PADDING_X,
            },
            children: [boardBody(opts)],
          }
        : boardBody(opts),
    ],
  };
}

/**
 * The controls above the board: who, then whether suggestions show, then the page's own — in that
 * order. One wrapping row, so the switch sits beside the people filter while there is room and drops
 * under it when there is not. Where the board fills its page, a band across it with a rule under: the
 * people filter in its short form, and the page's controls and Rows by person at the far end.
 */
function boardHeader(opts: TaskBoardOptions): SchemaNode {
  const people = opts.people
    ? [
        peopleFilter({
          people: 'boardPeople',
          show: 'boardShow',
          grouped: 'boardGrouped',
          faces: { $: `${VIEW}.involved` },
          matched: { $: `${VIEW}.matchedCount` },
          total: { $: `${VIEW}.cardCount` },
          noun: 'card',
          ...(opts.fill ? { compact: true } : {}),
        }),
      ]
    : [];
  const suggestions = opts.suggestions
    ? [suggestionsToggle({ count: `count(local.pool.filter(r, r.id in ${UNCONFIRMED}))` })]
    : [];
  if (!opts.fill)
    return {
      type: 'Row',
      props: { gap: 'region', ay: 'center', wrap: true, width: '100%' },
      children: [...people, ...suggestions, ...(opts.controls ?? [])],
    };
  return {
    type: 'Row',
    props: {
      gap: 'region',
      ay: 'center',
      width: '100%',
      flexShrink: '0',
      // Inset across as the columns under it are, so the faces line up with the first column.
      px: FILL_PADDING_X,
      py: '250',
      borderBottom: '1px solid border',
    },
    children: [
      ...people,
      ...suggestions,
      {
        type: 'Row',
        props: { ml: 'auto', gap: 'peers', ay: 'center' },
        children: [...(opts.controls ?? []), ...(opts.people ? [groupedToggle('boardGrouped')] : [])],
      },
    ],
  };
}

/** The board itself, once its three subscriptions have answered — see `board`. */
function boardBody(opts: TaskBoardOptions): SchemaNode {
  return {
    type: '$if',
    props: {
      /*
            Nothing is shown until all three subscriptions have answered, and then the board fades in
            once, in its final shape. Each subscription answering at its own moment was three states
            on the way to one: the empty state (board in, columns not yet), then whatever the pool held
            before it narrowed, then the board. A spinner for the wait and a fade for the arrival, so
            what a person sees change is the board appearing rather than the board correcting itself.
          */
      condition: {
        $: 'answered(local.boardStatus) && answered(local.columnsStatus) && answered(local.poolStatus)',
      },
      enterTransition: { type: 'fade', duration: 250 },
      then: {
        type: '$if',
        props: {
          /*
                The columns decide whether there is a board to show, not the work. A made board is
                meant to start empty, so the honest answer for a board with no columns is the empty
                state — and by now every query has answered, so it is an answer.
              */
          condition: { $: `count(${VIEW}.columns)` },
          /*
                One row, whichever arrangement it is holding.

                The two arrangements differ in what comes FIRST — a row per person, or the board's
                columns — and agree about everything after it, so the `$if` belongs around that
                first position rather than around the whole row. Written as two rows it carried
                `unplacedColumn` down both sides, and Unplaced holds a card for every kind of work
                the board does not place: 28,398 characters a copy in the workshop template.

                `addColumnButton` becomes conditional rather than duplicated. Not because rows mode
                has nowhere to add a column — it does, and `personRows` draws its own button up in
                its headings row, which is where that layout wants it. This is the button that sits
                after the last column, and a board grouped by person has no last column on the row
                it is in.
              */
          then: {
            type: 'Row',
            props: { width: '100%', gap: 'group', ay: 'start', overflowX: 'auto' },
            children: [
              {
                type: '$if',
                props: {
                  condition: { $: `${VIEW}.show == 'rows'` },
                  then: opts.personBands ? personBands(opts) : personRows(opts),
                  else: {
                    type: 'we-sortable',
                    props: {
                      // The columns are themselves a sortable, in its own group so a card can never
                      // be dropped among them.
                      direction: 'horizontal',
                      zone: 'columns',
                      group: 'board-columns',
                      gap: COLUMNS_GAP,
                      ay: 'start',
                      onReorder: {
                        $invoke: 'ops.core.reorderBoardColumns',
                        args: [{ board: opts.boardId, ids: { $: 'arg.detail' } }],
                      },
                    },
                    children: [
                      {
                        type: '$each',
                        props: { items: { $: `${VIEW}.columns` }, as: 'col' },
                        children: [column(opts)],
                      },
                    ],
                  },
                },
              },
              // After the last column and before Unplaced, which is not one of the board's own.
              {
                type: '$if',
                props: {
                  condition: { $: `${VIEW}.show != 'rows'` },
                  then: addColumnButton('300', opts.headings === 'plain'),
                },
              },
              // Outside the sortable, because it is not one of the board's columns: it has no
              // record and no id to reorder, and inside it looked draggable and did nothing.
              ...(opts.lanesOnly ? [] : [unplacedColumn(opts)]),
            ],
          },
          // A board with no columns has no last column to add after, so the empty state offers it.
          else: {
            type: 'Column',
            props: { width: '100%', ax: 'center', gap: 'peers' },
            children: [
              opts.empty,
              {
                type: 'we-button',
                props: { variant: 'soft', size: 'sm', onClick: { $setLocal: 'addColumnOpen', value: true } },
                children: [{ type: 'we-icon', props: { name: 'plus' } }, 'Add column'],
              },
            ],
          },
        },
      },
      else: taskBoardLoading,
    },
  };
}
