/**
 * Host-contract vector inputs: a world, an address, and one action of a contract — or none, for
 * what a host reads out of its world. Recorded against WE's own stores (`contractHost.ts` in
 * app-shell), they are what a second host runs to show it provides the same contracts; the format is
 * `docs/spec/host-contracts/README.md`'s.
 *
 * A case names only contract members and plain values. A host's own words for a thing (a section's
 * label, a moment's label), the ids it mints and the bytes it stores an image as are not in them.
 */
import type {
  ContractCaseInput,
  ContractWorld,
  WorldRecord,
  WorldWorkflow,
} from '../../../../app-shell/tests/support/contractHost.ts';

export interface ContractCase extends Omit<ContractCaseInput, 'world'> {
  /** The world the case's host starts with, by its name in {@link CONTRACT_WORLDS}. */
  world: string;
  /** The contract the case is about. Its events are recorded for every contract. */
  contract:
    | 'navigation'
    | 'view-state'
    | 'session'
    | 'layout'
    | 'presence'
    | 'identity'
    | 'space-settings'
    | 'appearance'
    | 'vocabulary'
    | 'record-types'
    | 'workflows'
    | 'shell'
    | 'history';
  /** What the case shows, in a sentence. */
  note: string;
}

const ME = 'did:example:me';
const ADA = 'did:example:ada';
const BO = 'did:example:bo';
/** A person who writes from two devices: their own DID, and the DID of each device. */
const MAE = 'did:example:mae';
const ME_PHONE = 'did:example:me-phone';
const ADA_PERSON = 'did:example:ada-person';
const ADA_LAPTOP = 'did:example:ada-laptop';

/** A theme the garden holds and opens with, and one the viewing person keeps for themselves. */
const MOSS = 'urn:example:theme-moss';
const DUSK = 'urn:example:theme-dusk';

const space = (id: string, fields: Record<string, unknown>): WorldRecord => ({
  entity: 'Space',
  id: `urn:example:space-${id}`,
  fields,
});

/** The world most cases share: two shared spaces, a personal one, three people, two of them here. */
const COMMUNITY: ContractWorld = {
  me: ME,
  profiles: [
    { did: ME, firstName: 'Mae', lastName: 'Rivers', handle: 'mae' },
    { did: ADA, firstName: 'Ada', lastName: 'Lind', handle: 'ada', bio: 'Grows beans.' },
    { did: BO, handle: 'bo' },
  ],
  spaces: [
    {
      id: 'garden',
      name: 'Garden',
      shared: true,
      members: [ADA, BO],
      records: [
        space('garden', {
          name: 'Garden',
          description: 'Plots and seeds',
          enabledViews: ['about', 'cards', 'boards'],
          moduleSettings: { reader: { density: 'roomy' } },
          defaultThemeId: MOSS,
        }),
        { entity: 'Theme', id: MOSS, fields: { name: 'Moss', slug: 'moss' } },
        {
          entity: 'Template',
          id: 'urn:example:template-plots',
          fields: {
            name: 'Plots',
            icon: 'plant',
            // The template itself, as the file a Template record holds: the template's JSON.
            schema: JSON.stringify({
              schemaVersion: 1,
              id: 'plots',
              type: 'Column',
              meta: { name: 'Plots', description: 'Beds and what is in them', icon: 'plant' },
              children: [],
            }),
          },
        },
      ],
    },
    {
      id: 'orchard',
      name: 'Orchard',
      shared: true,
      members: [ADA],
      records: [
        // The collection everything top-level in the orchard hangs off.
        { entity: 'CollectionBlock', id: 'urn:example:orchard-collection', fields: { kind: 'space' } },
        space('orchard', {
          name: 'Orchard',
          description: 'Trees',
          enabledViews: ['about', 'cards'],
          root: 'urn:example:orchard-collection',
        }),
      ],
    },
    {
      id: 'notebook',
      name: 'Notebook',
      records: [space('notebook', { name: 'Notebook', description: 'Mine alone', enabledViews: ['about'] })],
    },
  ],
  own: [
    { entity: 'MutedAgent', id: 'urn:example:muted-bo', fields: { did: BO } },
    { entity: 'Theme', id: DUSK, fields: { name: 'Dusk', slug: 'dusk' } },
    {
      entity: 'ReadMarker',
      id: 'urn:example:read-post',
      fields: { nodeId: 'urn:example:post', spaceUuid: 'garden', lastReadAt: '2026-11-01T10:00:00.000Z' },
    },
    // A node of the orchard read too: the garden's markers are the garden's alone.
    {
      entity: 'ReadMarker',
      id: 'urn:example:read-orchard-post',
      fields: { nodeId: 'urn:example:orchard-post', spaceUuid: 'orchard', lastReadAt: '2026-11-02T09:00:00.000Z' },
    },
  ],
  peers: [
    { did: ADA, availability: 'busy', focus: { space: 'garden', path: '/space/garden/cards' } },
    {
      did: BO,
      availability: 'available',
      focus: { space: 'garden', path: '/space/garden/about' },
      activities: [{ type: 'typing', id: 'urn:example:post' }],
    },
  ],
  modules: [
    {
      id: 'reader',
      name: 'Reader',
      settings: [
        { key: 'compact', label: 'Compact rows', type: 'boolean', default: false, levels: ['agent-in-space'] },
        {
          key: 'density',
          label: 'Density',
          type: 'enum',
          options: [
            { label: 'Roomy', value: 'roomy' },
            { label: 'Tight', value: 'tight' },
          ],
          default: 'tight',
          levels: ['space', 'agent-in-space'],
        },
      ],
    },
  ],
  panels: [
    { id: 'inspector', title: 'Inspector', home: 'side', order: 0, node: { type: 'span' } },
    { id: 'outline', title: 'Outline', home: 'side', order: 1, node: { type: 'span' } },
  ],
};

const GARDEN = 'urn:example:space-garden';

const taskState = (slug: string, fields: Record<string, unknown>): WorldRecord => ({
  entity: 'TaskState',
  id: `urn:example:state-${slug}`,
  fields: { slug, ...fields },
});
const involvementKind = (slug: string, fields: Record<string, unknown>): WorldRecord => ({
  entity: 'InvolvementType',
  id: `urn:example:kind-${slug}`,
  fields: { slug, ...fields },
});

/**
 * The garden's words for its work: states arranged in part — done, then to do — and the rest by what
 * each counts as; one withdrawn; kinds of part, some offered on a list of kinds of record, one
 * withdrawn. (A kind stored as one comma-separated string, as an older writer left it, is read as a
 * list too; a world cannot write one, so the ordering kernel's own vectors hold that case.)
 */
const VOCABULARY_RECORDS: WorldRecord[] = [
  taskState('todo', { name: 'To do', semantic: 'open' }),
  taskState('doing', { name: 'Doing', semantic: 'active' }),
  taskState('done', { name: 'Done', semantic: 'done' }),
  taskState('parked', { name: 'Parked', semantic: 'open', retired: true }),
  taskState('waiting', { name: 'Waiting', semantic: 'blocked' }),
  taskState('stuck', { name: 'Stuck', semantic: 'blocked' }),
  involvementKind('assignee', { name: 'Assigned', semantic: 'responsible', appliesTo: ['TaskBlock'] }),
  involvementKind('going', {
    name: 'Going',
    semantic: 'committed',
    reflexive: true,
    appliesTo: ['EventBlock', 'CallBlock'],
  }),
  involvementKind('reviewer', { name: 'Reviewing', semantic: 'reviewing' }),
  involvementKind('watcher', { name: 'Watching', semantic: 'interested', retired: true }),
];

/** The community world with the garden holding its vocabulary, and its own order of states or none. */
const withVocabulary = (order: string[] | null, records: WorldRecord[] = VOCABULARY_RECORDS): ContractWorld => ({
  ...COMMUNITY,
  spaces: COMMUNITY.spaces!.map((s) =>
    s.id === 'garden'
      ? {
          ...s,
          records: [
            ...records,
            ...s.records!.map((r) =>
              r.entity === 'Space' && order
                ? { ...r, relations: { taskStates: order.map((slug) => `urn:example:state-${slug}`) } }
                : r,
            ),
          ],
        }
      : s,
  ),
});

/** A kind of record the garden defined for itself: a sighting, which a pass reading a call may write. */
const SIGHTING = {
  name: 'Sighting',
  icon: 'binoculars',
  description: 'Something seen in the garden',
  manifest: {
    version: '1',
    entities: {
      Sighting: {
        extends: 'WeNode',
        properties: {
          place: { type: 'string', predicate: 'we://shape/sighting/place', required: true },
          seenAt: { type: 'string', predicate: 'we://shape/sighting/seen_at' },
        },
        relations: {},
        extractable: true,
      },
    },
  },
};

const ADDRESS = ['navigation.currentPath', 'navigation.segments', 'navigation.templateSegments', 'navigation.params'];
const SPACE = ['navigation.spacePath', 'navigation.viewNav'];
const PANELS = ['viewState.panelInstances'];
const LAYOUT = ['layout.layoutDirty', 'layout.collapsedLanes'];
const ROSTER = [
  'presence.available',
  'presence.availability',
  'presence.peers',
  'presence.online',
  'presence.onlineHere',
];
const SETTINGS = ['spaceSettings.currentSpace', 'spaceSettings.canAdministerCurrentSpace', 'spaceSettings.viewSlots'];
const CLOCKS = ['viewState.clocks'];
const TEMPLATES = ['appearance.switcherGroups', 'appearance.currentSwitcherId', 'appearance.templateOverrideOptions'];
const THEMES = [
  'appearance.builtInThemes',
  'appearance.installedThemes',
  'appearance.spaceThemes',
  'appearance.themeOverrideOptions',
  'appearance.currentThemeId',
  'appearance.spaceThemePinned',
];
const RANGE = { action: 'viewState.configure', args: ['main', { from: 0, to: 60000 }] };
const STATES = ['vocabulary.taskStates', 'vocabulary.offeredTaskStates'];
const KINDS = ['vocabulary.involvementKinds', 'vocabulary.offeredInvolvementKinds'];
const ENTITIES = [
  'recordTypes.displays',
  'recordTypes.kinds',
  'recordTypes.creatable',
  'recordTypes.declared',
  'recordTypes.spaceDefined',
  'recordTypes.hintable',
  'recordTypes.interpretable',
  'recordTypes.declaredStatus',
];

const task = (id: string, title: string, status: string): WorldRecord => ({
  entity: 'TaskBlock',
  id: `urn:example:task-${id}`,
  fields: { title, status },
});
const T1 = 'urn:example:task-t1';
const T2 = 'urn:example:task-t2';
const T3 = 'urn:example:task-t3';

