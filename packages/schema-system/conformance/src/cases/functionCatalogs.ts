/**
 * Function-catalog vector inputs: `{ id, catalog, name, options }` — called through WE's
 * implementations (`hostSourceBag()`) as `fn(options)`, the single-options-object convention an
 * expression uses. Every catalog function has cases (the coverage test holds that): normal inputs of
 * each meaningful shape, and malformed or absent input, because the contract is totality — bad input
 * answers with the empty value of its kind.
 *
 * A case whose answer depends on the clock carries `now`, the instant the host's clock reads while it
 * is judged. Ids are the catalog, the function and the case's position among that function's cases,
 * so a case is appended to its own function's list and never renumbers another's.
 *
 * A module's functions are not here: they are the module's, tested with it.
 */
import { CATALOG_OF_FUNCTION } from '../../../shared/src/index.ts';
import type { EncodedValue } from '../encode';

export interface FunctionCatalogCase {
  id: string;
  /** The catalog the function belongs to. */
  catalog: string;
  name: string;
  options: EncodedValue;
  /** The instant, as ISO 8601, the host's clock reads while the case is judged. */
  now?: string;
}

const U = { $undefined: true } as const;
const H = (name: string, options: EncodedValue, now?: string): FunctionCatalogCase => ({
  id: '',
  catalog: '',
  name,
  options,
  ...(now ? { now } : {}),
});
const numbered = (cases: FunctionCatalogCase[]): FunctionCatalogCase[] => {
  const seen = new Map<string, number>();
  return cases.map((c) => {
    const catalog = CATALOG_OF_FUNCTION.get(c.name)?.id ?? '';
    const n = (seen.get(c.name) ?? 0) + 1;
    seen.set(c.name, n);
    return { ...c, id: `${catalog}.${c.name}.${n}`, catalog };
  });
};

/** A fixed moment for the cases that read the clock: mid-August 2026, in UTC. */
const NOW = '2026-08-14T12:00:00.000Z';

