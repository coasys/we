/**
 * A space's panel in the WE app: a hub of areas, each one about the space for everybody to read and
 * for whoever runs it to change.
 *
 * ## Why a hub
 *
 * The panel was a row of seven tabs that grew one at a time — About, People, Appearance, Features,
 * Vocabulary, Flows, Status — and at 440px the strip scrolled sideways, so most of what a space has
 * was behind a tab nobody could see. The hub opens on the space itself (its picture, its sync light,
 * the invite) and lists the areas under it as tiles with a line on what each holds. Choosing one
 * opens it in the panel with Back to return. Widened, the tiles become a list down the side and the
 * area opens beside it, so nothing has to be opened twice.
 *
 * The areas are about the space, not about settings: How it works shows the record types, flows and
 * words a space runs on even where its template never draws them, and a member who can change
 * nothing still reads every area. Changing is offered where the space's rules allow it, and the
 * store judges each write again.
 *
 * ## What it reuses
 *
 * The sections are the ones Settings → Spaces & data draws (`SpaceSettings.ts`), so a fix to either
 * reaches both. Only the arrangement around them is this file's.
 *
 * ## Whose panel this is
 *
 * WE's. An app can bring its own (`Bundle.spacePanel`); the Coasys app brings the tabs it has always
 * had, so nothing changes there.
 *
 * Named `.schema.ts` so `pnpm --filter @we/schema-shared validate` checks it.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { expr } from '@we/schema-shared';
import { confirmModal } from '@we/template-kit';

import { spaceAdvancedArea } from './SpaceAdvancedArea.ts';
import { CONTENT_COUNT, CONTENT_QUERIES, spaceContentSection } from './SpaceContent.ts';
import { spaceGraphSection } from './SpaceGraph.ts';
import { spaceHowSection } from './SpaceHow.ts';
import { spaceLookArea } from './SpaceLookArea.ts';
import { spaceOverview } from './SpaceOverview.ts';
import { spacePeopleSection } from './SpacePeople.ts';
import { notAWeSpaceNotice } from './SpaceSettings.ts';
import { spaceViewsArea } from './SpaceViewsArea.ts';

interface Area {
  key: string;
  label: string;
  icon: string;
  /** What is in it, where there is nothing live to say: the line under it in the list down the side. */
  sum: string;
  /** What it holds now, as an expression: the line under its tile on the hub. Absent, `sum`. */
  live?: string;
}

/*
  The open space's counts, for the tiles. Each reads what the area itself draws, so a tile cannot say
  a number its area disagrees with.
*/
const FLOWS = 'filter(workflows.list, { archived: false })';
const VIEWS_ON = 'filter(weApp.spaces.spaceFeatures[space.id].views, { enabled: true })';
const MODULES_ON = 'filter(weApp.spaces.spaceFeatures[space.id].modules, { enabled: true })';
const plural = (n: string, one: string, many: string) => `${n} + (${n} == 1 ? ' ${one}' : ' ${many}')`;
const TEMPLATE_NAME = `find(concat(weApp.templates.spaceTemplates, weApp.templates.builtInTemplates), { id: space.defaultTemplateId }).meta.name`;
const THEME_NAME = `find(concat(appearance.spaceThemes, appearance.builtInThemes, appearance.installedThemes), { id: space.defaultThemeId }).name`;

/** The areas, in the order the hub's tiles and the list down the side name them, after the overview. */
export const PANEL_AREAS: Area[] = [
  {
    key: 'content',
    label: 'Content',
    icon: 'tree-structure',
    sum: 'Everything in it, as a tree',
    live: `${plural(CONTENT_COUNT, 'record', 'records')}`,
  },
  { key: 'graph', label: 'Graph', icon: 'graph', sum: 'How it connects', live: "'How it connects'" },
  {
    key: 'people',
    label: 'People',
    icon: 'users-three',
    sum: 'Members, roles and rules',
    live: `${plural('count(identity.memberDids)', 'member', 'members')} + ' · ' + count(presence.online) + ' here'`,
  },
  {
    key: 'how',
    label: 'How it works',
    icon: 'flow-arrow',
    sum: 'Record types, flows, words',
    live: `${plural('count(recordTypes.spaceDefined)', 'record type', 'record types')} + ' · ' + ${plural(`count(${FLOWS})`, 'flow', 'flows')}`,
  },
  {
    key: 'views',
    label: 'Views & modules',
    icon: 'squares-four',
    sum: 'What the space shows and runs',
    live: `${plural(`count(${VIEWS_ON})`, 'view', 'views')} + ' · ' + ${plural(`count(${MODULES_ON})`, 'module', 'modules')}`,
  },
  {
    key: 'look',
    label: 'Look',
    icon: 'palette',
    sum: 'Its template and theme',
    live: `(${TEMPLATE_NAME} ?? 'Its template') + ' · ' + (${THEME_NAME} ?? 'its theme')`,
  },
  {
    key: 'advanced',
    label: 'Advanced',
    icon: 'wrench',
    sum: 'Sync, the log, identifiers',
    live: "weApp.spaces.spaceSync[space.id].label ?? 'The log, identifiers'",
  },
];

