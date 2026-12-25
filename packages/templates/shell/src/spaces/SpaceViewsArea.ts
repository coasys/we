/**
 * The space panel's Views & modules area: the pages of the space in order, what runs in it, what its
 * calls look for, and — folded — the settings its modules declare and the view each slot shows.
 *
 * ## Two answers on every row
 *
 * Each page and module carries two layers' answers (`spaceStore.spaceFeatures`): the community's,
 * which is the switch, and this person's own, which is the eye. The eye hides it for them alone,
 * and while it does the row says "Hidden for you" in a warning colour, since that is the choice a
 * person forgets they made. Settings → Spaces & data draws the same two layers as two labelled
 * switches (`SpaceViews.ts`, `SpaceSettings.ts`); the writes are the same.
 *
 * ## Reordering
 *
 * Only the pages the space has are in the drag zone: a page it does not have has no position, and the
 * zone reports every id it holds, so leaving them in would turn them all on with the first drag. The
 * pages it does not have follow, with the switch that adds them.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { addViewSheet, type Content, toggleChip, visibilityToggle } from '@we/template-kit';

import { HOW_NAME, RECORD_TYPES_WORD } from './howName.ts';
import { onSpace } from './onSpace.ts';
import { cardRow, fold, foldCard, headButton, panelCard, tileIcon, words } from './panelParts.ts';
import { ADDABLE, libraryPickerModal } from './spacePicker.ts';
import { MINE, settingControl } from './SpaceSettings.ts';
import { CHOOSABLE_SLOTS, slotSelect } from './SpaceViews.ts';

const FEATURES = 'weApp.spaces.spaceFeatures[space.id]';
/** The pages the space has, in its order. */
const ON_VIEWS = `filter(${FEATURES}.views, { enabled: true })`;
/** The pages it could have and does not. */
const OFF_VIEWS = `filter(${FEATURES}.views, { enabled: false })`;
const MODULES = `${FEATURES}.modules`;

/** Whether this person has hidden the page `view` for themselves, in a space that has it. */
const VIEW_HIDDEN = 'view.enabled && !view.visible';
/** Whether this person has hidden the module `mod` for themselves, where it runs and is installed. */
const MOD_HIDDEN = 'mod.enabled && mod.installed && !mod.visible';

/** A row's name and the line under it, dimmed while hidden for this person. */
function rowWords(name: Content, sub: Content, subColor: SchemaProp, hidden: string): SchemaNode {
  return {
    type: 'Column',
    props: { gap: 'lines', flex: '1', minWidth: '0' },
    children: [
      words([name], {
        fontSize: '200',
        fontWeight: 'medium',
        truncate: true,
        opacity: { $: `(${hidden}) ? '550' : '1'` },
      }),
      words([sub], { fontSize: '100', color: subColor, lineHeight: '1.4', truncate: true }),
    ],
  };
}

/** A row's glyph on its tile, dimmed while hidden for this person. */
function rowTile(icon: string, hidden: string): SchemaNode {
  return {
    type: 'Column',
    props: { flexShrink: '0', opacity: { $: `(${hidden}) ? '550' : '1'` } },
    children: [tileIcon({ $: icon })],
  };
}

/** Where the eye would be, kept empty so a row without one lines up with the rest. */
const eyeSlot: SchemaNode = { type: 'Column', props: { width: '2rem', height: '2rem', flexShrink: '0' } };

/** The community's switch: whether everyone has it. */
function everyoneSwitch(checked: string, onChange: SchemaProp, label: string): SchemaNode {
  return {
    type: 'we-switch',
    props: { checked: { $: checked }, disabled: { $: '!space.canAdminister' }, label: { $: label }, onChange },
  };
}

// ── Views ────────────────────────────────────────────────────────────────────

