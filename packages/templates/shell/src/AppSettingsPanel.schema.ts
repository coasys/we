/**
 * WE's settings, as a panel beside the space, laid out as the space's panel is (`areaPanel`): you at
 * the top, the overview's tiles docked and an area under Back, the list down the side widened, and
 * the same cards.
 *
 * Nine areas, regrouping Settings' pages: Overview · Account · Appearance · Notifications · Spaces &
 * data · Library & modules · AI & connections · Devices · Advanced. The pages' bodies are Settings'
 * own (`settingsPages`), so nothing is defined twice; an app that places the Settings page
 * (`settingsTemplate`) sees it as it was.
 *
 * Drawn with a router of its own (`AppSettingsPanel` in the host), so every page's links move inside
 * the panel, and the old paths (`/security`, `/apps`, `/camera`) still land: each is an alias for
 * the area that now holds it.
 */
import type { RouteSchema, SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';
import { COVER_CARD_PICTURE, COVER_CARD_RING, coverCard } from '@we/template-kit';

import { accountArea } from './appSettings/account.ts';
import { advancedArea } from './appSettings/advanced.ts';
import { aiArea } from './appSettings/ai.ts';
import { devicesArea } from './appSettings/devices.ts';
import { libraryArea } from './appSettings/library.ts';
import { notificationsArea } from './appSettings/notifications.ts';
import { sharedArea } from './appSettings/parts.ts';
import { spacesArea } from './appSettings/spaces.ts';
import { type AreaNav, areaPanel, areaTile, type PanelArea } from './areaPanel.ts';
import { settingsPages } from './Settings.schema.ts';
import { foldCard, panelCard, words } from './spaces/panelParts.ts';
import { splitPicture, themeById, themePicture, themeSwatch } from './spaces/SpaceLookArea.ts';

/** This panel's dock, for its own widen and close. */
const DOCK = 'shell:app-settings';

const ME = 'identity.ownProfile';
const MY_ID = 'last(identity.ownDids)';
const MY_THEME = themeById('find(weApp.themes.themeManagementList, { isDefault: true }).id');

interface Area extends PanelArea {
  /** The first path segments that belong to it: its own, and the old pages it now holds. */
  paths: string[];
}

const AREAS: Area[] = [
  { key: '', label: 'Overview', icon: 'house', sum: 'You, your theme, every area', paths: [] },
  {
    key: 'account',
    label: 'Account',
    icon: 'user-circle',
    sum: 'Profile, sign-in, plan',
    paths: ['account', 'security', 'plan'],
  },
  {
    key: 'people',
    label: 'People & guardians',
    icon: 'users-three',
    sum: 'Who you know, who can restore you',
    paths: ['people', 'guardians'],
    when: 'weApp.people.available || weApp.guardians.available',
  },
  {
    key: 'appearance',
    label: 'Appearance',
    icon: 'palette',
    sum: 'Light or dark, your theme, reading',
    paths: ['appearance', 'languages'],
    ruleAbove: true,
  },
  {
    key: 'notifications',
    label: 'Notifications',
    icon: 'bell',
    sum: 'Mentions and replies',
    paths: ['notifications'],
    when: 'weApp.activity.available',
  },
  {
    key: 'spaces',
    label: 'Spaces & data',
    icon: 'database',
    sum: 'Every space you are in',
    paths: ['spaces'],
    ruleAbove: true,
  },
  {
    key: 'library',
    label: 'Library & modules',
    icon: 'puzzle-piece',
    sum: 'Apps, templates and modules',
    paths: ['library', 'apps', 'modules'],
  },
  {
    key: 'ai',
    label: 'AI & connections',
    icon: 'sparkle',
    sum: 'Models and connected apps',
    paths: ['ai', 'connections', 'bots'],
  },
  {
    key: 'devices',
    label: 'Devices',
    icon: 'devices',
    sum: 'Where you are signed in',
    paths: ['devices'],
    ruleAbove: true,
  },
  {
    key: 'advanced',
    label: 'Advanced',
    icon: 'wrench',
    sum: 'Hosting, camera, developer',
    paths: ['advanced', 'hosting', 'camera', 'developer', 'network'],
  },
];

/** True while `area` is the one open. */
function isOpen(area: Area): string {
  if (!area.key) return "navigation.currentPath == '/'";
  return area.paths.map((p) => `navigation.segments[0] == '${p}'`).join(' || ');
}

const goTo = (key: string): SchemaProp => ({ $invoke: 'navigation.navigate', args: [`/${key}`] });

/** How an area is opened here: by the panel's router. */
const NAV: AreaNav = { goTo, isOpen: (area) => isOpen(area as Area) };

const myAvatar = (size: string, extra: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-avatar',
  props: { image: { $: `${ME}.avatar` }, initials: { $: `${ME}.name` }, hash: { $: MY_ID }, size, ...extra },
});

