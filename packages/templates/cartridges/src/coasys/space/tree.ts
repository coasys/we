import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  type Choice,
  chooseTemplate,
  chooseTheme,
  closeWhenCompact,
  field,
  formModal,
  MEMBERS,
  peopleRow,
  peopleTooltip,
  SPACE_TEMPLATE_CHOICES,
  SPACE_THEME_CHOICES,
  spaceFace,
  templateChoice,
  themeChoice,
  TREE_LEAD,
  treeRow,
} from '@we/template-kit';

import { BLOCK_CLASSES, CLASS_GROUPS, FLOW_DEFINITIONS, MODEL } from './dna.ts';
import { countPill, liveDot } from './marks.ts';
import {
  callPath,
  CANVAS_ROW,
  channelPath,
  DNA_AT,
  DNA_PARAM,
  DNA_SHOWN,
  dnaPage,
  GROUP_PAGES,
  IN_CANVAS,
  PAGE_EXPR,
  ROW_ID,
  SELECTED_EXPR,
  showDna,
} from './paths.ts';

/**
 * The space as a tree: its Feed, its calls, its running flows and its Social DNA (its Record types,
 * Flow types and Templates), under the space's name, what it is for and who is in it. Nico's d12 inner sidebar, built on `we-tree`.
 *
 * Each group is a query, not a list somebody keeps: a call held, a workflow written, a member joining
 * — each appears here because it exists. Choosing a row navigates; the view beside the tree draws
 * whatever was chosen. What is selected comes from the address, so arriving by a link lights the same
 * row a click would.
 *
 * The Feed is the space collection, the root channel. Sub-channels (`CollectionBlock`s of kind
 * `channel` under it) are not listed while a space is one integrated conversation; a sub-channel that
 * exists still opens by its address. Chat lines are never rows: the Feed is opened to read them.
 */

/**
 * How far the lane's blocks sit in from its edges — the header, the purpose prompt, the search and
 * the running call — so they line up with each other. The tree's own list sits closer to the edge
 * (`px: '200'`): its rows draw their own padding, and a lit row's background reaches nearer the edge
 * than the words above it.
 */
const INSET = '300';

/** Open groups and channels, by row value. Kept on this device, not in the address. */
const OPEN = 'local.openRows';
const isOpen = (value: string): SchemaProp => ({ $: `'${value}' in ${OPEN}` });
const toggle = (value: SchemaProp): SchemaProp => ({ $toggleLocalIn: 'openRows', value });

/**
 * A row open while its own key is saved open, or while one of `within` holds — something chosen
 * inside it. So a flow opened from the flows page is seen lit rather than chosen inside a closed row.
 *
 * Closing it forgets its key, and does each `up` whose `when` holds — moving the choice up to the row,
 * as `revealing` does — so it closes when asked. `press` is the flip a press on the row's label runs
 * (`onSelect`): it asks only what is saved, so pressing a row that is open because of what is chosen
 * keeps it open and saves it.
 */
const holding = (value: string, within: { when: string; up: SchemaProp }[]) => {
  const saved = `'${value}' in ${OPEN}`;
  const isOpenNow = [saved, ...within.map((w) => `(${w.when})`)].join(' || ');
  const open = { $if: { condition: { $: `!(${saved})` }, then: toggle(value) } };
  const close = [
    { $setLocal: 'openRows', value: { $: `${OPEN}.filter(k, k != '${value}')` } },
    ...within.map((w) => ({ $if: { condition: { $: w.when }, then: w.up } })),
  ];
  return {
    open: { $: isOpenNow },
    onOpenChange: { $if: { condition: { $: 'event.detail.open' }, then: open, else: close } },
    press: { $if: { condition: { $: saved }, then: close, else: open } } as SchemaProp,
  };
};

/**
 * A group: one of the space's kinds of thing, with its glyph, opened or closed by a press anywhere on
 * its row as by its caret. Most groups' rows open a page of what the group lists as well (see
 * `onSelect`).
 *
 * `count` is how many rows it holds, as an expression. Every group says it at the end of its row, and
 * only a group with something in it has a caret and opens: an empty one has nothing to show, and a
 * caret on it promised rows that were not there — `expandable` says otherwise where the count is not
 * of rows (running flows are counted and not listed). `tone` colours the count — Calls goes green
 * while one is running. `action` is a control beside the count, the + that makes one more. `nested`
 * draws it as a row inside another group, and `kind` is its value's prefix (`group|<key>`). A group with
 * no `count` shows none (Social DNA's is not a number of anything a member counts).
 */
const group = (
  key: string,
  label: string,
  icon: string,
  children: SchemaNode[],
  opts: {
    count?: string;
    tone?: SchemaProp;
    action?: SchemaNode;
    openness?: { open: SchemaProp; onOpenChange: SchemaProp };
    expandable?: SchemaProp;
    nested?: boolean;
    kind?: string;
  },
): SchemaNode =>
  treeRow({
    ...(opts.nested ? { nested: true } : {}),
    value: `${opts.kind ?? 'group'}|${key}`,
    label,
    icon,
    ...(opts.openness ?? {
      open: isOpen(`${opts.kind ?? 'group'}|${key}`),
      onOpenChange: toggle(`${opts.kind ?? 'group'}|${key}`),
    }),
    expandable: opts.expandable ?? { $: `${opts.count ?? '0'} > 0` },
    ...(opts.count === undefined && !opts.action
      ? {}
      : {
          badge: {
            type: 'Row',
            props: { gap: '100', ay: 'center' },
            children: [
              ...(opts.count === undefined ? [] : [countPill(opts.count, opts.tone)]),
              ...(opts.action ? [opts.action] : []),
            ],
          },
        }),
    children,
  });

