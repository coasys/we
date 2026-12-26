/**
 * The shell's overlays and the small surfaces more than one control opens: which shell view is up and
 * where inside it, the create- and join-space dialogs, and the space-settings panel with the tab and
 * record it was opened about. Part of `ShellStore` — see `../ShellStore.ts`.
 */
import { type ReactivityPort } from '@we/reactivity';

import { distinctSignal } from '../../distinctSignal';
import type { PlatformPort } from '../../platform/port';
import { type ShellStore } from '../ShellStore';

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

/** A hue for a space not made yet: anywhere on the wheel, a whole degree. */
const randomHue = (): number => Math.floor(Math.random() * 360);

/**
 * The host's own views, by the id each opens at. `about` is WE's landing page, or the app's own About
 * page where its brand names one; `schema-tests` is drawn only in a build that has the harness. An
 * app's pages are the rest, which the template store answers for — see `provideAppPages`.
 */
export const HOST_VIEWS: ReadonlySet<string> = new Set([
  'about',
  'home',
  'settings',
  // The host dashboard, open while this node hosts (`weApp.runtime.hostMode`).
  'host',
  'profile',
  'marketplace',
  'activity',
  'messages',
  'search',
  'schema-tests',
]);

/**
 * The space-settings panel's sections, the first being where it opens when nothing, or something it
 * does not have, is asked for. They are the tabbed panel's names; WE's hub reads each as the area
 * that holds it (`SpaceHub.schema.ts`), and `about`, the default, as the hub itself.
 */
