/**
 * The shell's overlays and the small surfaces more than one control opens: which shell view is up and
 * where inside it, the create- and join-space dialogs, and the space-settings panel with the tab and
 * record it was opened about. Part of `ShellStore` — see `../ShellStore.ts`.
 */
import { type ReactivityPort } from '@we/reactivity';

import { distinctSignal } from '../../distinctSignal';
import type { PlatformPort } from '../../platform/port';
import { type ShellStore } from '../ShellStore';
import { isSpaceLink } from '../space/joining';

/**
 * The overlay to open at boot: the landing page, unless the URL already points somewhere.
 *
 * Opening it unconditionally meant every refresh covered whatever route was showing, so a deep
 * link never reached its destination — the routing beneath it worked fine and nobody could tell.
 * That also made shared links useless, since the only way to arrive at one is by URL.
 *
 * Anything other than `/` is a destination someone asked for, so the landing page would be in the
 * way rather than a starting point.
 */
function initialShellView(platform: Pick<PlatformPort, 'location'>): string {
  return platform.location().pathname === '/' ? 'about' : '';
}

/**
 * The host's own views, by the id each opens at. `about` is WE's landing page, or the app's own About
 * page where its brand names one; `schema-tests` is drawn only in a build that has the harness. An
 * app's pages are the rest, which the template store answers for — see `provideAppPages`.
 */
export const HOST_VIEWS: ReadonlySet<string> = new Set([
  'about',
  'settings',
  'profile',
  'marketplace',
  'inbox',
  'schema-tests',
]);

/**
 * The space-settings panel's sections, the first being where it opens when nothing, or something it
 * does not have, is asked for.
 */
export const SPACE_SETTINGS_SECTIONS: readonly string[] = [
  'about',
  'people',
  'appearance',
  'features',
  'vocabulary',
  'workflows',
];

/**
 * The person's own settings, as the assistant opens them (`open_my_settings`): each section by name,
 * with the path the settings view opens it at (`templates/shell/src/Settings.schema.ts`) and what is
 * there. Not every page: only those a person would be sent to, never a developer's.
 */
export const MY_SETTINGS_SECTIONS: readonly { name: string; path: string; holds: string }[] = [
  { name: 'profile', path: '/', holds: 'their name and picture' },
  { name: 'security', path: '/security', holds: 'their keys and sign-in' },
  { name: 'devices', path: '/devices', holds: 'the devices they use this account on' },
  { name: 'appearance', path: '/appearance', holds: 'their own theme, and how the app is displayed' },
  { name: 'ai', path: '/ai', holds: 'the language models the app uses' },
  { name: 'languages', path: '/languages', holds: 'the language the app is in' },
  { name: 'camera', path: '/camera', holds: 'their camera and microphone' },
  { name: 'apps', path: '/apps', holds: 'their apps and templates' },
  { name: 'spaces', path: '/spaces', holds: 'every space they are in' },
  { name: 'connections', path: '/connections', holds: 'apps connected to their account' },
  { name: 'bots', path: '/bots', holds: 'the bots that act for them' },
];

/** The marketplace's tabs, by the path each is at (`templates/shell/src/marketplace/index.ts`). */
export const MARKETPLACE_TABS: readonly string[] = [
  'templates',
  'views',
  'themes',
  'parts',
  'apps',
  'kinds',
  'flows',
  'rules',
];

/**
 * The space whose settings page a view is standing at — Settings at `/spaces/space?id=<dataset id>`,
 * where a space list's gear goes — or `null` anywhere else.
 */
export function spaceSettingsPageFor(view: string, path: string | null): string | null {
  if (view !== 'settings' || !path) return null;
  const [pathname, search = ''] = path.split('?');
  if (pathname !== '/spaces/space') return null;
  return new URLSearchParams(search).get('id') || null;
}