/** A small + at the end of a group's row, for making one more of what it holds. */
const addButton = (label: string, onClick: SchemaProp): SchemaNode => ({
  type: 'we-tooltip',
  props: { content: label, placement: 'right' },
  children: [
    {
      type: 'we-button',
      props: { variant: 'ghost', size: 'xs', square: true, label, onClick },
      children: [{ type: 'we-icon', props: { name: 'plus' } }],
    },
  ],
});

/**
 * The Feed: the space's own conversation, every call and message and what was found in them, in one
 * stream — the root channel, drawn by the Feed module. One row rather than a group of channels: a
 * space starts as one integrated conversation, and channels of its own come later, each a whole
 * space in miniature. Nothing here makes one yet.
 */
const feedRow = treeRow({
  value: { $: "'channel|' + spaceSettings.currentSpace.root" },
  label: 'Feed',
  icon: 'chats-circle',
});

/** The space's canvas: a place of its own, as the Feed is — every other row leaves it. See `canvas.ts`. */
const canvasRow = treeRow({ value: CANVAS_ROW, label: 'Canvas', icon: 'squares-four' });

/** A call still running carries a Live tag, so the way back into it is on the row. */
export const LIVE = 'find(modules.call.liveCalls, { recordId: call.id })';

/**
 * Who is in a running call, on its row: their faces, overlapped, and on hover everyone in it, one
 * per line with a picture and a name. Shown whether or not this agent is in the call — it is the
 * row's answer to "who is there", which matters most before joining.
 */
const callPeople: SchemaNode = peopleTooltip({
  items: { $: `${LIVE}.faces` },
  as: 'person',
  image: { $: 'person.image' },
  hash: { $: 'person.hash' },
  // `initials` carries the profile's name: the stack draws initials from it.
  name: { $: 'person.initials' },
  placement: 'right',
  children: [
    {
      type: 'AvatarStack',
      props: { avatars: { $: `${LIVE}.faces.map(f, { image: f.image, hash: f.hash })` }, max: 3, size: 'xs' },
    },
  ],
});

const calls = group(
  'calls',
  'Calls',
  'phone',
  [
    {
      type: '$each',
      props: { items: { $: 'local.calls' }, as: 'call' },
      children: [
        treeRow({
          nested: true,
          value: { $: "'call|' + call.id" },
          // A call has no name of its own unless somebody gave it one. While it runs, the Live tag
          // beside "Call" says so (a longer name does not fit beside the tag); once it is over it
          // says "Call ended", and the time beside it is when it was.
          label: { $: `call.title ? call.title : (${LIVE} ? 'Call' : 'Call ended')` },
          icon: { $: `${LIVE} ? 'phone-call' : 'phone'` },
          badge: {
            type: '$if',
            props: {
              condition: { $: LIVE },
              then: {
                type: 'Row',
                props: { gap: '100', ay: 'center' },
                children: [
                  callPeople,
                  { type: 'we-badge', props: { tone: 'success', size: 'xs' }, children: [liveDot, 'Live'] },
                ],
              },
              else: {
                type: 'we-timestamp',
                props: {
                  value: { $: 'call.createdAt' },
                  relative: true,
                  relativeStyle: 'narrow',
                  color: 'text-faint',
                  fontSize: '100',
                },
              },
            },
          },
        }),
      ],
    },
  ],
  { count: 'count(local.calls)', tone: { $: "count(modules.call.liveCalls) ? 'success' : ''" } },
);

const FLOWS_PAGE = "navigation.spacePath + '/workflows'";

/** A flow is chosen on the flows page — its row, under Social DNA's Flows, is the one lit. */
const FLOW_CHOSEN = `(${PAGE_EXPR}) == 'workflows' && navigation.params.flow`;
const flowChosen = { when: FLOW_CHOSEN, up: { $invoke: 'navigation.setParam', args: ['flow', ''] } as SchemaProp };

/** Social DNA's Flows: open while saved open, or while a flow is chosen. */
const FLOWS_HELD = holding('dnagroup|flows', [flowChosen]);

/** A running record's row, as `run|<workflow>|<record>`. */
const RUN_WORKFLOW = "split(event.detail.value, '|')[1]";
const RUN_RECORD = "split(event.detail.value, '|')[2]";

/**
 * Flows: what is going on in the space — every record still going through one of its flows,
 * the one with the latest activity first, named by what it is and marked with the step it is at. A
 * record in two flows is two rows. Its row opens the Flows page (`group|flows`), the list of them; a
 * record's row opens its flow with the record chosen. What a flow *is* is Social DNA's Flow types.
 */
const activeFlows = group(
  'flows',
  'Flows',
  'flow-arrow',
  [
    {
      type: '$each',
      props: { items: { $: 'workflows.active' }, as: 'run' },
      children: [
        treeRow({
          nested: true,
          value: { $: "'run|' + run.workflow + '|' + run.record" },
          label: { $: 'run.title' },
          icon: { $: "run.stalled ? 'warning' : run.waiting ? 'hourglass-medium' : 'flow-arrow'" },
          badge: {
            type: 'we-text',
            props: { variant: 'footnote', color: 'text-faint', truncate: true, maxWidth: '96px' },
            children: [{ $: 'run.stateLabel' }],
          },
        }),
      ],
    },
  ],
  { count: 'count(workflows.active)' },
);

