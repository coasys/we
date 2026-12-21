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
import { railItem } from '@we/schema-kit';
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

/** True while the app is in host mode. */
export const HOSTING: SchemaProp = { $: 'weApp.runtime.hostMode' };

/** The host pages, by the path each opens the `host` view at. */
export const HOST_RAIL_PAGES: readonly { label: string; icon: string; path: string }[] = [
  { label: 'Dashboard', icon: 'gauge', path: '/' },
  { label: 'Users', icon: 'users', path: '/users' },
  { label: 'Prices', icon: 'tag', path: '/prices' },
  { label: 'Wallet', icon: 'wallet', path: '/wallet' },
  { label: 'Node', icon: 'hard-drives', path: '/node' },
];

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

/** The rows: the host's pages, in a column the rail's own children would otherwise fill. */
export function hostRailPages({ onChoose }: HostRailOptions = {}): SchemaNode {
  const before = onChoose === undefined ? [] : [onChoose];
  return {
    type: 'Column',
    props: { width: '100%', gap: 'tight' },
    children: HOST_RAIL_PAGES.map((page) => ({
      ...railItem({
        icon: page.icon,
        label: page.label,
        active: onPage(page.path),
        onClick: open(before, 'host', page.path),
      }),
      key: `host-${page.path.slice(1) || 'dashboard'}`,
    })),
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
        active: { $: "shell.activeView == 'settings'" },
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