/**
 * The space itself, as an area of its own: its pictures, name and description, the invite, who is in
 * it and how sync is going. First on the hub, and where a widened panel opens.
 */
const OVERVIEW: Area = {
  key: 'overview',
  label: 'Overview',
  icon: 'house',
  sum: 'About, invite, status',
  live: "'About, invite, status'",
};

/** Every area: the overview, then the rest. */
const ALL_AREAS = [OVERVIEW, ...PANEL_AREAS];

/** The open area's name, as an expression. */
const AREA_LABEL = (): string =>
  ALL_AREAS.reduceRight((rest, a) => `local.area == '${a.key}' ? '${a.label}' : (${rest})`, "''");

/**
 * Where the panel opens when something elsewhere points at a setting: the old tab names, which
 * `shell.openSpaceSettings` callers still pass (`'features'`, `'vocabulary'`), read as the area that
 * holds them now. Anything else opens the hub — `'about'` too, which is what the gear passes, and
 * the hub is where the space's own picture, name and invite are.
 */
const OLD_TABS: Array<[string, string]> = [
  ['people', 'people'],
  ['appearance', 'look'],
  ['features', 'views'],
  ['vocabulary', 'how'],
  ['workflows', 'how'],
  ['status', 'advanced'],
];
const OPENS_AT = OLD_TABS.reduceRight(
  (rest, [tab, area]) => `weApp.chrome.spaceSettingsTab == '${tab}' ? '${area}' : (${rest})`,
  "''",
);

/**
 * Wide enough for the areas down the side and the open one beside them: a panel dragged wide or
 * widened. Docked at its usual 440px it is the hub.
 */
const WIDE = 'surface.width >= 760';

/** This panel's dock, for its own widen and close. */
const DOCK = 'shell:space-settings';
const WIDENED = `weApp.layout.dockPlacement['${DOCK}'].maximised`;

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

const goTo = (key: string): SchemaProp => ({ $setLocal: 'area', value: key });

/** An area's glyph on a soft accent square: what every tile and every entry down the side leads with. */
const chip = (icon: string, size: string): SchemaNode => ({
  type: 'Column',
  props: {
    width: size,
    height: size,
    r: '30%',
    ax: 'center',
    ay: 'center',
    flexShrink: '0',
    bg: 'accent-soft',
    color: 'accent-text',
  },
  children: [{ type: 'we-icon', props: { name: icon, size: '450' } }],
});

/** A tile's words: the area, and what it holds. */
const words = (area: Area, live: boolean): SchemaNode => ({
  type: 'Column',
  props: { gap: '0', flex: '1', minWidth: '0', width: '100%' },
  children: [
    text([area.label], { fontSize: '200', fontWeight: 'medium', truncate: true }),
    text([live && area.live ? { $: area.live } : area.sum], { fontSize: '100', color: 'text-muted', truncate: true }),
  ],
});

/** The press that opens an area, on a tile or an entry. */
const pressable = (key: string): Record<string, SchemaProp> => ({
  role: 'button',
  tabindex: 0,
  'aria-current': { $: `local.area == '${key}' ? 'page' : 'false'` },
  cursor: 'pointer',
  minWidth: '0',
  onClick: goTo(key),
});

/** An area as a tile on the hub: its glyph above its name and what it holds now. */
function tile(area: Area): SchemaNode {
  return {
    type: 'Column',
    props: {
      ...pressable(area.key),
      gap: '250',
      p: '300',
      r: '550',
      bg: 'surface',
      border: '1px solid border',
      hoverProps: { borderColor: 'border-hover' },
      transition: 'border-color 150',
    },
    children: [chip(area.icon, '2.125rem'), words(area, true)],
  };
}