/**
 * The flows written for this space, under Social DNA: a row each, opening it, and the + that writes another.
 * "Flow types", as "Record types" beside it: Social DNA defines types, and the tree's top-level Flows
 * lists the flows running on records.
 */
const flowDefinitions = group(
  'flows',
  'Flow types',
  'flow-arrow',
  [
    {
      type: '$each',
      props: { items: { $: FLOW_DEFINITIONS }, as: 'workflow' },
      children: [
        treeRow({
          nested: true,
          value: { $: "'workflow|' + workflow.name" },
          label: { $: 'workflow.label' },
          icon: 'flow-arrow',
        }),
      ],
    },
  ],
  {
    kind: 'dnagroup',
    nested: true,
    openness: FLOWS_HELD,
    count: `count(${FLOW_DEFINITIONS})`,
    action: addButton('New flow', { $invoke: 'navigation.navigate', args: [{ $: `${FLOWS_PAGE} + '?new=1'` }] }),
  },
);

/*
  Social DNA: what the space has defined about itself — its Record types (its own and other apps'
  classes), its Flows and its Templates. Three levels — the group, each group in it, each class, flow or
  template — so the tree is the space's own graph read as an outline. Templates holds the space's
  templates, then its Themes, Views and Blocks. WE's vocabulary classes and the policy are not rows: a
  member edits them in the space's settings (Vocabulary, People) and sees them on the Social DNA page.

  Values are `dnagroup|<group>` for the record types (`models`), the flows (`dnagroup|flows`) and the
  blocks (`dnagroup|blocks`), `group|templates`, `group|themes` and `group|views` for the rest of
  Templates, and `dna|model|<name>` for a class — any class, whoever wrote it. A class is a
  leaf: its records are on its page (or on the vocabulary map, over the canvas), never rows under it
  here, since a class can hold thousands.
*/

/**
 * A Social DNA row, open while what is in focus is inside it — so a definition chosen on the vocabulary
 * map is shown lit in the tree, not lit inside a row that is closed. `inside` is that condition, and
 * `up` the focus that is not inside it: closing the row moves the focus up to the row itself, rather
 * than leaving a row that will not close.
 */
const revealing = (value: string, inside: string, up: string) => {
  const within = `(${DNA_SHOWN}) && (${inside})`;
  const toggle = { $toggleLocalIn: 'openRows', value: { $: value } };
  return {
    open: { $: `((${value}) in ${OPEN}) || (${within})` },
    onOpenChange: {
      $if: {
        condition: { $: `!event.detail.open && (${within})` },
        then: [
          { $invoke: 'navigation.setParam', args: [DNA_PARAM, { $: up }] },
          { $if: { condition: { $: `(${value}) in ${OPEN}` }, then: toggle } },
        ],
        else: toggle,
      },
    },
  };
};

/** Another app's class says its namespace after its name, quietly — the first to carry that name; one name is one row. */
const namespace: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'cls.namespace' },
    then: {
      type: 'we-text',
      props: { variant: 'footnote', color: 'text-faint', truncate: true, maxWidth: '96px' },
      children: [{ $: 'cls.namespace' }],
    },
  },
};

/** A class: a leaf, opening its page. */
const classRows = (items: string): SchemaNode => ({
  type: '$each',
  props: { items: { $: items }, as: 'cls' },
  children: [
    treeRow({
      nested: true,
      value: { $: `'dna|${MODEL}|' + cls.id` },
      label: { $: 'cls.label' },
      icon: { $: 'cls.icon' },
      badge: namespace,
    }),
  ],
});

/** Some class in `classes` is in focus — what keeps a row around it open. */
const holdsFocus = (classes: string) =>
  `startsWith(${DNA_AT}, '${MODEL}|') && ${classes}.exists(c, c.id == split(${DNA_AT}, '|')[1])`;

/**
 * The group of classes, open while a class in it is in focus: its classes a row each. `items` lists
 * the group.
 */
const classGroupRows = (items: string): SchemaNode => ({
  type: '$each',
  props: { items: { $: items }, as: 'group' },
  children: [
    treeRow({
      nested: true,
      value: { $: "'dnagroup|' + group.key" },
      label: { $: 'group.label' },
      icon: 'shapes',
      ...revealing("'dnagroup|' + group.key", holdsFocus('group.classes'), "'all'"),
      expandable: { $: 'count(group.classes) > 0' },
      badge: countPill('count(group.classes)'),
      children: [classRows('group.rows')],
    }),
  ],
});

/*
  Templates: how the space looks and is made — the templates and the themes somebody would switch
  between here, each with the star on the space's default. What a row *is* is the template kit's
  (`templateChoice`, `themeChoice`), shared with the rail's pickers; this only draws it as a tree row.
  The one in use is ticked, since the tree's own selection follows the address. The row's actions
  (reset the layout, edit, fork) stay in the pickers: three levels down, their buttons would leave the
  name no room.
*/