/** You, at the panel's top while the overview or the list is showing. */
const identity: SchemaNode = {
  type: 'Row',
  props: { gap: '250', ay: 'center', minWidth: '0', flex: '1' },
  children: [
    myAvatar('900'),
    {
      type: 'Column',
      props: { gap: '0', minWidth: '0' },
      children: [
        words([{ $: `${ME}.name ?? 'You'` }], { fontSize: '300', fontWeight: 'medium', truncate: true }),
        words([{ $: `${ME}.handle ? '@' + ${ME}.handle : 'Your settings, in every space'` }], {
          fontSize: '100',
          color: 'text-muted',
          truncate: true,
        }),
      ],
    },
  ],
};

// ─── Overview ──────────────────────────────────────────────────────────────────

/** You, as other people see you: your cover, your picture, your name and what you say. */
const youCard: SchemaNode = coverCard({
  cover: { $: `${ME}.coverImage ? ${ME}.coverImage : seededCover(${MY_ID})` },
  // A person keeps their own shape (the theme's Avatars), where a space is a tile.
  picture: myAvatar(COVER_CARD_PICTURE, { ring: COVER_CARD_RING }),
  body: [
    {
      type: 'Row',
      props: { ay: 'center', gap: 'peers', wrap: true, ax: 'between', width: '100%' },
      children: [
        {
          type: 'Column',
          props: { gap: '0', minWidth: '0' },
          children: [
            words([{ $: `${ME}.name ?? 'You'` }], { fontSize: '400', fontWeight: 'medium', truncate: true }),
            words([{ $: `${ME}.handle ? '@' + ${ME}.handle : ''` }], { fontSize: '100', color: 'text-muted' }),
          ],
        },
        {
          type: 'Row',
          props: { gap: 'related', flexShrink: '0' },
          children: [
            {
              type: 'we-button',
              props: {
                variant: 'outline',
                size: 'sm',
                onClick: { $invoke: 'shell.openView', args: ['profile'] },
              },
              children: [{ type: 'we-icon', props: { name: 'eye' } }, 'View profile'],
            },
            {
              type: 'we-button',
              // Straight into the form, as the profile page's Edit profile opens it, not the page then a second press.
              props: {
                variant: 'outline',
                size: 'sm',
                onClick: { $invoke: 'navigation.navigate', args: ['/account', { query: { edit: 'profile' } }] },
              },
              children: [{ type: 'we-icon', props: { name: 'pencil-simple' } }, 'Edit'],
            },
          ],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: `${ME}.bio` },
        then: words([{ $: `${ME}.bio` }], { fontSize: '200', color: 'text-muted' }),
      },
    },
  ],
});

/** One of Light, Dark and System, as a segment. */
const modeButton = (value: string, label: string, icon: string): SchemaNode => ({
  type: 'we-button',
  props: {
    size: 'sm',
    variant: { $: `appearance.themeMode == '${value}' ? 'soft' : 'ghost'` },
    'aria-pressed': { $: `appearance.themeMode == '${value}' ? 'true' : 'false'` },
    onClick: { $invoke: 'appearance.setThemeMode', args: [value] },
  },
  children: [{ type: 'we-icon', props: { name: icon } }, label],
});