export const SPACE_SETTINGS_SECTIONS: readonly string[] = [
  'about',
  'people',
  'appearance',
  'features',
  'vocabulary',
  'workflows',
  'status',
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
  { name: 'notifications', path: '/notifications', holds: 'what they hear about, and who can message them' },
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
  'parts',
  'modules',
  'themes',
  'record-types',
  'flows',
  'rules',
  'packs',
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

/** What says whether Settings is on screen: as a page, or as WE's panel beside the space. */
export interface SettingsShown {
  activeView: () => string | null;
  appSettingsOpen?: () => boolean;
}

/** Settings is on screen, as a page or as WE's panel: what its data waits for before it is read. */
export const settingsShown = (shell: SettingsShown): boolean =>
  shell.activeView() === 'settings' || shell.appSettingsOpen?.() === true;

/** The space whose settings page is on screen, in WE's panel or in the view up, or `null`. */
export function settingsPageSpace(
  shell: SettingsShown & { viewRoute: () => string | null; appSettingsPath?: () => string },
): string | null {
  if (shell.appSettingsOpen?.()) return spaceSettingsPageFor('settings', shell.appSettingsPath?.() ?? null);
  return spaceSettingsPageFor(shell.activeView() ?? '', shell.viewRoute());
}

export function createShellViews(deps: {
  reactivity: ReactivityPort;
  /** The address the app opened at, the document a row is scrolled to in, and the timer that looks again. */
  platform: Pick<PlatformPort, 'location' | 'document' | 'timers'>;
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
    Where the view up is standing, as its router last reported it, query included: what the
    host reads to know which space's settings page is open. Nothing a template reads — `viewPath`, which is what they see, is the same answer with the query stripped off.
  */
  const [viewRoute, setViewRoute] = distinctSignal<string | null>(reactivity, null);
  /*
    The page without its query. A settings page answers the space's id as a parameter
    (`/spaces/space?id=…`), and whose spaces the person is in is the host's to know — a template on
    screen gets the page and not the id.
  */
  const viewPath = reactivity.memo(() => {
    const route = viewRoute();
    return route === null ? null : route.split('?')[0];
  });
  /*
    Which ids are the app's own pages: the template store's answer, handed over by the composition,
    since the shell is composed before it. Until then only the host's views open.
  */
  let isAppPage: (id: string) => boolean = () => false;
  const [createSpaceOpen, setCreateSpaceOpen] = distinctSignal(reactivity, false);
  const [createSpaceDna, setCreateSpaceDna] = distinctSignal(reactivity, '');
  const [createSpaceHue, setCreateSpaceHue] = distinctSignal(reactivity, randomHue());
  /** Open the create-space dialog: a new hue for it as it opens, none while it stays open. */
  const openCreateSpaceDialog = () => {
    if (!createSpaceOpen()) setCreateSpaceHue(randomHue());
    setCreateSpaceOpen(true);
  };
  const [joinSpaceOpen, setJoinSpaceOpen] = distinctSignal(reactivity, false);
  // The address the join dialog opens holding, from whoever opened it.
  const [joinSpaceLink, setJoinSpaceLink] = distinctSignal(reactivity, '');
  const [spaceSettingsOpen, setSpaceSettingsOpen] = distinctSignal(reactivity, false);
  // Where the panel starts, for a caller that knows which setting it is sending somebody to. Not a
  // controlled value — see `spaceSettingsTab`.
  const [spaceSettingsTab, setSpaceSettingsTab] = distinctSignal(reactivity, SPACE_SETTINGS_SECTIONS[0]);
  const [spaceSettingsFocus, setSpaceSettingsFocus] = distinctSignal(reactivity, '');
  /*
    WE's settings panel: open or not, and where its own router stands. Its router lives in the panel
    and is gone when the panel closes, so where it was is kept here, as the overlay's is in
    `lastShellPath`. A path asked for is pending until the panel's router takes it.
  */
  const [appSettingsOpen, setAppSettingsOpen] = distinctSignal(reactivity, false);
  const [appSettingsPending, setAppSettingsPending] = distinctSignal<string | null>(reactivity, null);
  const [appSettingsPath, setAppSettingsPath] = distinctSignal<string>(reactivity, '/');
  // Whether Settings opens as WE's panel: the composition's answer (no app of its own in use).
  let settingsInPanel: () => boolean = () => false;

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

  /** Open WE's settings panel, on `path` when one is given (Settings' own paths: `/ai`, `/devices`). */
  function openAppSettings(path?: string): void {
    reactivity.batch(() => {
      // Only text is a path. A button wired without `args` hands an action the click.
      if (typeof path === 'string' && path) setAppSettingsPending(path);
      // The page is not up as well: the panel is where Settings is now.
      if (activeView() === 'settings') setActiveView('');
      setAppSettingsOpen(true);
    });
  }

  const members: Pick<
    ShellStore,
    | 'activeView'
    | 'openView'
    | 'closeView'
    | 'provideAppPages'
    | 'createSpaceOpen'
    | 'createSpaceDna'
    | 'createSpaceHue'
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
    | 'appSettingsOpen'
    | 'appSettingsEdge'
    | 'appSettingsPath'
    | 'openAppSettings'
    | 'closeAppSettings'
    | 'toggleAppSettings'
    | 'appSettingsPaths'
    | 'provideSettingsPanel'
    | 'takePendingPath'
    | 'takeAskedPath'
    | 'rememberShellPath'
    | 'viewRoute'
    | 'viewPath'
    | 'scrollToId'
  > = {
    activeView,
    openView: (id: string, path?: string) => {
      // Only a view there is: an id nothing answers to opens nothing, rather than an empty overlay.
      if (typeof id !== 'string' || !(HOST_VIEWS.has(id) || isAppPage(id))) return;
      // WE's Settings is a panel beside the space; an app's stays the page it places.
      if (id === 'settings' && settingsInPanel()) {
        openAppSettings(typeof path === 'string' ? path : undefined);
        return;
      }
      // An explicit path wins; otherwise the view reopens where it was last left, which is what a
      // person expects of somewhere they were half-way through configuring.
      // As one write: an overlay already up reads the path as it arrives, and has to see which view it is for.
      reactivity.batch(() => {
        setPendingPath(path ?? lastShellPath[id] ?? null);
        // `viewRoute` is not committed here: it is where the view's router says it stands, published
        // by `rememberShellPath` — an ask is not an arrival, and a refused move would otherwise read
        // as somewhere nobody is.
        setActiveView(id);
      });
    },
    closeView: () => setActiveView(''),
    provideAppPages: (answer) => {
      isAppPage = answer;
    },
    createSpaceOpen,
    createSpaceDna,
    createSpaceHue,
    setCreateSpaceOpen: (open: boolean) => {
      // Opened any other way, the dialog starts on the default: an entry passed once is not kept.
      setCreateSpaceDna('');
      if (open) openCreateSpaceDialog();
      else setCreateSpaceOpen(false);
    },
    openCreateSpace: (socialDnaId?: string) => {
      // Only text is an entry. A button wired without `args` hands an action the click.
      setCreateSpaceDna(typeof socialDnaId === 'string' ? socialDnaId : '');
      openCreateSpaceDialog();
    },
    joinSpaceOpen,
    joinSpaceLink,
    setJoinSpaceOpen,
    openJoinSpace: (link?: string) => {
      // Only text is an address. A button wired without `args` hands an action the click.
      setJoinSpaceLink(typeof link === 'string' ? link : '');
      setJoinSpaceOpen(true);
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
    appSettingsOpen,
    appSettingsEdge: () => (appSettingsOpen() ? 'right' : null),
    appSettingsPath,
    openAppSettings,
    closeAppSettings: () => setAppSettingsOpen(false),
    toggleAppSettings: () => (appSettingsOpen() ? setAppSettingsOpen(false) : openAppSettings()),
    appSettingsPaths: {
      take: () => {
        const asked = appSettingsPending();
        setAppSettingsPending(null);
        return asked ?? appSettingsPath();
      },
      takeAsked: () => {
        const asked = appSettingsPending();
        if (asked !== null) setAppSettingsPending(null);
        return asked;
      },
      remember: (at: string) => setAppSettingsPath(at),
    },
    provideSettingsPanel: (answer) => {
      settingsInPanel = answer;
    },
    takePendingPath: () => {
      const path = pendingPath();
      setPendingPath(null);
      // Not cleared from `lastShellPath`: a remount asks again with nothing pending, and the answer
      // has to survive to be given.
      return path ?? lastShellPath[activeView()] ?? null;
    },
    takeAskedPath: () => {
      const path = pendingPath();
      if (path !== null) setPendingPath(null);
      return path;
    },
    rememberShellPath: (path: string) => {
      const id = activeView();
      if (id) lastShellPath[id] = path;
      setViewRoute(path);
    },
    viewRoute,
    viewPath,
    scrollToId: (id: string) => {
      // Only text is an id. A button wired without `args` hands an action the click.
      if (typeof id === 'string' && id) scrollWhenDrawn(id, 'start');
    },
  };
  return { members, activeView, setActiveView };
}

export type ShellViews = ReturnType<typeof createShellViews>;