/** A template or theme as a row of the tree, by what the kit says the row is. */
const choiceRow = (kind: 'template' | 'theme', choice: Choice): SchemaNode =>
  treeRow({
    nested: true,
    value: { $: `'${kind}|' + ${kind}.id` },
    label: choice.label,
    icon: choice.icon,
    isDefault: choice.isDefault,
    badge: {
      type: '$if',
      props: { condition: choice.selected, then: { type: 'we-icon', props: { name: 'check', color: 'accent-text' } } },
    },
  });

/** The + beside a group's count: make another. */
export const newButton = (tooltip: string, onClick: SchemaProp): SchemaNode => ({
  type: 'we-tooltip',
  props: { content: tooltip, placement: 'top' },
  children: [
    {
      type: 'we-button',
      props: { size: 'xs', variant: 'ghost', square: true, label: tooltip, onClick },
      children: [{ type: 'we-icon', props: { name: 'plus' } }],
    },
  ],
});

/**
 * The views this space can show in place of one of its own parts — a flow builder, a map of the
 * calls, another person page — under the part they would take. Pressing one shows it there for this
 * reader, and goes there; pressing it again goes back to the space's default. Making one the default
 * for everyone is in the space's settings. The + makes a new one for a part, named in the host's
 * dialog and edited where it is drawn. See `viewSlot` in `paths.ts`.
 */
/** Where each part of the space that has a page of its own is, for a view row to go to. */
const SLOT_PAGES = `{ canvas: '/canvas', channels: '/channels', calls: '/calls', people: '/people', dna: '/dna', flows: '/workflows' }`;

/**
 * Show a view in its part, for this reader, and go to that part — `slot` and `view` are expressions.
 * With `toggle`, a view already shown there goes back to the space's default instead.
 */
export const showViewIn = (slot: string, view: string, toggle = false): SchemaProp[] => [
  {
    $invoke: 'navigation.setParam',
    args: [
      { $: `'view-' + ${slot}` },
      { $: toggle ? `navigation.params['view-' + ${slot}] == ${view} ? null : ${view}` : view },
    ],
  },
  {
    $if: {
      condition: { $: `${SLOT_PAGES}[${slot}]` },
      then: { $invoke: 'navigation.navigate', args: [{ $: `navigation.spacePath + ${SLOT_PAGES}[${slot}]` }] },
    },
  },
  {
    $if: {
      condition: { $: `${slot} == 'channel'` },
      then: { $invoke: 'navigation.navigate', args: [{ $: channelPath('spaceSettings.currentSpace.root') }] },
    },
  },
];

export const SLOTS_WITH_VIEWS = 'spaceSettings.viewSlots.filter(s, count(s.options) > 0)';
const VIEW_SLOT_OF = "split(event.detail.value, '|')[1]";
const VIEW_OF = "split(event.detail.value, '|')[2]";

const viewsGroup = group(
  'views',
  'Views',
  'squares-four',
  [
    {
      type: '$each',
      props: { items: { $: SLOTS_WITH_VIEWS }, as: 'slot' },
      children: [
        {
          type: '$each',
          props: { items: { $: 'slot.options' }, as: 'option' },
          children: [
            treeRow({
              nested: true,
              value: { $: "'view|' + slot.id + '|' + option.id" },
              label: { $: "option.name + ' · ' + slot.label" },
              icon: { $: 'option.icon' },
              /*
                Edit it where it is drawn: shown in its part, then the editor opened on it there — as
                a template's row offers its edit. Only a stored copy, and one of the space's own only
                for whoever runs the space; editing needs the host's editor (`shell`).
              */
              actions: [
                {
                  icon: 'pencil-simple',
                  tooltip: 'Edit this view',
                  when: {
                    $: 'shell && option.editable && (!option.fromSpace || spaceSettings.canAdministerCurrentSpace)',
                  },
                  onClick: [
                    ...showViewIn('slot.id', 'option.id'),
                    { $invoke: 'shell.editView', args: [{ $: 'option.id' }] },
                  ],
                },
              ],
              badge: {
                type: '$if',
                props: {
                  condition: { $: "navigation.params['view-' + slot.id] == option.id" },
                  then: { type: 'we-icon', props: { name: 'check', color: 'accent-text' } },
                },
              },
            }),
          ],
        },
      ],
    },
  ],
  {
    nested: true,
    count: `sum(${SLOTS_WITH_VIEWS}.map(s, count(s.options)))`,
    // Which part the new view is for, then the host's dialog names it — see `shell.startView`.
    action: {
      type: '$if',
      props: {
        condition: { $: 'shell && count(spaceSettings.viewSlots) > 0' },
        then: {
          type: 'DropdownMenu',
          props: {
            triggerIcon: 'plus',
            triggerVariant: 'ghost',
            triggerTitle: 'New view',
            size: 'xs',
            itemSize: 'sm',
            placement: 'bottom-end',
            items: { $: "spaceSettings.viewSlots.map(s, { id: s.id, label: 'For ' + s.label })" },
            onSelect: { $invoke: 'shell.startView', args: [{ $: 'find(spaceSettings.viewSlots, { id: arg.id })' }] },
          },
        },
      },
    },
  },
);

/** Pressing a view: show it in its part, or go back to the default, and go to that part. */
const chooseView: SchemaProp[] = showViewIn(VIEW_SLOT_OF, VIEW_OF, true);

const themesGroup = group(
  'themes',
  'Themes',
  'palette',
  [
    {
      type: '$each',
      props: { items: { $: SPACE_THEME_CHOICES }, as: 'theme' },
      children: [choiceRow('theme', themeChoice())],
    },
  ],
  {
    nested: true,
    count: `count(${SPACE_THEME_CHOICES})`,
    action: newButton('New theme', { $invoke: 'shell.startThemeFork' }),
  },
);