/** Light, dark or the system's, as three segments. */
export const themeModeSegments: SchemaNode = {
  type: 'Row',
  props: { gap: 'lines', p: '50', r: 'control', border: '1px solid border', bg: 'page', role: 'group' },
  children: [
    modeButton('light', 'Light', 'sun'),
    modeButton('dark', 'Dark', 'moon'),
    modeButton('system', 'System', 'circle-half'),
  ],
};

/** Your theme, small: its picture, its name, a way to change it, and light or dark. */
const themeCard: SchemaNode = panelCard({
  children: [
    {
      type: 'Row',
      props: { gap: 'peers', ay: 'center', width: '100%' },
      children: [
        {
          type: '$each',
          props: { items: { $: `[${MY_THEME}]` }, as: 'myTheme' },
          children: [
            {
              type: 'Column',
              props: {
                /* pinned: no family: the theme's picture, small */ width: '84px',
                flexShrink: '0',
                r: 'item',
                overflow: 'hidden',
                border: '1px solid border',
              },
              children: [themePicture('myTheme')],
            },
            {
              type: 'Column',
              props: { gap: '0', flex: '1', minWidth: '0' },
              children: [
                words([{ $: 'myTheme.name' }], { fontSize: '200', fontWeight: 'medium', truncate: true }),
                words(['Your theme, in every space that sets none'], { fontSize: '100', color: 'text-muted' }),
              ],
            },
          ],
        },
        {
          type: 'we-button',
          props: { variant: 'outline', size: 'sm', flexShrink: '0', onClick: goTo('appearance') },
          children: ['Change'],
        },
      ],
    },
    {
      type: 'Row',
      props: {
        gap: 'peers',
        ay: 'center',
        ax: 'between',
        wrap: true,
        width: '100%',
        pt: 'bar',
        borderTop: '1px solid border',
      },
      children: [words(['Light or dark'], { fontSize: '200' }), themeModeSegments],
    },
  ],
});

const overview: SchemaNode[] = [
  youCard,
  themeCard,
  {
    type: 'Grid',
    props: { minChildWidth: '150px', gap: 'peers', width: '100%' },
    children: AREAS.slice(1).map((area) => areaTile(area, NAV)),
  },
];

// ─── Appearance ────────────────────────────────────────────────────────────────

/** The sides of your theme: each its own where it has two, else the one it has. */
const MY_SIDES = `themeSides(${MY_THEME}.overrides)`;
const MY_LIGHT = `(${MY_SIDES}.light ?? ${MY_THEME}.overrides)`;
const MY_DARK = `(${MY_SIDES}.dark ?? ${MY_THEME}.overrides)`;
const PICTURE_HEIGHT = { height: '70px', r: '0' };

/** Light, Dark or System, as a picture of your theme on that side, ringed while it is the choice. */
function modeCard(value: string, label: string, icon: string, picture: SchemaNode, note?: string): SchemaNode {
  const on = `appearance.themeMode == '${value}'`;
  return {
    type: 'Column',
    props: {
      role: 'button',
      tabindex: 0,
      'aria-pressed': { $: `${on} ? 'true' : 'false'` },
      cursor: 'pointer',
      onClick: { $invoke: 'appearance.setThemeMode', args: [value] },
      r: 'surface',
      overflow: 'hidden',
      bg: 'surface',
      border: { $: `${on} ? '2px solid accent' : '1px solid border'` },
      minWidth: '0',
    },
    children: [
      picture,
      {
        type: 'Row',
        props: { gap: 'related', ay: 'center', px: '250', py: 'item', minWidth: '0' },
        children: [
          { type: 'we-icon', props: { name: icon, size: '350' } },
          words([label], { fontSize: '100', flex: '1', truncate: true }),
          ...(note ? [words([note], { fontSize: '50', color: 'text-muted', truncate: true })] : []),
        ],
      },
    ],
  };
}