const CASES: FunctionCatalogCase[] = [
  /* ---- reactors: who reacted with one type ---- */
  H('reactors', {
    signals: [
      { author: 'did:a', value: 'up' },
      { author: 'did:b', value: 'up' },
    ],
    profiles: [
      { did: 'did:a', name: 'Ada', avatar: 'a.png' },
      { did: 'did:b', name: 'Bram' },
    ],
    me: 'did:b',
  }),
  H('reactors', { signals: [{ author: 'did:a', value: 'up' }], profiles: [], me: 'did:me' }),
  H('reactors', {
    signals: [
      { author: 'did:a', value: 'up' },
      { author: 'did:c', value: 'down' },
    ],
    profiles: [{ did: 'did:a', name: 'Ada' }],
    me: 'did:me',
    search: 'ad',
  }),
  H('reactors', { signals: [], profiles: [], me: 'did:me' }),
  H('reactors', U),

  /* ---- signalTally: one number for a record's reactions ---- */
  H('signalTally', { signals: [{ value: 'up' }, { value: 'up' }, { value: 'down' }] }),
  H('signalTally', {
    signals: [
      { author: 'did:a', value: 'up' },
      { author: 'did:b', value: 'down' },
      { author: 'did:c', value: 'up' },
    ],
    type: { id: 't:1', mode: 'toggle' },
  }),
  H('signalTally', { signals: [{ value: 4 }, { value: 2 }], type: { mode: 'average' } }),
  H('signalTally', { signals: [] }),
  H('signalTally', U),

  /* ---- signalTypesByUse: types ordered by how many people reacted ---- */
  H('signalTypesByUse', {
    types: [
      { id: 't:1', name: 'up' },
      { id: 't:2', name: 'star' },
    ],
    signals: [
      { signalTypeId: 't:1', author: 'did:a' },
      { signalTypeId: 't:1', author: 'did:b' },
      { signalTypeId: 't:2', author: 'did:c' },
    ],
    muted: [],
  }),
  H('signalTypesByUse', {
    of: 'r:1',
    types: [
      { id: 't:1', name: 'up' },
      { id: 't:2', name: 'star' },
      { id: 't:3', name: 'wow' },
    ],
    signals: [{ signalTypeId: 't:2', author: 'did:a' }],
    muted: [],
    limit: 2,
  }),
  H('signalTypesByUse', {
    types: [{ id: 't:1' }],
    signals: [
      { signalTypeId: 't:1', author: 'did:a' },
      { signalTypeId: 't:1', author: 'did:muted' },
    ],
    muted: ['did:muted'],
  }),
  H('signalTypesByUse', { types: [], signals: [], muted: [] }),
  H('signalTypesByUse', U),

  /* ---- involvement: who is on each record ---- */
  H('involvement', {
    rows: [
      { id: 'i:1', nodeId: 'r:1', did: 'did:a', kind: 'assignee' },
      { id: 'i:2', nodeId: 'r:1', did: 'did:b', kind: 'reviewer' },
      { id: 'i:3', nodeId: 'r:2', did: 'did:c', kind: 'interested' },
    ],
    types: [
      { id: 'it:1', semantic: 'assignee', icon: 'pin', color: 'orange' },
      { id: 'it:2', semantic: 'reviewer' },
    ],
    me: 'did:a',
  }),
  H('involvement', {
    rows: [
      { id: 'i:1', nodeId: 'r:1', did: 'did:a', kind: 'going', answer: 'going' },
      { id: 'i:2', nodeId: 'r:1', did: 'did:b', kind: 'going', answer: 'maybe' },
    ],
    types: [{ id: 'it:1', semantic: 'going' }],
    me: 'did:a',
    nodes: ['r:1'],
  }),
  H('involvement', { rows: [], types: [], me: 'did:me' }),
  H('involvement', { rows: [{ nodeId: 'r:1', did: 'did:a', kind: 'declined' }], types: [] }),
  H('involvement', U),

  /* ---- involvementMenu: the entries of a "who is on this" menu ---- */
  H('involvementMenu', {
    node: 'r:1',
    entity: 'TaskBlock',
    rows: [{ id: 'i:1', nodeId: 'r:1', did: 'did:a', kind: 'assignee' }],
    types: [{ id: 'it:1', semantic: 'assignee', label: 'Assignee' }],
    members: ['did:a', 'did:me'],
    profiles: [
      { did: 'did:a', name: 'Ada' },
      { did: 'did:me', name: 'Me' },
    ],
    me: 'did:me',
  }),
  H('involvementMenu', {
    node: 'r:1',
    entity: 'TaskBlock',
    rows: [],
    types: [{ id: 'it:1', semantic: 'assignee' }],
    members: ['did:me'],
    profiles: [{ did: 'did:me', name: 'Me' }],
    me: 'did:me',
    said: 'Me',
  }),
  H('involvementMenu', { node: 'r:1', entity: 'TaskBlock', rows: [], types: [], members: [], me: 'did:me' }),
  H('involvementMenu', { node: 'r:9' }),
  H('involvementMenu', U),

  /* ---- can: whether the viewer may take an action, under the space's policy ---- */
  H('can', {
    policy: {
      loaded: true,
      format: 1,
      frozen: true,
      permissions: [{ action: 'CollectionBlock.delete', by: ['author', { role: 'admin' }] }],
      me: 'did:me',
      roles: [],
    },
    action: 'CollectionBlock.delete',
    record: { id: 'p:1', author: 'did:me' },
  }),
  H('can', {
    policy: {
      loaded: true,
      format: 1,
      frozen: true,
      permissions: [{ action: 'CollectionBlock.delete', by: ['author', { role: 'admin' }] }],
      me: 'did:me',
      roles: [],
    },
    action: 'CollectionBlock.delete',
    record: { author: '' },
  }),
  H('can', {
    policy: {
      loaded: true,
      format: 1,
      frozen: true,
      permissions: [{ action: 'CollectionBlock.delete', by: ['author', { role: 'admin' }] }],
      me: 'did:me',
      roles: ['admin'],
    },
    action: 'CollectionBlock.delete',
    record: { author: '' },
  }),
  H('can', { policy: { loaded: false }, action: 'CollectionBlock.delete' }),
  H('can', { action: 'CollectionBlock.delete', record: U }),
  H('can', U),
  /* ---- signalTypesByUse with an order settled earlier ---- */
  // The settled order wins over use, whatever the counts now say.
  H('signalTypesByUse', {
    types: [
      { id: 't:1', name: 'up' },
      { id: 't:2', name: 'star' },
      { id: 't:3', name: 'wow' },
    ],
    signals: [
      { signalTypeId: 't:3', author: 'did:a' },
      { signalTypeId: 't:3', author: 'did:b' },
    ],
    muted: [],
    order: ['t:1', 't:2', 't:3'],
  }),
  // A type the order never saw goes after every type it did, by use among its own kind.
  H('signalTypesByUse', {
    types: [
      { id: 't:1', name: 'up' },
      { id: 't:2', name: 'star' },
      { id: 't:3', name: 'wow' },
      { id: 't:4', name: 'new' },
    ],
    signals: [
      { signalTypeId: 't:4', author: 'did:a' },
      { signalTypeId: 't:3', author: 'did:a' },
      { signalTypeId: 't:3', author: 'did:b' },
    ],
    muted: [],
    order: ['t:2', 't:1'],
    limit: 3,
  }),
  // An order naming nothing, or not a list, is no order: the live one is the answer.
  H('signalTypesByUse', {
    types: [{ id: 't:1' }, { id: 't:2' }],
    signals: [{ signalTypeId: 't:2', author: 'did:a' }],
    order: [],
  }),
  H('signalTypesByUse', { types: [{ id: 't:1' }, { id: 't:2' }], signals: [], order: 'not a list' }),

  /* ---- calendar: a month as rows, and its labels ---- */
  H('calendarMonth', { month: '2020-02-10', weekStartsOn: 1 }, NOW),
  H('calendarMonth', { month: '2020-02-10', offset: -2, fixedWeeks: false }, NOW),
  H('calendarMonth', { offset: 0 }, NOW),
  H('calendarMonth', { month: 'not a date', weekStartsOn: 8 }, NOW),
  H('calendarMonth', U, NOW),
  H('calendarMonths', { offset: 0 }, NOW),
  H('calendarMonths', { month: '2020-02-10', offset: 13 }, NOW),
  H('calendarMonths', U, NOW),
  H('monthLabel', { month: '2020-02-10' }, NOW),
  H('monthLabel', { offset: -1 }, NOW),
  H('monthLabel', U, NOW),
  H('yearLabel', { month: '2020-12-31', offset: 1 }, NOW),
  H('yearLabel', { offset: -13 }, NOW),
  H('yearLabel', U, NOW),

  /* ---- arrangedBoard: a board from its records, and the task workflow's runs ---- */
  H('arrangedBoard', {
    board: { id: 'b:1', children: ['c:1', 'c:2'], gathers: true },
    columns: [
      { id: 'c:1', slug: 'todo', arranges: [] },
      { id: 'c:2', slug: 'done', arranges: [] },
    ],
    records: [
      { id: 't:1', status: 'todo' },
      { id: 't:2', status: 'done' },
    ],
    states: [
      { slug: 'todo', name: 'To do', semantic: 'open' },
      { slug: 'done', name: 'Done', semantic: 'done' },
    ],
  }),
  // A run's state wins over `status`, and a waiting move is judged by the rules the states carry.
  H('arrangedBoard', {
    board: { id: 'b:1', children: ['c:1', 'c:2', 'c:3'], gathers: true },
    columns: [
      { id: 'c:1', slug: 'todo', arranges: [] },
      { id: 'c:2', slug: 'doing', arranges: [] },
      { id: 'c:3', slug: 'done', arranges: [] },
    ],
    records: [
      { id: 't:1', status: 'todo' },
      { id: 't:2', status: 'doing' },
    ],
    states: [
      { slug: 'todo', name: 'To do', semantic: 'open' },
      { slug: 'doing', name: 'Doing', semantic: 'active' },
      { slug: 'done', name: 'Done', semantic: 'done', approvals: 2, approverKind: 'reviewer' },
    ],
    kinds: [{ slug: 'reviewer', semantic: 'reviewing' }],
    involvements: [{ node: 't:2', agent: 'did:b', kind: 'reviewer' }],
    runs: [
      { record: 't:1', state: 'doing', since: 1, waiting: [], stalled: false },
      {
        record: 't:2',
        state: 'doing',
        since: 2,
        waiting: [{ to: 'done', approvers: ['did:a', 'did:b'] }],
        stalled: false,
      },
    ],
    me: 'did:b',
  }),
  // Runs, and only the cards waiting on the viewer drawn.
  H('arrangedBoard', {
    board: { id: 'b:1', children: ['c:1', 'c:2'], gathers: true },
    columns: [
      { id: 'c:1', slug: 'doing', arranges: [] },
      { id: 'c:2', slug: 'done', arranges: [] },
    ],
    records: [
      { id: 't:1', status: 'doing' },
      { id: 't:2', status: 'doing' },
    ],
    states: [
      { slug: 'doing', name: 'Doing', semantic: 'active' },
      { slug: 'done', name: 'Done', semantic: 'done', approvals: 2 },
    ],
    runs: [
      { record: 't:1', state: 'doing', since: 1, waiting: [{ to: 'done', approvers: ['did:a'] }], stalled: false },
    ],
    me: 'did:b',
    awaitingMe: true,
  }),
  // Runs that are not a list are no runs: every card is where its `status` says.
  H('arrangedBoard', {
    board: { id: 'b:1', children: ['c:1'], gathers: true },
    columns: [{ id: 'c:1', slug: 'todo', arranges: [] }],
    records: [{ id: 't:1', status: 'todo' }],
    states: [{ slug: 'todo', name: 'To do', semantic: 'open' }],
    runs: 'not a list',
  }),
  H('arrangedBoard', U),

  /* ---- entryFor: where a task made into a state starts ---- */
  H('entryFor', {
    to: 'done',
    states: [
      { slug: 'todo', approvals: 1 },
      { slug: 'done', approvals: 2 },
    ],
    enabled: true,
  }),
  H('entryFor', { to: 'done', states: [{ slug: 'todo' }, { slug: 'done', approvals: 2 }], enabled: false }),
  H('entryFor', { to: 'todo', states: [{ slug: 'todo' }, { slug: 'done', approverKind: 'reviewer' }], enabled: true }),
  H('entryFor', { to: 'nowhere', states: 'not a list', enabled: true }),
  H('entryFor', U),

  /* ---- requirementLabel: what a step asks to be there first, in words ---- */
  H('requirementLabel', { entity: 'comment', via: 'responses', min: 1 }),
  H('requirementLabel', { entity: 'file', min: 3 }),
  H('requirementLabel', { entity: 'Sighting', via: '' }),
  // A saved requirement, as a task state lists it: the entity it names and the conditions on it.
  H('requirementLabel', { entity: 'CollectionBlock', where: { kind: 'reply' }, via: 'responses', min: 2 }),
  H('requirementLabel', { entity: 'CollectionBlock', where: { kind: 'call' }, via: '', min: 1 }),
  H('requirementLabel', { entity: 42 }),
  H('requirementLabel', U),
];

export const FUNCTION_CATALOG_CASES: FunctionCatalogCase[] = numbered(CASES);
