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
import { confirmModal, COVER_CARD_PICTURE, COVER_CARD_RING, coverCard } from '@we/template-kit';

import { type AreaNav, areaPanel, areaTile, type PanelArea } from '../areaPanel.ts';
import { HOW_NAME, RECORD_TYPE_WORD, RECORD_TYPES_WORD, RECORD_WORD, RECORDS_WORD } from './howName.ts';
import { listCard, listRow } from './panelParts.ts';
import { spaceAdvancedArea } from './SpaceAdvancedArea.ts';
import { CONTENT_COUNT, CONTENT_QUERIES, spaceContentSection } from './SpaceContent.ts';
import { spaceGraphSection } from './SpaceGraph.ts';
import { FLOW_AS_EDITOR, spaceHowSection } from './SpaceHow.ts';
import { spaceLookArea } from './SpaceLookArea.ts';
import { spaceOverview } from './SpaceOverview.ts';
import { spacePeopleArea } from './SpacePeopleArea.ts';
import { notAWeSpaceNotice } from './SpaceSettings.ts';
import { spaceViewsArea } from './SpaceViewsArea.ts';

/*
  The open space's counts, for the tiles. Each reads what the area itself draws, so a tile cannot say
  a number its area disagrees with.
*/
const FLOWS = 'filter(workflows.list, { archived: false })';
const VIEWS_ON = 'filter(weApp.spaces.spaceFeatures[space.id].views, { enabled: true })';
const MODULES_ON = 'filter(weApp.spaces.spaceFeatures[space.id].modules, { enabled: true })';
const plural = (n: string, one: string, many: string) => `${n} + (${n} == 1 ? ' ${one}' : ' ${many}')`;
/** As `plural`, with the words as expressions: the app's own words for the host's things. */
const wordCount = (n: string, one: string, many: string) => `${n} + ' ' + (${n} == 1 ? ${one} : ${many})`;
const TEMPLATE_NAME = `find(concat(weApp.templates.spaceTemplates, weApp.templates.builtInTemplates), { id: space.defaultTemplateId }).meta.name`;
const THEME_NAME = `find(concat(appearance.spaceThemes, appearance.builtInThemes, appearance.installedThemes), { id: space.defaultThemeId }).name`;

/**
 * The areas, in the order the hub's tiles and the list down the side name them, after the overview:
 * what the space is (its look, its people), then how it is built (how it works, its views and
 * modules), then what is in it (content, graph), and Advanced last.
 */
export const PANEL_AREAS: PanelArea[] = [
  {
    key: 'look',
    label: 'Look',
    icon: 'palette',
    sum: 'Its template and theme',
    live: `(${TEMPLATE_NAME} ?? 'Its template') + ' · ' + (${THEME_NAME} ?? 'its theme')`,
  },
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
    named: HOW_NAME,
    // The DNA mark, as the area is Social DNA wherever an app names it so; a flow is only part of it.
    icon: 'dna',
    sum: 'Record types, flows, words',
    live: `${wordCount('count(recordTypes.spaceDefined)', RECORD_TYPE_WORD, `lower(${RECORD_TYPES_WORD})`)} + ' · ' + ${plural(`count(${FLOWS})`, 'flow', 'flows')}`,
  },
  {
    key: 'views',
    label: 'Views & modules',
    icon: 'squares-four',
    sum: 'What the space shows and runs',
    live: `${plural(`count(${VIEWS_ON})`, 'view', 'views')} + ' · ' + ${plural(`count(${MODULES_ON})`, 'module', 'modules')}`,
  },
  {
    key: 'content',
    label: 'Content',
    icon: 'tree-structure',
    sum: 'Everything in it, as a tree',
    live: wordCount(CONTENT_COUNT, `lower(${RECORD_WORD})`, `lower(${RECORDS_WORD})`),
  },
  { key: 'graph', label: 'Graph', icon: 'graph', sum: 'How it connects', live: "'How it connects'" },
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
const OVERVIEW: PanelArea = {
  key: 'overview',
  label: 'Overview',
  icon: 'house',
  sum: 'About, invite, status',
  live: "'About, invite, status'",
};