/**
 * The grip a page is dragged by.
 *
 * A native carrier for `data-we-handle` with a focusable button inside, as on Settings → Spaces & data
 * (`SpaceViews.ts`), for the same reasons: `we-sortable` reads the attribute from the DOM, and a web
 * component's props are assigned as properties; and the button keeps the keyboard path, Space on a
 * focused grip picking the row up.
 */
const grip: SchemaNode = {
  type: 'div',
  props: { 'data-we-handle': '', style: { display: 'flex', cursor: 'grab' } },
  children: [
    {
      type: 'we-button',
      props: {
        label: { $: "'Move ' + view.name" },
        title: 'Drag to reorder',
        variant: 'bare',
        cursor: 'grab',
        activeProps: { cursor: 'grabbing' },
        color: 'text-faint',
      },
      children: [{ type: 'we-icon', props: { name: 'dots-six-vertical', size: 'xs' } }],
    },
  ],
};

/** One page: its grip (where a drag means something), tile, name and line, eye and switch. */
function viewRow(draggable: boolean, divided: SchemaProp): SchemaNode {
  return cardRow(
    [
      ...(draggable
        ? [{ type: '$if', props: { condition: { $: 'space.canAdminister' }, then: grip } } as SchemaNode]
        : [
            {
              type: '$if',
              props: {
                condition: { $: 'space.canAdminister' },
                then: { type: 'Column', props: { width: '14px', flexShrink: '0' } },
              },
            } as SchemaNode,
          ]),
      rowTile('view.icon', VIEW_HIDDEN),
      rowWords(
        { $: 'view.name' },
        { $: `(${VIEW_HIDDEN}) ? 'Hidden for you' : (view.enabled ? view.description : 'Not in this space')` },
        { $: `(${VIEW_HIDDEN}) ? 'orange-text' : 'text-muted'` },
        VIEW_HIDDEN,
      ),
      {
        type: '$if',
        props: {
          condition: { $: 'view.enabled' },
          then: visibilityToggle({
            hidden: { $: '!view.visible' },
            // What the eye turns it to: the opposite of what it is.
            onToggle: {
              $invoke: 'spaceSettings.setViewVisible',
              args: [{ $: 'view.id' }, { $: '!view.visible' }, { $: 'space.id' }],
            },
          }),
          else: eyeSlot,
        },
      },
      everyoneSwitch(
        'view.enabled',
        onSpace('setViewEnabled', 'view: view.id, on: event.detail'),
        "view.name + ' for everyone'",
      ),
    ],
    { gap: '250' },
    divided,
  );
}

/**
 * The draggable carrier: a native `div`, because `we-sortable` reads `data-we-id` as a DOM attribute.
 * Its width is the box the drag geometry measures. The same carrier Settings → Spaces & data uses.
 */
const draggableView: SchemaNode = {
  type: 'div',
  props: { 'data-we-id': { $: 'view.id' }, style: { width: '100%' } },
  children: [viewRow(true, { $: `view.id != first(${ON_VIEWS}).id` })],
};

/** What the eye and the switch each answer for, once above the rows. */
const legend: SchemaNode = {
  type: 'Row',
  props: { ax: 'end', gap: '350', px: '100', pb: '50', color: 'text-faint' },
  children: [
    {
      type: 'Row',
      props: { gap: '0.3125rem', ay: 'center' },
      children: [
        { type: 'we-icon', props: { name: 'eye', size: '325' } },
        words(['just for you'], { fontSize: '50', color: 'text-faint' }),
      ],
    },
    {
      type: 'Row',
      props: { gap: '0.3125rem', ay: 'center' },
      children: [
        { type: 'Column', props: { width: '20px', height: '11px', r: 'pill', bg: 'accent', flexShrink: '0' } },
        words(['for everyone'], { fontSize: '50', color: 'text-faint' }),
      ],
    },
  ],
};

/** The library's picker, which the cards' Add buttons open where the sheet is not offered. Declared by the area. */
const PICKER = 'viewsPickerOpen';