/**
 * WE's built-in blocks, one row a class like Record types': a leaf each, opening its page on the
 * vocabulary map. Open while a block is in focus. They have no + — a block is made where it is used.
 * WE's vocabulary classes are not blocks, and are not here (they are on the Social DNA page).
 */
const blocksGroup = treeRow({
  nested: true,
  value: 'dnagroup|blocks',
  label: 'Blocks',
  icon: 'cube',
  ...revealing("'dnagroup|blocks'", holdsFocus(BLOCK_CLASSES), "'all'"),
  expandable: { $: `count(${BLOCK_CLASSES}) > 0` },
  badge: countPill(`count(${BLOCK_CLASSES})`),
  children: [classRows(BLOCK_CLASSES)],
});

/**
 * Templates: the templates the space can wear, then its Themes, Views and Blocks. Counted by its
 * templates. It always holds its three groups, so it always opens; it is open while a block is in
 * focus, so a block lit on the map is seen lit rather than inside a closed row.
 */
const templatesGroup = group(
  'templates',
  'Templates',
  'layout',
  [
    {
      type: '$each',
      props: { items: { $: SPACE_TEMPLATE_CHOICES }, as: 'template' },
      children: [choiceRow('template', templateChoice())],
    },
    themesGroup,
    viewsGroup,
    blocksGroup,
  ],
  {
    nested: true,
    count: `count(${SPACE_TEMPLATE_CHOICES})`,
    expandable: true,
    openness: {
      ...revealing("'group|templates'", holdsFocus(BLOCK_CLASSES), "'all'"),
    },
    action: newButton('New template', { $invoke: 'shell.startFresh' }),
  },
);

/**
 * Social DNA is open while saved open, or while something in it is in focus or chosen — a definition
 * on the vocabulary map, a flow on the flows page. Closing it then shows all of it.
 */
const SOCIAL_DNA_HELD = holding('group|dna', [
  {
    when: `(${DNA_SHOWN}) && ${DNA_AT} != 'all'`,
    up: { $invoke: 'navigation.setParam', args: [DNA_PARAM, 'all'] },
  },
  flowChosen,
]);

/**
 * What the space has defined about itself — see above: its Record types, its Flows and its Templates,
 * in that order. It always opens, and shows no count. WE's vocabulary classes and the policy are on
 * the Social DNA page its row opens, and are edited in the space's settings (Vocabulary, People).
 */
const socialDna = group('dna', 'Social DNA', 'dna', [classGroupRows(CLASS_GROUPS), flowDefinitions, templatesGroup], {
  expandable: true,
  openness: SOCIAL_DNA_HELD,
});

/** A class row's kind and name — `dna|model|<name>`. */
const DEF_KIND = "split(event.detail.value, '|')[1]";
const DEF_ID = "split(event.detail.value, '|')[2]";

/**
 * Fold the lane behind a row that goes somewhere, on a phone, where the lane is the whole window —
 * `closeWhenCompact` as a compact rail's rows carry it, only this sidebar is a `PanelLane`, not a
 * rail, so it folds through the shell rather than a local. The view's bar opens it again
 * (`showTree`). A row that only opens or closes — a group heading, a template's star — is nowhere
 * new, and leaves the lane be.
 *
 * The phone is read as the surface at `base`, not `layoutStore.narrowWindow`: the window's width is
 * chrome's to know, a template answers to the surface it is drawn in — the same `sm` breakpoint.
 */
const shutOnPhone = closeWhenCompact(
  { $: "surface.tier == 'base'" },
  {
    $invoke: 'layout.setLaneCollapsed',
    args: ['tree', true],
  },
);

/**
 * Where a row of the tree goes, as `{ path, query? }` — `path` an address in the space, `query` the
 * parameters it is opened with — or `''` for a row that goes nowhere (a group's caret, a template or
 * theme being worn, a view chosen for a part).
 *
 * The one answer, asked by both ways of using a row: a press goes there in the main view
 * (`onSelect`, unless that page is already in a panel, which comes forward instead), and dropping a drag
 * of it on the dock opens a page there in a panel of its own (`onRowDrag`). Social
 * DNA's rows are the exception on a press — over the canvas they focus it rather than leave — and the
 * page they open anywhere else is this one.
 *
 * `query` holds the ids, never pasted after a `?`: an interpreted record's id carries its source
 * already encoded (`we://interpreted/ad4m%3A%2F%2Fobj…`), and pasted raw it was decoded on the way
 * back, so the `card` read back was not the record's id and neither its row here nor its card on the
 * page was lit.
 */
