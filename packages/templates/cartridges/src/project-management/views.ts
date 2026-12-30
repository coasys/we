import { bundlePieceId, type SchemaNode, type SchemaProp, type TemplateSchema } from '@we/schema-shared';
import {
  boardCardFrame,
  type BoardCardState,
  emptyState,
  field,
  flowBoardArgs,
  formModal,
  landmarkNamed,
  LANDMARKS_LOADED,
  landmarksQuery,
  taskBoard,
  taskBoardLoading,
} from '@we/template-kit';

import { BUNDLE_ID } from './id.ts';
import { FLOW, STEPS } from './model.ts';

/**
 * Project management's views: three lists — the goals outline, the backlog, the board — and a page for
 * one record of each kind: a goal and a work item.
 *
 * They read the two record types of the bundle — `StateOfAffair`, the goal, and `WorkItem` — and its
 * `Work` flow. A goal's parts hang under it by the same containment every record has (`partOf`), so
 * the tree needs no relation of its own: a state of affairs sits under a state of affairs, a work item
 * under one, and a work item is always a leaf.
 *
 * The three lists are views of the `plan` slot, which draws the space (`meta.draws`): the sidebar lists
 * them under the bundle's row, and pressing one shows it there (`view-plan`).
 *
 * The two record pages draw a record of their shape and nothing else (`meta.draws`). The record page
 * (`/record/WorkItem?id=`) and the inspector hand them the record as `subject`, and they read only
 * `subject.id`, never the address. A list opens one with `navigation.navigate` to the record's own
 * address, so the record can be shared and Back returns to the list. The sidebar lists each under its
 * shape in Social DNA. See docs/architecture/views.md.
 *
 * The grammar has no recursion, so the outline is drawn to `DEPTH` levels of goals, written out once
 * by `goalLevel`. Five levels is deeper than a plan is usually read; a host source that hands the
 * views the tree already flattened would remove the limit.
 */

const GOALS = 'local.goals';
const ITEMS = 'local.items';
const DEPTH = 5;

/** The slot the views are drawn in, and where each view's id lands once the bundle is here. */
export const PLAN_SLOT = 'plan';
const viewId = (piece: string) => bundlePieceId(BUNDLE_ID, piece);

/** Each page reads every goal and work item once; the rest is expressions over those two lists. */
const PLAN_QUERIES = {
  goals: { entity: 'StateOfAffair', dataset: '$currentDataset', include: { partOf: true }, limit: 500 },
  items: { entity: 'WorkItem', dataset: '$currentDataset', include: { partOf: true }, limit: 1000 },
};

const text = (
  value: SchemaNode['children'] extends (infer C)[] | undefined ? C : never,
  props: Record<string, SchemaProp> = {},
): SchemaNode => ({
  type: 'we-text',
  props,
  children: [value],
});
const muted = (value: Parameters<typeof text>[0], props: Record<string, SchemaProp> = {}) =>
  text(value, { variant: 'footnote', color: 'text-muted', ...props });
const icon = (name: SchemaProp, props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-icon',
  props: { name, ...props },
});
const show = (condition: string, then: SchemaNode, otherwise?: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: { $: condition }, then, ...(otherwise ? { else: otherwise } : {}) },
});
const each = (items: string, as: string, children: SchemaNode[]): SchemaNode => ({
  type: '$each',
  props: { items: { $: items }, as },
  children,
});

// ─── The tree, read from the two flat lists ─────────────────────────────────────────────────────

/**
 * The goals above a record, nearest first, up to `DEPTH`. `start` is an expression for the id of the
 * record's container. There is no recursion in an expression, so each level is looked up from the one
 * before; one that does not exist is dropped.
 */
const ancestors = (start: string): string => {
  const names = Array.from({ length: DEPTH }, (_, k) => `a${k}`);
  let inner = `[${names.join(', ')}].filter(g, g.id)`;
  for (let k = DEPTH - 1; k >= 0; k--) {
    const id = k === 0 ? start : `a${k - 1}.partOf.id`;
    inner = `[${id} ? find(${GOALS}, { id: ${id} }) : {}].map(a${k}, ${inner})[0]`;
  }
  return `(${inner})`;
};

/** Where a work item stands in the Work flow. */
const stepOf = (item: string) => `find(workflows.runs['${FLOW}'], { record: ${item}.id }).state`;
const NO_STEP = (item: string) => `(${stepOf(item)} ? ${stepOf(item)} : 'Backlog')`;

/** The work items anywhere below a goal. */
const under = (goal: string) => `${ITEMS}.filter(w, ${goal}.id in ${ancestors('w.partOf.id')}.map(a, a.id))`;
const underDone = (goal: string) =>
  `${ITEMS}.filter(w, ${goal}.id in ${ancestors('w.partOf.id')}.map(a, a.id) && ${NO_STEP('w')} == 'Done')`;

/** "Launch the open beta › Identity works on every device", for the goal path of a work item. */
const pathOf = (item: string) => `join(reverse(${ancestors(`${item}.partOf.id`)}).map(g, g.title), ' › ')`;

// ─── Small parts ────────────────────────────────────────────────────────────────────────────────

const PRIORITY_TONE = `{ urgent: 'danger', high: 'warning', medium: 'accent', low: 'neutral' }`;

/** "#12": the last part of a link's address, whatever the host. */
const linkNumber = (item: string) => `'#' + last(split(${item}.link, '/'))`;

/**
 * A work item's link as a chip: "#12". The same whether it is a GitHub issue or pull request, a GitLab
 * merge request or any other host's page. Nothing without a link.
 */
const linkChip = (item: string): SchemaNode =>
  show(`${item}.link`, {
    type: 'we-link',
    props: { href: { $: `${item}.link` }, target: '_blank', rel: 'noreferrer', flexShrink: 0 },
    children: [
      {
        type: 'we-badge',
        props: { tone: 'neutral', size: 'xs' },
        children: [{ $: linkNumber(item) }],
      },
    ],
  });