const lightOrDark: SchemaNode = panelCard({
  title: 'Light or dark',
  sub: 'For every theme that has both sides. A theme with one side always shows it.',
  children: [
    {
      type: 'Grid',
      props: { columns: 3, gap: 'related', width: '100%' },
      children: [
        modeCard('light', 'Light', 'sun', themeSwatch(MY_LIGHT, PICTURE_HEIGHT)),
        modeCard('dark', 'Dark', 'moon', themeSwatch(MY_DARK, PICTURE_HEIGHT)),
        modeCard('system', 'System', 'circle-half', splitPicture(MY_LIGHT, MY_DARK, PICTURE_HEIGHT)),
      ],
    },
  ],
});

/** A theme as a card in the grid: its picture and its name, ringed while it is yours. */
const themeChoice: SchemaNode = {
  type: '$each',
  props: { items: { $: 'weApp.themes.themeManagementList' }, as: 'choice' },
  children: [
    {
      type: '$each',
      props: { items: { $: `[${themeById('choice.id')}]` }, as: 'pictured' },
      children: [
        {
          type: 'Column',
          props: {
            role: 'button',
            tabindex: 0,
            'aria-pressed': { $: "choice.isDefault ? 'true' : 'false'" },
            cursor: 'pointer',
            onClick: { $invoke: 'weApp.themes.setDefaultTheme', args: [{ $: 'choice.id' }] },
            r: 'surface',
            overflow: 'hidden',
            bg: 'surface',
            border: { $: "choice.isDefault ? '2px solid accent' : '1px solid border'" },
            minWidth: '0',
          },
          children: [
            themePicture('pictured', PICTURE_HEIGHT),
            {
              type: 'Column',
              props: { gap: '0', px: '250', py: 'item', minWidth: '0' },
              children: [
                words([{ $: 'choice.name' }], { fontSize: '100', fontWeight: 'medium', truncate: true }),
                words([{ $: `themeSides(pictured.overrides).dark ? 'Light and dark' : 'One side'` }], {
                  fontSize: '50',
                  color: 'text-muted',
                  truncate: true,
                }),
              ],
            },
          ],
        },
      ],
    },
  ],
};