/**
 * An area as an entry down the side of the widened panel. `on` says when it is the one open, where
 * that is more than its key: the overview is open on arrival too.
 */
function entry(area: Area, on = `local.area == '${area.key}'`): SchemaNode {
  return {
    type: 'Row',
    props: {
      ...pressable(area.key),
      gap: '250',
      ay: 'center',
      px: '250',
      py: 'item',
      r: '300',
      bg: { $: `${on} ? 'selected' : 'transparent'` },
      hoverProps: { bg: { $: `${on} ? 'selected' : 'item-hover'` } },
      transition: 'background-color 150',
    },
    children: [chip(area.icon, '1.875rem'), words(area, true)],
  };
}

/** The sync light as a dot, in its own colour: green synced, amber waiting, red failed. */
const SYNC = 'weApp.spaces.spaceSync[space.id]';
const syncTone = `${SYNC}.light == 'synced' ? 'success' : ${SYNC}.light == 'failed' ? 'danger' : 'warning'`;
const led = (tone: string): SchemaNode => ({
  type: 'Column',
  props: {
    width: '8px',
    height: '8px',
    r: 'pill',
    flexShrink: '0',
    bg: { $: tone },
    ring: { $: `'0 0 0 3px color-mix(in oklch, var(--we-role-' + (${tone}) + ') 20%, transparent)'` },
  },
});

/** The space's own tile: its picture, or its letters on its colour. */
const spaceTile = (size: string, extra: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-avatar',
  props: {
    image: { $: 'space.avatar' },
    initials: { $: 'space.name' },
    hash: { $: 'space.id' },
    size,
    shape: 'tile',
    fill: 'vivid',
    ...extra,
  },
});

/** Who it is for and how many: "Shared · 6 members", with the sync light. */
const standing: SchemaNode = {
  type: 'Row',
  props: { gap: '150', ay: 'center', minWidth: '0' },
  children: [
    { type: '$if', props: { condition: { $: SYNC }, then: led(syncTone) } },
    text(
      [
        {
          $: `space.kind == 'shared' ? 'Shared · ' + ${plural('count(identity.memberDids)', 'member', 'members')} : 'Personal'`,
        },
      ],
      { fontSize: '100', color: 'text-muted', truncate: true },
    ),
  ],
};

/** The space, named, at the top of the panel while the hub is showing. */
const identity: SchemaNode = {
  type: 'Row',
  props: { gap: '250', ay: 'center', minWidth: '0', flex: '1' },
  children: [
    spaceTile('900'),
    {
      type: 'Column',
      props: { gap: '0', minWidth: '0' },
      children: [text([{ $: 'space.name' }], { fontSize: '300', fontWeight: 'medium', truncate: true }), standing],
    },
  ],
};

/** Back to the hub, naming the space above the area it leaves. */
const backHeader: SchemaNode = {
  type: 'Row',
  props: {
    role: 'button',
    tabindex: 0,
    gap: 'related',
    ay: 'center',
    cursor: 'pointer',
    minWidth: '0',
    flex: '1',
    onClick: goTo(''),
    'aria-label': 'Back to the space',
  },
  children: [
    { type: 'we-icon', props: { name: 'caret-left', size: '500', color: 'text-muted' } },
    {
      type: 'Column',
      props: { gap: '0', minWidth: '0' },
      children: [
        text([{ $: 'space.name' }], { fontSize: '100', color: 'text-muted', truncate: true }),
        text([{ $: AREA_LABEL() }], { fontSize: '300', fontWeight: 'medium', truncate: true }),
      ],
    },
  ],
};

/** A square control in the panel's top, named by its tooltip. */
const windowButton = (icon: SchemaProp, label: SchemaProp, onClick: SchemaProp): SchemaNode => ({
  type: 'we-tooltip',
  props: { content: label, placement: 'bottom' },
  children: [
    {
      type: 'we-button',
      props: { variant: 'ghost', size: 'sm', square: true, label, color: 'text-muted', onClick },
      children: [{ type: 'we-icon', props: { name: icon } }],
    },
  ],
});

/**
 * The panel's top, which it draws itself (the dock gives it no titlebar): the space while the hub is
 * showing, or the way back from an area; then widen (or dock again) and close.
 */