/** Urgent and high are the ones worth a mark; `always` is for the page that is about the one item. */
const priorityBadge = (item: string, always = false): SchemaNode =>
  show(always ? `${item}.priority` : `${item}.priority in ['urgent', 'high']`, {
    type: 'we-badge',
    props: { tone: { $: `${PRIORITY_TONE}[${item}.priority]` }, size: 'xs' },
    children: [{ $: `${item}.priority` }],
  });

const sizeBadge = (item: string): SchemaNode =>
  show(`${item}.size`, {
    type: 'we-badge',
    props: { tone: 'neutral', size: 'xs', variant: 'outline' },
    children: [{ $: `${item}.size` }],
  });

/** Who has it: an avatar, and the name where there is room. */
const owner = (item: string, withName = true): SchemaNode =>
  show(
    `${item}.owner`,
    {
      type: 'Row',
      props: { gap: '100', ay: 'center', flexShrink: 0 },
      children: [
        { type: 'we-avatar', props: { initials: { $: `${item}.owner` }, size: 'xs' } },
        ...(withName ? [muted({ $: `${item}.owner` })] : []),
      ],
    },
    withName ? muted('No owner', { color: 'text-faint' }) : { type: 'Row', props: { flexShrink: 0 } },
  );

/** "12-17": the day, without the year, where space is short. */
const dueShort = (item: string): SchemaNode =>
  show(`${item}.due`, {
    type: 'Row',
    props: { gap: '100', ay: 'center', flexShrink: 0 },
    children: [
      icon('calendar-blank', { size: 'sm', color: 'text-faint' }),
      muted({ $: `join(slice(split(${item}.due, '-'), 1), '-')` }),
    ],
  });

const stepBadge = (item: string): SchemaNode => ({
  type: 'we-badge',
  props: {
    tone: { $: `${NO_STEP(item)} == 'Done' ? 'success' : (${NO_STEP(item)} == 'Backlog' ? 'neutral' : 'accent')` },
    size: 'xs',
  },
  children: [{ $: NO_STEP(item) }],
});

/**
 * Open a record at the address it already has: `~/record/<Entity>?id=`. The record page draws the view
 * that draws the entity. A new history entry is made, so Back returns to the list.
 */
const openRecord = (entity: string, record: string): SchemaProp => ({
  $invoke: 'navigation.navigate',
  args: [`~/record/${entity}`, { $: `{ query: { id: ${record}.id } }` }],
});

/** Open a work item at its own address. */
const openItem = (item: string): SchemaProp => openRecord('WorkItem', item);

/** Open a goal at its own address. */
const openGoal = (goal: string): SchemaProp => openRecord('StateOfAffair', goal);

/** Show another of the four views in the plan slot. */
const showPlanView = (piece: string): SchemaProp => ({
  $invoke: 'navigation.setParam',
  args: [`view-${PLAN_SLOT}`, viewId(piece)],
});

/** "3 of 7 done" and a bar, for the work items under a goal. Nothing for a goal with none yet. */
const progress = (goal: string): SchemaNode =>
  show(
    `count(${under(goal)}) > 0`,
    {
      type: 'Row',
      props: { gap: '200', ay: 'center', flexShrink: 0 },
      children: [
        muted({ $: `count(${underDone(goal)}) + ' of ' + count(${under(goal)}) + ' done'` }),
        {
          type: 'we-progress-bar',
          props: {
            value: { $: `count(${underDone(goal)})` },
            max: { $: `count(${under(goal)})` },
            size: 'sm',
            width: '120px',
          },
        },
      ],
    },
    muted('No work yet', { color: 'text-faint' }),
  );

// ─── The bar, and the tabs that join the three pages ────────────────────────────────────────────

const PAGES = [
  { piece: 'goals', label: 'Goals', icon: 'tree-structure' },
  { piece: 'backlog', label: 'Backlog', icon: 'list-numbers' },
  { piece: 'board', label: 'Board', icon: 'kanban' },
] as const;

/** The three that list work, as tabs; the work item is reached from one of them. */
const tabs = (): SchemaNode => ({
  type: 'Row',
  props: { gap: '100', px: '500', pt: '200' },
  children: PAGES.map((page) => ({
    type: 'we-button',
    props: {
      variant: { $: `navigation.params['view-${PLAN_SLOT}'] == '${viewId(page.piece)}' ? 'soft' : 'ghost'` },
      size: 'sm',
      onClick: showPlanView(page.piece),
    },
    children: [icon(page.icon), page.label],
  })),
});

/**
 * What every view says about itself. A list draws the space, in the plan slot alone: the other parts
 * that show the space do not offer it. A page for one record draws that record and nothing else, and
 * suits a page and the inspector.
 */
const planMeta = (
  name: string,
  description: string,
  iconName: string,
  /** For a page about one record: the entity it draws. */
  record?: string,
  /** What the page needs beyond what every view here does: the board's operations, say. */
  more: NonNullable<TemplateSchema['meta']>['requires'] = {},
): TemplateSchema['meta'] => ({
  name,
  description,
  icon: iconName,
  role: 'view',
  draws: record ? [{ subject: 'record' as const, entity: record }] : [{ subject: 'space' as const, slot: PLAN_SLOT }],
  ...(record ? { contexts: ['page' as const, 'panel' as const] } : {}),
  requires: {
    ...more,
    catalogs: { core: '^1', ...more.catalogs },
    contracts: { 'record-types': '^0.7', navigation: '^0.5', workflows: '^0.6', ...more.contracts },
  },
});

/**
 * What the board needs beyond the other lists: the operations that make and arrange a board, the
 * records it is made of, and what its columns and cards read.
 */