/** The Add a view sheet. Declared by the area. */
const SHEET = 'addViewOpen';

/** A card's Add, where the library has something this person may add here. */
function addButton(label: string): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: `count(${ADDABLE}) > 0` },
      then: headButton(label, 'plus', { $setLocal: PICKER, value: true }, 'outline'),
    },
  };
}

/**
 * Add a view: the sheet, for whoever runs the space, and only for the space on screen whose template
 * declares the slots its views go in, since those are what it offers. Anywhere else the card's Add
 * is the library's, as the modules card's is.
 */
const addViewButton: SchemaNode = {
  type: '$if',
  props: {
    condition: {
      $: 'space.canAdminister && space.id == weApp.spaces.currentDataset.id && count(spaceSettings.viewSlots)',
    },
    then: headButton('Add a view', 'plus', { $setLocal: SHEET, value: true }, 'outline'),
    else: addButton('Add a view'),
  },
};

const viewsCard: SchemaNode = panelCard({
  title: 'Views',
  sub: {
    $: "space.canAdminister ? 'The pages of this space, in order. Drag to reorder.' : 'The pages of this space. You can hide any of them just for you.'",
  },
  action: addViewButton,
  children: [
    legend,
    {
      type: 'we-sortable',
      props: {
        locked: { $: '!space.canAdminister' },
        // `arg.detail` is where we-sortable puts the reordered ids.
        onReorder: onSpace('reorderViews', 'order: arg.detail'),
      },
      children: [{ type: '$each', props: { items: { $: ON_VIEWS }, as: 'view' }, children: [draggableView] }],
    },
    {
      // Folded: a space has a handful of pages, and the list of every page it could add would bury them.
      type: '$if',
      props: {
        condition: { $: `count(${OFF_VIEWS})` },
        then: {
          type: 'Column',
          props: { gap: '0', width: '100%', pt: '100', borderTop: '1px solid border' },
          children: [
            fold('offViewsOpen', { $: `count(${OFF_VIEWS}) + ' more this space could show'` }, [
              {
                type: '$each',
                props: { items: { $: OFF_VIEWS }, as: 'view' },
                children: [viewRow(false, { $: `view.id != first(${OFF_VIEWS}).id` })],
              },
            ]),
          ],
        },
      },
    },
  ],
});

/**
 * Where the space's template draws its own pages rather than a list of them — a showcase template
 * has channels, not sections — there is nothing to switch, and the card says so.
 */
const noViewsCard: SchemaNode = panelCard({
  title: 'Views',
  sub: 'The template this space uses arranges its own pages rather than drawing from a list of views, so there is nothing to switch here.',
  children: [],
});

// ── Modules ──────────────────────────────────────────────────────────────────

const moduleRow: SchemaNode = cardRow(
  [
    rowTile('mod.icon', MOD_HIDDEN),
    rowWords(
      { $: 'mod.name' },
      {
        $: `(${MOD_HIDDEN}) ? 'Hidden for you' : (mod.enabled && !mod.installed ? 'Runs here, but not installed for you — turn it on in Settings → Modules.' : mod.description)`,
      },
      { $: `(${MOD_HIDDEN}) ? 'orange-text' : (mod.enabled && !mod.installed ? 'warning-text' : 'text-muted')` },
      MOD_HIDDEN,
    ),
    {
      type: '$if',
      props: {
        // Nothing to hide where it does not run, or is not installed for this person.
        condition: { $: 'mod.enabled && mod.installed' },
        then: visibilityToggle({
          hidden: { $: '!mod.visible' },
          onToggle: {
            $invoke: 'spaceSettings.setModuleVisible',
            args: [{ $: 'mod.id' }, { $: '!mod.visible' }, { $: 'space.id' }],
          },
        }),
        else: eyeSlot,
      },
    },
    everyoneSwitch(
      'mod.enabled',
      onSpace('setModuleEnabled', 'module: mod.id, on: event.detail'),
      "mod.name + ' for everyone'",
    ),
  ],
  {},
  { $: `mod.id != first(${MODULES}).id` },
);

