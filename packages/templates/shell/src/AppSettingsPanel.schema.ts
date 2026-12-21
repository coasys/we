/**
 * WE's settings, as a panel beside the space — in the space hub's format: the same top (you, where
 * the space hub shows the space), an icon nav down the side while docked and a labelled one widened,
 * and the same cards.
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

import { changeHostAction, logOutAction } from './AccountSettingsPages.ts';
import { type SettingsPage, settingsPages } from './Settings.schema.ts';
import { foldCard, panelCard, words } from './spaces/panelParts.ts';
import { splitPicture, themeById, themePicture, themeSwatch } from './spaces/SpaceLookArea.ts';

/** This panel's dock, for its own widen and close. */
const DOCK = 'shell:app-settings';
const WIDENED = `weApp.layout.dockPlacement['${DOCK}'].maximised`;
/** Widened (or wide enough): the labelled nav. Docked: the icon nav. */
const WIDE = 'surface.width >= 760';

const ME = 'identity.ownProfile';
const MY_ID = 'last(identity.ownDids)';
const MY_THEME = themeById('find(weApp.themes.themeManagementList, { isDefault: true }).id');

interface Area {
  key: string;
  label: string;
  /** The nav's short label, where the full one would not fit under its glyph. */
  short?: string;
  icon: string;
  /** What it holds, on its tile in the overview. */
  sum: string;
  /** The first path segments that belong to it: its own, and the old pages it now holds. */
  paths: string[];
  /** Only shown when this holds. */
  when?: string;
  /** A line above it in the nav. */
  ruleAbove?: boolean;
}