const BOARD_REQUIRES: NonNullable<TemplateSchema['meta']>['requires'] = {
  recordTypes: {
    CollectionBlock: 'we://CollectionBlock',
    Involvement: 'we://Involvement',
    SpaceLandmark: 'we://SpaceLandmark',
  },
  operations: {
    'core.addBoardColumn': 'we://operations/addBoardColumn',
    'core.arrangeColumn': 'we://operations/arrangeColumn',
    'core.makeSpaceBoard': 'we://operations/makeSpaceBoard',
    'core.moveCard': 'we://operations/moveCard',
    'core.removeBoardColumn': 'we://operations/removeBoardColumn',
    'core.renameBoardColumn': 'we://operations/renameBoardColumn',
    'core.reorderBoardColumns': 'we://operations/reorderBoardColumns',
  },
  contracts: { identity: '^0.5', 'space-settings': '^0.6', vocabulary: '^0.2' },
  functions: { boards: '^0.1' },
  // The board can put away what a call's interpretation made and nobody has kept, where calls are.
  optionalModules: { transcribe: '*' },
};

const planPage = (opts: {
  piece: string;
  title: string;
  description: string;
  iconName: string;
  body: SchemaNode[];
  localState?: SchemaNode['$localState'];
  /** The body fills the page edge to edge and scrolls itself, as a board does. */
  fill?: boolean;
  /** Reads beyond the goals and work items. */
  queries?: SchemaNode['$queries'];
  requires?: NonNullable<TemplateSchema['meta']>['requires'];
}): TemplateSchema & { id: string } => ({
  schemaVersion: 2,
  id: opts.piece,
  meta: planMeta(opts.title, opts.description, opts.iconName, undefined, opts.requires),
  type: 'Column',
  props: { width: '100%', height: '100%' },
  $queries: { ...PLAN_QUERIES, ...opts.queries },
  ...(opts.localState ? { $localState: opts.localState } : {}),
  children: [
    tabs(),
    {
      type: 'Column',
      props: opts.fill
        ? { flex: '1', minHeight: '0', pt: '200' }
        : { flex: '1', minHeight: '0', overflowY: 'auto', px: '500', py: '300', gap: '200' },
      children: opts.body,
    },
  ],
});

// ─── Goals: the outline ─────────────────────────────────────────────────────────────────────────

/** One work item as a leaf of the outline: a quiet row under its goal. */
const leaf = (item: string): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'bare', width: '100%', onClick: openItem(item) },
  children: [
    {
      type: 'Row',
      props: {
        gap: '0',
        ay: 'center',
        wrap: true,
        width: '100%',
        py: '100',
        px: '200',
        radius: '200',
        hoverProps: { bg: 'surface' },
      },
      children: [
        // Title and mark together, on a row of their own on a phone; beside the badges where there is room.
        {
          type: 'Row',
          props: {
            gap: '200',
            ay: 'center',
            flex: '1 1 100%',
            mdUpProps: { flex: '1 1 180px', mr: '200' },
            minWidth: '0',
          },
          children: [
            icon(
              { $: `${NO_STEP(item)} == 'Done' ? 'check-circle' : 'circle'` },
              {
                size: 'sm',
                flexShrink: 0,
                color: { $: `${NO_STEP(item)} == 'Done' ? 'success-text' : 'text-faint'` },
              },
            ),
            text({ $: `${item}.title` }, { variant: 'label', flex: '1', minWidth: '0' }),
          ],
        },
        // Under the title, not under the mark, on a phone.
        {
          type: 'Row',
          props: { gap: '200', ay: 'center', wrap: true, pl: '500', mdUpProps: { pl: '0' } },
          children: [priorityBadge(item), stepBadge(item), owner(item, false), linkChip(item)],
        },
      ],
    },
  ],
});

/** "Add work item" and "Add goal" under a goal: the two ways a branch grows. */
const addRow = (goal: string): SchemaNode => ({
  type: 'Row',
  props: { gap: '100', px: '100', py: '0' },
  children: [
    {
      type: 'we-button',
      props: { variant: 'ghost', size: 'xs', onClick: { $setLocal: 'addItem', value: { $: `${goal}.id` } } },
      children: [icon('plus'), 'Add work item'],
    },
    {
      type: 'we-button',
      props: { variant: 'ghost', size: 'xs', onClick: { $setLocal: 'addGoal', value: { $: `${goal}.id` } } },
      children: [icon('plus'), 'Add a smaller goal'],
    },
  ],
});

/** A goal, its work items, then the goals under it (one more level, until `DEPTH`). */
const goalLevel = (level: number, scope: string): SchemaNode => {
  const goal = `goal${level}`;
  const head: SchemaNode = {
    type: 'Row',
    props: { gap: '200', ay: 'center', wrap: true, py: '100', pt: level === 0 ? '300' : '200' },
    children: [
      icon(level === 0 ? 'flag' : 'target', { color: 'accent-text', size: level === 0 ? 'md' : 'sm' }),
      // The goal's own page opens from its name.
      {
        type: 'we-button',
        props: { variant: 'bare', flex: '1 1 200px', minWidth: '0', onClick: openGoal(goal) },
        children: [
          {
            type: 'Column',
            props: { gap: '0', ax: 'start', width: '100%', minWidth: '0' },
            children: [
              text(
                { $: `${goal}.title` },
                {
                  variant: level === 0 ? 'subheading' : 'label',
                  fontWeight: 'semibold',
                  truncate: true,
                },
              ),
              show(`${goal}.description`, muted({ $: `${goal}.description` }, { truncate: true })),
            ],
          },
        ],
      },
      progress(goal),
    ],
  };
  const body: SchemaNode = {
    type: 'Column',
    props: { gap: '0', ml: '200', pl: '300', borderLeft: '1px solid border' },
    children: [
      each(`${ITEMS}.filter(w, w.partOf.id == ${goal}.id)`, `item${level}`, [leaf(`item${level}`)]),
      ...(level + 1 < DEPTH ? [goalLevel(level + 1, `${GOALS}.filter(g, g.partOf.id == ${goal}.id)`)] : []),
      addRow(goal),
    ],
  };
  return each(scope, goal, [{ type: 'Column', props: { gap: '0' }, children: [head, body] }]);
};

const ROOT_GOALS = `${GOALS}.filter(g, !(g.partOf.id in ${GOALS}.map(x, x.id)))`;

