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

import { spaceDefaultsSection } from './SpaceDefaults.ts';
import { spacePeopleSection } from './SpacePeople.ts';
import { libraryPicker } from './spacePicker.ts';
import {
  audienceNote,
  autoInterpretSection,
  callSettingsSection,
  communitySection,
  groupHeading,
  interpretationTargetsSection,
  moduleSettingsSection,
  modulesSection,
  notAWeSpaceNotice,
  personalAppearanceSection,
  shareSection,
  spaceIdentity,
  statusWatch,
  threadModeSection,
  workflowsSection,
} from './SpaceSettings.ts';
import { spaceStatusSection, syncBadge } from './SpaceStatus.ts';
import { spaceViewsSection } from './SpaceViews.ts';
import { spaceVocabularyBody } from './SpaceVocabulary.ts';

interface Area {
  key: string;
  label: string;
  icon: string;
  /** The line under its tile: what is in it. */
  sum: string;
}

/** The areas, in the order the hub lists them, About last. The hub itself is the overview. */
export const PANEL_AREAS: Area[] = [
  { key: 'people', label: 'People', icon: 'users-three', sum: 'Members, roles and rules' },
  { key: 'how', label: 'How it works', icon: 'flow-arrow', sum: 'Record types, flows, words' },
  { key: 'views', label: 'Views & modules', icon: 'squares-four', sum: 'What the space shows and runs' },
  { key: 'look', label: 'Look', icon: 'palette', sum: 'Its template and theme' },
  { key: 'advanced', label: 'Advanced', icon: 'wrench', sum: 'Sync, the log, identifiers' },
];

const ABOUT: Area = {
  key: 'about',
  label: 'About this space',
  icon: 'info',
  sum: 'Name, picture, description, where it shows up',
};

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
 * maximised. Docked at its usual 440px it is the hub.
 */
const WIDE = 'surface.width >= 760';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

const goTo = (key: string): SchemaProp => ({ $setLocal: 'area', value: key });

/** An area as a tile on the hub, or as an entry down the side once the panel is wide. */
function tile(area: Area, compact: boolean): SchemaNode {
  const on = `local.area == '${area.key}'`;
  return {
    type: 'Row',
    props: {
      role: 'button',
      tabindex: 0,
      'aria-current': { $: `${on} ? 'page' : 'false'` },
      gap: '300',
      ay: 'center',
      p: compact ? '200' : '400',
      r: '400',
      cursor: 'pointer',
      minWidth: '0',
      bg: compact ? { $: `${on} ? 'selected' : 'transparent'` } : 'surface',
      border: compact ? '1px solid transparent' : '1px solid border',
      hoverProps: compact ? { bg: 'item-hover' } : { borderColor: 'border-hover', bg: 'surface-hover' },
      transition: 'background-color 150, border-color 150',
      onClick: goTo(area.key),
    },
    children: [
      {
        type: 'Column',
        props: {
          width: '32px',
          height: '32px',
          r: '300',
          ax: 'center',
          ay: 'center',
          flexShrink: '0',
          bg: 'accent-soft',
          color: 'accent-text',
        },
        children: [{ type: 'we-icon', props: { name: area.icon } }],
      },
      {
        type: 'Column',
        props: { gap: '0', flex: '1', minWidth: '0' },
        children: [
          text([area.label], { fontWeight: 'medium', truncate: true }),
          text([area.sum], { variant: 'footnote', color: 'text-muted', truncate: true }),
        ],
      },
      ...(compact ? [] : [{ type: 'we-icon', props: { name: 'caret-right', color: 'text-faint' } } as SchemaNode]),
    ],
  };
}

/** The space itself, at the top of the hub: its picture and name, what it is, and how sync is going. */
const hero: SchemaNode = {
  type: 'Column',
  props: { bg: 'surface', border: '1px solid border', r: '500', overflow: 'hidden' },
  children: [
    {
      type: 'Column',
      props: {
        height: '72px',
        bgImage:
          'linear-gradient(135deg, color-mix(in oklch, accent 45%, transparent), color-mix(in oklch, accent 12%, transparent))',
      },
    },
    {
      type: 'Column',
      props: { gap: '200', px: '400', pb: '400', mt: '-32px' },
      children: [
        {
          type: 'we-avatar',
          props: {
            image: { $: 'space.avatar' },
            initials: { $: 'space.name' },
            size: 'xl',
            border: '3px solid surface',
          },
        },
        text([{ $: 'space.name' }], { variant: 'heading-md', tag: 'h2' }),
        {
          type: '$if',
          props: {
            condition: { $: 'space.description' },
            then: text([{ $: 'space.description' }], { fontSize: '200', color: 'text-muted', lines: 3 }),
          },
        },
        {
          type: 'Row',
          props: { gap: '200', ay: 'center', wrap: true },
          children: [
            text([{ $: "space.kind == 'shared' ? 'Shared space' : 'Personal space'" }], {
              variant: 'footnote',
              color: 'text-faint',
            }),
            syncBadge,
          ],
        },
      ],
    },
  ],
};