/** Two steps, one move: a task drafted, then published by whoever asks. */
const REVIEW: WorldWorkflow['definition'] = {
  name: 'review',
  entities: ['TaskBlock'],
  states: [{ name: 'draft' }, { name: 'published' }],
  transitions: [{ from: 'draft', to: 'published' }],
};

/** A step two people have to agree to before a record enters it. */
const SIGNOFF: WorldWorkflow['definition'] = {
  name: 'signoff',
  entities: [],
  states: [{ name: 'proposed' }, { name: 'agreed', requires: [{ kind: 'approvals', count: 2 }] }],
  transitions: [{ from: 'proposed', to: 'agreed' }],
};

/**
 * The garden running its workflows: a task in review and one published, a record waiting on a second
 * person's agreement that Ada asked for, one this person asked for themselves, and a workflow put away
 * with a record still in it.
 */
const withWorkflows = (base: ContractWorld): ContractWorld => ({
  ...base,
  spaces: base.spaces!.map((s) =>
    s.id === 'garden'
      ? {
          ...s,
          records: [
            ...s.records!.map((r) =>
              r.entity === 'Space' ? { ...r, fields: { ...r.fields, archivedWorkflows: ['retired'] } } : r,
            ),
            task('t1', 'Edge the beds', 'todo'),
            task('t2', 'Order seed', 'todo'),
            task('t3', 'Mend the gate', 'todo'),
          ],
          workflows: [
            { definition: REVIEW, runs: [{ record: T1 }, { record: T3, asks: [{ as: ADA, to: 'published' }] }] },
            {
              definition: SIGNOFF,
              runs: [
                { record: T2, asks: [{ as: ADA, to: 'agreed' }] },
                { record: T1, asks: [{ as: ME, to: 'agreed' }] },
              ],
            },
            { definition: { ...REVIEW, name: 'retired' }, runs: [{ record: T2 }] },
          ],
        }
      : s,
  ),
});

/**
 * The garden on a host drawing an app with pages of its own, and a module with a panel and a
 * launcher of its own.
 */
const WITH_APP: ContractWorld = {
  ...COMMUNITY,
  app: { pages: ['guide--welcome'] },
  modules: [
    ...COMMUNITY.modules!,
    {
      id: 'sketch',
      name: 'Sketch',
      panels: [{ name: 'pad', title: 'Sketch pad', icon: 'pencil' }],
      launchers: [{ key: 'tips', icon: 'lightbulb', label: 'Drawing tips' }],
    },
  ],
};

/** The worlds the cases start from, by name. */
/** The canvas world's canvas and the placements of its two cards. */
const CANVAS = 'urn:example:canvas';
const CARD_A = 'urn:example:placement-a';
const CARD_B = 'urn:example:placement-b';

/*
  Who administers the garden: whoever holds its `admin` role, or whoever made it while nobody does.
  Each world below is the garden with its roles, its rules and its maker set one way, read by the
  viewing person, who is a member there.
*/
const grant = (id: string, role: string, agent: string): WorldRecord => ({
  entity: 'RoleGrant',
  id: `urn:example:grant-${id}`,
  fields: { role, agent },
});
/** The grant `grant(id, …)` made, taken back. */
const revocation = (id: string): WorldRecord => ({
  entity: 'RoleRevocation',
  id: `urn:example:revocation-${id}`,
  fields: { grant: `urn:example:grant-${id}` },
});
const role = (slug: string, name: string): WorldRecord => ({
  entity: 'Role',
  id: `urn:example:role-${slug}`,
  fields: { slug, name },
});
const rules = (id: string, document: Record<string, unknown>): WorldRecord => ({
  entity: 'Policy',
  id: `urn:example:policy-${id}`,
  fields: { document },
});
/** The open rules with the right to change them given to `council` rather than to admins. */
const COUNCIL_RULES = {
  format: 1,
  permissions: [
    { action: '*', by: ['member'] },
    { action: 'Policy.edit', by: [{ role: 'council' }] },
    ...['Role', 'RoleGrant', 'RoleRevocation'].flatMap((entity) =>
      ['create', 'edit', 'delete'].map((verb) => ({ action: `${entity}.${verb}`, by: [{ role: 'admin' }] })),
    ),
  ],
};
/** The garden, made by `maker`, holding `records` beside its own. */
const governed = (records: WorldRecord[], maker?: string): ContractWorld => ({
  ...COMMUNITY,
  spaces: COMMUNITY.spaces!.map((one) =>
    one.id === 'garden'
      ? {
          ...one,
          records: [
            ...(one.records ?? []).map((r) => (r.entity === 'Space' && maker ? { ...r, author: maker } : r)),
            ...records,
          ],
        }
      : one,
  ),
});

export const CONTRACT_WORLDS: Record<string, ContractWorld> = {
  community: COMMUNITY,
  // Two people who each write from two devices: the viewing person, and Ada, who is muted by the DID
  // of one of her devices and joined the garden from both.
  devices: {
    me: ME,
    persons: { [ME]: MAE, [ME_PHONE]: MAE, [ADA]: ADA_PERSON, [ADA_LAPTOP]: ADA_PERSON },
    // The viewing person's profile as this device holds it, the one edited here; Ada's as she published it.
    profiles: [
      { did: ME, firstName: 'Mae', lastName: 'Rivers', handle: 'mae' },
      { did: ADA_PERSON, firstName: 'Ada', lastName: 'Lind', handle: 'ada' },
      { did: BO, handle: 'bo' },
    ],
    spaces: [{ ...COMMUNITY.spaces![0], members: [ADA, ADA_LAPTOP, BO] }],
    own: [{ entity: 'MutedAgent', id: 'urn:example:muted-ada', fields: { did: ADA_LAPTOP } }],
  },
  // Somebody alone with a space of their own, who has published nothing about themselves.
  unnamed: { me: ME, profiles: [{ did: ME }], spaces: [COMMUNITY.spaces![2]] },
  // The same, with the garden naming its own template, on a host that shows a space that way.
  planted: {
    ...COMMUNITY,
    followSpaceTemplates: true,
    spaces: COMMUNITY.spaces!.map((s) =>
      s.id === 'garden'
        ? {
            ...s,
            records: s.records!.map((r) =>
              r.entity === 'Space' ? { ...r, fields: { ...r.fields, defaultTemplateId: 'plots' } } : r,
            ),
          }
        : s,
    ),
  },
  // The garden with its states arranged in part.
  vocabulary: withVocabulary(['done', 'todo']),
  // The same states, never arranged.
  unarranged: withVocabulary(null),
  // A state that asks two people to agree before a task enters it.
  agreement: withVocabulary(null, [
    ...VOCABULARY_RECORDS.filter((r) => r.entity !== 'TaskState'),
    taskState('todo', { name: 'To do', semantic: 'open' }),
    taskState('done', { name: 'Done', semantic: 'done', approvals: 2 }),
  ]),
  // The garden with a kind of record of its own.
  modelled: {
    ...COMMUNITY,
    spaces: COMMUNITY.spaces!.map((s) => (s.id === 'garden' ? { ...s, models: [SIGHTING] } : s)),
  },
  // The same, for somebody who answers "yes" to every prompt the host puts to them.
  prunes: {
    ...COMMUNITY,
    prompts: 'accept',
    spaces: COMMUNITY.spaces!.map((s) => (s.id === 'garden' ? { ...s, models: [SIGHTING] } : s)),
  },
  // The garden running workflows of its own.
  workflows: withWorkflows(COMMUNITY),
  // The garden inside an app with pages of its own, beside a module with a panel.
  app: WITH_APP,
  // The same app, saying it offers the space's assistant.
  assisted: { ...WITH_APP, app: { ...WITH_APP.app, offersAssistant: true } },
  // Somebody who answers "no" to every prompt the host puts to them, and somebody who answers "yes".
  declines: { ...COMMUNITY, prompts: 'decline' },
  accepts: { ...COMMUNITY, prompts: 'accept' },
  // Somebody who keeps their spaces in an order of their own, which names two of the three.
  ordered: { ...COMMUNITY, order: ['notebook', 'garden'] },
  /*
    A host offering a space everybody may join, which this person has not; and a dataset they hold
    that is not a space yet — synced in from somewhere else, with no record describing a space.
  */
  kinds: {
    ...COMMUNITY,
    globalSpace: 'meadow',
    spaces: [...COMMUNITY.spaces!, { id: 'workshop', name: 'Workshop', shared: true }],
  },
  // Somebody whose own settings the host already keeps, as it does for anybody past their first run.
  settled: {
    ...COMMUNITY,
    own: [
      ...COMMUNITY.own!,
      { entity: 'AgentSettings', id: 'urn:example:settings', fields: { currentTemplateId: 'default' } },
    ],
  },
  // A canvas in the garden with two cards placed on it, for what undo puts back.
  canvas: {
    ...COMMUNITY,
    spaces: COMMUNITY.spaces!.map((one) =>
      one.id === 'garden'
        ? {
            ...one,
            records: [
              ...(one.records ?? []),
              { entity: 'CollectionBlock', id: CANVAS, fields: { kind: 'canvas', title: 'Plan' } },
              {
                entity: 'Placement',
                id: CARD_A,
                fields: { node: 'urn:example:a', nodeType: 'CollectionBlock', x: 0, y: 0 },
              },
              {
                entity: 'Placement',
                id: CARD_B,
                fields: { node: 'urn:example:b', nodeType: 'CollectionBlock', x: 0, y: 0 },
              },
            ],
          }
        : one,
    ),
  },
  // Who administers the garden, one way each: see `governed`.
  'made-no-admins': governed([]),
  'made-another-admins': governed([grant('ada', 'admin', ADA)]),
  'member-open': governed([], ADA),
  'admin-revoked': governed([grant('mine', 'admin', ME), revocation('mine'), grant('ada', 'admin', ADA)], ADA),
  'admin-frozen': governed(
    [
      grant('mine', 'admin', ME),
      rules('frozen', { format: 1, frozen: true, permissions: [{ action: '*', by: ['member'] }] }),
    ],
    ADA,
  ),
  'admin-not-council': governed(
    [grant('mine', 'admin', ME), role('council', 'Council'), rules('council', COUNCIL_RULES)],
    ADA,
  ),
  'council-not-admin': governed(
    [
      grant('ada', 'admin', ADA),
      role('council', 'Council'),
      grant('council', 'council', ME),
      { ...rules('council', COUNCIL_RULES), author: ADA },
    ],
    ADA,
  ),
  'admin-newer-rules': governed(
    [grant('mine', 'admin', ME), rules('newer', { format: 99, permissions: [{ action: '*', by: ['member'] }] })],
    ADA,
  ),
  // The same, with a state that asks two people to agree: the host keeps a workflow of its states too.
  'task-flow': withWorkflows(
    withVocabulary(null, [
      ...VOCABULARY_RECORDS.filter((r) => r.entity !== 'TaskState'),
      taskState('todo', { name: 'To do', semantic: 'open' }),
      taskState('done', { name: 'Done', semantic: 'done', approvals: 2 }),
    ]),
  ),
};

