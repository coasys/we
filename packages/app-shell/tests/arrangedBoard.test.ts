/**
 * The board's rules, held to fixture data.
 *
 * These were expression tests once — the four expressions that decided what a column showed,
 * evaluated against rows shaped like the backend's, because the two worst bugs on the feature were
 * expressions that validated and computed the wrong thing. The rules moved into a host function so
 * that the fragment could go back to being arrangement; the tests moved with them, and gained types.
 */
import { applyPredictions, type PredictedWrite, readShapeOf } from '@we/entities';
import { STATE_FILLS, STATE_ICONS } from '@we/template-kit';
import { describe, expect, it } from 'vitest';

import { arrangedBoard, type ArrangedBoardOptions, NOBODY_ROW } from '../src/shared/sources/arrangedBoard';

const SPACE = 'space-1';

const todo = { id: 't1', title: 'One', status: 'todo' };
const doing = { id: 't2', title: 'Two', status: 'doing' };
const done = { id: 't3', title: 'Three', status: 'done' };
const orphan = { id: 't4', title: 'Four', status: 'archived' };

const states = [
  { slug: 'todo', name: 'To do', semantic: 'open' },
  { slug: 'doing', name: 'Doing', semantic: 'active', icon: 'play' },
  { slug: 'done', name: 'Done', semantic: 'done', color: '#0f9d58' },
  { slug: 'parked', name: 'Parked', semantic: 'cancelled', retired: true },
];

type Col = { id: string; slug?: string; title?: string; arranges?: string[] };

/** A board as the two subscriptions hand it over: columns hydrated on the board, held cards as ids. */
const board = (columns: Col[], opts: { gathers?: string; held?: string[] } = {}) => ({
  board: { id: 'b1', children: columns, arranges: opts.held ?? [], gathers: opts.gathers },
  columns,
});

const gathering = (columns: Col[], held?: string[]) => board(columns, { gathers: SPACE, held });
const curated = (columns: Col[], held?: string[]) => board(columns, { held });