export const ROW_PAGE = [
  `event.detail.value == '${CANVAS_ROW}' ? { path: navigation.spacePath + '/canvas' }`,
  `: event.detail.value in [${GROUP_PAGES.map((p) => `'group|${p}'`).join(', ')}] ? { path: navigation.spacePath + '/' + ${ROW_ID} }`,
  `: event.detail.value == 'group|dna' ? { path: navigation.spacePath + '/dna', query: { ${DNA_PARAM}: 'all' } }`,
  `: startsWith(event.detail.value, 'dna|') ? { path: navigation.spacePath + '/dna', query: { ${DNA_PARAM}: ${DEF_KIND} + '|' + ${DEF_ID} } }`,
  `: startsWith(event.detail.value, 'channel|') ? { path: ${channelPath(ROW_ID)} }`,
  `: startsWith(event.detail.value, 'call|') ? { path: ${callPath(ROW_ID)} }`,
  `: startsWith(event.detail.value, 'workflow|') ? { path: ${FLOWS_PAGE}, query: { flow: ${ROW_ID} } }`,
  `: startsWith(event.detail.value, 'run|') ? { path: ${FLOWS_PAGE}, query: { flow: ${RUN_WORKFLOW}, card: ${RUN_RECORD} } }`,
  `: event.detail.value == 'dnagroup|models' ? { path: navigation.spacePath + '/record-types' }`,
  `: event.detail.value in ['group|templates', 'group|themes', 'group|views', 'dnagroup|blocks'] ? { path: navigation.spacePath + '/templates' }`,
  `: event.detail.value == 'dnagroup|flows' ? { path: ${FLOWS_PAGE}, query: { flow: '' } }`,
  `: ''`,
].join(' ');

/** The inputs of a row's `page` panel: one instance per page, so the same page is the same panel. */
const PAGE_INPUTS = `{ path: (${ROW_PAGE}).path, query: (${ROW_PAGE}).query ?? {} }`;

/** The row's page brought forward where it is already in a panel, and `otherwise` only where it is not: one page in one place. */
const revealOr = (otherwise: SchemaProp): SchemaProp => ({
  $invoke: 'viewState.revealPanel',
  args: ['page', { $: PAGE_INPUTS }],
  onSuccess: [{ $if: { condition: { $: "result == ''" }, then: otherwise } }],
});

/** A Social DNA row: over the canvas it focuses the vocabulary map; elsewhere it is a page like any other. */
const dnaRow = (focus: string): SchemaProp => ({
  $if: { condition: { $: IN_CANVAS }, then: showDna(focus), else: revealOr(dnaPage(focus)) },
});

/**
 * What choosing a row does, by the kind its value names.
 *
 * Every row is a place. A group's row opens its page — Channels, Calls, Flows and People are full
 * views of what the group lists — and opens or closes the group, as its caret does. Opening on a press
 * but closing only on the caret read as two rules for one row, so a press folds as well. Social DNA's
 * page is the vocabulary map (`showDna`).
 */
const onSelect: SchemaProp = [
  {
    $if: {
      // Social DNA opens and closes as `holding` says.
      condition: { $: "startsWith(event.detail.value, 'group|') && event.detail.value != 'group|dna'" },
      then: { $toggleLocalIn: 'openRows', value: { $: 'event.detail.value' } },
    },
  },
  {
    $if: {
      condition: { $: "startsWith(event.detail.value, 'dnagroup|') && event.detail.value != 'dnagroup|flows'" },
      then: { $toggleLocalIn: 'openRows', value: { $: 'event.detail.value' } },
    },
  },
  // Flow types opens as Social DNA's group does, and lists every flow: see `ROW_PAGE`.
  {
    $if: { condition: { $: "event.detail.value == 'dnagroup|flows'" }, then: FLOWS_HELD.press },
  },
  /*
    Social DNA is the vocabulary map: over the canvas when the address is the canvas, its own page elsewhere.
    A press flips only what is saved, not `SOCIAL_DNA_HELD.press`, whose close moves choices up: over the
    canvas `dnaRow` already focuses all of it, and a page brought forward from a dock must leave the main
    view's flow chosen.
  */
  {
    $if: {
      condition: { $: "event.detail.value == 'group|dna'" },
      then: [toggle('group|dna'), dnaRow("'all'"), shutOnPhone],
    },
  },
  /*
    A class is lit on the vocabulary map when the address is the canvas and is its page elsewhere,
    where its records are.
  */
  {
    $if: {
      condition: { $: "startsWith(event.detail.value, 'dna|')" },
      then: [dnaRow(`${DEF_KIND} + '|' + ${DEF_ID}`), shutOnPhone],
    },
  },
  // Every other row that is a page goes to it — the page a drag of the row would keep open.
  {
    $if: {
      condition: {
        $: `(${ROW_PAGE}) != '' && event.detail.value != 'group|dna' && !startsWith(event.detail.value, 'dna|')`,
      },
      /*
        A page already open in the dock is brought forward; only a page that is not goes to the main view.
        The query is always stated, empty too: a bare path brings back the query last seen there, so
        the Canvas row reopened the card last inspected on the canvas.
      */
      then: revealOr([
        {
          $invoke: 'navigation.navigate',
          args: [{ $: `(${ROW_PAGE}).path` }, { $: `{ query: (${ROW_PAGE}).query ?? {} }` }],
        },
        shutOnPhone,
      ]),
    },
  },
  {
    $if: {
      condition: { $: "startsWith(event.detail.value, 'view|')" },
      then: [...chooseView, shutOnPhone],
    },
  },
  // A template or a theme is worn by choosing it, as in the rail's pickers.
  {
    $if: {
      condition: { $: "startsWith(event.detail.value, 'template|')" },
      then: chooseTemplate(ROW_ID),
    },
  },
  {
    $if: {
      condition: { $: "startsWith(event.detail.value, 'theme|')" },
      then: chooseTheme(ROW_ID),
    },
  },
];

/**
 * Where the main view goes once the row it shows is in the dock: the Feed, or the canvas when the
 * docked page is the Feed itself.
 */
