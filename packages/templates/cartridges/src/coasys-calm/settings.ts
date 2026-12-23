import type { LocalStateField, RouteSchema, SchemaNode, TemplateSchema } from '@we/schema-shared';
import { settingsPages } from '@we/template-shell/settings';

import { col, icon, row, text } from './parts.ts';

/**
 * Settings, yours: a page of the bundle's own that takes the whole window under the app bar, with no
 * canvas behind it.
 *
 * A list of sections on the left and the chosen one on the right, with a Back control that gives
 * the window up. The sections are WE's own (`settingsPages`, the ones WE's Settings and its settings
 * panel are built from), so a setting is drawn once for every app: Profile is the person's own
 * profile form, Appearance the theme, light or dark and display needs, and Devices and connection
 * the devices that act as the person and the apps connected to their node — where the identity
 * window and Coasys Connect are reached.
 */

/** The id the app opens it by: the bundle's id and the page's. */
export const SETTINGS_VIEW = 'coasys-calm--settings';

interface Section {
  path: string;
  label: string;
  icon: string;
  pages: Array<{ sections: SchemaNode[]; $localState?: SchemaNode['$localState'] }>;
}

const SECTIONS: Section[] = [
  { path: '/', label: 'Profile', icon: 'user', pages: [settingsPages.profile] },
  { path: '/appearance', label: 'Appearance', icon: 'palette', pages: [settingsPages.appearance] },
  {
    path: '/devices',
    label: 'Devices and connection',
    icon: 'devices',
    pages: [settingsPages.devices, settingsPages.connections],
  },
];

/** A section's page, with the local state its parts declare: a route is rendered with a fresh context. */
const routeOf = ({ path, pages }: Section): RouteSchema => {
  const $localState: Record<string, LocalStateField> = {};
  for (const page of pages) Object.assign($localState, page.$localState ?? {});
  return {
    path,
    ...(Object.keys($localState).length ? { $localState } : {}),
    type: 'Column',
    props: { gap: '600', width: '100%' },
    children: pages.flatMap((page) => page.sections),
  };
};

/** Lit while the section is the one on screen: the first path segment, so `/devices/…` keeps Devices lit. */
const selected = ({ path }: Section) =>
  path === '/' ? "navigation.currentPath == '/'" : `navigation.segments[0] == '${path.slice(1)}'`;

const entry = (section: Section): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: { $: `${selected(section)} ? 'soft' : 'ghost'` },
    width: '100%',
    ax: 'start',
    onClick: { $invoke: 'navigation.navigate', args: [section.path] },
  },
  children: [icon(section.icon), text(section.label, { whiteSpace: 'normal', textAlign: 'start' })],
});

export const coasysCalmSettings: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'settings',
  meta: {
    name: 'Settings',
    description: 'Your profile, how Coasys looks, and your devices.',
    icon: 'gear',
    role: 'page',
  },
  type: 'Row',
  props: { width: '100%', minHeight: '100%', bg: 'chrome', ax: 'center', ay: 'start', wrap: true },
  routes: [...SECTIONS.map(routeOf), { ...routeOf(SECTIONS[0]), path: '*' }],
  children: [
    row(
      { width: '100%', maxWidth: '1080px', gap: '800', ay: 'start', px: 'gutter', py: '600', wrap: true },
      col(
        { gap: 'related', width: '260px', flexShrink: 0 },
        {
          type: 'we-button',
          props: { variant: 'ghost', ax: 'start', onClick: { $invoke: 'shell.closeView' } },
          children: [icon('arrow-left'), text('Back')],
        },
        text('Settings', { variant: 'heading', tag: 'h1', mt: '200', mb: '200' }),
        ...SECTIONS.map(entry),
      ),
      // A basis to wrap at, and no minimum: on a narrow screen the page wraps under the list and shrinks to fit.
      col({ flex: '1 1 320px', minWidth: '0', gap: '600' }, { type: '$routes' }),
    ),
  ],
};