export function createShellViews(deps: {
  reactivity: ReactivityPort;
  /** The address the app opened at, the document a row is scrolled to in, and the timer that looks again. */
  platform: Pick<PlatformPort, 'location' | 'document' | 'timers' | 'readClipboardText'>;
}) {
  const { reactivity, platform } = deps;
  // The view up, `''` for none.
  const [activeView, setActiveView] = distinctSignal<string>(reactivity, initialShellView(platform));
  const [pendingPath, setPendingPath] = distinctSignal<string | null>(reactivity, null);
  /**
   * Where each shell view was last standing, so it can be put back after a remount.
   *
   * The overlay's `MemoryRouter` — and the store that mirrors it — both live *inside*
   * `TemplateLayout`, which is the main Router's root. So anything that rebuilds the main route
   * table takes the overlay down with it, and a `MemoryRouter` coming back up starts at `/`: you
   * were on a space's settings page and you are now on the account page, having asked for neither.
   *
   * A plain object rather than a signal: nothing renders from it, it is read once on mount, and
   * making it reactive would only invite an effect to depend on it.
   */
  const lastShellPath: Record<string, string> = {};
  /*
    Where the view up is standing, as its router last reported it (or as it was asked to open): what
    the host reads to know which space's settings page is open. Nothing a template reads.
  */
  const [viewPath, setViewPath] = distinctSignal<string | null>(reactivity, null);
  /*
    Which ids are the app's own pages: the template store's answer, handed over by the composition,
    since the shell is composed before it. Until then only the host's views open.
  */
  let isAppPage: (id: string) => boolean = () => false;
  const [createSpaceOpen, setCreateSpaceOpen] = distinctSignal(reactivity, false);
  const [createSpaceDna, setCreateSpaceDna] = distinctSignal(reactivity, '');
  const [joinSpaceOpen, setJoinSpaceOpen] = distinctSignal(reactivity, false);
  // The address the join dialog opens holding, from whoever opened it.
  const [joinSpaceLink, setJoinSpaceLink] = distinctSignal(reactivity, '');
  // Which `openJoinSpace` is the latest, so a clipboard read that finishes late does not reopen over a newer one.
  let joinOpening = 0;
  const [spaceSettingsOpen, setSpaceSettingsOpen] = distinctSignal(reactivity, false);
  // Where the panel starts, for a caller that knows which setting it is sending somebody to. Not a
  // controlled value — see `spaceSettingsTab`.
  const [spaceSettingsTab, setSpaceSettingsTab] = distinctSignal(reactivity, SPACE_SETTINGS_SECTIONS[0]);
  const [spaceSettingsFocus, setSpaceSettingsFocus] = distinctSignal(reactivity, '');

  /**
   * Scroll to an element once it exists. What is asked for is often drawn just after the press — a
   * vocabulary row arriving from a query as the panel mounts, a form a page opens in the same handler
   * that scrolls to it — so it is not there yet; it is looked for until it is, for a few seconds, and
   * then given up on: something that never draws has nowhere to scroll to. A newer request replaces
   * the one still looking.
   */
  let focusSearch: unknown;
  function scrollWhenDrawn(id: string, block: 'start' | 'center', tries = 40): void {
    platform.timers.clearTimeout(focusSearch);
    if (platform.document.reveal(id, { block })) return;
    if (tries > 0) focusSearch = platform.timers.setTimeout(() => scrollWhenDrawn(id, block, tries - 1), 100);
  }

  const members: Pick<
    ShellStore,
    | 'activeView'
    | 'openView'
    | 'closeView'
    | 'provideAppPages'
    | 'createSpaceOpen'
    | 'createSpaceDna'
    | 'setCreateSpaceOpen'
    | 'openCreateSpace'
    | 'joinSpaceOpen'
    | 'joinSpaceLink'
    | 'setJoinSpaceOpen'
    | 'openJoinSpace'
    | 'spaceSettingsOpen'
    | 'spaceSettingsTab'
    | 'spaceSettingsEdge'
    | 'openSpaceSettings'
    | 'closeSpaceSettings'
    | 'spaceSettingsFocus'
    | 'takePendingPath'
    | 'rememberShellPath'
    | 'viewPath'
    | 'scrollToId'
  > = {
    activeView,
    openView: (id: string, path?: string) => {
      // Only a view there is: an id nothing answers to opens nothing, rather than an empty overlay.
      if (typeof id !== 'string' || !(HOST_VIEWS.has(id) || isAppPage(id))) return;
      // An explicit path wins; otherwise the view reopens where it was last left, which is what a
      // person expects of somewhere they were half-way through configuring.
      setPendingPath(path ?? lastShellPath[id] ?? null);
      setViewPath(path ?? lastShellPath[id] ?? null);
      setActiveView(id);
    },
    closeView: () => setActiveView(''),
    provideAppPages: (answer) => {
      isAppPage = answer;
    },
    createSpaceOpen,
    createSpaceDna,
    setCreateSpaceOpen: (open: boolean) => {
      // Opened any other way, the dialog starts on the default: an entry passed once is not kept.
      setCreateSpaceDna('');
      setCreateSpaceOpen(open);
    },
    openCreateSpace: (socialDnaId?: string) => {
      // Only text is an entry. A button wired without `args` hands an action the click.
      setCreateSpaceDna(typeof socialDnaId === 'string' ? socialDnaId : '');
      setCreateSpaceOpen(true);
    },
    joinSpaceOpen,
    joinSpaceLink,
    setJoinSpaceOpen,
    openJoinSpace: (link?: string) => {
      const ask = ++joinOpening;
      // Only text is an address. A button wired without `args` hands an action the click.
      if (typeof link === 'string') {
        setJoinSpaceLink(link);
        setJoinSpaceOpen(true);
        return;
      }
      setJoinSpaceLink('');
      const read = platform.readClipboardText;
      if (!read) {
        setJoinSpaceOpen(true);
        return;
      }
      /*
        Nobody passed an address, so the clipboard is the next best place to look: somebody who has just
        copied an invite and opens this dialog wants it in the box. Only a space link is taken (see
        `isSpaceLink`), a failed read opens the dialog empty, and a later open supersedes this one.
      */
      void read
        .call(platform)
        .catch(() => '')
        .then((text) => {
          if (ask !== joinOpening) return;
          if (typeof text === 'string' && isSpaceLink(text)) setJoinSpaceLink(text.trim());
          setJoinSpaceOpen(true);
        });
    },
    spaceSettingsOpen,
    spaceSettingsTab,
    spaceSettingsEdge: () => (spaceSettingsOpen() ? 'right' : null),
    openSpaceSettings: (section?: string, focus?: string) => {
      // Only a section the panel has. A button wired without `args` hands an action the click, and
      // the About view's pencil did, so the panel was asked to open on a MouseEvent.
      const known = typeof section === 'string' && SPACE_SETTINGS_SECTIONS.includes(section);
      setSpaceSettingsTab(known ? section : SPACE_SETTINGS_SECTIONS[0]);
      const about = typeof focus === 'string' ? focus : '';
      setSpaceSettingsFocus(about);
      setSpaceSettingsOpen(true);
      // A word of the vocabulary is scrolled to; a workflow is opened by the section itself.
      if (about && section === 'vocabulary') scrollWhenDrawn(`vocab-${about}`, 'center');
    },
    closeSpaceSettings: () => {
      setSpaceSettingsFocus('');
      setSpaceSettingsOpen(false);
    },
    spaceSettingsFocus,
    takePendingPath: () => {
      const path = pendingPath();
      setPendingPath(null);
      // Not cleared from `lastShellPath`: a remount asks again with nothing pending, and the answer
      // has to survive to be given.
      return path ?? lastShellPath[activeView()] ?? null;
    },
    rememberShellPath: (path: string) => {
      const id = activeView();
      if (id) lastShellPath[id] = path;
      setViewPath(path);
    },
    viewPath,
    scrollToId: (id: string) => {
      // Only text is an id. A button wired without `args` hands an action the click.
      if (typeof id === 'string' && id) scrollWhenDrawn(id, 'start');
    },
  };
  return { members, activeView, setActiveView };
}

export type ShellViews = ReturnType<typeof createShellViews>;