export const MAIN_AFTER_DOCKING = [
  `event.detail.value == 'channel|' + spaceSettings.currentSpace.root`,
  `? navigation.spacePath + '/canvas' : ${channelPath('spaceSettings.currentSpace.root')}`,
].join(' ');

/**
 * A row pulled out of the tree: a page of it, shown as an outline under the pointer while it is held.
 * Released over a snap point or lane edge it opens there in a panel (`page`) titled by the row's own
 * words; released over nothing it opens nothing. A page already in a panel is moved, never opened
 * twice. If the row is the page the main view shows, the main view then goes elsewhere
 * (`MAIN_AFTER_DOCKING`). The press that began the drag is what allows it.
 */
const onRowDrag: SchemaProp = {
  $if: {
    condition: { $: `(${ROW_PAGE}) != ''` },
    then: {
      $invoke: 'viewState.dragPanel',
      onSuccess: [
        {
          $if: {
            condition: { $: `result != '' && (${SELECTED_EXPR}) == event.detail.value` },
            then: { $invoke: 'navigation.navigate', args: [{ $: MAIN_AFTER_DOCKING }] },
          },
        },
      ],
      args: [
        'page',
        { $: PAGE_INPUTS },
        {
          $: '{ x: event.detail.clientX, y: event.detail.clientY, pointerId: event.detail.pointerId }',
        },
        // Titled as its row reads: the tree sends the row's label.
        { $: "{ title: event.detail.label ? event.detail.label : 'Page' }" },
      ],
    },
  },
};

/**
 * The space's face, its name and what it is for, the way to its settings, and the way to fold the
 * tree away. d12's header: a rounded-square avatar — the space's, where other avatars are people's
 * circles — with the name beside it and the description under the name.
 */
const header: SchemaNode = {
  type: 'Row',
  // Wraps: in a narrow sidebar the two buttons drop under the name rather than leaving it a letter.
  props: { gap: '300', ay: 'center', wrap: true, px: INSET, pt: '400', pb: '300' },
  children: [
    // Large enough to stand beside the name and two lines of what the space is for.
    ...spaceFace({ size: 'xl', r: '600', lines: 2, minWidth: '5rem' }),
    {
      type: 'we-tooltip',
      props: { content: 'Space settings', placement: 'bottom' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'md',
            square: true,
            label: 'Space settings',
            onClick: {
              $if: {
                condition: { $: 'shell.spaceSettingsOpen' },
                then: { $invoke: 'shell.closeSpaceSettings' },
                else: { $invoke: 'shell.openSpaceSettings' },
              },
            },
          },
          children: [{ type: 'we-icon', props: { name: 'gear-six' } }],
        },
      ],
    },
    {
      type: 'we-tooltip',
      props: { content: 'Hide the sidebar', placement: 'bottom' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'md',
            square: true,
            label: 'Hide the sidebar',
            onClick: { $invoke: 'layout.setLaneCollapsed', args: ['tree', true] },
          },
          children: [{ type: 'we-icon', props: { name: 'sidebar-simple' } }],
        },
      ],
    },
  ],
};

/**
 * The way to say what the space is for, while nobody has: d12's dashed box, not yet written and a
 * press away from being. Once there is a description the header carries it.
 */
const purpose: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: '!spaceSettings.currentSpace.description && spaceSettings.canAdministerCurrentSpace' },
    then: {
      type: 'Column',
      props: { px: INSET, pb: '300' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'bare',
            ax: 'start',
            width: '100%',
            p: '300',
            r: 'surface',
            border: '1px dashed border-strong',
            onClick: { $invoke: 'shell.openSpaceSettings', args: ['about'] },
          },
          children: [
            {
              type: 'we-text',
              props: { variant: 'overline', color: 'accent-text' },
              children: ['What is this space for?'],
            },
          ],
        },
      ],
    },
  },
};

/**
 * Who is in the space, as a stack of faces and a count above the search: present, but one line.
 * Pressing it opens the People page, the full list. A row per person in the tree took a line each.
 */
const peopleStrip: SchemaNode = {
  type: 'Row',
  props: { px: INSET, pb: '300' },
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'bare',
        label: 'People',
        onClick: [{ $invoke: 'navigation.navigate', args: [{ $: "navigation.spacePath + '/people'" }] }, shutOnPhone],
      },
      children: [peopleRow({ items: { $: MEMBERS }, noun: 'member', size: 'xs', max: 6 })],
    },
  ],
};

/**
 * d12's "Find or ask": one field for finding something in the space and asking the space's assistant.
 *
 * Typing only holds the draft on `local.findQuery` — nothing searches as it is typed.
 * Enter asks: the question opens a chat scoped to this one dataset, a window over the space
 * (a sheet on a phone) whose tools may not reach any other.
 */
const findOrAsk: SchemaNode = {
  type: 'Column',
  props: { px: INSET, pb: '500' },
  $localState: { findQuery: { type: 'string', initial: '' } },
  children: [
    {
      type: 'we-input',
      props: {
        placeholder: 'Find or ask',
        value: { $: 'local.findQuery' },
        onInput: { $setLocal: 'findQuery', value: { $: 'event.detail' } },
        onKeyDown: {
          $if: {
            // `isComposing` rides the detail now (we-input forwards it): an Enter still in an IME
            // composition is the IME's, not an ask.
            condition: { $: "event.detail.key == 'Enter' && !event.detail.isComposing && trim(local.findQuery)" },
            then: [
              {
                $invoke: 'shell.openChat',
                args: [
                  {
                    $: `{ spaceName: spaceSettings.currentSpace.name, draft: local.findQuery }`,
                  },
                ],
              },
              { $setLocal: 'findQuery', value: '' },
            ],
          },
        },
      },
      children: [
        { type: 'we-icon', slot: 'start', props: { name: 'magnifying-glass', color: 'text-muted', mr: '200' } },
      ],
    },
  ],
};

