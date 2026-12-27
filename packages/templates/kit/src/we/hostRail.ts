/**
 * Host mode's rail: while this computer hosts other people (`weApp.runtime.hostMode`), an app's rail
 * holds the host's pages instead of the person's own — Dashboard, Users, Prices, Wallet, Node, then
 * Settings and Stop hosting at its foot. No spaces, no assistant, no account menu: host mode is the
 * whole app, and the personal app comes back when hosting stops.
 *
 * Each host page is a page of the `host` view (`HostMode.schema.ts` in `@we/template-shell`), opened
 * at its path, so a press here moves the view that is already open rather than covering it. WE's
 * sidebar and the Coasys rail both draw these rows, so neither app has a way out of host mode but
 * Stop hosting.
 */
import { RAIL_REVEAL, railItem } from '@we/schema-kit';
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

/** True while the app is in host mode. */
export const HOSTING: SchemaProp = { $: 'weApp.runtime.hostMode' };

/** The host pages, by the path each opens the `host` view at. */
export const HOST_RAIL_PAGES: readonly { label: string; icon: string; path: string; paidOnly?: boolean }[] = [
  { label: 'Dashboard', icon: 'gauge', path: '/' },
  { label: 'Users', icon: 'users', path: '/users' },
  { label: 'Prices', icon: 'tag', path: '/prices', paidOnly: true },
  { label: 'Wallet', icon: 'wallet', path: '/wallet', paidOnly: true },
  { label: 'Node', icon: 'hard-drives', path: '/node' },
];

/** True in host mode while hosting is free for everyone; false while it is paid. */
export const HOSTING_FREE: SchemaProp = { $: 'weApp.runtime.hostFree' };

/** How the rail and the dashboard name each hosting mode. */
export const HOST_MODES = {
  paid: { icon: 'coins', label: 'Paid hosting', detail: 'HoloFuel', bg: 'orange-soft', color: 'orange-text' },
  free: {
    icon: 'hand-heart',
    label: 'Free hosting',
    detail: 'Free for everyone',
    bg: 'success-soft',
    color: 'success-text',
  },
} as const;

const IN_HOST = "shell.activeView == 'host'";
const PATH = "(shell.viewPath ?? '/')";
// Exact page, one trailing slash (the router still renders the page), or a query suffix only:
// `/users/extra` is no host page (the `*` route draws the dashboard), so a descendant path must
// not light the row — the selection would lie about the page.
const at = (path: string) => `(${PATH} == '${path}' || ${PATH} == '${path}/' || startsWith(${PATH}, '${path}?'))`;

/** Whether the host view stands on `path`; the dashboard on any path no other host page claims. */
function onPage(path: string): SchemaProp {
  if (path !== '/') return { $: `${IN_HOST} && ${at(path)}` };
  const others = [...HOST_RAIL_PAGES.filter((p) => p.path !== '/').map((p) => p.path), '/stop'];
  return { $: `${IN_HOST} && !(${others.map(at).join(' || ')})` };
}

const open = (onChoose: SchemaProp[], view: string, path?: string): SchemaProp[] => [
  ...onChoose,
  { $invoke: 'weApp.apps.deactivateApp' },
  { $invoke: 'shell.openView', args: path === undefined ? [view] : [view, path] },
];

export interface HostRailOptions {
  /** What a press on any row does too, before it opens its page: an app's phone rail shutting. */
  onChoose?: SchemaProp;
}

/**
 * One mode's mark, laid out exactly as the rail's own rows (`railRow` in `@we/schema-kit`): the
 * same inline padding from the rail's width (`local.railInset`), the same face square and gap, and
 * the label mounted only while the rail is open, revealed the same way. One layout for both rail
 * states, so the face never moves while the rail's width animates (Nico 12-22: it jumped, because
 * the closed and open marks were two different rows).
 */