const GOAL_NAME = (local: string) => `find(${GOALS}, { id: ${local} }).title`;

/** The local flag a page keeps for each dialog that makes a record under no goal. */
const NEW_GOAL = 'newRootGoal';
const NEW_ITEM = 'newRootItem';

/** A button that opens one of those dialogs. */
const openNew = (flag: string, label: string, variant = 'solid'): SchemaNode => ({
  type: 'we-button',
  props: { variant, size: 'sm', flexShrink: 0, onClick: { $setLocal: flag, value: true } },
  children: [icon('plus'), label],
});

/** "New goal": a goal at the top of the tree, under no other. */
const newGoalDialog = (): SchemaNode =>
  formModal({
    open: { $: `local.${NEW_GOAL}` },
    close: { $setLocal: NEW_GOAL, value: false },
    title: 'New goal',
    size: 'sm',
    localState: { rootGoal: { type: 'string', initial: '' }, rootOutcome: { type: 'string', initial: '' } },
    children: [
      field({ name: 'rootGoal', label: 'The goal', placeholder: 'What will be true: "Sign-in works offline"' }),
      field({ name: 'rootOutcome', label: 'Why it matters', control: 'textarea', props: { rows: 2 } }),
    ],
    disabled: { $: '!trim(local.rootGoal)' },
    submitLabel: 'Add goal',
    submit: {
      $invoke: 'record.create',
      args: ['StateOfAffair', { title: { $: 'trim(local.rootGoal)' }, description: { $: 'trim(local.rootOutcome)' } }],
    },
  });

/** "New work item": one that waits in the Backlog, under no goal until it is given one. */
const newItemDialog = (): SchemaNode =>
  formModal({
    open: { $: `local.${NEW_ITEM}` },
    close: { $setLocal: NEW_ITEM, value: false },
    title: 'New work item',
    size: 'sm',
    localState: { rootTitle: { type: 'string', initial: '' }, rootPriority: { type: 'string', initial: 'medium' } },
    children: [
      field({ name: 'rootTitle', label: 'What needs doing', placeholder: 'Start with a verb: "Add a QR scanner"' }),
      field({
        name: 'rootPriority',
        label: 'Priority',
        control: 'select',
        props: { options: ['urgent', 'high', 'medium', 'low'].map((p) => ({ label: p, value: p })) },
      }),
    ],
    disabled: { $: '!trim(local.rootTitle)' },
    submitLabel: 'Add work item',
    submit: {
      $invoke: 'record.create',
      args: [
        'WorkItem',
        {
          title: { $: 'trim(local.rootTitle)' },
          priority: { $: 'local.rootPriority' },
          rank: { $: `count(${ITEMS}) + 1` },
        },
      ],
    },
  });

/** The small dialogs that grow the tree: one work item or one goal, under the goal whose button was pressed. */
const addDialogs = (): SchemaNode[] => [
  formModal({
    open: { $: 'local.addItem' },
    close: { $setLocal: 'addItem', value: '' },
    title: 'Add a work item',
    size: 'sm',
    localState: { newTitle: { type: 'string', initial: '' }, newPriority: { type: 'string', initial: 'medium' } },
    children: [
      muted({ $: `'Under ' + ${GOAL_NAME('local.addItem')}` }),
      field({ name: 'newTitle', label: 'What needs doing', placeholder: 'Start with a verb: "Add a QR scanner"' }),
      field({
        name: 'newPriority',
        label: 'Priority',
        control: 'select',
        props: { options: ['urgent', 'high', 'medium', 'low'].map((p) => ({ label: p, value: p })) },
      }),
    ],
    disabled: { $: '!trim(local.newTitle)' },
    submitLabel: 'Add work item',
    submit: {
      $invoke: 'record.create',
      args: [
        'WorkItem',
        {
          title: { $: 'trim(local.newTitle)' },
          priority: { $: 'local.newPriority' },
          rank: { $: `count(${ITEMS}) + 1` },
        },
        { parent: { id: { $: 'local.addItem' }, relation: 'children', entity: 'StateOfAffair' } },
      ],
    },
  }),
  formModal({
    open: { $: 'local.addGoal' },
    close: { $setLocal: 'addGoal', value: '' },
    title: 'Add a goal',
    size: 'sm',
    localState: { newGoal: { type: 'string', initial: '' }, newOutcome: { type: 'string', initial: '' } },
    children: [
      muted({ $: `'Under ' + ${GOAL_NAME('local.addGoal')}` }),
      field({ name: 'newGoal', label: 'The goal', placeholder: 'What will be true: "Sign-in works offline"' }),
      field({ name: 'newOutcome', label: 'Why it matters', control: 'textarea', props: { rows: 2 } }),
    ],
    disabled: { $: '!trim(local.newGoal)' },
    submitLabel: 'Add goal',
    submit: {
      $invoke: 'record.create',
      args: [
        'StateOfAffair',
        { title: { $: 'trim(local.newGoal)' }, description: { $: 'trim(local.newOutcome)' } },
        { parent: { id: { $: 'local.addGoal' }, relation: 'children', entity: 'StateOfAffair' } },
      ],
    },
  }),
];

export const goalsView = planPage({
  piece: 'goals',
  title: 'Goals',
  description: 'The goal tree, with the work under each goal',
  iconName: 'tree-structure',
  localState: {
    addItem: { type: 'string', initial: '' },
    addGoal: { type: 'string', initial: '' },
    [NEW_GOAL]: { type: 'boolean', initial: false },
  },
  body: [
    {
      type: 'Row',
      props: { gap: '200', ay: 'center', wrap: true },
      children: [
        {
          type: 'Row',
          props: { flex: '1 1 240px', minWidth: '0' },
          children: [
            show(
              `count(${ROOT_GOALS}) > 0`,
              muted('Break a goal into smaller goals. The last level is work items.'),
              muted('No goals yet. Add the first one.'),
            ),
          ],
        },
        openNew(NEW_GOAL, 'New goal'),
      ],
    },
    goalLevel(0, ROOT_GOALS),
    newGoalDialog(),
    ...addDialogs(),
  ],
});