/**
 * Start a call here. Shown only while no call is running, so this is only ever a new call.
 *
 * `startCall`, not `goToCall`: with nothing running, `goToCall` continues the call the address
 * names, and on this space the address names one long after it ended. Joining a call puts it in
 * `?call=`, nothing takes it out, and the router gives a page back its last query string. So a
 * Calls list where a call was once started kept naming that call, and Start a call there rejoined
 * the first call the space ever had. Picking a past call back up is its page's own button.
 */
const callButton: SchemaNode = {
  type: '$if',
  props: {
    // Only while there is no call here: once there is, its row under Calls, tagged Live, is the way in.
    condition: { $: 'modules.call.canCall && !count(modules.call.liveCalls)' },
    then: {
      type: 'Column',
      props: { p: '300', ax: 'start' },
      children: [
        {
          type: 'we-button',
          // Solid, in the accent: starting a call is the one thing the tree invites.
          props: { variant: 'solid', onClick: { $invoke: 'modules.call.startCall' } },
          children: [{ type: 'we-icon', props: { name: 'phone' } }, 'Start a call'],
        },
      ],
    },
  },
};

/**
 * The new-channel dialog, opened by a boolean local the caller declares — the tree's + and the empty
 * channel's "Make a channel" card each hold their own.
 */
export const newChannelDialog = (openLocal: string): SchemaNode =>
  formModal({
    open: { $: `local.${openLocal}` },
    close: { $setLocal: openLocal, value: false },
    title: 'New channel',
    size: 'sm',
    localState: { channelName: { type: 'string', initial: '' } },
    children: [field({ name: 'channelName', label: 'Name', placeholder: 'What it is about' })],
    disabled: { $: '!trim(local.channelName)' },
    submitLabel: 'Make channel',
    submit: {
      $invoke: 'record.create',
      args: [
        'CollectionBlock',
        { kind: 'channel', title: { $: 'trim(local.channelName)' } },
        { parent: { id: { $: 'spaceSettings.currentSpace.root' }, relation: 'children', entity: 'CollectionBlock' } },
      ],
    },
  });

/** The channels under the space's root, oldest first — General is the root itself. Shared with the Channels page. */
export const SUB_CHANNELS = {
  entity: 'CollectionBlock',
  where: { kind: 'channel' },
  scope: { anchor: 'CollectionBlock', via: 'children', anchorId: { $: 'spaceSettings.currentSpace.root' } },
  order: { createdAt: 'asc' },
  limit: 100,
  when: { $: 'spaceSettings.currentSpace.root' },
};

/**
 * The space's calls, newest first. The tree lists the latest few; the Calls page more.
 *
 * By the fields a call row draws — its id, title and time (see `LIVE` and the rows above). A whole
 * call also carries the id of every line said in it, which is most of what a call weighs.
 */
export const CALLS = {
  entity: 'CollectionBlock',
  where: { kind: 'call' },
  order: { createdAt: 'desc' },
  select: ['title', 'createdAt'],
};

/**
 * The sidebar's latest calls. The Feed's empty-space prompt asks whether there is any call with this
 * same question, so the renderer holds one subscription for both rather than a second for a count.
 *
 * Read once the first screen is up: neither is on the Feed's first page, and the executor answers one
 * read at a time. The prompt waits for the answer (`anyCallStatus`), so it is never shown wrongly
 * meanwhile.
 */
export const LATEST_CALLS = { ...CALLS, limit: 12, when: { $: 'weApp.spaces.firstScreenOpen' } };

/** The tree section, as the space template's left lane holds it — the lane paints the chrome behind it. */
export const treeSection: SchemaNode = {
  type: 'Column',
  props: { width: '100%', height: '100%' },
  $localState: {
    openRows: {
      type: 'array',
      // Calls and Flows start open: what is going on in the space, before what it has defined.
      initial: ['group|calls', 'group|flows'],
      persist: 'coasys.tree.open',
    },
  },
  $queries: { calls: LATEST_CALLS },
  children: [
    header,
    purpose,
    peopleStrip,
    findOrAsk,
    {
      type: 'Column',
      props: { flex: '1', minHeight: '0', overflowY: 'auto', px: '200' },
      children: [
        { type: 'we-text', props: { variant: 'overline', px: '200', pb: '100' }, children: ['Space'] },
        {
          type: 'we-tree',
          /*
            The caret at the end: a row is a place, pressed to go there, and the caret beside its count
            is the one thing that folds. Guides drop from each row's glyph, so a lead's width is given.
          */
          props: {
            label: 'This space',
            selected: { $: SELECTED_EXPR },
            onSelect,
            onRowDrag,
            caret: 'end',
            lead: TREE_LEAD,
          },
          children: [feedRow, canvasRow, calls, activeFlows, socialDna],
        },
      ],
    },
    callButton,
  ],
};