describe('what a bound column shows', () => {
  const col: Col = { id: 'c1', slug: 'todo', arranges: ['t1'] };

  it('lists the cards it has arranged, resolved from the ids it holds', () => {
    const view = arrangedBoard({ ...gathering([col]), records: [todo, doing], states });
    expect(view.contents.c1.arranged).toEqual([todo]);
  });

  it('lists matching work nobody has placed, after it', () => {
    const unplacedTodo = { id: 't5', title: 'Five', status: 'todo' };
    const view = arrangedBoard({ ...gathering([col]), records: [todo, unplacedTodo], states });
    expect(view.contents.c1.arranged).toEqual([todo]);
    expect(view.contents.c1.unarranged).toEqual([unplacedTodo]);
    expect(view.contents.c1.count).toBe(2);
  });

  it('never lists a card twice', () => {
    const view = arrangedBoard({ ...gathering([col]), records: [todo, doing], states });
    const ids = [...view.contents.c1.arranged, ...view.contents.c1.unarranged].map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  /*
    A card whose state changed on another surface still has a hint in the column it left. That column
    must stop showing it — and, more importantly, the card must not be treated as placed, or it would
    vanish from the board rather than reappearing where its state now says.
  */
  it('drops a stale hint, and does not let it hide the card', () => {
    const stale: Col = { id: 'c1', slug: 'todo', arranges: ['t2'] };
    const doingCol: Col = { id: 'c2', slug: 'doing', arranges: [] };
    const view = arrangedBoard({ ...gathering([stale, doingCol]), records: [doing], states });
    expect(view.contents.c1.arranged).toEqual([]);
    expect(view.contents.c2.unarranged).toEqual([doing]);
  });

  it('drops an id that resolves to nothing — a card out of scope, or deleted', () => {
    const dangling: Col = { id: 'c1', slug: 'todo', arranges: ['gone', 't1'] };
    const view = arrangedBoard({ ...gathering([dangling]), records: [todo], states });
    expect(view.contents.c1.arranged).toEqual([todo]);
  });

  it('returns the caller’s own column and card objects, so a keyed list keeps its rows', () => {
    const view = arrangedBoard({ ...gathering([col]), records: [todo], states });
    expect(view.columns[0]).toBe(col);
    expect(view.contents.c1.arranged[0]).toBe(todo);
  });
});

describe('what a local lane shows', () => {
  const lane: Col = { id: 'c9', slug: '', title: 'Thursday', arranges: ['t3'] };
  const doneCol: Col = { id: 'c3', slug: 'done', arranges: [] };
  const view = arrangedBoard({ ...gathering([lane, doneCol]), records: [done], states });

  it('shows only what somebody put there, whatever its state', () => {
    expect(view.contents.c9.arranged).toEqual([done]);
    expect(view.contents.c9.lane).toBe(true);
  });

  it('gathers nothing on its own', () => {
    expect(view.contents.c9.unarranged).toEqual([]);
  });

  it('takes its cards out of the state column on this board', () => {
    expect(view.contents.c3.unarranged).toEqual([]);
  });

  it('has no state shape, and a neutral colour that no state shares', () => {
    expect(view.contents.c9.icon).toBe('');
    expect(view.contents.c9.color).toBe('text-muted');
    expect(view.contents.c9.label).toBe('Thursday');
    // A lane's grey said "no shared meaning" and `open`'s said "outstanding" — the same grey. What
    // makes the lane's colour legible as its own is that nothing in the vocabulary is drawn in it.
    expect(Object.values(STATE_FILLS)).not.toContain(view.contents.c9.color);
  });
});

describe('the heading', () => {
  it('reads the state’s current name when the column stores none, and its own title when it does', () => {
    const bound: Col = { id: 'c1', slug: 'todo' };
    const renamed: Col = { id: 'c2', slug: 'doing', title: 'In flight' };
    const view = arrangedBoard({ ...gathering([bound, renamed]), records: [], states });
    expect(view.contents.c1.label).toBe('To do');
    expect(view.contents.c2.label).toBe('In flight');
  });

  /*
    The regression this evidence is a silent one, and it ran for a while: the defaults were a second
    table living here, so a state nobody had coloured was drawn one way on its column and another in
    the key and on the canvas — and editing the state hid it, since both sides then read the stored
    colour. Asserting against the kit's tables rather than against literals is the point: a new
    semantic, or a changed hex, has one place to change.
  */
  it('takes the community’s icon and colour, else the shape and fill its semantic implies', () => {
    const view = arrangedBoard({
      ...gathering([
        { id: 'c1', slug: 'todo' },
        { id: 'c2', slug: 'doing' },
        { id: 'c3', slug: 'done' },
      ]),
      records: [],
      states,
    });
    expect(view.contents.c1.icon).toBe(STATE_ICONS.open);
    expect(view.contents.c1.color).toBe(STATE_FILLS.open);
    expect(view.contents.c2.icon).toBe('play');
    expect(view.contents.c2.color).toBe(STATE_FILLS.active);
    expect(view.contents.c3.icon).toBe(STATE_ICONS.done);
    expect(view.contents.c3.color).toBe('#0f9d58');
  });

  it('draws a semantic it does not know as outstanding rather than as nothing', () => {
    const odd = [{ slug: 'mulling', name: 'Mulling', semantic: 'contemplative' }];
    const view = arrangedBoard({ ...gathering([{ id: 'c1', slug: 'mulling' }]), records: [], states: odd });
    expect(view.contents.c1.icon).toBe(STATE_ICONS.open);
    expect(view.contents.c1.color).toBe(STATE_FILLS.open);
  });

  it('falls back to the slug for a state the vocabulary no longer names', () => {
    const view = arrangedBoard({ ...gathering([{ id: 'c1', slug: 'archived' }]), records: [], states });
    expect(view.contents.c1.label).toBe('archived');
  });
});

describe('the unplaced column', () => {
  it('catches work whose state no column here names, and says which states those are', () => {
    const col: Col = { id: 'c1', slug: 'todo', arranges: [] };
    const view = arrangedBoard({ ...gathering([col]), records: [todo, orphan], states });
    expect(view.unplaced).toEqual([orphan]);
    expect(view.unplacedStates).toEqual([{ slug: 'archived', name: 'archived' }]);
  });

  it('names an unplaced state once, and by its vocabulary name where it has one', () => {
    const col: Col = { id: 'c1', slug: 'todo', arranges: [] };
    const other = { id: 't6', title: 'Six', status: 'done' };
    const view = arrangedBoard({ ...gathering([col]), records: [done, other], states });
    expect(view.unplaced).toEqual([done, other]);
    expect(view.unplacedStates).toEqual([{ slug: 'done', name: 'Done' }]);
  });

  it('shows nothing when there is no board record, rather than everything', () => {
    const view = arrangedBoard({ board: null, columns: [], records: [todo, doing], states });
    expect(view.ready).toBe(false);
    expect(view.columns).toEqual([]);
    expect(view.unplaced).toEqual([]);
  });

  it('leaves placed work alone', () => {
    const col: Col = { id: 'c1', slug: 'todo', arranges: ['t1'] };
    const view = arrangedBoard({ ...gathering([col]), records: [todo], states });
    expect(view.unplaced).toEqual([]);
  });
});

describe('what a board draws from', () => {
  const col: Col = { id: 'c1', slug: 'todo', arranges: [] };
  const held: Col = { id: 'c1', slug: 'todo', arranges: ['t1'] };

  it('a gathering board draws from everything in scope, and says so', () => {
    const view = arrangedBoard({ ...gathering([col]), records: [todo], states });
    expect(view.gathers).toBe(true);
    expect(view.contents.c1.unarranged).toEqual([todo]);
  });

  it('a board somebody made gathers nothing', () => {
    const view = arrangedBoard({ ...curated([col]), records: [todo], states });
    expect(view.gathers).toBe(false);
    expect(view.contents.c1.unarranged).toEqual([]);
    expect(view.unplaced).toEqual([]);
  });

  it('but does show what it holds', () => {
    const view = arrangedBoard({ ...curated([held]), records: [todo], states });
    expect(view.contents.c1.arranged).toEqual([todo]);
  });

  /*
    Membership is the union of the columns' arrangements, and the *column* is still decided by
    state. So a member marked done elsewhere moves to this board's done column rather than falling
    off it.
  */
  it('follows a member whose state changed to another of its columns', () => {
    const doneCol: Col = { id: 'c2', slug: 'done', arranges: [] };
    const moved = { id: 't1', title: 'One', status: 'done' };
    const view = arrangedBoard({ ...curated([held, doneCol]), records: [moved], states });
    expect(view.contents.c1.arranged).toEqual([]);
    expect(view.contents.c2.unarranged).toEqual([moved]);
  });

  it('keeps a member whose state no column here names, in Unplaced', () => {
    const moved = { id: 't1', title: 'One', status: 'archived' };
    const view = arrangedBoard({ ...curated([held]), records: [moved], states });
    expect(view.unplaced).toEqual([moved]);
  });

  /*
    What a made board holds in no column, and why it has to be able to. Membership on a made board is
    arrangement, so the column being deleted held the only record that its cards were on the board at
    all. `removeBoardColumn` hands them to the board's own `arranges`; these say what happens next.
  */
  it('shows work the board holds in no column, in the column its state names', () => {
    const view = arrangedBoard({ ...curated([col], ['t1']), records: [todo], states });
    expect(view.contents.c1.unarranged).toEqual([todo]);
  });

  it('drops it to Unplaced when no column here names its state', () => {
    const view = arrangedBoard({ ...curated([col], ['t4']), records: [orphan], states });
    expect(view.unplaced).toEqual([orphan]);
  });

  it('keeps a card whose lane was deleted, in the column its state names', () => {
    const lane: Col = { id: 'c9', slug: '', arranges: ['t1'] };
    const before = arrangedBoard({ ...curated([lane, col]), records: [todo], states });
    expect(before.contents.c9.arranged).toEqual([todo]);
    // What `removeBoardColumn` writes: the lane gone from the board, its card held by the board.
    const after = arrangedBoard({ ...curated([col], ['t1']), records: [todo], states });
    expect(after.contents.c1.unarranged).toEqual([todo]);
    expect(after.unplaced).toEqual([]);
  });

  it('never lets a made board hide work — a non-member is simply not its business', () => {
    const view = arrangedBoard({ ...curated([held]), records: [todo, doing], states });
    const shown = [...view.contents.c1.arranged, ...view.contents.c1.unarranged, ...view.unplaced].map((r) => r.id);
    expect(shown).toEqual(['t1']);
    // The card is still on Everything, which is what makes curating safe; here it is merely available.
    expect(view.available).toEqual([doing]);
  });
});

describe('what the pickers offer', () => {
  it('the columns by label, and the states no column here is bound to, retired ones left out', () => {
    const view = arrangedBoard({
      ...gathering([
        { id: 'c1', slug: 'todo' },
        { id: 'c9', title: 'Thursday' },
      ]),
      records: [],
      states,
    });
    expect(view.choices).toEqual([
      { id: 'c1', label: 'To do' },
      { id: 'c9', label: 'Thursday' },
    ]);
    expect(view.unboundStates).toEqual([
      { slug: 'doing', name: 'Doing' },
      { slug: 'done', name: 'Done' },
    ]);
  });

  it('tolerates a board whose children are ids rather than rows, and a child the columns query lacks', () => {
    const col: Col = { id: 'c1', slug: 'todo' };
    const view = arrangedBoard({
      board: { id: 'b1', children: ['c1', 'gone'], gathers: SPACE },
      columns: [col],
      records: [todo],
      states,
    });
    expect(view.columns).toEqual([col]);
  });

  it('answers with empty lists for nothing at all', () => {
    const view = arrangedBoard(undefined);
    expect(view.ready).toBe(false);
    expect(view.columns).toEqual([]);
    expect(view.choices).toEqual([]);
    expect(view.total).toBe(0);
  });
});

/**
 * A drag that has been made and not yet come back.
 *
 * The drop is in the board's inputs — the host lays the predicted writes over the rows — so what these
 * check is that every answer follows — not just the column the card landed in, but the one it left, the counts,
 * Unplaced, and whether the card is offered as available work. Patching the answers instead is how
 * a heading ends up disagreeing with the cards beneath it.
 */
describe('while a drag is in flight', () => {
  const todoCol: Col = { id: 'c1', slug: 'todo', arranges: ['t1'] };
  const doingCol: Col = { id: 'c2', slug: 'doing', arranges: ['t2'] };

  /*
    What a drop is drawn as before it lands: the target's new order and the card's new state, as the
    host lays an invoked operation's predicted writes over the rows the board is given.
  */
  const predicted = (
    options: ArrangedBoardOptions,
    order: Record<string, string[]>,
    status: Record<string, string> = {},
  ): ArrangedBoardOptions => {
    const writes: PredictedWrite[] = [
      ...Object.entries(order).map(([key, targets]): PredictedWrite => {
        const [id, relation] = key.split('.');
        return { kind: 'set', entity: 'CollectionBlock', id, relation, targets };
      }),
      ...Object.entries(status).map(([id, value]): PredictedWrite => ({
        kind: 'edit',
        entity: 'TaskBlock',
        id,
        fields: { status: value },
      })),
    ];
    const over = <T>(rows: T[]) =>
      applyPredictions(rows, readShapeOf(null, {}), [{ invocationId: 'drop', writes, landed: false }]);
    return {
      ...options,
      ...(options.board ? { board: over([options.board])[0] } : {}),
      ...(options.columns ? { columns: over(options.columns) } : {}),
      ...(options.records ? { records: over(options.records) } : {}),
    };
  };

  it('draws the card in the column it was dropped into, before anything is stored', () => {
    const view = arrangedBoard(
      predicted(
        {
          ...gathering([todoCol, doingCol]),
          records: [todo, doing],
          states,
        },
        { 'c2.arranges': ['t1', 't2'] },
        { t1: 'doing' },
      ),
    );

    expect(view.contents.c2.arranged.map((r) => r.id)).toEqual(['t1', 't2']);
  });

  it('takes it out of the column it left, so it is never drawn twice', () => {
    const view = arrangedBoard(
      predicted(
        {
          ...gathering([todoCol, doingCol]),
          records: [todo, doing],
          states,
        },
        { 'c2.arranges': ['t1', 't2'] },
        { t1: 'doing' },
      ),
    );

    // `c1` still *holds* t1 — its own write has not come back either — but the card now reads as
    // `doing`, so the stale-hint rule drops it from a column bound to `todo`. That is the existing
    // rule doing the work, which is the point of overlaying the inputs.
    expect(view.contents.c1.arranged).toEqual([]);
    expect(view.contents.c1.count).toBe(0);
  });

  it('counts the heading the same way it draws the cards', () => {
    const view = arrangedBoard(
      predicted(
        {
          ...gathering([todoCol, doingCol]),
          records: [todo, doing],
          states,
        },
        { 'c2.arranges': ['t1', 't2'] },
        { t1: 'doing' },
      ),
    );

    expect(view.contents.c2.count).toBe(2);
  });

  it('reorders within one column without touching anything else', () => {
    const two: Col = { id: 'c1', slug: 'todo', arranges: ['t1', 't5'] };
    const alsoTodo = { id: 't5', title: 'Five', status: 'todo' };
    const view = arrangedBoard(
      predicted(
        {
          ...gathering([two]),
          records: [todo, alsoTodo],
          states,
        },
        { 'c1.arranges': ['t5', 't1'] },
      ),
    );

    expect(view.contents.c1.arranged.map((r) => r.id)).toEqual(['t5', 't1']);
    expect(view.contents.c1.count).toBe(2);
  });

  it('does not strand the card in Unplaced while the two writes are in flight', () => {
    /*
      The interleaving this exists to prevent, and the reason the overlay carries a *state* as well as
      an order. The two writes arrive on two subscriptions: the column's order and the card's status.
      Overlay only the order and there is a window where c2 claims t1 while t1 still reads `todo` —
      the stale-hint rule throws it out of c2 for having the wrong state, and c1 has already let it
      go, so the card is drawn in neither column and appears under Unplaced. Worse than the flash.
    */
    const view = arrangedBoard(
      predicted(
        {
          ...gathering([todoCol, doingCol]),
          records: [todo, doing],
          states,
        },
        { 'c2.arranges': ['t1', 't2'] },
        { t1: 'doing' },
      ),
    );

    expect(view.unplaced).toEqual([]);
    expect(view.contents.c2.arranged.map((r) => r.id)).toContain('t1');
  });

  it('reads the board’s own column order optimistically too', () => {
    const view = arrangedBoard(
      predicted(
        {
          ...board([todoCol, doingCol]),
          records: [],
          states,
        },
        { 'b1.children': ['c2', 'c1'] },
      ),
    );

    expect(view.columns.map((c) => c.id)).toEqual(['c2', 'c1']);
  });

  /*
    A bound column shows work by STATE as well as by arrangement, and a card on screen is not
    work to bring in. `available` asked what the board had been given — only arrangements — so on
    a gathering board it offered whatever was sitting in the next column along, and picking one
    moved a card from where it was to where it was.
  */
  it('leaves out a card a bound column is already showing by state', () => {
    const view = arrangedBoard({
      // Nothing arranged anywhere: both cards reach their columns by status alone.
      ...gathering([
        { id: 'c1', slug: 'todo', arranges: [] },
        { id: 'c2', slug: 'doing', arranges: [] },
      ]),
      records: [todo, doing, orphan],
      states,
    });

    expect(view.contents.c1.unarranged.map((r) => r.id)).toEqual(['t1']);
    expect(view.contents.c2.unarranged.map((r) => r.id)).toEqual(['t2']);
    // Neither is work to bring in; the one no column claims is on the board too, under Unplaced.
    expect(view.available).toEqual([]);
    expect(view.unplaced.map((r) => r.id)).toEqual(['t4']);
  });

  it('still offers work a curated board does not draw at all', () => {
    // The counterpart: a made board's pool is what it holds, so a state match draws nothing and
    // the card really is elsewhere.
    const view = arrangedBoard({
      ...curated([{ id: 'c1', slug: 'todo', arranges: ['t1'] }]),
      records: [todo, doing],
      states,
    });
    expect(view.available.map((r) => r.id)).toEqual(['t2']);
  });

  it('keeps a dragged-in card out of the "bring in existing work" picker', () => {
    // `available` is what the board holds nowhere. A card the board is about to hold is not that,
    // and offering it would let somebody add the card they are in the middle of moving.
    const view = arrangedBoard(
      predicted(
        {
          ...curated([todoCol], []),
          records: [todo, doing],
          states,
        },
        { 'c1.arranges': ['t1', 't2'] },
      ),
    );

    expect(view.available.map((r) => r.id)).not.toContain('t2');
  });

  it('behaves exactly as before when nothing is predicted', () => {
    const withOverlay = arrangedBoard(
      predicted(
        {
          ...gathering([todoCol, doingCol]),
          records: [todo, doing],
          states,
        },
        {},
      ),
    );
    const without = arrangedBoard({ ...gathering([todoCol, doingCol]), records: [todo, doing], states });

    expect(withOverlay.contents.c1.arranged).toEqual(without.contents.c1.arranged);
    expect(withOverlay.contents.c2.arranged).toEqual(without.contents.c2.arranged);
    expect(withOverlay.unplaced).toEqual(without.unplaced);
  });
});

describe('a board read by who is on the work', () => {
  const ANA = 'did:key:ana';
  const BEN = 'did:key:ben';
  const kinds = [
    { slug: 'assignee', semantic: 'responsible' },
    { slug: 'reviewer', semantic: 'reviewing' },
    { slug: 'passed', semantic: 'declined', reflexive: true },
  ];
  const t1 = { id: 't1', status: 'todo' };
  const t2 = { id: 't2', status: 'todo' };
  const t3 = { id: 't3', status: 'todo' };
  const t4 = { id: 't4', status: 'archived' };
  const involvements = [
    { node: 't1', agent: ANA, kind: 'assignee' },
    { node: 't2', agent: BEN, kind: 'assignee' },
    { node: 't2', agent: ANA, kind: 'reviewer' },
    // Declined is not being on it.
    { node: 't3', agent: ANA, kind: 'passed' },
    { node: 't4', agent: BEN, kind: 'assignee' },
  ];
  const todoCol: Col = { id: 'c1', slug: 'todo', arranges: ['t3', 't1'] };
  const base = { ...gathering([todoCol]), records: [t1, t2, t3, t4], states, involvements, kinds };

  it('changes nothing about what is drawn while nobody is chosen', () => {
    const view = arrangedBoard(base);
    expect(view.filtering).toBe(false);
    expect(view.dimmed).toEqual([]);
    expect(view.contents.c1.count).toBe(3);
    expect(view.contents.c1.shown).toBe(3);
    expect(view.contents.c1.matched).toBe(3);
    expect(view.matchedCount).toBe(view.cardCount);
  });

  it('dims by default, keeping every card where it is and every count true', () => {
    const view = arrangedBoard({ ...base, people: [ANA] });
    expect(view.show).toBe('dim');
    expect(view.contents.c1.arranged.map((r) => r.id)).toEqual(['t3', 't1']);
    expect(view.dimmed.sort()).toEqual(['t3', 't4']);
    expect(view.contents.c1.matched).toBe(2);
    expect(view.contents.c1.count).toBe(3);
  });

  it('hides the others when asked, and still says how many there were', () => {
    const view = arrangedBoard({ ...base, people: [ANA], show: 'hide' });
    expect([...view.contents.c1.arranged, ...view.contents.c1.unarranged].map((r) => r.id)).toEqual(['t1', 't2']);
    expect(view.contents.c1.shown).toBe(2);
    expect(view.contents.c1.count).toBe(3);
    // Unplaced is filtered as well — but what it offers to fix is still every state it holds.
    expect(view.unplaced).toEqual([]);
    expect(view.unplacedTotal).toBe(1);
    expect(view.unplacedStates.map((s) => s.slug)).toEqual(['archived']);
    expect(`${view.matchedCount} of ${view.cardCount}`).toBe('2 of 4');
  });

  it('picks out one call’s cards, dimming or hiding the rest, and counts them the same way', () => {
    // The "this call" lens: the ids are what the call produced. Dimmed, everything stays where it is.
    const dim = arrangedBoard({ ...base, only: ['t1', 't4'], onlyShow: 'dim' });
    expect(dim.dimmed.sort()).toEqual(['t2', 't3']);
    expect(dim.contents.c1.matched).toBe(1);
    expect(`${dim.matchedCount} of ${dim.cardCount}`).toBe('2 of 4');

    const hide = arrangedBoard({ ...base, only: ['t1', 't4'], onlyShow: 'hide' });
    expect([...hide.contents.c1.arranged, ...hide.contents.c1.unarranged].map((r) => r.id)).toEqual(['t1']);
    expect(hide.unplaced.map((r) => r.id)).toEqual(['t4']);
    expect(hide.dimmed).toEqual([]);
  });

  it('keeps each narrowing in its own mode when both are on', () => {
    // Ana's cards are t1 and t2; the call made t1 and t3. The call hides, the people only dim.
    const view = arrangedBoard({ ...base, people: [ANA], only: ['t1', 't3'], onlyShow: 'hide' });
    expect([...view.contents.c1.arranged, ...view.contents.c1.unarranged].map((r) => r.id)).toEqual(['t3', 't1']);
    expect(view.dimmed).toEqual(['t3']);
    expect(view.contents.c1.matched).toBe(1);
  });

  it('narrows nothing without a mode, whatever ids it is handed', () => {
    const view = arrangedBoard({ ...base, only: ['t1'], onlyShow: '' });
    expect(view.dimmed).toEqual([]);
    expect(view.matchedCount).toBe(view.cardCount);
  });

  it('hands over the column’s whole order, so a drag among the shown cards cannot move the hidden ones', () => {
    const view = arrangedBoard({ ...base, people: [ANA], show: 'hide' });
    expect(view.contents.c1.order).toEqual(['t3', 't1', 't2']);
  });

  it('lays out a row per person on the work, and one for work nobody is on', () => {
    const view = arrangedBoard({ ...base, show: 'rows' });
    expect(view.rows).toEqual([ANA, BEN, NOBODY_ROW]);
    const idsIn = (row: string) => [...view.cells[row].c1.arranged, ...view.cells[row].c1.unarranged].map((r) => r.id);
    expect(idsIn(ANA)).toEqual(['t1', 't2']);
    expect(idsIn(BEN)).toEqual(['t2']);
    // Declining is not being on it, so t3 is nobody's.
    expect(idsIn(NOBODY_ROW)).toEqual(['t3']);
    // A card two people are on is in both rows, and the column's own count does not double.
    expect(view.contents.c1.count).toBe(3);
    // A row counts what its cells draw: Ben's other card has no column here, and sits in Unplaced.
    expect(view.rowCounts[BEN]).toBe(1);
  });

  it('names everyone on a card here for the filter to offer, the viewer first, nobody declined', () => {
    const view = arrangedBoard({ ...base, me: BEN });
    expect(view.involved).toEqual([BEN, ANA]);
  });

  it('gives only the chosen people rows, beside the one for work nobody is on', () => {
    const view = arrangedBoard({ ...base, people: [BEN], show: 'rows' });
    expect(view.rows).toEqual([BEN, NOBODY_ROW]);
  });

  it('counts an assignment somebody has just made, before the data carries it back', () => {
    // The host lays the predicted create over the Involvement query the board is handed.
    const made: PredictedWrite = {
      kind: 'create',
      entity: 'Involvement',
      id: 'v-new',
      fields: { node: 't3', agent: BEN, kind: 'assignee' },
    };
    const view = arrangedBoard({
      ...base,
      people: [BEN],
      involvements: applyPredictions(base.involvements ?? [], readShapeOf(['Involvement'], {}), [
        { invocationId: 'assign', writes: [made], landed: false },
      ]),
    });
    expect(view.dimmed).not.toContain('t3');
  });
});

describe('a board over task states that ask for agreement', () => {
  const ANA = 'did:key:ana';
  const BEN = 'did:key:ben';
  const kinds = [{ slug: 'reviewer', semantic: 'reviewing' }];
  const todoCol: Col = { id: 'c1', slug: 'todo', arranges: [] };
  const doingCol: Col = { id: 'c2', slug: 'doing', arranges: [] };
  const doneCol: Col = { id: 'c3', slug: 'done', arranges: [] };
  // `status` still says todo; the workflow has moved on. The workflow is what the board shows.
  const moved = { id: 't1', status: 'todo' };
  const waitingCard = { id: 't2', status: 'doing' };
  // The runs the space's task workflow holds; the rules come from the states, as the space lists them.
  const runs = [
    { record: 't1', state: 'doing', since: 1, waiting: [], stalled: false },
    { record: 't2', state: 'doing', since: 2, waiting: [{ to: 'done', approvers: [ANA] }], stalled: false },
  ];
  const agreeing = states.map((state) =>
    state.slug === 'done' ? { ...state, approvals: 1, approverKind: 'reviewer' } : state,
  );
  const base = {
    ...gathering([todoCol, doingCol, doneCol]),
    records: [moved, waitingCard],
    states: agreeing,
    kinds,
    involvements: [{ node: 't2', agent: BEN, kind: 'reviewer' }],
    runs,
  };

  it('puts a card in the column the workflow has it in, whatever its status says', () => {
    const view = arrangedBoard({ ...base, me: ANA });
    expect(view.contents.c2.unarranged.map((r) => r.id)).toEqual(['t1', 't2']);
    expect(view.contents.c1.count).toBe(0);
  });

  it('describes a waiting move on its card, counting only whoever holds the kind on it', () => {
    const view = arrangedBoard({ ...base, me: ANA });
    expect(view.workflow.t2).toMatchObject({
      to: 'done',
      approvers: [ANA],
      counted: 0,
      needs: 1,
      mine: true,
      canApprove: false,
    });
    expect(view.workflow.t1).toBeUndefined();
    expect(arrangedBoard({ ...base, me: BEN }).awaiting).toEqual(['t2']);
    expect(view.awaiting).toEqual([]);
  });

  it('draws only the cards waiting on the viewer when asked, and keeps the counts true', () => {
    const view = arrangedBoard({ ...base, me: BEN, awaitingMe: true });
    expect(view.awaitingOnly).toBe(true);
    expect(view.contents.c2.unarranged.map((r) => r.id)).toEqual(['t2']);
    expect(view.contents.c2.count).toBe(2);
    expect(view.contents.c2.shown).toBe(1);
  });

  it('reads the rules from the states it is given', () => {
    const anybody = arrangedBoard({ ...base, states, me: ANA });
    expect(anybody.workflow.t2).toMatchObject({ needs: 1, counted: 1, approverKind: '' });
  });

  it('reads status, and describes nothing, where no runs are given', () => {
    const view = arrangedBoard({ ...base, runs: null, me: BEN });
    expect(view.contents.c1.unarranged.map((r) => r.id)).toEqual(['t1']);
    expect(view.workflow).toEqual({});
  });
});

describe('a board over one flow’s states, of records with no status of their own', () => {
  const identifiedCol: Col = { id: 'c1', slug: 'identified', arranges: [] };
  const committedCol: Col = { id: 'c2', slug: 'committed', arranges: [] };
  const flowStates = [
    { slug: 'identified', name: 'Identified' },
    { slug: 'committed', name: 'Committed' },
  ];
  // An action item the flow has moved on, and one it has not seen yet.
  const records = [{ id: 'a1' }, { id: 'a2' }];
  const runs = [{ record: 'a1', state: 'committed', since: 1, waiting: [], stalled: false }];
  const base = { ...gathering([identifiedCol, committedCol]), records, states: flowStates, runs };

  it('draws a record the flow has not seen in the state it would start in', () => {
    const view = arrangedBoard({ ...base, start: 'identified' });
    expect(view.contents.c1.unarranged.map((r) => r.id)).toEqual(['a2']);
    expect(view.contents.c2.unarranged.map((r) => r.id)).toEqual(['a1']);
    expect(view.unplaced).toEqual([]);
  });

  it('leaves it unplaced where nothing says where it starts', () => {
    const view = arrangedBoard(base);
    expect(view.unplaced.map((r) => r.id)).toEqual(['a2']);
  });
});