// ─── Backlog: leaf work items, in priority order ────────────────────────────────────────────────

// ─── Filters: one scrolling row of chips, shared by the backlog and the board ────────────────────

type FilterKey = 'fStep' | 'fPriority' | 'fOwner' | 'fGoal';

/** The filters a page offers start empty (nothing narrowed). */
const filterState = (...keys: FilterKey[]): NonNullable<SchemaNode['$localState']> =>
  Object.fromEntries(keys.map((k) => [k, { type: 'string' as const, initial: '' }]));

/** The top-level goals that have work under them: what the goal chips offer. */
const GOAL_CHOICES = `${GOALS}.filter(g, g.partOf.id in ${GOALS}.map(x, x.id) && count(${under('g')}) > 0 && !(g.partOf.id in ${GOALS}.filter(y, y.partOf.id in ${GOALS}.map(z, z.id)).map(y, y.id)))`;

/** What a work item has to be to pass the filters a page offers. */
const passes = (w: string, keys: FilterKey[]): string =>
  [
    keys.includes('fStep') && `(!local.fStep || ${NO_STEP(w)} == local.fStep)`,
    keys.includes('fPriority') && `(!local.fPriority || ${w}.priority == local.fPriority)`,
    keys.includes('fOwner') && `(!local.fOwner || ${w}.owner == local.fOwner)`,
    keys.includes('fGoal') && `(!local.fGoal || local.fGoal in ${ancestors(`${w}.partOf.id`)}.map(a, a.id))`,
  ]
    .filter(Boolean)
    .join(' && ') || 'true';

/** One chip: soft while chosen; pressing it again lets go of it. */
const chip = (
  key: FilterKey,
  value: string,
  label: SchemaNode['children'] extends (infer C)[] | undefined ? C : never,
): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: { $: `local.${key} == ${value} ? 'soft' : 'outline'` },
    size: 'xs',
    flexShrink: 0,
    onClick: { $setLocal: key, value: { $: `local.${key} == ${value} ? '' : ${value}` } },
  },
  children: [label],
});

const chipGroup = (name: string, chips: SchemaNode[]): SchemaNode[] => [
  muted(name, { flexShrink: 0, ml: '200' }),
  ...chips,
];

/** The row itself. Wide groups scroll sideways rather than wrap, so it is one line on a phone. */
const filterRow = (keys: FilterKey[]): SchemaNode => ({
  type: 'Row',
  props: { gap: '100', wrap: false, mdUpProps: { wrap: true }, ay: 'center', overflowX: 'auto', flexShrink: 0 },
  children: [
    ...(keys.includes('fStep')
      ? chipGroup(
          'Step',
          STEPS.filter((s) => s !== 'Done').map((s) => chip('fStep', `'${s}'`, s)),
        )
      : []),
    ...(keys.includes('fPriority')
      ? chipGroup(
          'Priority',
          ['urgent', 'high', 'medium', 'low'].map((p) => chip('fPriority', `'${p}'`, p)),
        )
      : []),
    ...(keys.includes('fOwner')
      ? chipGroup('Owner', [
          each(`distinct(${ITEMS}.map(w, w.owner).filter(o, o))`, 'ownerChoice', [
            chip('fOwner', 'ownerChoice', { $: 'ownerChoice' }),
          ]),
        ])
      : []),
    ...(keys.includes('fGoal')
      ? chipGroup('Goal', [
          each(GOAL_CHOICES, 'goalChoice', [chip('fGoal', 'goalChoice.id', { $: 'goalChoice.title' })]),
        ])
      : []),
  ],
});

const BACKLOG_FILTERS: FilterKey[] = ['fStep', 'fPriority', 'fOwner', 'fGoal'];
const BOARD_FILTERS: FilterKey[] = ['fPriority', 'fOwner', 'fGoal'];

const BACKLOG = `sortBy(${ITEMS}.filter(w, ${NO_STEP('w')} != 'Done' && ${passes('w', BACKLOG_FILTERS)}), 'rank')`;

const swap = (other: number): SchemaProp[] => [
  {
    $invoke: 'record.update',
    args: ['WorkItem', { $: 'item.id' }, { rank: { $: `${BACKLOG}[index ${other < 0 ? '-' : '+'} 1].rank` } }],
  },
  {
    $invoke: 'record.update',
    args: ['WorkItem', { $: `${BACKLOG}[index ${other < 0 ? '-' : '+'} 1].id` }, { rank: { $: 'item.rank' } }],
  },
];

/** Up and down: swap this item's rank with its neighbour's. */
const reorderArrows = (): SchemaNode => ({
  type: 'Column',
  props: { gap: '0', flexShrink: 0 },
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'ghost',
        size: 'xs',
        square: true,
        label: 'Move up',
        disabled: { $: 'index == 0' },
        onClick: swap(-1),
      },
      children: [icon('caret-up')],
    },
    {
      type: 'we-button',
      props: {
        variant: 'ghost',
        size: 'xs',
        square: true,
        label: 'Move down',
        disabled: { $: `index == count(${BACKLOG}) - 1` },
        onClick: swap(1),
      },
      children: [icon('caret-down')],
    },
  ],
});

/** The title, and the goal path under it. */
const backlogTitle = (): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'bare', flex: '1', minWidth: '0', onClick: openItem('item') },
  children: [
    {
      type: 'Column',
      props: { gap: '0', width: '100%', ax: 'start' },
      children: [
        text(
          { $: 'item.title' },
          {
            variant: 'label',
            fontWeight: 'semibold',
            truncate: true,
            width: '100%',
          },
        ),
        muted({ $: pathOf('item') }, { truncate: true, width: '100%' }),
      ],
    },
  ],
});

