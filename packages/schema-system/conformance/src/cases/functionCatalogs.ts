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
import { recordForm } from '../../../../app-shell/src/shared/kernels/recordForm.ts';
import {
  workflowDefinition,
  workflowDraftApply,
  workflowDraftOpen,
} from '../../../../app-shell/src/shared/sources/workflowEdit.ts';
import { CATALOG_OF_FUNCTION } from '../../../shared/src/index.ts';
import { decodeValue, type EncodedValue, encodeValue } from '../encode';

export interface FunctionCatalogCase {
  id: string;
  /** The catalog the function belongs to. */
  catalog: string;
  name: string;
  options: EncodedValue;
  /** Why the case no longer holds. It keeps its id, so nothing reuses it, and is recorded with nothing to judge. */
  retired?: string;
  /** The instant, as ISO 8601, the host's clock reads while the case is judged. */
  now?: string;
  /**
   * What the host lends the function beside its options (`FunctionHost`), for a case whose answer
   * depends on it. `persons` maps a key to the person it speaks for; a key it does not name is its
   * own person. Absent: every key is its own person.
   */
  host?: {
    persons?: Record<string, string>;
    /**
     * The viewer's languages, most wanted first, and the tables of the template the call is written
     * in (`meta.messages` and `meta.language`), as the place of the call lends them to `t()`.
     */
    languages?: string[];
    messages?: { messages: Record<string, Record<string, unknown>>; language?: string };
  };
}

const U = { $undefined: true } as const;
/** The community preset as `spaceSettings.policy` hands it to a member holding no role: the rules `canAt` cases judge under. */
const COMMUNITY_VIEW: EncodedValue = {
  loaded: true,
  format: 1,
  frozen: false,
  me: 'did:me',
  roles: [],
  permissions: [
    { action: '*.create', by: ['member'], except: [{ role: 'muted' }] },
    { action: '*.edit', by: ['author', { role: 'admin' }], except: [{ role: 'muted' }] },
    { action: '*.delete', by: ['author', { role: 'moderator' }, { role: 'admin' }] },
    { action: '*.*.add', by: ['member'], except: [{ role: 'muted' }] },
    { action: '*.*.remove', by: ['member'], except: [{ role: 'muted' }] },
    { action: '*.start', by: ['member'], except: [{ role: 'muted' }] },
    { action: '*.*.propose', by: ['member'], except: [{ role: 'muted' }] },
    { action: '*.*.vote', by: ['member'], except: [{ role: 'muted' }] },
    { action: 'TaskBlock.edit', by: ['author', { role: 'admin' }], except: [{ role: 'muted' }] },
    {
      action: 'TaskBlock.edit',
      by: ['member'],
      except: [{ role: 'muted' }],
      when: { change: { only: ['status'] } },
    },
    { action: 'Policy.edit', by: [{ role: 'admin' }] },
  ],
};
const H = (
  name: string,
  options: EncodedValue,
  now?: string,
  host?: FunctionCatalogCase['host'],
): FunctionCatalogCase => ({
  id: '',
  catalog: '',
  name,
  options,
  ...(now ? { now } : {}),
  ...(host ? { host } : {}),
});
/** A case that no longer holds, kept in its place so the ids after it stay what they were. */
const retired = (name: string, why: string): FunctionCatalogCase => ({ ...H(name, U), retired: why });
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