const panelTop: SchemaNode = {
  type: 'Row',
  props: {
    gap: 'peers',
    ay: 'center',
    pl: 'bar',
    /* pinned: no family: header end inset narrower than bar, to hold a button */ pr: '300',
    py: 'bar',
    minHeight: '62px',
    flexShrink: '0',
    borderBottom: '1px solid border',
  },
  children: [
    {
      type: '$if',
      props: { condition: { $: `local.area == '' || ${WIDE}` }, then: identity, else: backHeader },
    },
    {
      type: 'Row',
      props: { gap: 'lines', flexShrink: '0' },
      children: [
        // Not on a phone, where the panel is a sheet and has nothing wider to become.
        {
          type: '$if',
          props: {
            condition: { $: `!weApp.layout.dockGeometry['${DOCK}'].sheet` },
            then: windowButton(
              { $: `${WIDENED} ? 'arrows-in-simple' : 'arrows-out-simple'` },
              { $: `${WIDENED} ? 'Dock' : 'Expand'` },
              { $invoke: 'weApp.layout.toggleMaximiseDock', args: [DOCK] },
            ),
          },
        },
        windowButton('x', 'Close', { $invoke: 'shell.closeSpaceSettings' }),
      ],
    },
  ],
};

const SHARED = "space.kind == 'shared'";

/**
 * Taking the space off this device, and taking a copy of it away. Folded at the foot of the overview,
 * so it is found by somebody looking for it and not by somebody scrolling.
 *
 * Leave and delete are one write (`removeSpace`) said two ways: a shared space goes from this device
 * and the other members keep theirs; a personal one goes altogether.
 */
const dangerZone: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', /* pinned: no family: space under a danger zone */ pb: '200' },
  $localState: { removeOpen: { type: 'boolean', initial: false }, removing: { type: 'boolean', initial: false } },
  children: [
    {
      type: 'Row',
      props: { gap: 'related', wrap: true },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'outline',
            size: 'sm',
            onClick: { $invoke: 'weApp.bundles.exportSpace' },
          },
          children: [{ type: 'we-icon', props: { name: 'download-simple' } }, 'Save as a template file'],
        },
        {
          type: 'we-button',
          props: {
            variant: 'outline',
            size: 'sm',
            tone: 'danger',
            onClick: { $setLocal: 'removeOpen', value: true },
          },
          children: [
            { type: 'we-icon', props: { name: { $: `${SHARED} ? 'sign-out' : 'trash'` } } },
            { $: `${SHARED} ? 'Leave this space' : 'Delete this space'` },
          ],
        },
      ],
    },
    text(
      [
        {
          $: `${SHARED} ? 'Leaving takes the space off this device. The other members keep it, and you can join again with an invite.' : 'Deleting takes the space and everything in it off this device. Nobody else has a copy.'`,
        },
      ],
      { variant: 'footnote', color: 'text-faint' },
    ),
    confirmModal({
      open: { $: 'local.removeOpen' },
      close: { $setLocal: 'removeOpen', value: false },
      title: { $: `${SHARED} ? 'Leave “' + space.name + '”?' : 'Delete “' + space.name + '”?'` },
      body: {
        $: `${SHARED} ? 'It goes from this device. The other members keep their copies, and you can come back with an invite.' : 'The space and everything in it are removed from this device. It cannot be undone.'`,
      },
      confirmLabel: { $: `${SHARED} ? 'Leave' : 'Delete'` },
      busyLocal: 'removing',
      confirm: { $invoke: 'weApp.spaces.removeSpace', args: [{ $: 'space.id' }] },
    }),
  ],
};

/** Each area's body, by key. The sections are Settings → Spaces & data's own. */
const AREA_BODIES: Record<string, SchemaNode[]> = {
  content: [spaceContentSection],
  graph: [spaceGraphSection],
  people: [spacePeopleSection],
  how: [spaceHowSection],
  views: [spaceViewsArea],
  look: [spaceLookArea],
  advanced: [spaceAdvancedArea],
};

/** The open area, by `local.area`. */
const areaBody: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', width: '100%' },
  children: PANEL_AREAS.map((area): SchemaNode => ({
    type: '$if',
    props: {
      condition: { $: `local.area == '${area.key}'` },
      then: { type: 'Column', props: { gap: 'peers', width: '100%' }, children: AREA_BODIES[area.key] },
    },
  })),
};