const backlogRow = (): SchemaNode => ({
  type: 'Card',
  props: {
    bg: 'surface',
    direction: 'row',
    wrap: true,
    gap: '200',
    ay: 'center',
    width: '100%',
    py: '100',
    px: '200',
    border: '1px solid transparent',
    hoverProps: { border: '1px solid accent-border' },
  },
  children: [
    {
      type: 'Row',
      // Order, arrows and title on one line; the badges under them on a phone, beside them where there is room.
      props: { gap: '200', ay: 'center', flex: '1 1 100%', mdUpProps: { flex: '1 1 260px' }, minWidth: '0' },
      children: [
        icon('dots-six-vertical', { color: 'text-faint', title: 'Drag to reorder', flexShrink: 0 }),
        muted(
          { $: 'index + 1' },
          {
            width: '20px',
            ax: 'end',
            color: 'text-faint',
            flexShrink: 0,
          },
        ),
        reorderArrows(),
        backlogTitle(),
      ],
    },
    {
      type: 'Row',
      props: { gap: '200', ay: 'center', wrap: true },
      children: [
        priorityBadge('item'),
        sizeBadge('item'),
        stepBadge('item'),
        owner('item', false),
        dueShort('item'),
        linkChip('item'),
      ],
    },
  ],
});

export const backlogView = planPage({
  piece: 'backlog',
  title: 'Backlog',
  description: 'Work that is not done, in the order to take it',
  iconName: 'list-numbers',
  localState: { ...filterState(...BACKLOG_FILTERS), [NEW_ITEM]: { type: 'boolean', initial: false } },
  body: [
    {
      type: 'Row',
      props: { gap: '200', ay: 'center', wrap: true },
      children: [
        {
          type: 'Row',
          props: { flex: '1 1 240px', minWidth: '0' },
          children: [
            muted('Work that is not done, in the order to take it. Use the arrows to move an item up or down.'),
          ],
        },
        openNew(NEW_ITEM, 'New work item'),
      ],
    },
    filterRow(BACKLOG_FILTERS),
    each(BACKLOG, 'item', [backlogRow()]),
    show(
      `!count(${BACKLOG})`,
      muted(
        { $: `count(${ITEMS}) ? 'Nothing matches these filters.' : 'No work yet. Add the first work item.'` },
        { color: 'text-faint' },
      ),
    ),
    newItemDialog(),
  ],
});

// ─── Board: the Work flow as columns ────────────────────────────────────────────────────────────

/*
  The kit's flow board, on the Work flow: a column per step, a card dragged to another column asks the
  flow to move it, and a work item the flow has not seen yet waits in Backlog. It arranges the space's
  board for the flow, named by the landmark `flow:Work`. Making that board writes into a space everybody
  shares, so it is a press — the page offers it — never something drawing the page does.
*/

/** The Work flow's board, or no value where the space has none yet. */
const WORK_BOARD = landmarkNamed(`'flow:${FLOW}'`);

/** The Work flow, as `workflows.list` summarises it: what making its board reads. */
const WORK_FLOW = `find(workflows.list, { name: '${FLOW}' })`;

/**
 * The filters, as the board's pool reads them: the ids of the work items that pass, while any filter
 * is chosen, and no value — which narrows nothing — while none is. An empty list matches nothing, so
 * filters nothing passes leave the columns empty.
 */
const BOARD_FILTERED = `(${BOARD_FILTERS.map((k) => `local.${k}`).join(' || ')}) ? ${ITEMS}.filter(w, ${passes('w', BOARD_FILTERS)}).map(w, w.id) : {}.none`;

/** One work item on the board: its title and goal, its marks, and who has it and by when. */
const boardCard = (item: string, state: BoardCardState): SchemaNode => ({
  type: 'Column',
  props: boardCardFrame({
    as: item,
    gap: 'related',
    dimmed: state.dimmed,
    pending: state.pending,
    ...(state.select ? { select: state.select } : {}),
  }),
  children: [
    {
      type: 'Column',
      props: { gap: '0', width: '100%', minWidth: '0' },
      children: [
        text({ $: `${item}.title` }, { fontWeight: 'semibold', lines: 2 }),
        show(
          `${item}.partOf.id`,
          muted({ $: `(${ancestors(`${item}.partOf.id`)})[0].title` }, { truncate: true, width: '100%' }),
        ),
      ],
    },
    {
      type: 'Row',
      props: { gap: '100', ay: 'center', wrap: true },
      children: [priorityBadge(item), sizeBadge(item), linkChip(item)],
    },
    {
      type: 'Row',
      props: { gap: '200', ay: 'center' },
      children: [owner(item, false), { type: 'Row', props: { flex: '1' }, children: [dueShort(item)] }],
    },
  ],
});

/** The board itself, once the space has one for the flow. */
const workBoard: SchemaNode = taskBoard({
  boardId: { $: WORK_BOARD },
  flow: FLOW,
  entity: 'WorkItem',
  where: { id: { $: BOARD_FILTERED } },
  fill: true,
  headings: 'plain',
  addRow: 'first',
  // "Add" on Backlog opens the same dialog as New work item: the board's own modal names a task.
  onAdd: { $setLocal: NEW_ITEM, value: true },
  foldFinished: 3,
  columnSize: { width: '232px', minHeight: '0' },
  controls: [
    show(`!count(${ITEMS})`, muted('No work yet. Add the first work item to the Backlog column.')),
    filterRow(BOARD_FILTERS),
    { type: 'Row', props: { flex: '1' } },
    openNew(NEW_ITEM, 'New work item', 'ghost'),
  ],
  card: boardCard,
  // Pressing a card opens the work item at its own address, as every list here does.
  select: { selected: "''", onSelect: openItem('card') },
  empty: emptyState({ icon: 'kanban', label: 'work', message: 'This board has no columns.' }),
});

/** No board for the flow yet: once the landmarks are read, an offer to make one; until then, a wait. */
const noBoard: SchemaNode = show(
  LANDMARKS_LOADED,
  {
    type: 'Column',
    props: { flex: '1', ax: 'center', ay: 'center', gap: 'peers', p: '600' },
    children: [
      emptyState({
        icon: 'kanban',
        message: 'The Work flow has no board yet. Making one arranges the work in it — it never moves anything.',
      }),
      {
        type: 'we-button',
        props: { onClick: { $invoke: 'ops.core.makeSpaceBoard', args: [{ $: flowBoardArgs(WORK_FLOW) }] } },
        children: [icon('kanban'), 'Make the board'],
      },
    ],
  },
  taskBoardLoading,
);