const modulesCard: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${MODULES})` },
    then: panelCard({
      title: 'Modules',
      sub: 'What runs in this space.',
      action: addButton('Add'),
      children: [{ type: '$each', props: { items: { $: MODULES }, as: 'mod' }, children: [moduleRow] }],
    }),
  },
};

// ── AI in calls ──────────────────────────────────────────────────────────────

/** A setting's row: its name and the line under it, then its control. */
function settingRow(
  name: Content,
  sub: Content,
  control: SchemaNode,
  props: Record<string, SchemaProp> = {},
): SchemaNode {
  return {
    type: 'Row',
    props: { gap: 'peers', ay: 'center', py: '250', width: '100%', minWidth: '0', ...props },
    children: [
      {
        type: 'Column',
        props: { gap: 'lines', flex: '1', minWidth: '0' },
        children: [
          words([name], { fontSize: '200', fontWeight: 'medium' }),
          words([sub], { fontSize: '100', color: 'text-muted', lineHeight: '1.4' }),
        ],
      },
      control,
    ],
  };
}

/** What a new call can look for, with the kind's own name where it has one. */
const CANDIDATES = "recordTypes.interpretable.filter(c, c != 'Relationship')";
const TARGETS = 'weApp.spaces.interpretationTargets';

/**
 * Whether new calls here look for things on their own, and what. A community default copied into each
 * new call or channel, which then holds its own; it spends a member's AI call each time, said up front.
 * Read for the open space only (`spaceSettings.currentSpace`), which the panel's always is.
 */
const aiCard: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'space.id == weApp.spaces.currentDataset.id' },
    then: panelCard({
      title: 'AI in calls',
      sub: 'Runs on a member’s node, and costs them an AI call each time.',
      children: [
        settingRow(
          'Look for things in new calls',
          {
            $: "space.canAdminister ? 'Writes down what it is set to look for as the conversation happens. Each call can change it.' : 'Each call can change it. Changing this default needs someone who administers the space.'",
          },
          {
            type: 'we-switch',
            props: {
              label: 'Look for things in new calls',
              checked: { $: 'spaceSettings.currentSpace.autoInterpret == true' },
              disabled: { $: '!space.canAdminister' },
              onChange: onSpace('setSpaceInterpretation', 'autoInterpret: event.detail'),
            },
          },
          { pt: '0' },
        ),
        {
          type: '$if',
          props: {
            condition: { $: `count(${CANDIDATES})` },
            then: {
              type: 'Row',
              props: { gap: 'related', wrap: true, pt: '100' },
              children: [
                {
                  type: '$each',
                  props: { items: { $: CANDIDATES }, as: 'candidate' },
                  children: [
                    toggleChip({
                      label: { $: 'find(recordTypes.kinds, { value: candidate }).label ?? candidate' },
                      on: { $: `candidate in ${TARGETS}` },
                      checked: true,
                      disabled: { $: '!space.canAdminister' },
                      onClick: onSpace('setSpaceInterpretation', `entity: candidate, on: !(candidate in ${TARGETS})`),
                    }),
                  ],
                },
              ],
            },
            else: words(
              [
                {
                  $: `'Nothing in this space can be looked for yet. ' + ${RECORD_TYPES_WORD} + ' declare it, in ' + ${HOW_NAME} + '.'`,
                },
              ],
              {
                fontSize: '100',
                color: 'text-faint',
              },
            ),
          },
        },
      ],
    }),
  },
};

// ── Module settings and default views ────────────────────────────────────────

/** Above each row of the fold: a hairline, as between a card's rows. */
const RULE = { borderTop: '1px solid border' };

/**
 * One setting a module declares, with the community's answer and — where the setting is this
 * person's to answer too — their own beside it. The controls are Settings → Spaces & data's.
 */
const moduleSettingRow: SchemaNode = settingRow(
  { $: 'setting.label' },
  {
    $: `setting.locked ? 'Set by this deployment, so it cannot be changed here.' : (${MINE}.locked ? 'Switched off for everyone here, so you cannot turn it on for yourself.' : setting.groupLabel)`,
  },
  {
    type: 'Row',
    props: { gap: 'peers', ay: 'center', flexShrink: '0' },
    children: [
      {
        type: '$if',
        props: {
          condition: { $: 'setting.set && space.canAdminister' },
          then: {
            type: 'we-button',
            props: {
              variant: 'ghost',
              size: 'xs',
              title: 'Stop deciding this here',
              onClick: onSpace('setSpaceModuleSetting', 'group: setting.group, key: setting.key'),
            },
            children: ['Use default'],
          },
        },
      },
      {
        type: '$if',
        props: {
          condition: { $: MINE },
          then: {
            type: 'we-tooltip',
            props: { content: 'Just for you' },
            children: [
              settingControl({
                value: { $: `${MINE}.value` },
                disabled: { $: `${MINE}.locked` },
                write: (detail) => ({
                  $invoke: 'spaceSettings.setMyModuleSetting',
                  args: [{ $: 'setting.group' }, { $: 'setting.key' }, { $: detail }],
                }),
              }),
            ],
          },
        },
      },
      {
        type: 'we-tooltip',
        props: { content: 'For everyone' },
        children: [
          settingControl({
            value: { $: 'setting.value' },
            disabled: { $: '!space.canAdminister || setting.locked' },
            write: (detail) =>
              onSpace('setSpaceModuleSetting', `group: setting.group, key: setting.key, value: ${detail}`),
          }),
        ],
      },
    ],
  },
  RULE,
);

/** Which view a slot of the space's template shows, for everyone. */
const slotSettingRow: SchemaNode = settingRow({ $: 'slot.label' }, 'Default view', slotSelect, RULE);

const settingsFold: SchemaNode = foldCard('moduleSettingsOpen', 'Module settings and default views', [
  {
    type: 'Column',
    props: { gap: '0', width: '100%', px: '150' },
    children: [
      {
        // Where a setting is this person's to answer too, it has two controls: said once, above them.
        type: '$if',
        props: {
          condition: { $: 'count(spaceSettings.myModuleSettings) > 0' },
          then: words(['Where there are two, the first is just for you and the second for everyone.'], {
            fontSize: '50',
            color: 'text-faint',
          }),
        },
      },
      {
        type: '$each',
        props: { items: { $: 'weApp.spaces.spaceModuleSettings' }, as: 'setting' },
        children: [moduleSettingRow],
      },
      {
        type: '$if',
        props: {
          condition: { $: 'space.id == weApp.spaces.currentDataset.id' },
          then: {
            type: 'Column',
            props: { gap: '0', width: '100%' },
            children: [
              { type: '$each', props: { items: { $: CHOOSABLE_SLOTS }, as: 'slot' }, children: [slotSettingRow] },
            ],
          },
        },
      },
    ],
  },
]);

export const spaceViewsArea: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', width: '100%' },
  $localState: {
    [PICKER]: { type: 'boolean', initial: false },
    [SHEET]: { type: 'boolean', initial: false },
    moduleSettingsOpen: { type: 'boolean', initial: false },
    offViewsOpen: { type: 'boolean', initial: false },
  },
  children: [
    {
      type: '$if',
      props: { condition: { $: `${FEATURES}.usesViews` }, then: viewsCard, else: noViewsCard },
    },
    modulesCard,
    aiCard,
    settingsFold,
    libraryPickerModal({ shelf: 'views', title: 'Add to what this space shows', openLocal: PICKER }),
    addViewSheet({ open: SHEET, to: 'this space' }),
  ],
};