/** The space itself, at the top of the hub: its cover and picture, what it is, and how sync is going. */
const hero: SchemaNode = {
  type: 'Column',
  props: { bg: 'surface', border: '1px solid border', r: '600', overflow: 'hidden' },
  children: [
    {
      type: 'Column',
      props: {
        height: '74px',
        // Its cover; without one, a quiet band of the card's own ground rather than a colour nobody chose.
        bgImage: {
          $: "spaceSettings.currentSpace.coverImage ? spaceSettings.currentSpace.coverImage : 'linear-gradient(135deg, surface-raised, surface-sunken)'",
        },
        bgFit: 'cover',
      },
    },
    {
      type: 'Column',
      props: { gap: '250', px: 'gutter', pb: '400', mt: '-30px', ax: 'start' },
      children: [
        spaceTile('1600', { ring: '0 0 0 4px var(--we-role-surface)' }),
        {
          type: 'Column',
          props: { gap: 'tight' },
          children: [
            text([{ $: 'space.name' }], { fontSize: '500', fontWeight: 'medium', tag: 'h2' }),
            {
              type: '$if',
              props: {
                condition: { $: 'space.description' },
                then: text([{ $: 'space.description' }], { fontSize: '100', color: 'text-muted', lines: 3 }),
              },
            },
            {
              type: '$if',
              props: {
                condition: { $: SYNC },
                then: {
                  type: 'Row',
                  props: { gap: '150', ay: 'center', mt: '100' },
                  children: [
                    led(syncTone),
                    text([{ $: `${SYNC}.label` }], { fontSize: '100', color: { $: `(${syncTone}) + '-text'` } }),
                  ],
                },
              },
            },
          ],
        },
      ],
    },
  ],
};