const AREAS: Area[] = [
  { key: '', label: 'Overview', icon: 'house', sum: '', paths: [] },
  {
    key: 'account',
    label: 'Account',
    icon: 'user-circle',
    sum: 'Profile, sign-in, plan',
    paths: ['account', 'security', 'plan'],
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
    short: 'Spaces',
    icon: 'database',
    sum: 'Every space you are in',
    paths: ['spaces'],
    ruleAbove: true,
  },
  {
    key: 'library',
    label: 'Library & modules',
    short: 'Library',
    icon: 'puzzle-piece',
    sum: 'Apps, templates and modules',
    paths: ['library', 'apps', 'modules'],
  },
  {
    key: 'ai',
    label: 'AI & connections',
    short: 'AI',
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

const OPEN_LABEL = AREAS.slice(1).reduceRight(
  (rest, area) => `(${isOpen(area)}) ? '${area.label}' : ${rest}`,
  "'Overview'",
);

const goTo = (key: string): SchemaProp => ({ $invoke: 'navigation.navigate', args: [`/${key}`] });
const when = (condition: string | undefined, node: SchemaNode): SchemaNode =>
  condition ? { type: '$if', props: { condition: { $: condition }, then: node } } : node;

/** A square control in the panel's top, named by its tooltip. As the space hub's. */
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

const myAvatar = (size: string): SchemaNode => ({
  type: 'we-avatar',
  props: { image: { $: `${ME}.avatar` }, initials: { $: `${ME}.name` }, hash: { $: MY_ID }, size },
});

/** The panel's top: you, then widen (or dock again) and close. */
const panelTop: SchemaNode = {
  type: 'Row',
  props: {
    gap: 'peers',
    ay: 'center',
    pl: 'bar',
    /* pinned: no family: header end inset narrower than bar, to hold a button */ pr: '300',
    py: 'bar',
    flexShrink: '0',
    borderBottom: '1px solid border',
  },
  children: [
    {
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
    },
    {
      type: 'Row',
      props: { gap: 'lines', flexShrink: '0' },
      children: [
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
        windowButton('x', 'Close', { $invoke: 'shell.closeAppSettings' }),
      ],
    },
  ],
};

/** A line between groups of the nav. */
const navRule = (props: Record<string, SchemaProp>): SchemaNode => ({
  type: 'Column',
  props: { height: '1px', bg: 'border', flexShrink: '0', ...props },
});

/** The press that opens an area. */
const pressable = (area: Area): Record<string, SchemaProp> => ({
  role: 'button',
  tabindex: 0,
  'aria-current': { $: `(${isOpen(area)}) ? 'page' : 'false'` },
  'aria-label': area.label,
  cursor: 'pointer',
  onClick: goTo(area.key),
  bg: { $: `(${isOpen(area)}) ? 'selected' : 'transparent'` },
  hoverProps: { bg: { $: `(${isOpen(area)}) ? 'selected' : 'item-hover'` } },
  transition: 'background-color 150',
});

/** Docked: an area as its glyph over a short name. */
function railEntry(area: Area): SchemaNode {
  return {
    type: 'Column',
    props: {
      ...pressable(area),
      gap: 'tight',
      ax: 'center',
      py: 'item',
      px: '0',
      r: 'item',
      color: { $: `(${isOpen(area)}) ? 'accent-text' : 'text-muted'` },
    },
    children: [
      { type: 'we-icon', props: { name: area.icon, size: '450' } },
      words([area.short ?? area.label], { fontSize: '50', textAlign: 'center', lineHeight: '1.2' }),
    ],
  };
}

/** Widened: an area as its glyph beside its name. */
function listEntry(area: Area): SchemaNode {
  return {
    type: 'Row',
    props: {
      ...pressable(area),
      gap: '250',
      ay: 'center',
      px: '250',
      py: 'item',
      r: 'item',
      color: { $: `(${isOpen(area)}) ? 'accent-text' : 'text'` },
    },
    children: [
      { type: 'we-icon', props: { name: area.icon, size: '400', color: 'text-muted' } },
      words([area.label], { fontSize: '200', truncate: true }),
    ],
  };
}

function nav(entry: (area: Area) => SchemaNode, rule: Record<string, SchemaProp>): SchemaNode[] {
  return AREAS.flatMap((area) => [...(area.ruleAbove ? [navRule(rule)] : []), when(area.when, entry(area))]);
}

/** Where the open area is drawn. */
const scroller = (props: Record<string, SchemaProp>): SchemaNode => ({
  type: 'Column',
  props: { flex: '1', minHeight: '0', minWidth: '0', overflowY: 'auto', ...props },
  children: [
    {
      type: 'Column',
      props: { gap: 'group', width: '100%', maxWidth: '696px', mx: 'auto' },
      children: [
        words([{ $: OPEN_LABEL }], { fontSize: '500', fontWeight: 'semibold', tag: 'h1' }),
        { type: '$routes' },
      ],
    },
  ],
});

const docked: SchemaNode = {
  type: 'Row',
  props: { flex: '1', minHeight: '0', ay: 'stretch' },
  children: [
    {
      type: 'Column',
      props: {
        /* pinned: no family: the icon nav's width, a short label under each glyph */ width: '80px',
        flexShrink: '0',
        gap: 'lines',
        p: '100',
        overflowY: 'auto',
        bg: 'chrome',
        borderRight: '1px solid border',
      },
      children: nav(railEntry, { mx: '300', my: '150' }),
    },
    scroller({ px: 'gutter', pt: '400', pb: '600' }),
  ],
};

const widened: SchemaNode = {
  type: 'Row',
  props: { flex: '1', minHeight: '0', ay: 'stretch' },
  children: [
    {
      type: 'Column',
      props: {
        /* pinned: no family: the labelled nav's width, as the space hub's */ width: '220px',
        flexShrink: '0',
        gap: 'lines',
        px: '250',
        py: '350',
        overflowY: 'auto',
        bg: 'chrome',
        borderRight: '1px solid border',
      },
      children: nav(listEntry, { mx: '250', my: '200' }),
    },
    scroller({ px: '600', pt: '550', pb: '800' }),
  ],
};

// ─── Overview ──────────────────────────────────────────────────────────────────

/** You, as other people see you: your cover, your picture, your name and what you say. */
const youCard: SchemaNode = {
  type: 'Column',
  props: { r: '550', bg: 'surface', border: '1px solid border', overflow: 'hidden' },
  children: [
    {
      type: 'Column',
      props: {
        position: 'relative',
        height: '84px',
        bgImage: { $: `${ME}.coverImage ? ${ME}.coverImage : seededCover(${MY_ID})` },
        bgFit: 'cover',
        flexShrink: '0',
      },
      children: [
        // Standing on the cover's lower edge, half over it.
        {
          type: 'Column',
          props: { position: 'absolute', left: '16px', bottom: '-36px' },
          children: [myAvatar('1200')],
        },
      ],
    },
    {
      type: 'Column',
      props: { gap: 'related', px: 'gutter', pb: '400', pt: '700' },
      children: [
        {
          type: 'Row',
          props: { ay: 'center', gap: 'peers', wrap: true, ax: 'between' },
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
                  props: { variant: 'outline', size: 'sm', onClick: goTo('account') },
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
    },
  ],
};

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

/** An area as a tile: its glyph, its name and what it holds. */
function tile(area: Area): SchemaNode {
  return when(area.when, {
    type: 'Column',
    props: {
      role: 'button',
      tabindex: 0,
      cursor: 'pointer',
      onClick: goTo(area.key),
      gap: '250',
      ax: 'start',
      p: '300',
      r: '550',
      bg: 'surface',
      border: '1px solid border',
      hoverProps: { borderColor: 'border-hover' },
      transition: 'border-color 150',
      minWidth: '0',
    },
    children: [
      { type: 'we-icon-tile', props: { name: area.icon, size: 'md' } },
      {
        type: 'Column',
        props: { gap: '0', minWidth: '0' },
        children: [
          words([area.label], { fontSize: '200', fontWeight: 'medium', truncate: true }),
          words([area.sum], { fontSize: '100', color: 'text-muted' }),
        ],
      },
    ],
  });
}

const overview: SchemaNode[] = [
  youCard,
  themeCard,
  {
    type: 'Grid',
    props: { minChildWidth: '150px', gap: 'peers', width: '100%' },
    children: AREAS.slice(1).map(tile),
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

/** A page of Settings, drawn in an area: under a condition when it is only sometimes there. */
interface Part {
  page: SettingsPage;
  when?: string;
}

/** An area's route body: its pages' sections one after another, with the local state they need. */
function area(parts: Part[]): Omit<RouteSchema, 'path'> {
  const $localState = parts.reduce<NonNullable<SettingsPage['$localState']>>(
    (all, p) => ({ ...all, ...p.page.$localState }),
    {},
  );
  return {
    type: 'Column',
    props: { gap: '600', width: '100%' },
    ...(Object.keys($localState).length ? { $localState } : {}),
    children: parts.flatMap((p) => {
      const body: SchemaNode = { type: 'Column', props: { gap: '600', width: '100%' }, children: p.page.sections };
      return [when(p.when, body)];
    }),
  };
}

const ACCOUNT = area([
  { page: settingsPages.profile },
  { page: settingsPages.security },
  { page: settingsPages.plan },
  // What the foot of Settings' nav holds: moving to another host, and logging out.
  { page: { sections: [panelCard({ children: [changeHostAction, logOutAction] })] } },
]);
const LIBRARY = area([{ page: settingsPages.apps }, { page: settingsPages.modules }]);
const AI = area([
  { page: settingsPages.ai, when: 'weApp.ai.canManageAi' },
  { page: settingsPages.connections, when: 'weApp.runtime.canManageApps' },
]);
const ADVANCED = area([
  { page: settingsPages.hosting, when: 'weApp.runtime.canManageHosting' },
  { page: settingsPages.camera, when: 'modules.call' },
  { page: settingsPages.network },
  { page: settingsPages.developer, when: 'weApp.session.devFeatures' },
]);

const routes: RouteSchema[] = [
  { path: '/', type: 'Column', props: { gap: 'group', width: '100%' }, children: overview },
  { path: '/account', ...ACCOUNT },
  { path: '/security', ...ACCOUNT },
  { path: '/plan', ...ACCOUNT },
  { path: '/security/key-log', ...area([{ page: settingsPages.keyLog }]) },
  { path: '/appearance', ...APPEARANCE_AREA },
  { path: '/languages', ...area([{ page: settingsPages.languages }]) },
  { path: '/notifications', ...area([{ page: settingsPages.notifications }]) },
  { path: '/spaces', ...area([{ page: settingsPages.spaces }]) },
  { path: '/spaces/space', ...area([{ page: settingsPages.space }]) },
  { path: '/library', ...LIBRARY },
  { path: '/apps', ...LIBRARY },
  { path: '/modules', ...LIBRARY },
  { path: '/ai', ...AI },
  { path: '/connections', ...AI },
  { path: '/bots', ...AI },
  { path: '/devices', ...area([{ page: settingsPages.devices }]) },
  { path: '/devices/this', ...area([{ page: settingsPages.thisDevice }]) },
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
  children: [panelTop, { type: '$if', props: { condition: { $: WIDE }, then: widened, else: docked } }],
};