export const boardView = planPage({
  piece: 'board',
  title: 'Board',
  description: 'The Work flow as columns',
  iconName: 'kanban',
  fill: true,
  queries: landmarksQuery(),
  requires: BOARD_REQUIRES,
  localState: { ...filterState(...BOARD_FILTERS), [NEW_ITEM]: { type: 'boolean', initial: false } },
  body: [show(WORK_BOARD, workBoard, noBoard), newItemDialog()],
});

// ─── A work item ────────────────────────────────────────────────────────────────────────────────

/**
 * The record a page is about. The record page and the inspector hand it the record as `subject`; the
 * page never reads the address.
 */
const RECORD_ID = 'subject.id';

/**
 * Back to where the page was opened from: the list navigated here, so it is the entry before. On the
 * record page only, as the generic record page has it: the desktop app has no browser Back, and the
 * inspector is beside the page it was opened on.
 */
const back: SchemaNode = show(`'record' in navigation.segments`, {
  type: 'Row',
  props: { px: '500', pt: '200' },
  children: [
    {
      type: 'we-button',
      props: { variant: 'ghost', size: 'sm', onClick: { $invoke: 'navigation.back' } },
      children: [icon('arrow-left'), 'Back'],
    },
  ],
});

const field2 = (label: string, value: SchemaNode): SchemaNode => ({
  type: 'Column',
  props: { gap: '0', py: '100', borderBottom: '1px solid border' },
  children: [
    text(label, { variant: 'overline', color: 'text-muted' }),
    { type: 'Row', props: { ax: 'start' }, children: [value] },
  ],
});

const MOVES = (item: string) =>
  `(workflows.moves['${FLOW}'][${item}.id] ? workflows.moves['${FLOW}'][${item}.id] : [])`;

/** The five steps as a row of buttons: the one it is on is filled, any other moves it there. */
const stepper = (item: string): SchemaNode => ({
  type: 'Row',
  props: { gap: '100', wrap: false, overflowX: 'auto' },
  children: STEPS.map((step) => ({
    type: 'we-button',
    props: {
      variant: { $: `${NO_STEP(item)} == '${step}' ? 'solid' : 'outline'` },
      size: 'xs',
      flexShrink: 0,
      onClick: { $invoke: 'workflows.move', args: [FLOW, { $: `${item}.id` }, step] },
    },
    children: [step],
  })),
});

const section = (label: string, children: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props: { gap: '100' },
  children: [text(label, { variant: 'overline', color: 'text-muted' }), ...children],
});

export const itemView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'item',
  meta: planMeta('Work item', 'One work item: its step, owner, link and history', 'check-square', 'WorkItem'),
  type: 'Column',
  props: { width: '100%', height: '100%' },
  $localState: { history: { type: 'boolean', initial: false } },
  $queries: {
    ...PLAN_QUERIES,
    one: {
      entity: 'WorkItem',
      dataset: '$currentDataset',
      where: { id: { $: RECORD_ID } },
      include: { partOf: true, extractedFrom: true },
      limit: 1,
      when: { $: RECORD_ID },
    },
  },
  children: [
    back,
    {
      type: 'Column',
      props: { flex: '1', minHeight: '0', overflowY: 'auto', px: '500', py: '300', gap: '300' },
      children: [
        each('local.one', 'item', [
          {
            type: 'Column',
            props: { gap: '300' },
            children: [
              {
                type: 'Row',
                props: { gap: '100', ay: 'center', wrap: false, overflowX: 'auto', flexShrink: 0 },
                children: [
                  icon('flag', { size: 'sm', color: 'accent-text', flexShrink: 0 }),
                  each(`reverse(${ancestors('item.partOf.id')})`, 'up', [
                    {
                      type: 'Row',
                      props: { gap: '100', ay: 'center', flexShrink: 0 },
                      children: [
                        muted({ $: 'up.title' }, { flexShrink: 0 }),
                        icon('caret-right', { size: 'sm', color: 'text-faint' }),
                      ],
                    },
                  ]),
                  muted({ $: 'item.title' }, { color: 'text', flexShrink: 0 }),
                ],
              },
              {
                type: 'Row',
                props: { gap: '400', wrap: true, ay: 'start' },
                children: [
                  {
                    type: 'Column',
                    props: { flex: '2 1 340px', minWidth: '0', gap: '300' },
                    children: [
                      text(
                        { $: 'item.title' },
                        {
                          variant: 'heading-sm',
                          fontWeight: 'semibold',
                        },
                      ),
                      show('item.description', text({ $: 'item.description' })),
                      section('Step', [stepper('item')]),
                      section('Link', [
                        show(
                          'item.link',
                          {
                            type: 'we-link',
                            props: { href: { $: 'item.link' }, target: '_blank', rel: 'noreferrer' },
                            children: [
                              {
                                type: 'Card',
                                props: {
                                  bg: 'surface',
                                  direction: 'row',
                                  gap: '300',
                                  ay: 'center',
                                  p: '200',
                                  hoverProps: { border: '1px solid accent-border' },
                                },
                                children: [
                                  {
                                    type: 'Column',
                                    props: { gap: '0', flex: '1', minWidth: '0' },
                                    children: [
                                      text(
                                        { $: linkNumber('item') },
                                        {
                                          variant: 'label',
                                          fontWeight: 'semibold',
                                        },
                                      ),
                                      muted({ $: 'item.link' }, { truncate: true }),
                                    ],
                                  },
                                  icon('arrow-square-out', { color: 'text-muted' }),
                                ],
                              },
                            ],
                          },
                          muted('No link yet. Paste the address of an issue or pull request to link it.'),
                        ),
                      ]),
                      section('History', [
                        {
                          type: 'Row',
                          children: [
                            {
                              type: 'we-button',
                              props: {
                                variant: 'ghost',
                                size: 'xs',
                                onClick: [
                                  { $invoke: 'workflows.loadMoves', args: [FLOW, { $: 'item.id' }] },
                                  { $setLocal: 'history', value: { $: '!local.history' } },
                                ],
                              },
                              children: [
                                icon('clock-counter-clockwise'),
                                { $: "local.history ? 'Hide history' : 'Show history'" },
                              ],
                            },
                          ],
                        },
                        show('local.history', {
                          type: 'Column',
                          props: { gap: '200' },
                          children: [
                            each(MOVES('item'), 'move', [
                              {
                                type: 'Row',
                                props: { gap: '200', ay: 'center' },
                                children: [
                                  icon('arrow-right', { size: 'sm', color: 'text-faint' }),
                                  text({ $: "move.fromLabel + ' to ' + move.toLabel" }),
                                  muted({ $: 'split(move.when, "T")[0]' }),
                                ],
                              },
                            ]),
                            show(`!count(${MOVES('item')})`, muted('No moves yet. It was added at the step it is on.')),
                          ],
                        }),
                      ]),
                    ],
                  },
                  {
                    type: 'Card',
                    props: { flex: '1 1 240px', minWidth: '0', bg: 'surface', gap: '0', p: '300' },
                    children: [
                      field2('Priority', priorityBadge('item', true)),
                      field2('Size', show('item.size', sizeBadge('item'), muted('Not sized'))),
                      field2('Owner', owner('item')),
                      field2('Due', show('item.due', text({ $: 'item.due' }), muted('No date'))),
                      field2('Goal', text({ $: `(${ancestors('item.partOf.id')})[0].title` })),
                      field2(
                        'Came from',
                        show(
                          'item.extractedFrom',
                          {
                            type: 'Row',
                            props: { gap: '100', ay: 'center' },
                            children: [
                              icon('phone', { size: 'sm', color: 'accent-text' }),
                              text({ $: 'item.extractedFrom.title' }),
                            ],
                          },
                          muted('Added by hand'),
                        ),
                      ),
                    ],
                  },
                ],
              },
            ],
          },
        ]),
      ],
    },
  ],
};