/** Every area: the overview, then the rest. */
const ALL_AREAS = [OVERVIEW, ...PANEL_AREAS];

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

/** This panel's dock, for its own widen and close. */
const DOCK = 'shell:space-settings';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

const goTo = (key: string): SchemaProp => ({ $setLocal: 'area', value: key });

/** How an area is opened here: by `local.area`, the overview while none is. */
const NAV: AreaNav = {
  goTo,
  isOpen: (area) =>
    area.key === 'overview' ? "local.area == '' || local.area == 'overview'" : `local.area == '${area.key}'`,
};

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
    hue: { $: 'space.hue' },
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

const SHARED = "space.kind == 'shared'";

/**
 * Taking the space off this device, and taking a copy of it away. Folded at the foot of the overview,
 * so it is found by somebody looking for it and not by somebody scrolling.
 *
 * Leave and delete are one write (`removeSpace`) said two ways: a shared space goes from this device
 * and the other members keep theirs; a personal one goes altogether.
 */
export const dangerZone: SchemaNode = {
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
  people: [spacePeopleArea],
  how: [spaceHowSection],
  views: [spaceViewsArea],
  look: [spaceLookArea],
  advanced: [spaceAdvancedArea],
};

/** The open area, by `local.area`. */
/**
 * The areas that are a picture to explore, not a page to read: they take the whole panel, wide and
 * high, so a graph of a busy space has the room to be read. See `fill` on `areaPanel`.
 */
const FILLS = `local.area == 'graph' || (local.area == 'how' && (local.howView == 'map' || ${FLOW_AS_EDITOR}))`;
/** An open flow says where it is in a trail of its own, so the area's heading gives way to it. */
const TITLED = `!(local.area == 'how' && (${FLOW_AS_EDITOR}))`;
/** A column that fills the panel's height while a filling area is open, and grows to its content otherwise. */
const filling = { flex: { $: `(${FILLS}) ? '1' : 'none'` }, minHeight: '0' };

const areaBody: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', width: '100%', ...filling },
  children: PANEL_AREAS.map((area): SchemaNode => ({
    type: '$if',
    props: {
      condition: { $: `local.area == '${area.key}'` },
      then: { type: 'Column', props: { gap: 'peers', width: '100%', ...filling }, children: AREA_BODIES[area.key] },
    },
  })),
};

/** The space itself, at the top of the hub: its cover and picture, what it is, and how sync is going. */
const hero: SchemaNode = coverCard({
  // Its cover; without one, a cover drawn from its id in its tile's hue (`seededCover`).
  cover: {
    $: 'spaceSettings.currentSpace.coverImage ? spaceSettings.currentSpace.coverImage : seededCover(spaceSettings.currentSpace.id, spaceSettings.currentSpace.hue)',
  },
  picture: spaceTile(COVER_CARD_PICTURE, { ring: COVER_CARD_RING }),
  body: [
    {
      type: 'Column',
      props: { gap: '0' },
      children: [
        text([{ $: 'space.name' }], { variant: 'heading', fontSize: '500', tag: 'h2' }),
        {
          type: '$if',
          props: {
            condition: { $: 'space.description' },
            then: text([{ $: 'space.description' }], { fontSize: '150', color: 'text-muted', lines: 3 }),
          },
        },
        // How sync is going, with its light, and who is in it: "Synced · 8 members".
        {
          type: 'Row',
          props: { gap: '150', ay: 'center', mt: '150' },
          children: [
            { type: '$if', props: { condition: { $: SYNC }, then: led(syncTone) } },
            text(
              [
                {
                  $: `(${SYNC} ? ${SYNC}.label + ' · ' : '') + (${SHARED} ? ${plural('count(identity.memberDids)', 'member', 'members')} : 'Personal')`,
                },
              ],
              { fontSize: '100', color: 'text-muted' },
            ),
          ],
        },
      ],
    },
  ],
});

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
          children: [{ type: 'we-icon', props: { name: 'user-circle', size: 'xs' } }, 'Invite'],
        },
      ],
    },
  },
};