/** The invite, one Copy away. The full card, with the guest link, is in the overview. */
const INVITE = 'weApp.spaces.spaceInvites[space.id]';
const inviteRow: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${INVITE}.shareLink` },
    then: {
      type: 'Row',
      props: { gap: 'related', ay: 'center' },
      children: [
        // A field that only shows the link: its size, corners and centring are the theme's.
        {
          type: 'we-input',
          props: {
            readonly: true,
            label: 'Invite link',
            value: { $: `${INVITE}.shareLink` },
            fontFamily: 'mono',
            fontSize: '100',
            color: 'text-muted',
            flex: '1 1 auto',
            minWidth: '0',
          },
        },
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            onClick: { $invoke: 'weApp.spaces.copyShareLink', args: [{ $: 'space.id' }] },
          },
          children: [{ type: 'we-icon', props: { name: 'copy', size: 'xs' } }, 'Invite'],
        },
      ],
    },
  },
};

/** The hub, where no area is open: the space, the invite, and a tile for each area. */
const home: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers' },
  children: [
    hero,
    inviteRow,
    { type: 'Grid', props: { columns: 2, gap: 'related' }, children: ALL_AREAS.map((area) => tile(area)) },
  ],
};

/** The overview, as an area. */
const overview: SchemaNode = spaceOverview({
  goTo,
  live: Object.fromEntries(PANEL_AREAS.map((area) => [area.key, area.live ?? `'${area.sum}'`])),
  leave: dangerZone,
});

/** What scrolls: the hub or the open area. Fills what is left, and scrolls rather than growing. */
const scroller = (children: SchemaNode[], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'Column',
  props: { flex: '1', minHeight: '0', overflowY: 'auto', gap: 'peers', p: '400', ...props },
  children,
});

/** Narrow: the hub, or one area. */
const narrow: SchemaNode = scroller([
  {
    type: '$if',
    props: {
      condition: { $: "local.area == ''" },
      then: home,
      else: { type: '$if', props: { condition: { $: "local.area == 'overview'" }, then: overview, else: areaBody } },
    },
  },
]);

/**
 * Wide: the areas down the side, on the app's own ground, and the open one beside them under its
 * name, in a column a sentence can be read across.
 */
const wide: SchemaNode = {
  type: 'Row',
  props: { flex: '1', minHeight: '0', ay: 'stretch' },
  children: [
    {
      type: 'Column',
      props: {
        width: '290px',
        flexShrink: '0',
        gap: 'lines',
        px: '250',
        py: '350',
        overflowY: 'auto',
        bg: 'chrome',
        borderRight: '1px solid border',
      },
      children: [
        // Widened, the panel opens on the overview, so its entry is lit on arrival as well.
        entry(OVERVIEW, "local.area == '' || local.area == 'overview'"),
        ...PANEL_AREAS.map((area) => entry(area)),
      ],
    },
    scroller(
      [
        {
          type: 'Column',
          props: {
            gap: 'group',
            width: '100%',
            // A sentence's measure, but Content sets its tree beside the record it chose, which wants more.
            maxWidth: { $: "local.area == 'content' ? '1036px' : '696px'" },
            mx: 'auto',
          },
          children: [
            text([{ $: `local.area == '' ? 'Overview' : ${AREA_LABEL()}` }], {
              fontSize: '500',
              fontWeight: 'semibold',
              tag: 'h1',
            }),
            {
              type: '$if',
              props: {
                condition: { $: "local.area == '' || local.area == 'overview'" },
                then: overview,
                else: areaBody,
              },
            },
          ],
        },
      ],
      { px: '600', pt: '550', pb: '800' },
    ),
  ],
};

/**
 * The panel for the space `id` names. The open area is the panel's, outside the row, for the reason
 * `spaceSettingsBody` keeps its tab there: a write to the space rebuilds the row.
 */
export function spacePanelBody(id: SchemaProp): SchemaNode {
  return {
    type: 'Column',
    props: { width: '100%', flex: '1', minHeight: '0' },
    /*
      `chosen` is the record Content and Graph share: chosen in one, it is the one the other shows.
      `{ id, entity }`, or null for none. `flow`, `flowState` and `flowView` are How it works' opened
      flow, the state picked in it and how it is drawn: held here so widening the panel, which draws
      the area afresh, keeps them.
    */
    $queries: CONTENT_QUERIES,
    $localState: {
      area: { type: 'string', initial: { $: OPENS_AT } },
      chosen: { type: 'object', initial: null },
      flow: { type: 'string', initial: '' },
      flowState: { type: 'string', initial: '' },
      flowView: { type: 'string', initial: 'diagram' },
    },
    children: [
      {
        type: '$each',
        props: {
          items: expr`filter(shell.spaces, { id: ${id}, kind: ['personal', 'shared', 'foreign'] })`,
          as: 'space',
        },
        children: [
          {
            type: 'Column',
            props: { width: '100%', flex: '1', minHeight: '0' },
            children: [
              panelTop,
              {
                type: '$if',
                props: {
                  condition: { $: "space.kind != 'foreign'" },
                  then: { type: '$if', props: { condition: { $: WIDE }, then: wide, else: narrow } },
                  // A row still loading is a space the boot has not read yet, not another app's dataset.
                  else: scroller([
                    {
                      type: '$if',
                      props: {
                        condition: { $: 'space.loading' },
                        then: { type: 'we-skeleton', props: { height: '120px' } },
                        else: notAWeSpaceNotice,
                      },
                    },
                  ]),
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

/** What the panel says when there is no space to configure. See `SpaceSettingsPanel.schema.ts`. */
const noSpaceOpen: SchemaNode = {
  type: 'Column',
  props: { gap: 'related', p: '400', m: '400', bg: 'surface', r: '300', border: '1px solid border' },
  children: [
    text(['No space open'], { variant: 'label' }),
    text(['Open a space and it appears here.'], { variant: 'footnote', color: 'text-faint' }),
  ],
};

/**
 * WE's space panel: the hub for the open space.
 *
 * Its own `$surface`, so the hub and its wide arrangement answer to the panel's width wherever it is
 * drawn: the dock's body is a render of its own (`SpacePanel`), which the dock's surface does not
 * reach.
 */
export const spaceHubPanel: SchemaNode = {
  type: '$surface',
  props: { width: '100%', height: '100%' },
  children: [
    {
      type: 'Column',
      // The app's page ground, with the panel's own top drawn by the body — see `panelTop`.
      props: {
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        bg: 'page',
        /*
          A hairline down its left edge, as under its own top: a space's template can paint the same
          ground, and the panel then reads as part of the page. Not on a phone's sheet, which has no
          neighbour on that side.
        */
        borderLeft: { $: `weApp.layout.dockGeometry['${DOCK}'].sheet ? '0' : '1px solid border'` },
      },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: 'currentDataset' },
            then: spacePanelBody({ $: 'weApp.spaces.currentDataset.id' }),
            else: noSpaceOpen,
          },
        },
      ],
    },
  ],
};