// ─── A goal ─────────────────────────────────────────────────────────────────────────────────────

/**
 * One goal: where it sits, what is done under it, the work directly under it and the smaller goals it
 * breaks into. It is the Goals view's own page for a goal, and a goal's inspector and record page.
 */
export const goalView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'goal',
  meta: planMeta(
    'Goal',
    'One goal: how far it is, the work under it and the smaller goals it breaks into',
    'flag',
    'StateOfAffair',
  ),
  type: 'Column',
  props: { width: '100%', height: '100%' },
  $localState: {
    addItem: { type: 'string', initial: '' },
    addGoal: { type: 'string', initial: '' },
  },
  $queries: {
    ...PLAN_QUERIES,
    one: {
      entity: 'StateOfAffair',
      dataset: '$currentDataset',
      where: { id: { $: RECORD_ID } },
      include: { partOf: true },
      limit: 1,
      when: { $: RECORD_ID },
    },
  },
  children: [
    back,
    {
      type: 'Column',
      props: { flex: '1', minHeight: '0', overflowY: 'auto', px: '500', py: '300', gap: '300' },
      children: [
        each('local.one', 'goal', [
          {
            type: 'Column',
            props: { gap: '300' },
            children: [
              {
                type: 'Row',
                props: { gap: '100', ay: 'center', wrap: false, overflowX: 'auto', flexShrink: 0 },
                children: [
                  icon('flag', { size: 'sm', color: 'accent-text', flexShrink: 0 }),
                  each(`reverse(${ancestors('goal.partOf.id')})`, 'up', [
                    {
                      type: 'Row',
                      props: { gap: '100', ay: 'center', flexShrink: 0 },
                      children: [
                        muted({ $: 'up.title' }, { flexShrink: 0 }),
                        icon('caret-right', { size: 'sm', color: 'text-faint' }),
                      ],
                    },
                  ]),
                  muted({ $: 'goal.title' }, { color: 'text', flexShrink: 0 }),
                ],
              },
              text({ $: 'goal.title' }, { variant: 'heading-sm', fontWeight: 'semibold' }),
              show('goal.description', text({ $: 'goal.description' })),
              progress('goal'),
              section('Work', [
                each(`sortBy(${ITEMS}.filter(w, w.partOf.id == goal.id), 'rank')`, 'item', [leaf('item')]),
                show(
                  `!count(${ITEMS}.filter(w, w.partOf.id == goal.id))`,
                  muted('No work directly under this goal yet.', { color: 'text-faint' }),
                ),
              ]),
              section('Smaller goals', [
                each(`${GOALS}.filter(g, g.partOf.id == goal.id)`, 'smaller', [
                  {
                    type: 'Row',
                    props: { gap: '200', ay: 'center', wrap: true },
                    children: [
                      {
                        type: 'we-button',
                        props: { variant: 'bare', flex: '1 1 200px', minWidth: '0', onClick: openGoal('smaller') },
                        children: [
                          {
                            type: 'Row',
                            props: { gap: '200', ay: 'center', width: '100%', py: '100', px: '200' },
                            children: [
                              icon('target', { color: 'accent-text', size: 'sm' }),
                              text({ $: 'smaller.title' }, { variant: 'label', truncate: true }),
                            ],
                          },
                        ],
                      },
                      progress('smaller'),
                    ],
                  },
                ]),
                show(
                  `!count(${GOALS}.filter(g, g.partOf.id == goal.id))`,
                  muted('Not broken down yet.', { color: 'text-faint' }),
                ),
              ]),
              addRow('goal'),
              ...addDialogs(),
            ],
          },
        ]),
      ],
    },
  ],
};

export const planViews: Array<TemplateSchema & { id: string }> = [
  goalsView,
  goalView,
  backlogView,
  boardView,
  itemView,
];