/** The kinds the involvement cases read by: two with a name of the community's own, one for tasks only, one withdrawn. */
const INVOLVEMENT_KINDS: EncodedValue = [
  { slug: 'owner', name: 'Shepherd', semantic: 'responsible', icon: 'user', color: 'blue' },
  { slug: 'reviewer', name: 'Reviewing', semantic: 'reviewing', appliesTo: ['TaskBlock'] },
  { slug: 'watching', name: 'Watching', semantic: 'interested', retired: true },
  { slug: 'going', name: 'Going', semantic: 'committed', reflexive: true },
  { slug: 'not-going', name: 'Not going', semantic: 'declined', reflexive: true },
];
const MENU_PROFILES: EncodedValue = [
  { did: 'did:me', name: 'Mia' },
  { did: 'did:c', name: 'Cleo', avatar: 'cleo.png' },
  { did: 'did:b', name: 'Ben Ode' },
];
/** Why the first involvement cases were retired: an answer that is always empty passed them. */
const MISNAMED =
  'its rows and kinds named fields an involvement does not have, so every answer was empty: the cases after it pin the same with the real ones';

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
  retired('involvement', MISNAMED),
  retired('involvement', MISNAMED),
  H('involvement', { rows: [], types: [], me: 'did:me' }),
  retired('involvement', MISNAMED),
  H('involvement', U),
  // Grouped by what a kind means: a renamed kind lands in its list, and one nobody declared reads as responsible.
  H('involvement', {
    rows: [
      { id: 'i:1', node: 'r:1', agent: 'did:b', kind: 'reviewer' },
      { id: 'i:2', node: 'r:1', agent: 'did:a', kind: 'owner' },
      { id: 'i:3', node: { id: 'r:2' }, agent: 'did:c', kind: 'watching' },
      { id: 'i:4', node: 'r:2', agent: 'did:a', kind: 'no-such-kind' },
    ],
    types: INVOLVEMENT_KINDS,
    me: 'did:a',
  }),
  // A person's own answer: the newest of theirs counts, and who declined is left out of `dids`.
  H('involvement', {
    rows: [
      { id: 'i:1', node: 'r:1', agent: 'did:me', kind: 'going', createdAt: '2026-08-01T10:00:00.000Z' },
      { id: 'i:2', node: 'r:1', agent: 'did:me', kind: 'not-going', createdAt: '2026-08-02T10:00:00.000Z' },
      { id: 'i:3', node: 'r:1', agent: 'did:b', kind: 'going', createdAt: '2026-08-01T10:00:00.000Z' },
    ],
    types: INVOLVEMENT_KINDS,
    me: 'did:me',
  }),
  // `nodes` narrows the top-level `dids` and nothing else; the viewer leads it; a pair written twice is one.
  H('involvement', {
    rows: [
      { id: 'i:1', node: 'r:1', agent: 'did:b', kind: 'owner' },
      { id: 'i:2', node: 'r:1', agent: 'did:b', kind: 'owner' },
      { id: 'i:3', node: 'r:1', agent: 'did:me', kind: 'reviewer' },
      { id: 'i:4', node: 'r:2', agent: 'did:c', kind: 'owner' },
    ],
    types: INVOLVEMENT_KINDS,
    me: 'did:me',
    nodes: ['r:1'],
  }),
  // Two devices of one person are one face in `dids`, and each key is kept where the involvement is.
  H(
    'involvement',
    {
      rows: [
        { id: 'i:1', node: 'r:1', agent: 'did:a-laptop', kind: 'owner' },
        { id: 'i:2', node: 'r:1', agent: 'did:a-phone', kind: 'reviewer' },
      ],
      types: INVOLVEMENT_KINDS,
      me: ['did:a-phone', 'did:a-laptop', 'did:a'],
    },
    undefined,
    { persons: { 'did:a-laptop': 'did:a', 'did:a-phone': 'did:a' } },
  ),
  // A row with no record, no person or no kind is nobody's part in anything.
  H('involvement', {
    rows: [{ agent: 'did:a', kind: 'owner' }, { node: 'r:1', kind: 'owner' }, { node: 'r:1', agent: 'did:a' }, null],
    types: INVOLVEMENT_KINDS,
  }),
  /* ---- involvementMenu: the entries of a "who is on this" menu ---- */
  retired('involvementMenu', MISNAMED),
  retired('involvementMenu', MISNAMED),
  H('involvementMenu', { node: 'r:1', entity: 'TaskBlock', rows: [], types: [], members: [], me: 'did:me' }),
  H('involvementMenu', { node: 'r:9' }),
  H('involvementMenu', U),
  // Holders ticked and first, then the viewer, then everybody by name; no group for a reflexive or retired kind.
  H('involvementMenu', {
    node: 'r:1',
    entity: 'TaskBlock',
    rows: [{ id: 'i:1', node: 'r:1', agent: 'did:c', kind: 'owner' }],
    types: INVOLVEMENT_KINDS,
    members: ['did:b', 'did:c', 'did:me'],
    profiles: MENU_PROFILES,
    me: 'did:me',
  }),
  // Nobody is on it and one member answers to the name somebody said: they are offered first.
  H('involvementMenu', {
    node: 'r:1',
    entity: 'TaskBlock',
    rows: [],
    types: INVOLVEMENT_KINDS,
    members: ['did:b', 'did:c', 'did:me'],
    profiles: MENU_PROFILES,
    me: 'did:me',
    said: 'ben',
  }),
  // A kind for other entities gets no group, and the viewer holding the work is not offered it again.
  H('involvementMenu', {
    node: 'r:1',
    entity: 'EventBlock',
    rows: [{ id: 'i:1', node: 'r:1', agent: 'did:me', kind: 'owner' }],
    types: INVOLVEMENT_KINDS,
    members: ['did:me'],
    profiles: MENU_PROFILES,
    me: 'did:me',
  }),
  // Somebody who holds a part and has left the space is still listed, so the menu can untick them.
  H('involvementMenu', {
    node: 'r:1',
    entity: 'TaskBlock',
    rows: [{ id: 'i:1', node: 'r:1', agent: 'did:gone', kind: 'owner' }],
    types: INVOLVEMENT_KINDS,
    members: ['did:me'],
    profiles: MENU_PROFILES,
    me: 'did:me',
  }),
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
  /* ---- why: why not, or null — the same judgement as can ---- */
  H('why', {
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
  H('why', {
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
  H('why', { policy: { loaded: false }, action: 'CollectionBlock.delete' }),
  H('why', U),
  // The record was signed on another of the viewer's devices: its author is read as their person.
  H(
    'can',
    {
      policy: {
        loaded: true,
        format: 1,
        frozen: true,
        permissions: [{ action: 'CollectionBlock.edit', by: ['author'] }],
        me: 'did:p',
        roles: [],
      },
      action: 'CollectionBlock.edit',
      record: { id: 'p:1', author: 'did:k1' },
    },
    undefined,
    { persons: { 'did:k1': 'did:p', 'did:k2': 'did:p' } },
  ),
  // Somebody else's device speaks for somebody else.
  H(
    'can',
    {
      policy: {
        loaded: true,
        format: 1,
        frozen: true,
        permissions: [{ action: 'CollectionBlock.edit', by: ['author'] }],
        me: 'did:p',
        roles: [],
      },
      action: 'CollectionBlock.edit',
      record: { id: 'p:1', author: 'did:k3' },
    },
    undefined,
    { persons: { 'did:k1': 'did:p', 'did:k3': 'did:q' } },
  ),
  /* ---- canAt: every action on a record, open or closed with why ---- */
  // Somebody else's card under the community rules: only its status may be changed, and it cannot be deleted.
  H('canAt', {
    policy: COMMUNITY_VIEW,
    record: { id: 't:1', author: 'did:them', status: 'todo' },
    entity: 'TaskBlock',
    recordType: { relations: ['mentions'] },
  }),
  // A record going through a workflow, with somebody else's ask waiting: agreeing is a vote, and whose
  // asks count is read from the rows passed; the step's evidence is not there, so the other move is closed.
  H('canAt', {
    policy: COMMUNITY_VIEW,
    record: { id: 't:1', author: 'did:me' },
    workflows: [
      {
        definition: {
          name: 'review',
          entities: [],
          states: [
            { name: 'draft' },
            {
              name: 'done',
              requires: [
                { kind: 'approvals', count: 2, from: { entity: 'Reviewer', agentField: 'agent', recordField: 'task' } },
              ],
            },
            { name: 'shipped', requires: [{ kind: 'evidence', entity: 'Release', via: { field: 'of' } }] },
          ],
          transitions: [
            { from: 'draft', to: 'done' },
            { from: 'draft', to: 'shipped' },
          ],
        },
        item: { record: 't:1', state: 'draft', waiting: [{ to: 'done', approvers: ['did:them'] }], stalled: false },
      },
    ],
    related: { Reviewer: [{ agent: 'did:me', task: 't:1' }], Release: [] },
  }),
  // Not in a workflow yet: putting it in is the one workflow action.
  H('canAt', {
    policy: COMMUNITY_VIEW,
    record: { id: 't:1', author: 'did:me' },
    workflows: [
      {
        definition: { name: 'review', entities: [], states: [{ name: 'draft' }], transitions: [] },
        item: null,
      },
    ],
  }),
  // An append-only kind: kept as written, whatever the rules allow.
  H('canAt', {
    policy: COMMUNITY_VIEW,
    record: { id: 'g:1', author: 'did:me' },
    entity: 'RoleGrant',
    recordType: { relations: [], appendOnly: true },
  }),
  // Before the rules arrive: pending, never refused.
  H('canAt', { policy: { loaded: false }, record: { id: 't:1', author: 'did:me' }, entity: 'TaskBlock' }),
  // A board's worth at once, by id; a row with no id is no record.
  H('canAt', {
    policy: COMMUNITY_VIEW,
    records: [{ id: 't:1', author: 'did:me' }, { id: 't:2', author: 'did:them' }, { title: 'no id' }],
    entity: 'TaskBlock',
  }),
  // Actions named at the space, as `can` asks.
  H('canAt', { policy: COMMUNITY_VIEW, actions: ['TaskBlock.create', 'Policy.edit'] }),
  H('canAt', { entity: 'TaskBlock' }),
  H('canAt', U),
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
  // A date on its own is a day in the viewer's calendar, so the 1st is in its own month in any zone.
  H('calendarMonth', { month: '2020-03-01', fixedWeeks: false }, NOW),
  H('calendarMonths', { month: '2020-01-01' }, NOW),
  H('monthLabel', { month: '2020-03-01' }, NOW),
  H('yearLabel', { month: '2020-01-01' }, NOW),
  H('today', U, NOW),
  H('today', { days: 7 }, NOW),
  H('today', { days: -40 }, NOW),
  H('today', { days: 'not a number' }, NOW),
  // Noon UTC, so the day is the same in any zone the vectors are recorded or replayed in.
  H('dayOf', { at: '2020-03-01T12:00:00Z' }),
  H('dayOf', { at: Date.UTC(2020, 2, 1, 12) }),
  H('dayOf', { at: 'not a moment' }),
  H('dayOf', U),
  H('calendarWeek', U, NOW),
  H('calendarWeek', { day: '2020-03-01' }, NOW),
  H('calendarWeek', { day: '2020-03-01', weekStartsOn: 0, offset: -1 }, NOW),
  H('calendarFile', {
    title: 'Seed swap, Hall; bring jars',
    start: '2026-12-13T10:30:00Z',
    end: '2026-12-13T12:00:00Z',
    location: 'Polytunnel',
    description: 'Line one\nline two',
    uid: 'ev:1',
  }),
  H('calendarFile', { title: 'No end', start: '2026-12-13T10:30:00Z' }),
  H('calendarFile', { title: 'No start' }),
  H('calendarFile', U),

  /* ---- a community's own calendars: a shipped one by id, a document, and nothing that reads ---- */
  H('calendarPlace', { calendar: 'mementer', at: '2021-12-05T12:00:00+01:00' }),
  H('calendarPlace', { calendar: 'mementer', at: '2021-12-31T12:00:00Z' }),
  H('calendarPlace', { calendar: 'sprints', at: 0 }),
  H('calendarPlace', { calendar: 'no-such', at: 0 }),
  H('calendarPlace', U),
  H('calendarBoundaries', {
    calendar: 'mementer',
    unit: 'spin',
    from: '2026-11-01T00:00:00.000Z',
    to: '2027-01-10T00:00:00.000Z',
  }),
  H('calendarBoundaries', { calendar: 'mementer', unit: 'wheel', from: '2026-06-01', to: '2027-04-01' }),
  H('calendarBoundaries', U),
  H('calendarSpan', { calendar: 'mementer', position: { game: 7, spin: 10 } }),
  H('calendarSpan', { calendar: 'mementer', position: { game: 1, 'out-of-time': 2 } }),
  H('calendarSpan', { calendar: 'mementer', position: { game: 2, spin: 14 } }),
  H('calendarSpan', U),
  H('calendarLabel', { calendar: 'mementer', at: '2021-01-01T12:00:00+01:00' }),
  H('calendarLabel', { calendar: 'thirteen-moon', at: '2026-07-25T12:00:00Z' }),
  H('calendarLabel', { calendar: 'mementer', at: '2021-01-01T12:00:00+01:00', units: ['spin', 'play'] }),
  H('calendarLabel', U),
  H('calendarGloss', { calendar: 'mementer', unit: 'play', index: 11 }),
  H('calendarGloss', { calendar: 'mementer', unit: 'moment' }),
  H('calendarGloss', U),
  H('calendarProblems', { calendar: { format: 1, id: 'x', name: 'X', epoch: '2026-02-30', units: [] } }),
  H('calendarProblems', { calendar: 'academic-terms' }),
  H('calendarProblems', U),
  H('calendarExamples', {}),
  H('calendarExamples', U),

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

  /* ---- workflowDraft*: a workflow being written, every command and every refusal ---- */
  ...WORKFLOW_EDIT_CASES(),

  /* ---- records: a form for making a record, as data ---- */
  ...RECORD_FORM_CASES(),
  /* ---- t: a template's own words in the viewer's language ---- */
  ...MESSAGE_CASES(),

  /* ---- inArea: whether a place is inside an area ---- */
  H('inArea', { latitude: 51.5, longitude: -0.12, area: { west: -1, south: 51, east: 1, north: 52 } }),
  H('inArea', { latitude: 48.85, longitude: 2.35, area: { west: -1, south: 51, east: 1, north: 52 } }),
  // Edges are inside; latitudes and longitudes as text are numbers.
  H('inArea', { latitude: '51', longitude: '1', area: { west: -1, south: 51, east: 1, north: 52 } }),
  // An area across the antimeridian is the two stretches either side of it.
  H('inArea', { latitude: -17.7, longitude: 178.1, area: { west: 170, south: -30, east: -170, north: 0 } }),
  H('inArea', { latitude: -14.3, longitude: -170.7, area: { west: 170, south: -30, east: -170, north: 0 } }),
  H('inArea', { latitude: -14.3, longitude: 0, area: { west: 170, south: -30, east: -170, north: 0 } }),
  // No area yet, or no place: false.
  H('inArea', { latitude: 51.5, longitude: -0.12 }),
  H('inArea', { latitude: 91, longitude: 0, area: { west: -180, south: -90, east: 180, north: 90 } }),
  H('inArea', { longitude: 0, area: { west: -180, south: -90, east: 180, north: 90 } }),
  H('inArea', U),
];

/** The tables the `t` cases are written against: English as the template's own, Welsh, and a regional English. */
function messageTables() {
  return {
    language: 'en',
    messages: {
      en: {
        welcome: 'Welcome back, {name}',
        entries: { one: '{count} entry', other: '{count} entries' },
        braces: 'Write {{name}} for {name}',
        onlyEn: 'Only in English',
        colour: 'Color',
      },
      'en-GB': { colour: 'Colour' },
      cy: {
        welcome: 'Croeso nôl, {name}',
        entries: { zero: '{count} cofnod', one: '{count} cofnod', two: '{count} gofnod', other: '{count} cofnod' },
      },
    },
  };
}

function MESSAGE_CASES(): FunctionCatalogCase[] {
  const as = (languages: string[]): FunctionCatalogCase['host'] => ({ languages, messages: messageTables() });
  return [
    // The first of the viewer's languages that holds the key.
    H('t', { key: 'welcome', args: { name: 'Ada' } }, undefined, as(['cy', 'en'])),
    // A language with no table falls to the next one wanted.
    H('t', { key: 'welcome', args: { name: 'Ada' } }, undefined, as(['fr', 'cy'])),
    // A regional language reads its base language's table.
    H('t', { key: 'welcome', args: { name: 'Ada' } }, undefined, as(['cy-GB'])),
    // An exact regional table wins over the base, compared without case.
    H('t', { key: 'colour' }, undefined, as(['EN-gb'])),
    // A key the wanted table lacks falls to the template's own language.
    H('t', { key: 'onlyEn' }, undefined, as(['cy'])),
    // No viewer language at all: the template's own.
    H('t', { key: 'welcome', args: { name: 'Ada' } }, undefined, as([])),
    // Plural forms by count, with each table's own rules; numbers in the table's format.
    H('t', { key: 'entries', args: { count: 1 } }, undefined, as(['en'])),
    H('t', { key: 'entries', args: { count: 1200 } }, undefined, as(['en'])),
    H('t', { key: 'entries', args: { count: 2 } }, undefined, as(['cy'])),
    H('t', { key: 'entries', args: { count: 0 } }, undefined, as(['cy'])),
    // No count: the other form, its placeholder left as written.
    H('t', { key: 'entries' }, undefined, as(['en'])),
    // Doubled braces are literal; a missing argument shows as written.
    H('t', { key: 'braces', args: { name: 'x' } }, undefined, as(['en'])),
    H('t', { key: 'welcome' }, undefined, as(['en'])),
    // Total: an unknown key is itself, a key not text is empty, no tables answer the key.
    H('t', { key: 'missing' }, undefined, as(['en'])),
    H('t', { key: 3 }, undefined, as(['en'])),
    H('t', U, undefined, as(['en'])),
    H('t', { key: 'welcome' }),
  ];
}

/**
 * The declarations the record form cases read, as `recordTypes.declared` lists them: a built-in task with
 * `authoring` (a closed vocabulary, a date, a number with no default), a community's model (every
 * field and relation the author's: a required name, a number with a default, a required photo, a
 * switch, a place, a to-many relation to a species that can be picked, and an image that is made in
 * place), a composed built-in, a built-in with nothing to fill in, and a class the space only holds.
 */
function declaredFixture(): EncodedValue[] {
  const row = (name: string, extra: Record<string, unknown>) => ({
    name,
    source: 'core',
    plumbing: false,
    properties: [],
    label: name,
    icon: 'cube',
    authorable: false,
    blockable: true,
    composed: false,
    authoring: null,
    fields: {},
    relations: {},
    ...extra,
  });
  return [
    row('Sighting', {
      source: 'space',
      authorable: true,
      icon: 'binoculars',
      nameProperty: 'name',
      fields: {
        name: { type: 'string', required: true },
        count: { type: 'number', default: 1 },
        notes: { type: 'string', control: 'textarea' },
        confirmed: { type: 'boolean' },
        latitude: { type: 'number' },
        longitude: { type: 'number' },
        photo: { type: 'string', format: 'file' },
        site: { type: 'string', control: 'url' },
      },
      relations: {
        species: { target: 'Species', many: true },
        picture: { target: 'ImageBlock', many: false },
        place: { target: 'LocationBlock', many: false },
        anything: { target: '', many: true },
      },
    }),
    row('TaskBlock', {
      label: 'Task',
      icon: 'check-square',
      authoring: ['title', 'status', 'dueDate', 'estimate', 'missing'],
      nameProperty: 'title',
      fields: {
        title: { type: 'string', required: true },
        status: { type: 'string', default: 'todo', options: ['todo', 'doing', 'done'] },
        dueDate: { type: 'string', control: 'date' },
        estimate: { type: 'number' },
        version: { type: 'number' },
      },
    }),
    row('Species', {
      source: 'space',
      authorable: true,
      blockable: false,
      nameProperty: 'name',
      fields: { name: { type: 'string', required: true } },
    }),
    row('ImageBlock', {
      label: 'Image',
      authoring: ['src', 'altText'],
      fields: { src: { type: 'string', format: 'file', required: true }, altText: { type: 'string' } },
    }),
    row('LocationBlock', {
      label: 'Location',
      authoring: ['name', 'latitude', 'longitude'],
      nameProperty: 'name',
      fields: {
        name: { type: 'string' },
        latitude: { type: 'number' },
        longitude: { type: 'number' },
        city: { type: 'string' },
        address: { type: 'string' },
      },
    }),
    row('TextBlock', { label: 'Text', composed: true, authoring: ['text'], fields: { text: { type: 'string' } } }),
    row('DividerBlock', { label: 'Divider' }),
    row('Legacy', { source: 'foreign', blockable: false, fields: { title: { type: 'string' } } }),
  ];
}

/**
 * A community's photo kind with two files, the picture second, and an album whose cover is one: the
 * inline image is drawn for the picture, and goes in that field, never the first file declared.
 */
function twoFileFixture(): EncodedValue[] {
  const row = (name: string, extra: Record<string, unknown>) => ({
    name,
    source: 'space',
    plumbing: false,
    properties: [],
    label: name,
    icon: 'cube',
    authorable: true,
    blockable: true,
    composed: false,
    authoring: null,
    relations: {},
    ...extra,
  });
  return [
    row('Photo', {
      fields: {
        attachment: { type: 'string', format: 'file' },
        image: { type: 'string', format: 'file', required: true },
      },
    }),
    row('Album', {
      blockable: false,
      fields: { title: { type: 'string', required: true } },
      relations: { cover: { target: 'Photo', many: false } },
    }),
  ];
}

/** The record form cases: every row kind, relations, blanks, files, places, and malformed input. */
function RECORD_FORM_CASES(): FunctionCatalogCase[] {
  const declared = declaredFixture();
  const form = (entity: string, nested = false): EncodedValue => {
    // The form a case passes on is the one `recordForm` answers; recorded from the same fixture.
    const found = recordForm(entity, decodeValue(declared), { nested });
    return encodeValue(found);
  };
  const sighting = form('Sighting');
  const task = form('TaskBlock');
  const token = { fileToken: 'f1', name: 'heron.jpg', type: 'image/jpeg', size: 2048 };
  const STANDING = {
    id: 's:1',
    name: 'Heron',
    count: 2,
    notes: 'By the weir',
    species: [{ id: 'sp:1', name: 'Grey heron' }],
  };
  const standing = encodeValue(recordForm('Sighting', decodeValue(declared), { record: 's:1', values: STANDING }));
  return [
    H('recordForm', { entity: 'Sighting', declared }),
    H('recordForm', { entity: 'TaskBlock', declared }),
    H('recordForm', { entity: 'Sighting', declared, nested: true }),
    H('recordForm', { entity: 'TextBlock', declared }),
    H('recordForm', { entity: 'DividerBlock', declared }),
    H('recordForm', { entity: 'Legacy', declared }),
    H('recordForm', { entity: 'Nope', declared }),
    // a form holding something as it opens: chosen fields in their order, values for the rest kept
    H('recordForm', {
      entity: 'Sighting',
      declared,
      only: ['notes', 'nothing'],
      values: { name: 'Heron', species: 'sp:1', unknown: 'x' },
    }),
    H('recordForm', { entity: 'Sighting', declared, only: 'notes', values: 'not a record' }),
    H('recordForm', { entity: 'Sighting', declared, record: 's:1', values: STANDING }),
    H('recordForm', { entity: 'Sighting', declared: 'not a list' }),
    H('recordForm', U),
    // blanks dropped, a number written as one, a required blank kept for the form to refuse
    H('recordFormArgs', {
      form: task,
      values: { title: 'Ring the council', status: 'todo', dueDate: '', estimate: '3' },
    }),
    H('recordFormArgs', { form: task, values: { title: '', estimate: '' } }),
    // picked records go in with the fields; one still to be made sends the relation as entries
    H('recordFormArgs', {
      form: sighting,
      values: { name: 'Heron', count: 2, notes: '  ', confirmed: false },
      entries: { species: [{ id: 'sp:1', label: 'Grey heron', entity: 'Species' }] },
    }),
    H('recordFormArgs', {
      form: sighting,
      values: { name: '', photo: token },
      entries: {
        species: [
          { id: 'sp:1', label: 'Grey heron', entity: 'Species' },
          { id: 'new-1', label: 'Egret', entity: 'Species', fields: { name: 'Egret' } },
        ],
        picture: [
          { id: 'new-2', label: 'a.jpg', entity: 'ImageBlock', fields: { src: token } },
          { id: 'new-3', label: 'b.jpg', entity: 'ImageBlock', fields: { src: token } },
        ],
        place: 'not a list',
      },
    }),
    // a record being changed sends what differs from how it stood
    H('recordFormArgs', { form: standing, values: {} }),
    H('recordFormArgs', {
      form: standing,
      values: { name: 'Egret', notes: ' ', count: '4' },
      entries: { species: [] },
    }),
    H('recordFormArgs', { form: 'not a form', values: {} }),
    H('recordFormArgs', U),
    H('recordFormChanged', { form: task, values: { title: '', status: 'todo' } }),
    H('recordFormChanged', { form: task, values: { title: '  ', status: 'todo' } }),
    H('recordFormChanged', { form: task, values: { title: '', status: 'done' } }),
    H('recordFormChanged', {
      form: sighting,
      values: {},
      entries: { species: [{ id: 'sp:1', label: 'Grey heron', entity: 'Species' }] },
    }),
    H('recordFormChanged', { form: sighting, values: { confirmed: true } }),
    H('recordFormChanged', U),
    H('placedValues', {
      form: sighting,
      values: { name: '', count: 2 },
      detail: { latitude: 51.5, longitude: -0.12, city: 'London', address: '1 Mall', country: 'UK' },
    }),
    H('placedValues', {
      form: sighting,
      values: { name: 'Mine' },
      detail: { latitude: 0, longitude: 0, address: 'Sea' },
    }),
    H('placedValues', { form: sighting, values: { name: 'Mine' }, detail: { latitude: 'north' } }),
    H('placedValues', U),
    H('placeEntry', {
      declaration: declared[4],
      detail: { latitude: 59.91, longitude: 10.75, city: 'Oslo', countryCode: 'NO' },
    }),
    H('placeEntry', {
      declaration: declared[4],
      existing: { name: 'Cabin' },
      detail: { latitude: 59.91, longitude: 10.75, city: 'Oslo' },
    }),
    H('placeEntry', { declaration: declared[7], detail: { latitude: 1.23456, longitude: 2 } }),
    H('placeEntry', { declaration: declared[4], detail: 'Oslo' }),
    H('placeEntry', U),
    // the inline image's field is the picture's, not the first file the target declares
    H('recordForm', { entity: 'Album', declared: twoFileFixture() }),
  ];
}

/**
 * The workflow editor's cases: opening from each preset and from a definition (one that reads as lanes
 * and one that does not), every command applied and every way each is refused, the draft drawn, and
 * what saving it writes. Each edit a case passes on is the one the functions answer, built from the same
 * calls, so a case reads as the change it makes to a known draft.
 */
function WORKFLOW_EDIT_CASES(): FunctionCatalogCase[] {
  type Edit = NonNullable<ReturnType<typeof workflowDraftOpen>>;
  const then = (edit: Edit, command: Record<string, unknown>): Edit => workflowDraftApply({ edit, command })!;
  // Start and done on the main line.
  const blank = workflowDraftOpen({ preset: 'blank', label: 'Checks' })!;
  // Draft, review and published, with changes branching from review and rejoining there.
  const review = workflowDraftOpen({ preset: 'review', label: 'Design review' })!;
  const definition = {
    name: 'Review',
    entities: ['TaskBlock'],
    hint: 'Checked before it goes out.',
    states: [{ name: 'draft' }, { name: 'published', requires: [{ kind: 'approvals', count: 2 }] }],
    transitions: [{ from: 'draft', to: 'published' }],
  };
  const saved = workflowDraftOpen({ definition })!;
  const anywhere = then(blank, { op: 'setRule', rule: 'any' });
  const withComment = then(blank, { op: 'addEvidence', name: 'done', entity: 'comment', via: 'responses' });
  const withException = then(then(blank, { op: 'addStep', lane: 0, label: 'Middle', after: 'start' }), {
    op: 'addException',
    from: 'start',
    to: 'done',
  });
  const E = (edit: Edit) => encodeValue(edit);
  const A = (edit: Edit, command: Record<string, unknown>) =>
    H('workflowDraftApply', { edit: E(edit), command: encodeValue(command) });
  return [
    H('workflowDraftOpen', { preset: 'blank', label: 'Checks' }),
    H('workflowDraftOpen', { preset: 'review', label: 'Design review', entities: ['CollectionBlock'] }),
    H('workflowDraftOpen', { preset: 'proposal', label: '' }),
    H('workflowDraftOpen', { definition: encodeValue(definition) }),
    // Moves that are not lanes: published back to draft with no rule saying so.
    H('workflowDraftOpen', {
      definition: encodeValue({ ...definition, transitions: [{ from: 'published', to: 'draft' }] }),
    }),
    H('workflowDraftOpen', { preset: 'kanban' }),
    H('workflowDraftOpen', { definition: 'Review' }),
    H('workflowDraftOpen', U),

    A(blank, { op: 'setLabel', label: 'Weekly checks' }),
    A(blank, { op: 'setLabel', label: ' — ' }),
    A(saved, { op: 'setLabel', label: 'Other' }),
    A(blank, { op: 'setHint', hint: '  What we check every week.  ' }),
    A(saved, { op: 'setHint', hint: '' }),
    A(blank, { op: 'setEntities', entities: ['TaskBlock', '', 'TaskBlock', 'EventBlock'] }),
    A(blank, { op: 'setEntities', entities: [] }),
    A(blank, { op: 'setRule', rule: 'next-and-back' }),
    A(review, { op: 'setRule', rule: 'any' }),
    A(blank, { op: 'setRule', rule: 'sideways' }),
    A(blank, { op: 'addStep', lane: 0, label: 'In review', after: 'start' }),
    A(blank, { op: 'addStep', lane: 0, label: 'Proposed' }),
    A(blank, { op: 'addStep', lane: 0, label: '!!' }),
    A(blank, { op: 'addStep', lane: 0, label: 'Done' }),
    A(blank, { op: 'addStep', lane: 3, label: 'Elsewhere' }),
    A(blank, { op: 'addStep', lane: 0, label: 'Later', after: 'nowhere' }),
    A(review, { op: 'removeStep', name: 'published' }),
    A(review, { op: 'removeStep', name: 'review' }),
    A(review, { op: 'removeStep', name: 'changes' }),
    A(then(blank, { op: 'removeStep', name: 'done' }), { op: 'removeStep', name: 'start' }),
    A(blank, { op: 'moveStep', name: 'done', by: -1 }),
    A(blank, { op: 'moveStep', name: 'done', by: 1 }),
    A(blank, { op: 'moveStep', name: 'nowhere', by: 1 }),
    A(review, { op: 'renameStep', name: 'review', label: 'Checking' }),
    A(review, { op: 'renameStep', name: 'review', label: 'Review' }),
    A(review, { op: 'renameStep', name: 'review', label: 'Draft' }),
    A(review, { op: 'renameStep', name: 'review', label: '' }),
    A(blank, { op: 'setStepHint', name: 'done', hint: 'Finished.' }),
    A(blank, { op: 'setStepHint', name: 'nowhere', hint: 'Finished.' }),
    A(blank, {
      op: 'updateStep',
      name: 'done',
      label: 'Finished',
      hint: 'All checked.',
      approvals: 2,
      kind: 'reviewer',
    }),
    A(saved, { op: 'updateStep', name: 'published', approvals: 1 }),
    A(blank, { op: 'updateStep', name: 'start', label: 'Done', hint: 'Begun.' }),
    A(blank, { op: 'updateStep', name: 'nowhere', hint: 'Begun.' }),
    A(blank, { op: 'addBranch', from: 'start', label: 'Parked' }),
    A(blank, { op: 'addBranch', from: 'start', label: 'Parked', rejoins: 'done' }),
    A(anywhere, { op: 'addBranch', from: 'start', label: 'Parked' }),
    A(blank, { op: 'addBranch', from: 'nowhere', label: 'Parked' }),
    A(blank, { op: 'addBranch', from: 'start', label: 'Done' }),
    A(blank, { op: 'addBranch', from: 'start', label: 'Parked', rejoins: 'nowhere' }),
    A(review, { op: 'setBranchEnd', lane: 1, rejoins: '' }),
    A(review, { op: 'setBranchEnd', lane: 1, rejoins: 'draft' }),
    A(review, { op: 'setBranchEnd', lane: 0, rejoins: 'draft' }),
    A(review, { op: 'setBranchEnd', lane: 1, rejoins: 'nowhere' }),
    A(review, { op: 'addException', from: 'draft', to: 'published' }),
    A(review, { op: 'addException', from: 'draft', to: 'nowhere' }),
    A(review, { op: 'addException', from: 'draft', to: 'draft' }),
    A(review, { op: 'addException', from: 'draft', to: 'review' }),
    A(withException, { op: 'removeException', from: 'start', to: 'done' }),
    A(blank, { op: 'addEvidence', name: 'done', entity: 'comment', via: 'responses' }),
    A(blank, { op: 'addEvidence', name: 'done', entity: 'Sighting', min: 3 }),
    A(blank, { op: 'addEvidence', name: 'done', entity: '' }),
    A(blank, { op: 'addEvidence', name: 'nowhere', entity: 'file' }),
    A(withComment, { op: 'removeEvidence', name: 'done', index: 0 }),
    A(withComment, { op: 'removeEvidence', name: 'nowhere', index: 0 }),
    A(blank, { op: 'paint' }),
    H('workflowDraftApply', { edit: E(blank), command: 'addStep' }),
    H('workflowDraftApply', { edit: 'not an edit', command: { op: 'setHint', hint: 'x' } }),
    H('workflowDraftApply', U),

    H('workflowDraftView', {
      edit: E(review),
      workflows: [{ name: 'DesignReview' }],
      capabilities: { requirements: ['evidence'], enforcement: 'peers', sealedEvidence: false, contention: 'stall' },
    }),
    H('workflowDraftView', { edit: E(saved) }),
    H('workflowDraftView', {
      edit: E(then(saved, { op: 'updateStep', name: 'published', kind: 'reviewer' })),
      workflows: [{ name: 'Review' }],
      labels: [{ slug: 'reviewer', name: 'Reviewers' }],
    }),
    H('workflowDraftView', { edit: E(then(blank, { op: 'addStep', lane: 0, label: 'Middle', after: 'nowhere' })) }),
    H('workflowDraftView', { edit: 'not an edit' }),
    H('workflowDraftView', U),

    H('workflowDefinition', { edit: E(review) }),
    H('workflowDefinition', { edit: E(withComment) }),
    H('workflowDefinition', { edit: null }),
    H('workflowDefinition', U),

    // A saved workflow laid out as lanes: one line, one with a branch, one that does not read back as lanes.
    H('workflowLanes', { definition: encodeValue(definition) }),
    H('workflowLanes', {
      definition: encodeValue(definition),
      steps: [
        { name: 'draft', label: 'Being written', requires: [] },
        { name: 'published', label: 'Out', requires: ['2 people agree'] },
      ],
    }),
    H('workflowLanes', { definition: encodeValue(workflowDefinition({ edit: review })) }),
    H('workflowLanes', {
      definition: encodeValue({
        name: 'Loose',
        entities: [],
        states: [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
        transitions: [
          { from: 'a', to: 'c' },
          { from: 'c', to: 'b' },
        ],
      }),
    }),
    H('workflowLanes', { definition: 'not a definition' }),
    H('workflowLanes', U),
  ];
}

export const FUNCTION_CATALOG_CASES: FunctionCatalogCase[] = numbered(CASES);