/** Move a card on the canvas world's canvas, remembered under its key. */
const move = (placement: string, x: number, label: string) => ({
  action: 'ops.core.editRecord',
  args: [
    { entity: 'Placement', id: placement, fields: { x } },
    { history: `canvas:${CANVAS}`, label },
  ],
});

type Shape = Omit<ContractCase, 'world'> & { world?: string };
const c = (shape: Shape): ContractCase => ({ world: 'community', ...shape });

export const CONTRACT_CASES: ContractCase[] = [
  // ── navigation ────────────────────────────────────────────────────────────
  c({
    id: 'navigation.read-address',
    contract: 'navigation',
    note: 'The address read apart: its path, segments, the segments below the space, its query.',
    address: '/space/garden/cards?sort=new&id=urn:example:post',
    observe: [...ADDRESS, ...SPACE],
  }),
  c({
    id: 'navigation.read-outside-a-space',
    contract: 'navigation',
    note: 'Outside a space the template segments are the whole path, and there is no space path.',
    address: '/settings',
    observe: [...ADDRESS, 'navigation.spacePath'],
  }),
  c({
    id: 'navigation.navigate-from-root',
    contract: 'navigation',
    note: '"~/x" goes from the template’s root, the space it is mounted under.',
    address: '/space/garden/about',
    observe: ADDRESS,
    action: 'navigation.navigate',
    args: ['~/cards'],
  }),
  c({
    id: 'navigation.navigate-with-query',
    contract: 'navigation',
    note: 'A record id goes in the query, written so it reads back exactly.',
    address: '/space/garden/about',
    observe: ADDRESS,
    action: 'navigation.navigate',
    args: ['~/record/CollectionBlock', { query: { id: 'urn:example:post' } }],
  }),
  c({
    id: 'navigation.navigate-query-only',
    contract: 'navigation',
    note: '"?q" is the page on screen with that query.',
    address: '/space/garden/cards',
    observe: ADDRESS,
    action: 'navigation.navigate',
    args: ['?sort=old'],
  }),
  c({
    id: 'navigation.navigate-up',
    contract: 'navigation',
    note: '".." from the root route stays at the root: a template cannot climb out of its space that way.',
    address: '/space/garden/cards',
    observe: ADDRESS,
    action: 'navigation.navigate',
    args: ['..'],
  }),
  c({
    id: 'navigation.navigate-absolute',
    contract: 'navigation',
    note: 'An absolute path leaves the template.',
    address: '/space/garden/cards',
    observe: [...ADDRESS, ...SPACE],
    action: 'navigation.navigate',
    args: ['/settings'],
  }),
  c({
    id: 'navigation.navigate-to-where-it-is',
    contract: 'navigation',
    note: 'Going to the page on screen changes nothing and says nothing.',
    address: '/space/garden/cards',
    observe: ADDRESS,
    action: 'navigation.navigate',
    args: ['/space/garden/cards'],
  }),
  c({
    id: 'navigation.set-param',
    contract: 'navigation',
    note: 'One query parameter written; the path is unchanged.',
    address: '/space/garden/cards?sort=new',
    observe: ADDRESS,
    action: 'navigation.setParam',
    args: ['type', 'posts'],
  }),
  c({
    id: 'navigation.set-param-null',
    contract: 'navigation',
    note: 'null removes the parameter.',
    address: '/space/garden/cards?sort=new&type=posts',
    observe: ADDRESS,
    action: 'navigation.setParam',
    args: ['sort', null],
  }),
  c({
    id: 'navigation.set-param-same',
    contract: 'navigation',
    note: 'Writing the value a parameter already holds changes nothing and says nothing.',
    address: '/space/garden/cards?sort=new',
    observe: ADDRESS,
    action: 'navigation.setParam',
    args: ['sort', 'new'],
  }),
  c({
    id: 'navigation.set-param-push',
    contract: 'navigation',
    note: 'With push, the write is a history entry of its own: Back returns to the query before it.',
    address: '/space/garden/cards?type=posts',
    setup: [{ action: 'navigation.setParam', args: ['type', 'events', { push: true }] }],
    observe: ADDRESS,
    action: 'navigation.back',
    args: [],
  }),
  c({
    id: 'navigation.back',
    contract: 'navigation',
    note: 'Back goes to the entry before, query and all.',
    address: '/space/garden/cards',
    history: ['/space/garden/about?tab=people'],
    observe: [...ADDRESS, ...SPACE],
    action: 'navigation.back',
    args: [],
  }),
  c({
    id: 'navigation.navigate-to-space',
    contract: 'navigation',
    note: 'Going to another space carries the section across when that space has it, and its sections follow.',
    address: '/space/garden/cards',
    observe: [...ADDRESS, ...SPACE],
    action: 'navigation.navigateToSpace',
    args: ['orchard'],
  }),
  c({
    id: 'navigation.navigate-to-space-without-the-section',
    contract: 'navigation',
    note: 'A section the destination does not have is not carried: the space itself is opened.',
    address: '/space/garden/boards',
    observe: [...ADDRESS, ...SPACE],
    action: 'navigation.navigateToSpace',
    args: ['orchard'],
  }),
  c({
    id: 'navigation.navigate-to-space-section',
    contract: 'navigation',
    note: 'A named section is always taken.',
    address: '/space/garden/cards',
    observe: [...ADDRESS, ...SPACE],
    action: 'navigation.navigateToSpace',
    args: ['orchard', 'about'],
  }),
  c({
    id: 'navigation.spaces-after-visit',
    contract: 'navigation',
    note: 'Somebody renames a space not on screen; going to it brings the new name to the list of spaces.',
    address: '/space/garden',
    peer: {
      as: ADA,
      space: 'orchard',
      action: 'ops.core.updateSpaceMeta',
      args: [{ space: 'urn:example:space-orchard', name: 'Orchard Hill' }],
    },
    observe: ['shell.spaces'],
    action: 'navigation.navigateToSpace',
    args: ['orchard'],
  }),
  c({
    id: 'navigation.spaces-own-write',
    contract: 'navigation',
    note: 'This person renaming the space on screen reads in the list of spaces before the backend has answered.',
    address: '/space/garden',
    observe: ['shell.spaces', 'spaceSettings.currentSpace'],
    backend: 'held',
    action: 'ops.core.updateSpaceMeta',
    args: [{ space: 'urn:example:space-garden', name: 'Garden Plots' }],
  }),
  c({
    id: 'navigation.open-record-ref',
    contract: 'navigation',
    note: 'A record reference opens its space, and the record’s own page in it.',
    address: '/space/garden/cards',
    observe: [...ADDRESS, ...SPACE],
    action: 'navigation.openRecordRef',
    args: ['we:n:orchard/CollectionBlock/urn:example:post'],
  }),
  c({
    id: 'navigation.open-dataset-ref',
    contract: 'navigation',
    note: 'A reference naming only a space opens the space.',
    address: '/space/garden/cards',
    observe: [...ADDRESS, ...SPACE],
    action: 'navigation.openRecordRef',
    args: ['we:n:orchard'],
  }),
  c({
    id: 'navigation.open-person-ref',
    contract: 'navigation',
    note: 'A reference naming a person goes nowhere.',
    address: '/space/garden/cards',
    observe: ADDRESS,
    action: 'navigation.openRecordRef',
    args: [`we:agent/${ADA}`],
  }),

  // ── view-state ────────────────────────────────────────────────────────────
  c({
    id: 'view-state.read-declared',
    contract: 'view-state',
    note: 'A template’s declared panels, untouched: no instances opened beyond them.',
    address: '/space/garden',
    observe: PANELS,
  }),
  c({
    id: 'view-state.close-template-panel',
    contract: 'view-state',
    note: 'Closing a declared panel opens or closes no instance; the arrangement it changes is layout’s.',
    address: '/space/garden',
    observe: PANELS,
    action: 'viewState.closeTemplatePanel',
    args: ['inspector'],
  }),
  c({
    id: 'view-state.open-template-panel',
    contract: 'view-state',
    note: 'Putting a closed declared panel back.',
    address: '/space/garden',
    setup: [{ action: 'viewState.closeTemplatePanel', args: ['inspector'] }],
    observe: PANELS,
    action: 'viewState.openTemplatePanel',
    args: ['inspector'],
  }),
  c({
    id: 'view-state.open-panel',
    contract: 'view-state',
    note: 'Another instance of a declared panel, with what it was opened with.',
    address: '/space/garden',
    observe: PANELS,
    action: 'viewState.openPanel',
    args: ['inspector', { record: 'urn:example:post' }, { title: 'The post' }],
  }),
  c({
    id: 'view-state.open-panel-again',
    contract: 'view-state',
    note: 'The same inputs again bring the open instance forward rather than opening a second.',
    address: '/space/garden',
    setup: [{ action: 'viewState.openPanel', args: ['inspector', { record: 'urn:example:post' }] }],
    observe: PANELS,
    action: 'viewState.openPanel',
    args: ['inspector', { record: 'urn:example:post' }],
  }),
  c({
    id: 'view-state.close-panel',
    contract: 'view-state',
    note: 'Closing an instance by the id the host gave it, read from panelInstances.',
    address: '/space/garden',
    setup: [{ action: 'viewState.openPanel', args: ['inspector', { record: 'urn:example:post' }] }],
    observe: PANELS,
    action: 'viewState.closePanel',
    args: [{ $read: ['viewState.panelInstances', 0, 'id'] }],
  }),
  c({
    id: 'view-state.drag-panel-unpressed',
    contract: 'view-state',
    note: 'A panel is dragged out by a press and opened where the pointer is released: called with none held, it opens no instance and follows no pointer.',
    address: '/space/garden',
    observe: PANELS,
    action: 'viewState.dragPanel',
    args: ['inspector', { record: 'urn:example:post' }, { x: 10, y: 20, pointerId: 1 }],
  }),
  c({
    id: 'view-state.reveal-panel-none',
    contract: 'view-state',
    note: 'Revealing a page that is not open opens nothing: a second page is only ever opened by openPanel or a drag.',
    address: '/space/garden',
    observe: PANELS,
    action: 'viewState.revealPanel',
    args: ['inspector', { record: 'urn:example:post' }],
  }),
  c({
    id: 'view-state.scroll-to-id',
    contract: 'view-state',
    note: 'Scrolling is not state: nothing a contract reads changes.',
    address: '/space/garden',
    observe: PANELS,
    action: 'viewState.scrollToId',
    args: ['urn:example:post'],
  }),

  // ── layout ────────────────────────────────────────────────────────────────
  c({
    id: 'layout.read-declared',
    contract: 'layout',
    note: 'A template’s declared panels as it arranged them: nothing moved, no lane folded.',
    address: '/space/garden',
    observe: LAYOUT,
  }),
  c({
    id: 'layout.close-template-panel',
    contract: 'layout',
    note: 'Closing a declared panel is a change to the arrangement the template declared.',
    address: '/space/garden',
    observe: LAYOUT,
    action: 'viewState.closeTemplatePanel',
    args: ['inspector'],
  }),
  c({
    id: 'layout.open-template-panel',
    contract: 'layout',
    note: 'Putting the only closed panel back leaves the arrangement as the template declared it.',
    address: '/space/garden',
    setup: [{ action: 'viewState.closeTemplatePanel', args: ['inspector'] }],
    observe: LAYOUT,
    action: 'viewState.openTemplatePanel',
    args: ['inspector'],
  }),
  c({
    id: 'layout.toggle-lane',
    contract: 'layout',
    note: 'Folding a lane away.',
    address: '/space/garden',
    observe: LAYOUT,
    action: 'layout.toggleLane',
    args: ['side'],
  }),
  c({
    id: 'layout.toggle-lane-back',
    contract: 'layout',
    note: 'Toggling a folded lane brings it back.',
    address: '/space/garden',
    setup: [{ action: 'layout.toggleLane', args: ['side'] }],
    observe: LAYOUT,
    action: 'layout.toggleLane',
    args: ['side'],
  }),
  c({
    id: 'layout.set-lane-collapsed',
    contract: 'layout',
    note: 'Folding a lane as said rather than flipped.',
    address: '/space/garden',
    observe: LAYOUT,
    action: 'layout.setLaneCollapsed',
    args: ['side', true],
  }),
  c({
    id: 'layout.set-lane-collapsed-same',
    contract: 'layout',
    note: 'Saying a folded lane is folded changes nothing.',
    address: '/space/garden',
    setup: [{ action: 'layout.setLaneCollapsed', args: ['side', true] }],
    observe: LAYOUT,
    action: 'layout.setLaneCollapsed',
    args: ['side', true],
  }),
  c({
    id: 'layout.unfold-lane',
    contract: 'layout',
    note: 'Unfolding a folded lane, as said.',
    address: '/space/garden',
    setup: [{ action: 'layout.setLaneCollapsed', args: ['side', true] }],
    observe: LAYOUT,
    action: 'layout.setLaneCollapsed',
    args: ['side', false],
  }),
  c({
    id: 'layout.focus-in-lane',
    contract: 'layout',
    note: 'Moving focus into a lane is not state: nothing a contract reads changes.',
    address: '/space/garden',
    observe: LAYOUT,
    action: 'layout.focusInLane',
    args: ['side'],
  }),
  c({
    id: 'layout.reset-template-layout',
    contract: 'layout',
    note: 'Reset puts back every declared panel and unfolds every lane.',
    address: '/space/garden',
    setup: [
      { action: 'viewState.closeTemplatePanel', args: ['inspector'] },
      { action: 'layout.setLaneCollapsed', args: ['side', true] },
    ],
    observe: [...LAYOUT, ...PANELS],
    action: 'layout.resetTemplateLayout',
    args: [],
  }),
  c({
    id: 'layout.reset-untouched',
    contract: 'layout',
    note: 'Resetting what nobody moved changes nothing.',
    address: '/space/garden',
    observe: LAYOUT,
    action: 'layout.resetTemplateLayout',
    args: [],
  }),

  // ── view-state: clocks ────────────────────────────────────────────────────
  c({
    id: 'view-state.configure',
    contract: 'view-state',
    note: 'A clock named for the first time, given a range.',
    address: '/space/garden',
    observe: CLOCKS,
    action: 'viewState.configure',
    args: ['main', { from: '2026-01-01T00:00:00.000Z', to: '2026-01-02T00:00:00.000Z', speed: 2 }],
  }),
  c({
    id: 'view-state.play',
    contract: 'view-state',
    note: 'Playing from no moment starts at the range’s start. Time does not pass in a case.',
    address: '/space/garden',
    setup: [RANGE],
    observe: CLOCKS,
    action: 'viewState.play',
    args: ['main'],
  }),
  c({
    id: 'view-state.play-without-a-range',
    contract: 'view-state',
    note: 'With no range to cross, play does nothing.',
    address: '/space/garden',
    setup: [{ action: 'viewState.setLoop', args: ['main', false] }],
    observe: CLOCKS,
    action: 'viewState.play',
    args: ['main'],
  }),
  c({
    id: 'view-state.pause',
    contract: 'view-state',
    note: 'Pausing stops the clock where it is.',
    address: '/space/garden',
    setup: [RANGE, { action: 'viewState.play', args: ['main'] }],
    observe: CLOCKS,
    action: 'viewState.pause',
    args: ['main'],
  }),
  c({
    id: 'view-state.toggle',
    contract: 'view-state',
    note: 'Toggling a stopped clock plays it.',
    address: '/space/garden',
    setup: [RANGE],
    observe: CLOCKS,
    action: 'viewState.toggle',
    args: ['main'],
  }),
  c({
    id: 'view-state.seek',
    contract: 'view-state',
    note: 'Seeking shows a moment, kept inside the range.',
    address: '/space/garden',
    setup: [RANGE],
    observe: CLOCKS,
    action: 'viewState.seek',
    args: ['main', 90000],
  }),
  c({
    id: 'view-state.seek-iso',
    contract: 'view-state',
    note: 'A moment may be given as an ISO date.',
    address: '/space/garden',
    setup: [{ action: 'viewState.configure', args: ['main', { from: '2026-01-01', to: '2026-12-31' }] }],
    observe: CLOCKS,
    action: 'viewState.seek',
    args: ['main', '2026-06-01T12:00:00.000Z'],
  }),
  c({
    id: 'view-state.seek-null',
    contract: 'view-state',
    note: 'null shows everything again.',
    address: '/space/garden',
    setup: [RANGE, { action: 'viewState.seek', args: ['main', 30000] }],
    observe: CLOCKS,
    action: 'viewState.seek',
    args: ['main', null],
  }),
  c({
    id: 'view-state.seek-progress',
    contract: 'view-state',
    note: 'A fraction of the way through the range.',
    address: '/space/garden',
    setup: [RANGE],
    observe: CLOCKS,
    action: 'viewState.seekProgress',
    args: ['main', 0.25],
  }),
  c({
    id: 'view-state.set-speed',
    contract: 'view-state',
    note: 'Speed is a multiple of the clock’s own pace.',
    address: '/space/garden',
    setup: [RANGE],
    observe: CLOCKS,
    action: 'viewState.setSpeed',
    args: ['main', 4],
  }),
  c({
    id: 'view-state.set-loop',
    contract: 'view-state',
    note: 'Looping is a setting the clock reports.',
    address: '/space/garden',
    setup: [RANGE],
    observe: CLOCKS,
    action: 'viewState.setLoop',
    args: ['main', true],
  }),

  c({
    id: 'view-state.set-view',
    contract: 'view-state',
    note: 'A range in view, given as ISO dates in either order: not kept inside the playing range, and the moment does not move.',
    address: '/space/garden',
    setup: [RANGE, { action: 'viewState.seek', args: ['main', 30000] }],
    observe: CLOCKS,
    action: 'viewState.setView',
    args: ['main', '2026-01-03T00:00:00.000Z', '2025-12-31T00:00:00.000Z'],
  }),
  c({
    id: 'view-state.set-view-null',
    contract: 'view-state',
    note: 'null for either end clears the range in view.',
    address: '/space/garden',
    setup: [RANGE, { action: 'viewState.setView', args: ['main', 0, 86400000] }],
    observe: CLOCKS,
    action: 'viewState.setView',
    args: ['main', null, 86400000],
  }),
  c({
    id: 'view-state.zoom-view',
    contract: 'view-state',
    note: 'With no view yet, zooming starts from the playing range, around its middle when no moment is set.',
    address: '/space/garden',
    setup: [RANGE],
    observe: CLOCKS,
    action: 'viewState.zoomView',
    args: ['main', 0.5],
  }),
  c({
    id: 'view-state.zoom-view-around',
    contract: 'view-state',
    note: 'Zooming keeps the moment given where it was.',
    address: '/space/garden',
    setup: [{ action: 'viewState.setView', args: ['main', 0, 100000] }],
    observe: CLOCKS,
    action: 'viewState.zoomView',
    args: ['main', 2, 25000],
  }),
  c({
    id: 'view-state.pan-view',
    contract: 'view-state',
    note: 'Panning by a span moves the view and keeps its length; a negative span is earlier.',
    address: '/space/garden',
    setup: [{ action: 'viewState.setView', args: ['main', '2026-01-10', '2026-01-20'] }],
    observe: CLOCKS,
    action: 'viewState.panView',
    args: ['main', '-7d'],
  }),

  // ── presence ──────────────────────────────────────────────────────────────
  c({
    id: 'presence.read-roster',
    contract: 'presence',
    note: 'Who is here: everyone present in the space on screen, the viewing person included, and who is on this page.',
    address: '/space/garden/cards',
    observe: ROSTER,
  }),
  c({
    id: 'presence.read-personal-space',
    contract: 'presence',
    note: 'A personal space has nobody to be present to.',
    address: '/space/notebook',
    observe: ROSTER,
  }),
  c({
    id: 'presence.set-availability',
    contract: 'presence',
    note: 'The status said with this person’s presence.',
    address: '/space/garden/cards',
    observe: ROSTER,
    action: 'presence.setAvailability',
    args: ['away'],
  }),
  c({
    id: 'presence.set-availability-invisible',
    contract: 'presence',
    note: 'Invisible stops saying anything.',
    address: '/space/garden/cards',
    observe: ROSTER,
    action: 'presence.setAvailability',
    args: ['invisible'],
  }),
  c({
    id: 'presence.set-activity',
    contract: 'presence',
    note: 'Saying what this person is doing.',
    address: '/space/garden/cards',
    observe: ROSTER,
    action: 'presence.setActivity',
    args: [{ type: 'editing', id: 'urn:example:post' }],
  }),
  c({
    id: 'presence.replace-activity',
    contract: 'presence',
    note: 'An activity of the same type and id replaces the one said before.',
    address: '/space/garden/cards',
    setup: [{ action: 'presence.setActivity', args: [{ type: 'editing', id: 'urn:example:post', field: 'title' }] }],
    observe: ROSTER,
    action: 'presence.setActivity',
    args: [{ type: 'editing', id: 'urn:example:post', field: 'body' }],
  }),
  c({
    id: 'presence.clear-activity',
    contract: 'presence',
    note: 'Withdrawing one activity by type and id.',
    address: '/space/garden/cards',
    setup: [
      { action: 'presence.setActivity', args: [{ type: 'editing', id: 'urn:example:post' }] },
      { action: 'presence.setActivity', args: [{ type: 'editing', id: 'urn:example:note' }] },
    ],
    observe: ROSTER,
    action: 'presence.clearActivity',
    args: ['editing', 'urn:example:post'],
  }),
  c({
    id: 'presence.clear-activity-type',
    contract: 'presence',
    note: 'With no id, every activity of that type.',
    address: '/space/garden/cards',
    setup: [
      { action: 'presence.setActivity', args: [{ type: 'editing', id: 'urn:example:post' }] },
      { action: 'presence.setActivity', args: [{ type: 'editing', id: 'urn:example:note' }] },
    ],
    observe: ROSTER,
    action: 'presence.clearActivity',
    args: ['editing'],
  }),
  c({
    id: 'presence.move-page',
    contract: 'presence',
    note: 'Moving to another page changes who shares it.',
    address: '/space/garden/cards',
    observe: ['presence.onlineHere'],
    action: 'navigation.navigate',
    args: ['~/about'],
  }),

  // ── session ───────────────────────────────────────────────────────────────
  c({
    id: 'session.read-signed-in',
    contract: 'session',
    note: 'Signed in, the sign-in step is past every screen, and the described step asks for nothing and offers nothing.',
    address: '/space/garden',
    observe: ['session.signInStep', 'session.signIn'],
  }),
  c({
    id: 'session.answer-a-step-that-moved-on',
    contract: 'session',
    note: 'Answering a step with an action it no longer offers is refused as no-step, and changes nothing.',
    address: '/space/garden',
    observe: ['session.signInStep'],
    action: 'session.submitSignIn',
    args: ['unlock', {}],
  }),

  // ── identity ──────────────────────────────────────────────────────────────
  c({
    id: 'identity.read',
    contract: 'identity',
    note: 'Profiles as people published them, who is in the space, whom this person muted and what they read.',
    address: '/space/garden',
    observe: [
      'identity.ownProfile',
      'identity.ownProfileStatus',
      'identity.profiles',
      'identity.memberDids',
      'identity.ownDids',
      'identity.mutedDids',
      'identity.readMarkers',
    ],
  }),
  c({
    id: 'identity.read-unnamed',
    contract: 'identity',
    note: 'Somebody who published no name is still named: the name is assembled and never empty.',
    world: 'unnamed',
    address: '/space/notebook',
    observe: ['identity.ownProfile', 'identity.ownProfileStatus', 'identity.memberDids'],
  }),
  c({
    id: 'identity.devices-are-their-person',
    contract: 'identity',
    note: 'A person writing from two devices is one member, is found under each device’s DID with their profile, is muted under every DID the host knows, and is the viewing person under all of theirs.',
    world: 'devices',
    address: '/space/garden',
    observe: ['identity.profiles', 'identity.memberDids', 'identity.mutedDids', 'identity.ownDids'],
  }),
  c({
    id: 'identity.members-follow-the-space',
    contract: 'identity',
    note: 'Another space on screen, other members and that space’s read markers; the person’s own mutes go with them.',
    address: '/space/garden',
    observe: ['identity.memberDids', 'identity.mutedDids', 'identity.readMarkers'],
    action: 'navigation.navigateToSpace',
    args: ['orchard'],
  }),

  c({
    id: 'identity.read-markers-space-scoped',
    contract: 'identity',
    note: 'The read markers are the space on screen’s only: going to another space brings its markers and none of the one left.',
    address: '/space/garden',
    observe: ['identity.readMarkers'],
    action: 'navigation.navigateToSpace',
    args: ['orchard'],
  }),
  c({
    id: 'identity.read-marker-own',
    contract: 'identity',
    note: 'This person opening a node reads its marker moved before the backend has answered.',
    address: '/space/garden',
    observe: ['identity.readMarkers'],
    backend: 'held',
    action: 'ops.core.markRead',
    args: [{ node: 'urn:example:garden-plan', space: 'garden' }, { dataset: 'weApp.spaces.rootDataset' }],
  }),

  // ── space-settings ────────────────────────────────────────────────────────
  c({
    id: 'space-settings.read',
    contract: 'space-settings',
    note: 'The space on screen, whether this person may change it, its defaults and this person’s settings.',
    address: '/space/garden',
    observe: [...SETTINGS, 'spaceSettings.myModuleSettings'],
  }),
  c({
    id: 'space-settings.current-space-at-arrival',
    contract: 'space-settings',
    note: 'Arriving in a space the host lists, the space reads its listed row, collection included, before the backend answers anything.',
    address: '/space/garden',
    // Visited before, so nothing about the space but its record is still to be read on arrival.
    setup: [
      { action: 'navigation.navigateToSpace', args: ['orchard'] },
      { action: 'navigation.navigateToSpace', args: ['garden'] },
    ],
    observe: ['spaceSettings.currentSpace'],
    backend: 'held',
    action: 'navigation.navigateToSpace',
    args: ['orchard'],
  }),
  c({
    id: 'space-settings.read-outside-a-space',
    contract: 'space-settings',
    note: 'Outside a space there is no space, and nothing to administer.',
    address: '/settings',
    observe: SETTINGS,
  }),
  c({
    id: 'space-settings.prepare-avatar',
    contract: 'space-settings',
    note: 'Making a chosen picture into what the record stores changes nothing: writing it is the space’s operation.',
    address: '/space/garden',
    observe: ['spaceSettings.currentSpace'],
    action: 'spaceSettings.prepareSpaceImage',
    args: [
      'avatar',
      {
        $file: {
          name: 'avatar.png',
          type: 'image/png',
          base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        },
      },
    ],
  }),
  c({
    id: 'space-settings.hide-view',
    contract: 'space-settings',
    note: 'Hiding a section for this person only: the space keeps it, navigation drops it.',
    address: '/space/garden',
    observe: ['spaceSettings.currentSpace', 'navigation.viewNav'],
    action: 'spaceSettings.setViewVisible',
    args: ['cards', false],
  }),
  c({
    id: 'space-settings.show-view',
    contract: 'space-settings',
    note: 'Showing a hidden section again.',
    address: '/space/garden',
    setup: [{ action: 'spaceSettings.setViewVisible', args: ['cards', false] }],
    observe: ['navigation.viewNav'],
    action: 'spaceSettings.setViewVisible',
    args: ['cards', true],
  }),
  c({
    id: 'space-settings.hide-module',
    contract: 'space-settings',
    note: 'Hiding a module for this person only.',
    address: '/space/garden',
    observe: ['spaceSettings.currentSpace', 'spaceSettings.myModuleSettings'],
    action: 'spaceSettings.setModuleVisible',
    args: ['reader', false],
  }),
  c({
    id: 'space-settings.set-my-setting',
    contract: 'space-settings',
    note: 'This person’s own value decides over the space’s.',
    address: '/space/garden',
    observe: ['spaceSettings.myModuleSettings'],
    action: 'spaceSettings.setMyModuleSetting',
    args: ['reader', 'density', 'tight'],
  }),
  c({
    id: 'space-settings.my-setting-own',
    contract: 'space-settings',
    note: 'This person’s own value reads before the backend has answered.',
    address: '/space/garden',
    observe: ['spaceSettings.myModuleSettings'],
    backend: 'held',
    action: 'spaceSettings.setMyModuleSetting',
    args: ['reader', 'density', 'tight'],
  }),
  c({
    id: 'space-settings.clear-my-setting',
    contract: 'space-settings',
    note: 'With no value, this person’s own is withdrawn and the next level decides again.',
    address: '/space/garden',
    setup: [{ action: 'spaceSettings.setMyModuleSetting', args: ['reader', 'compact', true] }],
    observe: ['spaceSettings.myModuleSettings'],
    action: 'spaceSettings.setMyModuleSetting',
    args: ['reader', 'compact'],
  }),

  // ── appearance ────────────────────────────────────────────────────────────
  c({
    id: 'appearance.read',
    contract: 'appearance',
    note: 'In a space: its own template and theme on offer beside this person’s, under a template the host brings that brings a theme of its own.',
    address: '/space/garden',
    observe: [...TEMPLATES, ...THEMES],
  }),
  c({
    id: 'appearance.space-theme-own',
    contract: 'appearance',
    note: 'This person renaming a theme the space holds reads in the space’s themes before the backend has answered.',
    address: '/space/garden',
    observe: ['appearance.spaceThemes'],
    backend: 'held',
    action: 'ops.core.editRecord',
    args: [{ entity: 'Theme', id: MOSS, fields: { name: 'Deep Moss' } }],
  }),
  c({
    id: 'appearance.read-the-space-template',
    contract: 'appearance',
    note: 'A space that names its own template, on a host that follows the space: that template is on screen on arrival, with the space’s theme.',
    world: 'planted',
    address: '/space/garden',
    observe: ['appearance.currentSwitcherId', 'appearance.currentThemeId', 'appearance.templateOverrideOptions'],
  }),
  c({
    id: 'appearance.read-outside-a-space',
    contract: 'appearance',
    note: 'Outside a space nothing of a space is on offer, and what is on screen is the host’s for this person.',
    address: '/settings',
    observe: [...TEMPLATES, ...THEMES],
  }),
  c({
    id: 'appearance.switch-template',
    contract: 'appearance',
    note: 'Switching to the space’s own template, by its switcher row.',
    address: '/space/garden',
    observe: ['appearance.currentSwitcherId'],
    action: 'appearance.switchTemplate',
    args: [{ $read: ['appearance.switcherGroups', 0, 'items', 0, 'id'] }],
  }),
  c({
    id: 'appearance.set-template-override',
    contract: 'appearance',
    note: 'Choosing to see the space’s own template here, over a default that names none, as this person alone.',
    address: '/space/garden',
    observe: ['appearance.currentSwitcherId', 'appearance.templateOverrideOptions'],
    action: 'appearance.setSpaceTemplateOverride',
    args: ['plots'],
  }),
  c({
    id: 'appearance.set-template-override-own-default',
    contract: 'appearance',
    note: 'The second option follows this person’s own default template here — the host’s, in this world — under which the space’s own theme shows.',
    address: '/space/garden',
    observe: ['appearance.currentSwitcherId', 'appearance.currentThemeId'],
    action: 'appearance.setSpaceTemplateOverride',
    args: [{ $read: ['appearance.templateOverrideOptions', 1, 'value'] }],
  }),
  c({
    id: 'appearance.apply-theme',
    contract: 'appearance',
    note: 'A theme of this person’s own, chosen for the space on screen: shown, and a choice there is to undo.',
    address: '/space/garden',
    observe: ['appearance.currentThemeId', 'appearance.spaceThemePinned'],
    action: 'appearance.applyTheme',
    args: [DUSK],
  }),
  c({
    id: 'appearance.apply-the-space-theme-over-the-template',
    contract: 'appearance',
    note: 'Under a template that brings its own theme, choosing the space’s is a choice of its own, and one there is to undo.',
    address: '/space/garden',
    observe: ['appearance.currentThemeId', 'appearance.spaceThemePinned'],
    action: 'appearance.applyTheme',
    args: [MOSS],
  }),
  c({
    id: 'appearance.clear-space-theme-pin',
    contract: 'appearance',
    note: 'Withdrawing the choice shows what showed before it.',
    address: '/space/garden',
    setup: [{ action: 'appearance.applyTheme', args: [DUSK] }],
    observe: ['appearance.currentThemeId', 'appearance.spaceThemePinned'],
    action: 'appearance.clearSpaceThemePin',
    args: [],
  }),
  c({
    id: 'appearance.set-theme-override',
    contract: 'appearance',
    note: 'Choosing a theme for the space by its override option, as a picker does.',
    address: '/space/garden',
    observe: ['appearance.currentThemeId', 'appearance.spaceThemePinned'],
    action: 'appearance.setSpaceThemeOverride',
    args: [DUSK],
  }),
  c({
    id: 'appearance.set-theme-override-own-default',
    contract: 'appearance',
    note: 'The second option follows this person’s own default theme here, whatever the space’s is: the host’s, in this world.',
    address: '/space/garden',
    observe: ['appearance.currentThemeId', 'appearance.spaceThemePinned'],
    action: 'appearance.setSpaceThemeOverride',
    args: [{ $read: ['appearance.themeOverrideOptions', 1, 'value'] }],
  }),

  // ── vocabulary ────────────────────────────────────────────────────────────
  c({
    id: 'vocabulary.as-ordered',
    contract: 'vocabulary',
    note: 'The states the community arranged come first, in its order; the rest follow by what each counts as, a withdrawn one listed but not offered.',
    world: 'vocabulary',
    address: '/space/garden',
    observe: [...STATES, 'vocabulary.taskStatesStatus'],
  }),
  c({
    id: 'vocabulary.ties-by-slug',
    contract: 'vocabulary',
    note: 'Never arranged, the states go by what each counts as; two that count as the same go by slug, whichever was made first.',
    world: 'unarranged',
    address: '/space/garden',
    observe: ['vocabulary.taskStates'],
  }),
  c({
    id: 'vocabulary.retired-not-offered',
    contract: 'vocabulary',
    note: 'Withdrawing a state keeps it listed, for the work still in it, and stops offering it.',
    world: 'vocabulary',
    address: '/space/garden',
    observe: STATES,
    action: 'ops.core.setTaskStateRetired',
    args: [{ slug: 'doing', retired: true }],
  }),
  c({
    id: 'vocabulary.kinds-as-ordered',
    contract: 'vocabulary',
    note: 'The kinds by what each means, each with the kinds of record it is offered on; a withdrawn one listed but not offered.',
    world: 'vocabulary',
    address: '/space/garden',
    observe: KINDS,
  }),
  c({
    id: 'vocabulary.applies-to-list',
    contract: 'vocabulary',
    note: 'A kind made for some kinds of record lists them; one made for every kind lists none.',
    world: 'vocabulary',
    address: '/space/garden',
    observe: ['vocabulary.involvementKinds'],
    action: 'ops.core.createInvolvementType',
    args: [{ name: 'Shepherd', semantic: 'responsible', appliesTo: ['TaskBlock', 'EventBlock'] }],
  }),
  c({
    id: 'vocabulary.reorder-own',
    contract: 'vocabulary',
    note: 'This person arranging the states reads in the new order before the backend has answered.',
    world: 'vocabulary',
    address: '/space/garden',
    observe: STATES,
    backend: 'held',
    action: 'ops.core.reorderTaskStates',
    args: [{ space: GARDEN, slugs: ['doing', 'todo', 'done'] }],
  }),
  c({
    id: 'vocabulary.peer-rename',
    contract: 'vocabulary',
    note: 'Somebody else renaming a state reaches the space on screen with nobody here doing anything; its slug stays.',
    world: 'vocabulary',
    address: '/space/garden',
    peer: { as: ADA, space: 'garden', action: 'ops.core.updateTaskState', args: [{ slug: 'todo', name: 'Backlog' }] },
    observe: STATES,
  }),
  c({
    id: 'vocabulary.task-flow',
    contract: 'vocabulary',
    note: 'A state asking two people to agree: the host keeps a workflow of the states, under a name of its own.',
    world: 'agreement',
    address: '/space/garden',
    observe: ['vocabulary.taskFlow'],
  }),
  c({
    id: 'vocabulary.no-task-flow',
    contract: 'vocabulary',
    note: 'No state asks for agreement: there is no workflow, and no value.',
    world: 'vocabulary',
    address: '/space/garden',
    observe: ['vocabulary.taskFlow'],
  }),

  // ── entities ──────────────────────────────────────────────────────────────
  c({
    id: 'record-types.as-declared',
    contract: 'record-types',
    note: 'A space that defined nothing: the built-in kinds, every class from where it is declared, and what a pass may write.',
    address: '/space/garden',
    observe: ENTITIES,
  }),
  c({
    id: 'record-types.model-defined',
    contract: 'record-types',
    note: 'A kind the community defined is made first, drawn from its own declaration, and offered to a pass reading a conversation.',
    world: 'modelled',
    address: '/space/garden',
    observe: ENTITIES,
  }),
  c({
    id: 'record-types.vocabulary-change-redraws-status',
    contract: 'record-types',
    note: 'A state the community names is one a task’s status offers at once.',
    world: 'vocabulary',
    address: '/space/garden',
    observe: ['recordTypes.displays'],
    action: 'ops.core.createTaskState',
    args: [{ space: GARDEN, name: 'Shipped', semantic: 'done' }],
  }),

  // ── workflows ─────────────────────────────────────────────────────────────
  c({
    id: 'workflows.listed',
    contract: 'workflows',
    note: 'Every workflow the space has, one put away included; the records going through each one not put away, where each stands, and what is waiting on it.',
    world: 'workflows',
    address: '/space/garden',
    observe: [
      'workflows.workflowsAvailable',
      'workflows.list',
      'workflows.listStatus',
      'workflows.runs',
      'workflows.byRecord',
      'workflows.details',
    ],
  }),
  c({
    id: 'workflows.capabilities',
    contract: 'workflows',
    note: 'What the backend holding the space can enforce, and how.',
    world: 'workflows',
    address: '/space/garden',
    observe: ['workflows.capabilities'],
  }),
  c({
    id: 'workflows.start',
    contract: 'workflows',
    note: 'Starting a record on a workflow puts it at the first step.',
    world: 'workflows',
    address: '/space/garden',
    observe: ['workflows.runs', 'workflows.byRecord'],
    action: 'workflows.start',
    args: ['review', T2],
  }),
  c({
    id: 'workflows.move-moved',
    contract: 'workflows',
    note: 'A move nothing has to agree to happens, and the call answers that it moved.',
    world: 'workflows',
    address: '/space/garden',
    observe: ['workflows.runs', 'workflows.byRecord'],
    action: 'workflows.move',
    args: ['review', T1, 'published'],
  }),
  c({
    id: 'workflows.move-waiting',
    contract: 'workflows',
    note: 'A move into a step two people have to agree to waits on the second, and the call answers that it is waiting.',
    world: 'workflows',
    address: '/space/garden',
    observe: ['workflows.runs', 'workflows.byRecord'],
    action: 'workflows.move',
    args: ['signoff', T3, 'agreed'],
  }),
  c({
    id: 'workflows.agree-is-move',
    contract: 'workflows',
    note: 'Agreeing with a move somebody else asked for is asking for the same move: the second ask makes it happen.',
    world: 'workflows',
    address: '/space/garden',
    observe: ['workflows.runs', 'workflows.byRecord'],
    action: 'workflows.move',
    args: ['signoff', T2, 'agreed'],
  }),
  c({
    id: 'workflows.reject',
    contract: 'workflows',
    note: 'Voting against a move somebody else asked for is recorded beside their ask, and the move still waits.',
    world: 'workflows',
    address: '/space/garden',
    observe: ['workflows.runs', 'workflows.byRecord'],
    action: 'workflows.reject',
    args: ['signoff', T2, 'agreed'],
  }),
  c({
    id: 'workflows.abstain',
    contract: 'workflows',
    note: 'Abstaining on a move somebody else asked for is neither for nor against it: the move still waits.',
    world: 'workflows',
    address: '/space/garden',
    observe: ['workflows.runs', 'workflows.byRecord'],
    action: 'workflows.abstain',
    args: ['signoff', T2, 'agreed'],
  }),
  c({
    id: 'workflows.withdraw',
    contract: 'workflows',
    note: 'Taking back this person’s own ask leaves nothing waiting on the record.',
    world: 'workflows',
    address: '/space/garden',
    observe: ['workflows.runs', 'workflows.byRecord'],
    action: 'workflows.withdraw',
    args: ['signoff', T1],
  }),
  c({
    id: 'workflows.history',
    contract: 'workflows',
    note: 'A record’s moves, read when asked for, under its workflow: from where to where, and who agreed.',
    world: 'workflows',
    address: '/space/garden',
    observe: ['workflows.moves'],
    action: 'workflows.loadMoves',
    args: ['review', T3],
  }),
  c({
    id: 'workflows.active',
    contract: 'workflows',
    note: 'What is going on: every record still going through a workflow, across all of them, each where it stands.',
    world: 'workflows',
    address: '/space/garden',
    observe: ['workflows.active'],
  }),
  c({
    id: 'workflows.save-new',
    contract: 'workflows',
    note: 'Whoever administers the space saves a new workflow: it is listed, and drawn from its definition.',
    world: 'workflows',
    address: '/space/garden',
    observe: ['workflows.list', 'workflows.details'],
    action: 'workflows.save',
    args: [
      {
        name: 'Checks',
        entities: ['TaskBlock'],
        states: [{ name: 'open' }, { name: 'checked' }],
        transitions: [{ from: 'open', to: 'checked' }],
      },
      true,
    ],
  }),
  c({
    id: 'workflows.remove',
    contract: 'workflows',
    note: 'Whoever administers the space removes a workflow nothing is going through.',
    world: 'workflows',
    address: '/space/garden',
    setup: [
      {
        action: 'workflows.save',
        args: [
          {
            name: 'Checks',
            entities: ['TaskBlock'],
            states: [{ name: 'open' }, { name: 'checked' }],
            transitions: [{ from: 'open', to: 'checked' }],
          },
          true,
        ],
      },
    ],
    observe: ['workflows.list'],
    action: 'workflows.remove',
    args: ['Checks'],
  }),
  c({
    id: 'workflows.task-flow-in-runs',
    contract: 'workflows',
    note: 'A task asked into a state two people have to agree to goes through the workflow the host keeps from the space’s states, which is in the runs and the record’s workflows like any other.',
    world: 'task-flow',
    address: '/space/garden',
    observe: ['workflows.runs', 'workflows.byRecord'],
    action: 'workflows.move',
    args: [{ $read: ['vocabulary.taskFlow'] }, T1, 'done'],
  }),

  // ── shell ─────────────────────────────────────────────────────────────────
  c({
    id: 'shell.open-settings',
    contract: 'shell',
    note: 'Opening the host’s settings puts them above everything.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.activeView'],
    action: 'shell.openView',
    args: ['settings'],
  }),
  c({
    id: 'shell.open-view-at-page',
    contract: 'shell',
    note: 'A view opened at one of its pages is up at once; where inside it stands is what its router reports, never the ask itself.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.activeView', 'shell.viewPath'],
    action: 'shell.openView',
    args: ['settings', '/appearance'],
  }),
  c({
    id: 'shell.open-own-page',
    contract: 'shell',
    note: 'One of the app’s own pages opens by its id.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.activeView'],
    action: 'shell.openView',
    args: ['guide--welcome'],
  }),
  c({
    id: 'shell.close-view',
    contract: 'shell',
    note: 'Closing the view above everything leaves none.',
    world: 'app',
    address: '/space/garden',
    setup: [{ action: 'shell.openView', args: ['profile'] }],
    observe: ['shell.activeView'],
    action: 'shell.closeView',
    args: [],
  }),
  c({
    id: 'shell.unknown-view-opens-nothing',
    contract: 'shell',
    note: 'An id that is neither one of the host’s views nor one of the app’s pages opens nothing.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.activeView'],
    action: 'shell.openView',
    args: ['nowhere'],
  }),
  c({
    id: 'shell.space-settings-section',
    contract: 'shell',
    note: 'The space’s settings open at a section, about one thing in it.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.spaceSettingsOpen'],
    action: 'shell.openSpaceSettings',
    args: ['workflows', 'review'],
  }),
  c({
    id: 'shell.unknown-section-opens-top',
    contract: 'shell',
    note: 'A section the host does not have still opens the panel, at its top section.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.spaceSettingsOpen'],
    action: 'shell.openSpaceSettings',
    args: ['nowhere'],
  }),
  c({
    id: 'shell.close-space-settings',
    contract: 'shell',
    note: 'Closing the space’s settings.',
    world: 'app',
    address: '/space/garden',
    setup: [{ action: 'shell.openSpaceSettings', args: [] }],
    observe: ['shell.spaceSettingsOpen'],
    action: 'shell.closeSpaceSettings',
    args: [],
  }),
  c({
    id: 'shell.open-app-settings',
    contract: 'shell',
    note: 'The person’s settings open as a panel beside the space, at a page.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.appSettingsOpen', 'shell.appSettingsPath'],
    action: 'shell.openAppSettings',
    args: ['/appearance'],
  }),
  c({
    id: 'shell.toggle-app-settings',
    contract: 'shell',
    note: 'A launcher opens the settings panel where it is closed.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.appSettingsOpen'],
    action: 'shell.toggleAppSettings',
    args: [],
  }),
  c({
    id: 'shell.close-app-settings',
    contract: 'shell',
    note: 'Closing the settings panel.',
    world: 'app',
    address: '/space/garden',
    setup: [{ action: 'shell.openAppSettings', args: [] }],
    observe: ['shell.appSettingsOpen'],
    action: 'shell.closeAppSettings',
    args: [],
  }),
  c({
    id: 'shell.open-assistant',
    contract: 'shell',
    note: 'Opening the assistant.',
    world: 'assisted',
    address: '/space/garden',
    observe: ['shell.assistantOpen'],
    action: 'shell.openAssistant',
    args: [],
  }),
  c({
    id: 'shell.open-assistant-with',
    contract: 'shell',
    note: 'Opening the assistant with words in its field: it opens, and nothing is sent.',
    world: 'assisted',
    address: '/space/garden',
    observe: ['shell.assistantOpen'],
    action: 'shell.openAssistantWith',
    args: ['What changed this week?'],
  }),
  c({
    id: 'shell.close-assistant',
    contract: 'shell',
    note: 'Closing the assistant.',
    world: 'assisted',
    address: '/space/garden',
    setup: [{ action: 'shell.openAssistant', args: [] }],
    observe: ['shell.assistantOpen'],
    action: 'shell.closeAssistant',
    args: [],
  }),
  c({
    id: 'shell.toggle-assistant',
    contract: 'shell',
    note: 'The way into the assistant: open when closed.',
    world: 'assisted',
    address: '/space/garden',
    observe: ['shell.assistantOpen'],
    action: 'shell.toggleAssistant',
    args: [],
  }),
  c({
    id: 'shell.assistant-nothing-unseen',
    contract: 'shell',
    note: 'With no conversation holding anything unseen, there is no mark for the way in or for any place.',
    world: 'assisted',
    address: '/space/garden',
    observe: ['shell.assistantNotice', 'shell.assistantNotices'],
    action: 'shell.openAssistant',
    args: [],
  }),
  c({
    id: 'shell.open-create-space',
    contract: 'shell',
    note: 'Asking for the host’s dialog for a new space makes no space and changes nothing a template reads.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.activeView', 'shell.spaces'],
    action: 'shell.openCreateSpace',
    args: [],
  }),
  c({
    id: 'shell.open-join-space',
    contract: 'shell',
    note: 'Asking for the host’s dialog for joining a space, holding an address, joins nothing.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.activeView', 'shell.spaces'],
    action: 'shell.openJoinSpace',
    args: ['neighbourhood://example-meadow'],
  }),
  c({
    id: 'shell.holarchy-lists-the-spaces',
    contract: 'shell',
    note: 'The graph of the person’s spaces has a place for each space they hold, and names the one on screen.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.holarchy', 'shell.spaces'],
    action: 'shell.closeView',
    args: [],
  }),
  c({
    id: 'shell.enter-space',
    contract: 'shell',
    note: 'Going into a space after the zoom changes the address to it and leaves no space entering.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.holarchy', 'navigation.segments'],
    action: 'shell.enterSpace',
    args: ['orchard'],
  }),
  c({
    id: 'shell.show-holarchy',
    contract: 'shell',
    note: 'Showing the holarchy from the space on screen names no space going in, and changes no address.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.holarchy', 'navigation.segments'],
    action: 'shell.showHolarchy',
    args: [],
  }),
  c({
    id: 'shell.open-model-editor',
    contract: 'shell',
    note: 'Asking for the host’s model editor makes, changes and removes no model.',
    world: 'modelled',
    address: '/space/garden',
    observe: ['shell.activeView', 'recordTypes.spaceDefined'],
    action: 'shell.openRecordTypeEditor',
    args: [{ $read: ['recordTypes.spaceDefined', 0, 'id'] }],
  }),
  c({
    id: 'shell.open-model-hints',
    contract: 'shell',
    note: 'Asking for the host’s AI hints dialog changes no model.',
    world: 'modelled',
    address: '/space/garden',
    observe: ['shell.activeView', 'recordTypes.spaceDefined', 'recordTypes.hintable'],
    action: 'shell.openRecordTypeHints',
    args: ['TaskBlock'],
  }),
  c({
    id: 'shell.delete-model',
    contract: 'shell',
    note: 'A model the person agrees to delete leaves the community’s own.',
    world: 'prunes',
    address: '/space/garden',
    observe: ['recordTypes.spaceDefined'],
    action: 'shell.deleteRecordType',
    args: [{ $read: ['recordTypes.spaceDefined', 0, 'id'] }],
  }),
  c({
    id: 'shell.set-model-adoption',
    contract: 'shell',
    note: 'A kind set to be added by itself says so in its declaration; the rest of it stays as it was.',
    world: 'modelled',
    address: '/space/garden',
    observe: ['recordTypes.spaceDefined', 'recordTypes.declared'],
    action: 'shell.updateRecordType',
    args: [{ $read: ['recordTypes.spaceDefined', 0, 'id'] }, { adoption: 'auto' }],
  }),
  c({
    id: 'shell.launchers-as-joined',
    contract: 'shell',
    note: 'A launcher for each panel a module available here asks one for, then the launchers it declares of its own.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.moduleLaunchers'],
  }),
  c({
    id: 'shell.launch-module',
    contract: 'shell',
    note: 'Pressing a panel’s launcher opens the panel, and the launcher says so.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.moduleLaunchers'],
    action: 'shell.launchModule',
    args: ['sketch:pad'],
  }),
  c({
    id: 'shell.spaces-order',
    contract: 'shell',
    note: 'The person’s spaces in the order they keep them, then the one their order does not name yet.',
    world: 'ordered',
    address: '/space/garden',
    observe: ['shell.spaces'],
  }),
  c({
    id: 'shell.spaces-kinds',
    contract: 'shell',
    note: 'A space everybody may join comes first, known by its id alone; then shared and personal spaces, and a dataset that is not a space yet.',
    world: 'kinds',
    address: '/space/garden',
    observe: ['shell.spaces'],
  }),
  c({
    id: 'shell.no-invites-in-rows',
    contract: 'shell',
    note: 'No row carries a way into its space from outside, shared spaces included: a template drawing the list is never handed every space’s link.',
    address: '/space/garden',
    observe: ['shell.spaces'],
  }),
  // ── additions ─────────────────────────────────────────────────────────────
  c({
    id: 'navigation.join-asks-first',
    contract: 'navigation',
    note: 'A template asking to join a space waits on the host’s prompt; refused, nothing changes and nothing happens.',
    world: 'declines',
    address: '/space/garden',
    observe: [...ADDRESS, 'navigation.spacePath', 'shell.spaces'],
    action: 'navigation.joinSpace',
    args: ['inmemory://orchard'],
  }),
  c({
    id: 'navigation.join-agreed',
    contract: 'navigation',
    note: 'Agreed to, joining a space the person holds already goes to it, as navigateToSpace would; going to one of its pages is the template’s next call.',
    world: 'accepts',
    address: '/space/garden',
    observe: [...ADDRESS, 'navigation.spacePath', 'shell.spaces'],
    action: 'navigation.joinSpace',
    args: ['inmemory://orchard'],
  }),
  c({
    id: 'view-state.hold-reaction-order',
    contract: 'view-state',
    note: 'An order held for a record’s reactions reads back as held, at once.',
    address: '/space/garden',
    observe: ['viewState.reactionOrders'],
    action: 'viewState.holdReactionOrder',
    args: ['urn:example:post', ['urn:example:vote', 'urn:example:like']],
  }),
  c({
    id: 'view-state.reaction-orders-leave-with-the-address',
    contract: 'view-state',
    note: 'Every held order goes when the address changes: a record looked at again is drawn by use.',
    address: '/space/garden',
    setup: [{ action: 'viewState.holdReactionOrder', args: ['urn:example:post', ['urn:example:like']] }],
    observe: ['viewState.reactionOrders'],
    action: 'navigation.setParam',
    args: ['card', 'urn:example:other'],
  }),
  c({
    id: 'identity.mark-read',
    contract: 'identity',
    note: 'This person reading a node of the space on screen moves its marker there.',
    address: '/space/garden',
    observe: ['identity.readMarkers'],
    action: 'identity.markRead',
    args: ['urn:example:garden-plan'],
  }),
  c({
    id: 'identity.update-own-profile',
    contract: 'identity',
    note: 'This person changing what they say about themselves changes the fields given and no others.',
    address: '/space/garden',
    observe: ['identity.ownProfile'],
    action: 'identity.updateOwnProfile',
    args: [{ handle: 'mae.r', bio: 'Keeps bees.' }],
  }),
  c({
    id: 'identity.set-own-profile-image',
    contract: 'identity',
    note: 'This person choosing a picture of themselves sets it.',
    address: '/space/garden',
    observe: ['identity.ownProfile'],
    action: 'identity.setOwnProfileImage',
    args: [
      'avatar',
      {
        $file: {
          name: 'me.png',
          type: 'image/png',
          base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        },
      },
    ],
  }),
  c({
    id: 'identity.remove-own-profile-image',
    contract: 'identity',
    note: 'This person taking their picture away leaves none.',
    address: '/space/garden',
    setup: [
      {
        action: 'identity.setOwnProfileImage',
        args: [
          'avatar',
          {
            $file: {
              name: 'me.png',
              type: 'image/png',
              base64:
                'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
            },
          },
        ],
      },
    ],
    observe: ['identity.ownProfile'],
    action: 'identity.setOwnProfileImage',
    args: ['avatar', null],
  }),
  c({
    id: 'identity.update-own-location',
    contract: 'identity',
    note: 'This person saying where they are.',
    address: '/space/garden',
    observe: ['identity.ownProfile'],
    action: 'identity.updateOwnLocation',
    args: [{ latitude: 51.5, longitude: -0.12, city: 'London', country: 'United Kingdom' }],
  }),
  c({
    id: 'space-settings.policy',
    contract: 'space-settings',
    note: 'The policy of the space on screen as this person reads it: the rules, and the roles they hold.',
    address: '/space/garden',
    observe: ['spaceSettings.policy'],
  }),
  c({
    id: 'space-settings.wirings',
    contract: 'space-settings',
    note: 'Which roles fill each installed app’s slots in the space on screen: none here, since no app in it declares any.',
    address: '/space/garden',
    observe: ['spaceSettings.wirings'],
  }),
  ...(
    [
      ['made-no-admins', 'Whoever made the space administers it while nobody holds admin.'],
      ['made-another-admins', 'Whoever made the space does not administer it once somebody else holds admin.'],
      [
        'member-open',
        'A member under the open rules, who did not make the space and holds no admin, does not administer it.',
      ],
      ['admin-revoked', 'A member whose admin was taken away does not administer it, while somebody else holds admin.'],
      ['admin-frozen', 'An admin administers the space under rules nobody may change.'],
      [
        'admin-not-council',
        'An admin administers the space where changing the rules is given to another role they do not hold.',
      ],
      [
        'council-not-admin',
        'Holding the role that may change the rules is not administering the space: only admin is.',
      ],
      [
        'admin-newer-rules',
        'An admin administers the space under rules written in a newer format than the host reads.',
      ],
    ] as const
  ).map(([world, note]) =>
    c({
      id: `space-settings.administer.${world}`,
      contract: 'space-settings',
      note,
      world,
      address: '/space/garden',
      observe: ['spaceSettings.canAdministerCurrentSpace'],
    }),
  ),
  c({
    id: 'space-settings.administer.personal',
    contract: 'space-settings',
    note: 'A personal space is administered by the person whose it is.',
    address: '/space/notebook',
    observe: ['spaceSettings.canAdministerCurrentSpace'],
  }),
  c({
    id: 'shell.open-chat',
    contract: 'shell',
    note: 'Asking for the assistant, with words for the person to send, changes nothing a template reads: the words wait in the composer.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.activeView'],
    action: 'shell.openChat',
    args: [{ prefill: 'What is planted where?' }],
  }),
  c({
    id: 'shell.start-fork',
    contract: 'shell',
    note: 'Asking for the host’s dialog for a copy of the template on screen copies nothing.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.activeView'],
    action: 'shell.startFork',
    args: [],
  }),
  c({
    id: 'shell.start-fresh',
    contract: 'shell',
    note: 'Asking for the host’s dialog for a new template makes nothing.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.activeView'],
    action: 'shell.startFresh',
    args: [],
  }),
  c({
    id: 'shell.start-view',
    contract: 'shell',
    note: 'Asking for the host’s dialog for a new view for a slot makes nothing.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.activeView'],
    action: 'shell.startView',
    args: [{ id: 'flow', label: 'Flow', accepts: { subject: 'record', entity: 'Workflow' } }],
  }),
  c({
    id: 'shell.edit-view',
    contract: 'shell',
    note: 'Asking to edit a view the space does not have opens nothing, and changes nothing a template reads.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.activeView'],
    action: 'shell.editView',
    args: ['no-such-view'],
  }),
  c({
    id: 'shell.enter-template-editing',
    contract: 'shell',
    note: 'Asking to edit a copy of the template on screen opens the host’s dialog for one, and changes nothing a template reads.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.activeView'],
    action: 'shell.enterTemplateEditing',
    args: ['fork'],
  }),
  c({
    id: 'shell.enter-theme-editing',
    contract: 'shell',
    note: 'Opening the host’s theme editor changes nothing a template reads.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.activeView'],
    action: 'shell.enterThemeEditing',
    args: [],
  }),
  c({
    id: 'shell.start-theme-fork',
    contract: 'shell',
    note: 'Asking for the host’s dialog for a new theme makes nothing.',
    world: 'app',
    address: '/space/garden',
    observe: ['shell.activeView'],
    action: 'shell.startThemeFork',
    args: [],
  }),
  c({
    id: 'shell.reorder-spaces',
    contract: 'shell',
    note: 'The person puts their spaces in an order of their own: the list follows it.',
    address: '/space/garden',
    observe: ['shell.spaces'],
    action: 'shell.reorderSpaces',
    args: [['notebook', 'orchard', 'garden']],
  }),
  c({
    id: 'shell.spaces.unread-space-null',
    contract: 'shell',
    note: 'Whether the person administers a shared space whose rules the host has not read yet is not known: `canAdminister` is null on its row, and a boolean on the row of the space on screen.',
    address: '/space/garden',
    observe: ['shell.spaces'],
  }),
  c({
    id: 'appearance.brand',
    contract: 'appearance',
    note: 'The app in use, as it names and draws itself: which app that is is the host’s, so the case pins what a brand holds.',
    address: '/space/garden',
    observe: ['appearance.brand'],
  }),
  c({
    id: 'appearance.theme-mode',
    contract: 'appearance',
    note: 'Choosing the dark side of themes, read at once.',
    world: 'settled',
    address: '/space/garden',
    observe: ['appearance.themeMode'],
    action: 'appearance.setThemeMode',
    args: ['dark'],
  }),

  // ── history ───────────────────────────────────────────────────────────────
  c({
    id: 'history.undo-move',
    contract: 'history',
    note: 'Undoing a card moved under the canvas’s key: the move can be redone, and nothing is left to undo.',
    world: 'canvas',
    address: '/space/garden',
    setup: [move(CARD_A, 40, 'move card')],
    observe: ['history.of'],
    action: 'history.undo',
    args: [`canvas:${CANVAS}`],
  }),
  c({
    id: 'history.undo-skips-whole-entry-on-peer-change',
    contract: 'history',
    note: 'Two cards moved as one act, and somebody moves one of them since: undo drops the whole act, puts nothing back, and leaves the act before it where it was.',
    world: 'canvas',
    address: '/space/garden',
    setup: [
      move(CARD_B, 10, 'move card'),
      {
        action: 'ops.core.rankCards',
        args: [
          {
            ranks: [
              { placement: CARD_A, rank: 1 },
              { placement: CARD_B, rank: 2 },
            ],
          },
          { history: `canvas:${CANVAS}`, label: 'arrange 2 cards' },
        ],
      },
    ],
    peer: {
      as: ADA,
      space: 'garden',
      action: 'ops.core.editRecord',
      args: [{ entity: 'Placement', id: CARD_A, fields: { rank: 5 } }],
    },
    observe: ['history.of'],
    action: 'history.undo',
    args: [`canvas:${CANVAS}`],
  }),
  c({
    id: 'history.redo-after-undo',
    contract: 'history',
    note: 'Redoing what was just undone: it can be undone again.',
    world: 'canvas',
    address: '/space/garden',
    setup: [move(CARD_A, 40, 'move card'), { action: 'history.undo', args: [`canvas:${CANVAS}`] }],
    observe: ['history.of'],
    action: 'history.redo',
    args: [`canvas:${CANVAS}`],
  }),
  c({
    id: 'history.delete-clears',
    contract: 'history',
    note: 'A delete under the key that nothing can put back forgets the key: an older act may name what is gone.',
    world: 'canvas',
    address: '/space/garden',
    setup: [move(CARD_A, 40, 'move card')],
    observe: ['history.of'],
    action: 'ops.core.deleteRecords',
    args: [{ records: [{ entity: 'Placement', id: CARD_B }] }, { history: `canvas:${CANVAS}` }],
  }),
  c({
    id: 'history.keys-are-per-template',
    contract: 'history',
    note: 'Another template on screen in the same space reads none of the first one’s keys.',
    world: 'canvas',
    address: '/space/garden',
    setup: [move(CARD_A, 40, 'move card')],
    observe: ['history.of'],
    action: 'appearance.switchTemplate',
    args: [{ $read: ['appearance.switcherGroups', 0, 'items', 0, 'id'] }],
  }),
];

/** The record types the worlds hold. */
export function contractWorldEntities(worlds: Record<string, ContractWorld> = CONTRACT_WORLDS): string[] {
  const names = new Set<string>();
  for (const world of Object.values(worlds)) {
    for (const record of [...(world.own ?? []), ...(world.spaces ?? []).flatMap((s) => s.records ?? [])])
      names.add(record.entity);
  }
  return [...names].sort();
}