/** The invite, one Copy away. The full card, with the guest link, is under About this space. */
const INVITE = 'weApp.spaces.spaceInvites[space.id]';
const inviteRow: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${INVITE}.shareLink` },
    then: {
      type: 'Row',
      props: { gap: '200', ay: 'center' },
      children: [
        text([{ $: `${INVITE}.shareLink` }], {
          fontFamily: 'mono',
          fontSize: '100',
          flex: '1 1 auto',
          minWidth: '0',
          truncate: true,
          px: '300',
          py: '200',
          r: '300',
          bg: 'surface-sunken',
          border: '1px solid border',
        }),
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            size: 'sm',
            onClick: { $invoke: 'weApp.spaces.copyShareLink', args: [{ $: 'space.id' }] },
          },
          children: [{ type: 'we-icon', props: { name: 'copy' } }, 'Invite'],
        },
      ],
    },
  },
};

const home: SchemaNode = {
  type: 'Column',
  props: { gap: '400' },
  children: [
    hero,
    inviteRow,
    {
      type: 'Grid',
      props: { columns: { $: 'surface.width >= 560 ? 2 : 1' }, gap: '300' },
      children: PANEL_AREAS.map((area) => tile(area, false)),
    },
    tile(ABOUT, false),
  ],
};

/** A disclosure: a heading that opens what most people never need. Closed until pressed. */
function more(key: string, label: string, children: SchemaNode[]): SchemaNode {
  const open = `local.${key}`;
  return {
    type: 'Column',
    props: { gap: '300' },
    $localState: { [key]: { type: 'boolean', initial: false } },
    children: [
      {
        type: 'Row',
        props: {
          role: 'button',
          tabindex: 0,
          'aria-expanded': { $: open },
          gap: '200',
          ay: 'center',
          py: '200',
          cursor: 'pointer',
          color: 'text-muted',
          hoverProps: { color: 'text' },
          onClick: { $setLocal: key, value: { $: `!${open}` } },
        },
        children: [
          { type: 'we-icon', props: { name: { $: `${open} ? 'caret-down' : 'caret-right'` }, size: 'sm' } },
          text([label], { variant: 'label' }),
        ],
      },
      { type: '$if', props: { condition: { $: open }, then: { type: 'Column', props: { gap: '400' }, children } } },
    ],
  };
}

const SHARED = "space.kind == 'shared'";

/**
 * Taking the space off this device, and taking a copy of it away. Last in About, behind a line, so
 * it is found by somebody looking for it and not by somebody scrolling.
 *
 * Leave and delete are one write (`removeSpace`) said two ways: a shared space goes from this device
 * and the other members keep theirs; a personal one goes altogether.
 */
const dangerZone: SchemaNode = {
  type: 'Column',
  props: { gap: '300', pt: '400', borderTop: '1px solid border' },
  $localState: { removeOpen: { type: 'boolean', initial: false }, removing: { type: 'boolean', initial: false } },
  children: [
    text(['Take it with you, or leave'], { variant: 'label' }),
    {
      type: 'Row',
      props: { gap: '200', wrap: true },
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

const EVERYONE_SEES = audienceNote('Everyone in this space sees these.', { $: 'space.canAdminister' });

/** Each area's body, by key. The sections are Settings → Spaces & data's own. */
const AREA_BODIES: Record<string, SchemaNode[]> = {
  about: [EVERYONE_SEES, communitySection, shareSection, dangerZone],
  people: [EVERYONE_SEES, spacePeopleSection],
  how: [
    EVERYONE_SEES,
    libraryPicker({
      shelf: 'recordTypes',
      title: 'Add to how this space works',
      hint: 'Record types, flows, rules and packs others made, ready to add.',
    }),
    spaceVocabularyBody(false),
    workflowsSection,
  ],
  views: [
    libraryPicker({
      shelf: 'views',
      title: 'Add to what this space shows',
      hint: 'Designs that bring views and modules with them, ready to add.',
    }),
    spaceViewsSection,
    modulesSection,
    more('moreModules', 'What the modules do here', [
      moduleSettingsSection,
      callSettingsSection,
      autoInterpretSection,
      interpretationTargetsSection,
      threadModeSection,
    ]),
  ],
  look: [
    spaceDefaultsSection,
    groupHeading('Just for you, here', 'Nobody else is affected by anything below.'),
    personalAppearanceSection,
  ],
  advanced: [statusWatch('panel'), spaceStatusSection],
};

const ALL_AREAS = [...PANEL_AREAS, ABOUT];

/** The open area, by `local.area`. */
const areaBody: SchemaNode = {
  type: 'Column',
  // A reading width, so a maximised panel does not stretch a sentence across the screen.
  props: { gap: '400', width: '100%', maxWidth: '760px' },
  children: ALL_AREAS.map((area): SchemaNode => ({
    type: '$if',
    props: {
      condition: { $: `local.area == '${area.key}'` },
      then: { type: 'Column', props: { gap: '400', width: '100%' }, children: AREA_BODIES[area.key] },
    },
  })),
};

/** Back to the hub, naming the space above the area it leaves. */
const backHeader: SchemaNode = {
  type: 'Row',
  props: {
    role: 'button',
    tabindex: 0,
    gap: '200',
    ay: 'center',
    cursor: 'pointer',
    minWidth: '0',
    onClick: goTo(''),
    'aria-label': 'Back to the space',
  },
  children: [
    { type: 'we-icon', props: { name: 'caret-left' } },
    {
      type: 'Column',
      props: { gap: '0', minWidth: '0' },
      children: [
        text([{ $: 'space.name' }], { variant: 'footnote', color: 'text-faint', truncate: true }),
        text([{ $: ALL_AREAS.reduceRight((rest, a) => `local.area == '${a.key}' ? '${a.label}' : (${rest})`, "''") }], {
          fontWeight: 'medium',
          truncate: true,
        }),
      ],
    },
  ],
};

/**
 * The panel's top. Narrow: nothing on the hub, whose hero names the space, and Back once an area is
 * open. Wide: the space, always, since the list down the side is the way back.
 */
const top: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: WIDE },
    then: spaceIdentity,
    else: { type: '$if', props: { condition: { $: "local.area != ''" }, then: backHeader } },
  },
};

/** What scrolls: the hub or the open area. Fills what is left, and scrolls rather than growing. */
const scroller = (children: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props: { flex: '1', minHeight: '0', overflowY: 'auto', gap: '400', pr: '100' },
  children,
});

/** Narrow: the hub, or one area. */
const narrow: SchemaNode = scroller([
  { type: '$if', props: { condition: { $: "local.area == ''" }, then: home, else: areaBody } },
]);

/** Wide: the areas down the side, and the open one (the hub's own top, by default) beside them. */
const wide: SchemaNode = {
  type: 'Row',
  props: { flex: '1', minHeight: '0', gap: '400', ay: 'stretch' },
  children: [
    {
      type: 'Column',
      props: { width: '240px', flexShrink: '0', gap: '100', overflowY: 'auto' },
      children: [
        tile({ key: '', label: 'Overview', icon: 'house', sum: 'The space, its invite' }, true),
        ...ALL_AREAS.map((area) => tile(area, true)),
      ],
    },
    scroller([
      {
        type: '$if',
        props: {
          condition: { $: "local.area == ''" },
          then: { type: 'Column', props: { gap: '400' }, children: [hero, inviteRow] },
          else: areaBody,
        },
      },
    ]),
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
    $localState: { area: { type: 'string', initial: { $: OPENS_AT } } },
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
            props: { gap: '400', width: '100%', flex: '1', minHeight: '0' },
            children: [
              top,
              {
                type: '$if',
                props: {
                  condition: { $: "space.kind != 'foreign'" },
                  then: { type: '$if', props: { condition: { $: WIDE }, then: wide, else: narrow } },
                  // A row still loading is a space the boot has not read yet, not another app's dataset.
                  else: {
                    type: '$if',
                    props: {
                      condition: { $: 'space.loading' },
                      then: { type: 'we-skeleton', props: { height: '120px' } },
                      else: notAWeSpaceNotice,
                    },
                  },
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
  props: { gap: '200', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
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
      props: { width: '100%', height: '100%', p: '300', gap: '300', overflow: 'hidden' },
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