/** Yours, large, with where to find more. */
const yourTheme: SchemaNode = panelCard({
  title: 'Your theme',
  sub: 'How WE looks for you, and in every space that does not set its own look.',
  children: [
    {
      type: '$each',
      props: { items: { $: `[${MY_THEME}]` }, as: 'myTheme' },
      children: [
        {
          type: 'Row',
          props: {
            gap: 'peers',
            wrap: true,
            width: '100%',
            p: '300',
            r: 'surface',
            bg: 'page',
            border: '1px solid border',
          },
          children: [
            {
              type: 'Column',
              props: { flex: '1', minWidth: '180px', r: 'item', overflow: 'hidden', border: '1px solid border' },
              children: [themePicture('myTheme', { height: '120px', r: '0' })],
            },
            {
              type: 'Column',
              props: { gap: 'related', flex: '1', minWidth: '160px', ay: 'center' },
              children: [
                words(['In use'], { variant: 'overline', color: 'text-muted' }),
                words([{ $: 'myTheme.name' }], { fontSize: '350', fontWeight: 'medium' }),
                {
                  type: 'Row',
                  props: { gap: 'related', wrap: true },
                  children: [
                    // The theme editor full screen, on this theme: WE's own app opens the studio.
                    {
                      type: 'we-button',
                      props: {
                        variant: 'solid',
                        size: 'sm',
                        onClick: { $invoke: 'shell.enterThemeEditing', args: [{ $: 'myTheme.id' }] },
                      },
                      children: [{ type: 'we-icon', props: { name: 'sliders-horizontal' } }, 'Open theme studio'],
                    },
                    {
                      type: 'we-button',
                      props: {
                        variant: 'outline',
                        size: 'sm',
                        onClick: { $invoke: 'shell.openView', args: ['marketplace', '/themes'] },
                      },
                      children: [{ type: 'we-icon', props: { name: 'book-open' } }, 'Browse looks'],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      type: 'Grid',
      props: { minChildWidth: '120px', gap: 'related', width: '100%' },
      children: [themeChoice],
    },
  ],
});

/**
 * Appearance: light or dark as three pictures, your theme and the others you have, then whether
 * spaces may theme the window, and reading and motion — the last two Settings' own.
 */
const APPEARANCE_AREA: Omit<RouteSchema, 'path'> = {
  type: 'Column',
  props: { gap: 'group', width: '100%' },
  $localState: { manageThemes: { type: 'boolean', initial: false } },
  children: [
    lightOrDark,
    yourTheme,
    panelCard({ children: settingsPages.appearance.sections.slice(0, 1) }),
    // Which themes are installed, and deleting your own: Settings' list, folded away.
    foldCard('manageThemes', 'Manage your themes', settingsPages.appearance.sections.slice(1, 2)),
    panelCard({ children: settingsPages.appearance.sections.slice(2) }),
  ],
};

// ─── Areas ─────────────────────────────────────────────────────────────────────

const ACCOUNT = accountArea;
const LIBRARY = libraryArea;
const AI = aiArea;
const ADVANCED = advancedArea;

const routes: RouteSchema[] = [
  { path: '/', type: 'Column', props: { gap: 'group', width: '100%' }, children: overview },
  { path: '/account', ...ACCOUNT },
  { path: '/security', ...ACCOUNT },
  { path: '/plan', ...ACCOUNT },
  { path: '/security/key-log', ...sharedArea([{ page: settingsPages.keyLog }]) },
  { path: '/people', ...sharedArea([{ page: settingsPages.people }]) },
  { path: '/people/add', ...sharedArea([{ page: settingsPages.addPerson }]) },
  { path: '/guardians', ...sharedArea([{ page: settingsPages.guardians }]) },
  { path: '/appearance', ...APPEARANCE_AREA },
  { path: '/languages', ...sharedArea([{ page: settingsPages.languages }]) },
  { path: '/notifications', ...notificationsArea },
  { path: '/spaces', ...spacesArea },
  { path: '/spaces/space', ...sharedArea([{ page: settingsPages.space }]) },
  { path: '/library', ...LIBRARY },
  { path: '/apps', ...LIBRARY },
  { path: '/modules', ...LIBRARY },
  { path: '/ai', ...AI },
  { path: '/connections', ...AI },
  { path: '/bots', ...AI },
  { path: '/devices', ...devicesArea },
  { path: '/devices/this', ...sharedArea([{ page: settingsPages.thisDevice }]) },
  { path: '/advanced', ...ADVANCED },
  { path: '/hosting', ...ADVANCED },
  { path: '/camera', ...ADVANCED },
  { path: '/network', ...ADVANCED },
  { path: '/developer', ...ADVANCED },
  { path: '*', type: 'Column', props: { gap: 'group', width: '100%' }, children: overview },
];

export const appSettingsPanel: TemplateSchema = {
  schemaVersion: 2,
  meta: { name: 'Settings', description: 'Your settings, beside the space', icon: 'gear' },
  type: 'Column',
  props: {
    width: '100%',
    height: '100%',
    overflow: 'hidden',
    bg: 'page',
    // A hairline down its left edge, as the space hub's. Not on a phone's sheet.
    borderLeft: { $: `weApp.layout.dockGeometry['${DOCK}'].sheet ? '0' : '1px solid border'` },
  },
  routes,
  children: [
    areaPanel({
      ...NAV,
      dock: DOCK,
      close: { $invoke: 'shell.closeAppSettings' },
      identity,
      backContext: "'Settings'",
      backLabel: 'Back to settings',
      areas: AREAS,
      atHub: "navigation.currentPath == '/'",
      body: { type: '$routes' },
    }),
  ],
};