function modeMark(mode: (typeof HOST_MODES)['paid' | 'free']): SchemaNode {
  const name = `${mode.label} · ${mode.detail}`;
  const face: SchemaNode = {
    type: 'Row',
    props: {
      width: '2rem',
      height: '2rem',
      r: 'pill',
      ax: 'center',
      ay: 'center',
      flexShrink: '0',
      bg: mode.bg,
      color: mode.color,
      'aria-label': name,
      role: 'img',
    },
    children: [{ type: 'we-icon', props: { name: mode.icon, size: 'sm' } }],
  };
  const row: SchemaNode = {
    type: 'Row',
    props: {
      width: '100%',
      ax: 'start',
      ay: 'center',
      gap: 'related',
      py: 'bar',
      px: { $: 'local.railInset' },
      minWidth: '0',
      overflow: 'hidden',
    },
    children: [
      face,
      {
        type: '$if',
        props: {
          condition: { $: 'local.expanded' },
          enterTransition: RAIL_REVEAL,
          exitTransition: RAIL_REVEAL,
          then: {
            type: 'Column',
            props: { flex: '1', minWidth: '0' },
            children: [
              {
                type: 'we-text',
                props: { truncate: true, fontSize: '300', fontWeight: 'semibold', color: mode.color },
                children: [mode.label],
              },
              {
                type: 'we-text',
                props: { truncate: true, variant: 'caption', color: 'text-muted' },
                children: [mode.detail],
              },
            ],
          },
        },
      },
    ],
  };
  // One copy of the row, always in its tooltip, as the rail's rows do: swapping between a wrapped
  // and an unwrapped copy would remount the row as the rail opens and restart the label's reveal.
  return { type: 'we-tooltip', props: { content: name, placement: 'right' }, children: [row] };
}

/**
 * Which hosting mode this computer is in, at the top of the host rail: paid with HoloFuel, or free
 * for everyone. Read from the rail's own tier (`weApp.runtime.hostFree` is a navigation member).
 */
export function hostModeMarker(): SchemaNode {
  return {
    type: '$if',
    key: 'host-mode-marker',
    props: { condition: HOSTING_FREE, then: modeMark(HOST_MODES.free), else: modeMark(HOST_MODES.paid) },
  };
}

/**
 * The rows: the mode marker, then the host's pages, in a column the rail's own children would
 * otherwise fill. Prices and Wallet are hidden while hosting is free: nobody pays, so they would be
 * pages of zeros. The dashboard's mode card says how to switch to paid hosting.
 */
export function hostRailPages({ onChoose }: HostRailOptions = {}): SchemaNode {
  const before = onChoose === undefined ? [] : [onChoose];
  return {
    type: 'Column',
    props: { width: '100%', gap: 'tight' },
    children: [
      hostModeMarker(),
      ...HOST_RAIL_PAGES.map((page) => {
        const item: SchemaNode = {
          ...railItem({
            icon: page.icon,
            label: page.label,
            active: onPage(page.path),
            onClick: open(before, 'host', page.path),
          }),
          key: `host-${page.path.slice(1) || 'dashboard'}`,
        };
        return page.paidOnly
          ? { type: '$if', props: { condition: { $: '!weApp.runtime.hostFree' }, then: item } }
          : item;
      }),
    ],
  };
}

/** The foot: Settings, and Stop hosting, which opens the host view's confirmation. */
export function hostRailFooter({ onChoose }: HostRailOptions = {}): SchemaNode {
  const before = onChoose === undefined ? [] : [onChoose];
  return {
    type: 'Column',
    props: { width: '100%', gap: 'related' },
    children: [
      railItem({
        icon: 'gear-six',
        label: 'Settings',
        // A page in an app that places one, else WE's panel beside the view.
        active: { $: "shell.activeView == 'settings' || shell.appSettingsOpen" },
        onClick: open(before, 'settings'),
      }),
      railItem({
        icon: 'power',
        label: 'Stop hosting',
        active: { $: `${IN_HOST} && ${at('/stop')}` },
        onClick: open(before, 'host', '/stop'),
      }),
    ],
  };
}

/** `host` while hosting, else `normal`: a rail's part that host mode replaces. */
export function unlessHosting(normal: SchemaNode, host?: SchemaNode): SchemaNode {
  return { type: '$if', props: { condition: HOSTING, then: host ?? { type: 'Column' }, else: normal } };
}