/** The areas the hub shows as tiles, in its order: who, how it is built, then what is in it. */
const TILED = ['people', 'how', 'views', 'look', 'content', 'graph'];
const areaOf = (key: string): PanelArea => ALL_AREAS.find((area) => area.key === key)!;

/**
 * The hub, where no area is open: the space, the invite, a tile for each area, and the two that are
 * about the space's own record rather than what it holds — how it syncs, and its name and picture —
 * as rows under them.
 */
const home: SchemaNode = {
  type: 'Column',
  props: { gap: '350' },
  children: [
    hero,
    inviteRow,
    { type: 'Grid', props: { columns: 2, gap: 'related' }, children: TILED.map((key) => areaTile(areaOf(key), NAV)) },
    listCard([
      listRow({
        icon: 'wrench',
        name: 'Advanced',
        aside: { $: `'· ' + (${areaOf('advanced').live})` },
        onClick: goTo('advanced'),
        divided: false,
      }),
      listRow({
        icon: 'question',
        name: 'About this space',
        aside: '· Name, picture, description',
        onClick: goTo('overview'),
      }),
    ]),
  ],
};

/** The overview, as an area. */
const overview: SchemaNode = spaceOverview({
  goTo,
  live: Object.fromEntries(PANEL_AREAS.map((area) => [area.key, area.live ?? `'${area.sum}'`])),
  leave: dangerZone,
});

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
      // Opened on one flow where the panel was asked to (`shell.openSpaceSettings('workflows', name)`).
      flow: {
        type: 'string',
        initial: { $: "weApp.chrome.spaceSettingsTab == 'workflows' ? weApp.chrome.spaceSettingsFocus : ''" },
      },
      flowState: { type: 'string', initial: '' },
      flowView: { type: 'string', initial: 'diagram' },
      // How it works as its lists or as the map, here because the map fills the panel (`FILLS`).
      howView: { type: 'string', initial: 'list' },
      // The flow being written, here for the same reason: its editor fills the panel too.
      workflowEdit: { type: 'object', initial: null },
      // The record type Content is narrowed to, here so the map's "Its records" can open it there.
      contentKind: { type: 'string', initial: '' },
    },
    children: [
      {
        type: '$each',
        props: {
          items: expr`filter(shell.spaces, { id: ${id}, kind: ['personal', 'shared', 'foreign'] })`,
          as: 'space',
        },
        children: [
          areaPanel({
            ...NAV,
            dock: DOCK,
            close: { $invoke: 'shell.closeSpaceSettings' },
            identity,
            backContext: 'space.name',
            backLabel: 'Back to the space',
            areas: ALL_AREAS,
            atHub: "local.area == ''",
            hub: home,
            body: {
              type: '$if',
              props: { condition: { $: "local.area == 'overview'" }, then: overview, else: areaBody },
            },
            wideBody: {
              type: '$if',
              props: {
                condition: { $: "local.area == '' || local.area == 'overview'" },
                then: overview,
                else: areaBody,
              },
            },
            // A sentence's measure, but Content sets its tree beside the record it chose, which wants more.
            measure: { $: "local.area == 'content' ? '1036px' : '696px'" },
            fill: FILLS,
            titled: TITLED,
            // A row still loading is a space the boot has not read yet, not another app's dataset.
            unavailable: {
              when: "space.kind == 'foreign'",
              node: {
                type: '$if',
                props: {
                  condition: { $: 'space.loading' },
                  then: { type: 'we-skeleton', props: { height: '120px' } },
                  else: notAWeSpaceNotice,
                },
              },
            },
          }),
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
      // The app's page ground, with the panel's own top drawn by the body — see `areaPanel`.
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
