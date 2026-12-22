/**
 * ShellStore — the app's own views and the host's prompts: which shell overlay (profile, settings,
 * schema-tests, about) is open and where it stands, the space-settings panel, the dialogs for making
 * and joining a space, and the questions the host puts to the person itself — a delete, a screen to
 * share, a join, leaving unsaved work.
 *
 * Lived in TemplateStore historically, but which overlay is open is shell state, not template
 * state — the overlay registry itself is in TemplateLayout. Kept separate from ShellRouteStore,
 * which is the *overlay-scoped* memory router mounted inside the overlay; this store is
 * app-level, because the controls that open an overlay render outside it. How the panels and docks
 * are arranged around it is `LayoutStore`'s.
 *
 * Written against the reactivity port.
 */
import type { DockEdge } from '@we/module-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import type { PlatformPort } from '../platform/port';
import type { PlatformAdapter, ScreenSource } from '../platform/types';
import type { HostPrompts } from './prompts';
import { createShellPrompts } from './shell/prompts';
import { createShellViews } from './shell/views';

export interface ShellStoreDeps {
  reactivity: ReactivityPort;
  /**
   * The address the app opened at, the document a row is scrolled to in, and screen picking where
   * the host offers it — which a host need not: the web, and every desktop whose OS draws its own
   * picker, have none, and a missing `screenSources` reads as "no capability".
   */
  platform: Pick<PlatformAdapter, 'screenSources' | 'executor'> &
    Pick<PlatformPort, 'location' | 'document' | 'timers'>;
  /** The host's safety prompts, where the screen picker's and the delete prompt's state is held. */
  prompts: Pick<HostPrompts, 'cell'>;
}

/**
 * A space a template asked to join, as the host's own prompt puts it: the space as the link resolves
 * it, and the link itself as small print.
 */
export interface PendingJoin {
  /** What the link names: the space's id, as every form of the link reduces to it. */
  space: string;
  /** The link as the template gave it. */
  link: string;
}

/** A destructive action a template asked for, as the host's own dialog puts it. */

/**
 * A navigation held while a template's leave guard says there is work to lose, as the host's own
 * prompt puts it: what the guard says is at stake, or `''` for the prompt's own words.
 */
export interface PendingLeave {
  message: string;
}

export interface PendingDestructive {
  /** The store path — `record.delete`, `ops.core.deleteRecords`. Shown as the small print, so it is always true. */
  path: string;
  title: string;
  body: string;
}

export interface ShellStore {
  /** Id of the shell overlay open above everything, `''` while none is. */
  activeView: Accessor<string>;
  /**
   * Open an overlay, optionally at a route inside it.
   *
   * The path is what lets a control outside the overlay point at a page within it — a gear beside a
   * space opening that space's settings directly, rather than the settings root with the space still
   * to be found. The overlay keeps its own memory router, so this never touches the browser URL.
   */
  openView: (id: string, path?: string) => void;
  closeView: () => void;
  /**
   * Tell the shell which ids are the app's own pages, so `openView` opens one and nothing else
   * unknown. Wiring: the composition hands it `TemplateStore`'s answer, and nothing else should.
   */
  provideAppPages: (isAppPage: (id: string) => boolean) => void;
  /**
   * The route the overlay should open at, read once by the overlay's router as it mounts.
   *
   * Handed over rather than navigated to, because the overlay's navigate function does not exist
   * until its router has mounted — which is after the click that asked for the page.
   */
  takePendingPath: () => string | null;
  /**
   * A page asked for with `openView` and not yet gone to, and nothing else: read by the overlay's
   * router while it is up, so a page asked for then is gone to rather than kept for the next mount.
   * Tracked where it is read, unlike `takePendingPath`, which falls back to where the overlay was.
   */
  takeAskedPath: () => string | null;
  /**
   * Report where the open overlay currently is, so a remount can put it back.
   *
   * Called by `ShellRouterRoot` as the overlay navigates. It lives up here rather than in
   * `ShellRouteStore` because that store — and the `MemoryRouter` it mirrors — are mounted *inside*
   * `TemplateLayout`, so both are torn down by anything that rebuilds the main route table. This
   * store is above the Router, which is what makes it the only place the answer survives.
   */
  rememberShellPath: (path: string) => void;
  /**
   * Where the view up is standing, as its router last reported it, query included — the host's own
   * read, what `spaceSettingsPageFor` answers from.
   */
  viewRoute: Accessor<string | null>;
  /**
   * The same, with the query stripped: what a template sees as `shell.viewPath`. A space's settings
   * page names its space as a query value, and which spaces the person is in is the host's to know.
   */
  viewPath: Accessor<string | null>;
  /**
   * Whether the create-space modal is open.
   *
   * Shell state rather than a page's `$localState`, because more than one place opens it: the
   * settings page, and the `+` on the sidebar's spaces group. Scoped to a page, the modal could
   * only ever be opened from inside that page — and mounting a second copy elsewhere would be two
   * modals that could disagree about whether they were open.
   */
  createSpaceOpen: Accessor<boolean>;
  setCreateSpaceOpen: (open: boolean) => void;
  /**
   * The social DNA entry the create-space dialog opens with ticked, alone: one its opener passed, or
   * `''` for the store's default.
   */
  createSpaceDna: Accessor<string>;
  /**
   * The hue, a whole degree from 0 to 359, the space being made in the create-space dialog starts in:
   * chosen at random each time the dialog opens, and the same while it stays open, so the new space's
   * tile has a colour before it has a name. What the person keeps, unless they choose another, is
   * passed to `createSpaceFrom` as its `hue`.
   */
  createSpaceHue: Accessor<number>;
  /**
   * Open the create-space dialog, with one entry of `weApp.spaces.socialDna` ticked when one is given.
   * Asking for it makes nothing; the person fills it in.
   */
  openCreateSpace: (socialDnaId?: string) => void;
  /**
   * Whether the join-a-space dialog is open.
   *
   * Shell state for exactly `createSpaceOpen`'s reason, and opened from the same two places — the
   * settings page and the `+` on the sidebar's spaces group, which offers the pair.
   *
   * It exists at all because a share link is only self-executing on the web. In a browser the URL
   * *is* the invitation: it opens, and the space gate takes over. A desktop build has no address
   * bar and registers no protocol handler, so an address somebody was sent has nowhere to go —
   * which left joining a space something you could only do by finding it in settings.
   */
  joinSpaceOpen: Accessor<boolean>;
  /** The address the join dialog opens holding: whatever its opener passed, or `''`. */
  joinSpaceLink: Accessor<string>;
  setJoinSpaceOpen: (open: boolean) => void;
  /** Open the join dialog, holding `link` where one is given. Asking for it joins nothing. */
  openJoinSpace: (link?: string) => void;
  /**
   * The screens and windows the host is waiting for somebody to choose between, or none.
   *
   * Non-empty only on a desktop host whose OS draws no picker of its own, and only while a share is
   * actually being asked for. Everywhere else — the web, macOS 15+, a Wayland portal — the OS or the
   * browser asks and this stays empty.
   */
  pendingScreenSources: Accessor<ScreenSource[]>;
  /** Answer it. An empty id cancels the share, which the caller reads as a cancellation. */
  chooseScreenSource: (sourceId: string) => void;
  /**
   * The space a template just asked to join, waiting on a person's answer — or null. The host's own
   * prompt, like the destructive one below and for its reason: joining shares who the person is
   * with a stranger's space, so it is theirs to agree to and never the template's.
   */
  pendingJoin: Accessor<PendingJoin | null>;
  /** Agree: the join the template asked for goes ahead. */
  confirmJoin: () => void;
  /** Refuse: the join the template asked for answers as a refusal, and nothing changes. */
  cancelJoin: () => void;
  /** Ask the person about joining what `link` names. What a stranger's bag calls; host wiring. */
  requestJoin: (link: string) => Promise<boolean>;
  /**
   * The destructive action a template just asked for, waiting on a person's answer — or null.
   *
   * ## Why the host owns this rather than each template
   *
   * `templateSurface.ts` marks a member `destructive` and says the flag is there so "a host can
   * demand its own confirmation for those regardless of tier — in host chrome, where a theme's CSS
   * cannot restyle it". Nothing demanded one. Half the delete buttons in the templates wrote their
   * own `confirmModal` and half wired the action to a bare button, which is the shape a rule that
   * lives at the call sites always ends up in.
   *
   * The deeper problem is that a template's own confirmation is worth nothing where it matters. A
   * space template arrives from a stranger, so "does it ask before deleting" is up to the stranger.
   * A dialog the *host* raises, from the tier boundary, cannot be omitted, restyled or worded
   * misleadingly by the template that triggered it.
   *
   * So this is the one confirmation for every destructive action a space template can name, and the
   * templates no longer write their own for those. See `requestDestructive`.
   */
  pendingDestructive: Accessor<PendingDestructive | null>;
  /** Do it. */
  confirmDestructive: () => void;
  /** Don't. */
  cancelDestructive: () => void;
  /**
   * Ask, and resolve with the answer. Wiring — `TemplateProvider` passes this as the space bag's
   * `onDestructive`, and nothing else should call it.
   */
  requestDestructive: (path: string, args: unknown[]) => Promise<boolean>;
  /**
   * The navigation a template's leave guard is holding, waiting on a person's answer — or null.
   *
   * The host's own question, for the destructive prompt's reason: a guard exists so that somebody's
   * half-typed work does not vanish on a route change, and a template that could draw, word or
   * answer the question could also make it disappear. See `docs/spec/template/routing.md`.
   */
  pendingLeave: Accessor<PendingLeave | null>;
  /** Leave: the held navigation goes ahead, and the work is lost. */
  confirmLeave: () => void;
  /** Stay: the navigation is dropped, and the page and its work are left as they were. */
  cancelLeave: () => void;
  /**
   * Ask, and resolve with the answer. Wiring — the routers call it when a leave guard holds
   * (`TemplateLayout`, `ShellRouterRoot`), and nothing else should.
   */
  requestLeave: (message: string) => Promise<boolean>;
  /**
   * Whether the space-settings panel is open.
   *
   * Shell state for the same reason `createSpaceOpen` is: more than one control opens it — the
   * chrome rail's gear and the About view's pencil — so it cannot belong to either, and two
   * page-scoped flags could disagree about whether the one panel was up.
   */
  spaceSettingsOpen: Accessor<boolean>;
  /**
   * The tab the space-settings panel should open on — `'about'` unless a caller asked for another.
   *
   * Read once, as the panel's own `$localState` initial, so it is a starting position rather than a
   * controlled value: somebody who opens the panel at Features and then walks to Vocabulary must not
   * be pulled back by the thing that sent them. The panel unmounts when closed, so the next open
   * re-reads it.
   *
   * Handed over rather than navigated to, for the reason `takePendingPath` exists: what shows a tab
   * is state inside a subtree that does not exist until the panel mounts.
   */
  spaceSettingsTab: Accessor<string>;
  /**
   * Where that panel would like to open, or null while it is closed — the key its dock names.
   *
   * `right` because that is the edge the rail's gear is on and the edge every other panel opens at.
   * An opening bid only: the user drags it wherever they want and the host remembers.
   */
  spaceSettingsEdge: Accessor<DockEdge | null>;
  /**
   * Open the panel, optionally on a named tab — `'about'`, `'people'`, `'appearance'`, `'features'`,
   * `'vocabulary'`, `'workflows'` — and an unknown one at the first. `focus` is a vocabulary row's id
   * to scroll to, or a workflow's name for the Workflows tab to show.
   *
   * The tab argument is what lets a control elsewhere point at the setting it is about instead of
   * naming it in prose and leaving the reader to find it. See `spaceSettingsTab`.
   */
  openSpaceSettings: (tab?: string, focus?: string) => void;
  /**
   * The record the space-settings panel was opened about, by id — or empty. A row for that record
   * marks itself while the panel is open, and the panel scrolls to it once it is drawn: "Edit in
   * Vocabulary" on a task state lands on that state rather than at the top of the tab.
   */
  spaceSettingsFocus: Accessor<string>;
  closeSpaceSettings: () => void;
  /**
   * Whether WE's settings panel is open. Settings is a panel beside the space where no app of its
   * own is in use (`provideSettingsPanel`); an app keeps the Settings page it places.
   */
  appSettingsOpen: Accessor<boolean>;
  /** Where that panel would like to open, or null while it is closed — the key its dock names. */
  appSettingsEdge: Accessor<DockEdge | null>;
  /** Where the panel's router stands (`/`, `/appearance`, `/spaces/space?id=…`), kept while it is closed. */
  appSettingsPath: Accessor<string>;
  /** Open the panel, on one of Settings' paths when given. `openView('settings', path)` comes here too. */
  openAppSettings: (path?: string) => void;
  closeAppSettings: () => void;
  /** The rail's gear: open it, or put it away if it is up. */
  toggleAppSettings: () => void;
  /** Where the panel's router starts and what it reports — see `ShellPaths`. */
  appSettingsPaths: {
    take: () => string | null;
    takeAsked: () => string | null;
    remember: (at: string) => void;
  };
  /** Handed over by the composition: whether Settings opens as WE's panel rather than as a page. */
  provideSettingsPanel: (answer: () => boolean) => void;
  /** Smooth-scroll the element with the given DOM id into view. */
  scrollToId: (id: string) => void;
}

/** Settings' page for this device: the executor that serves it, and its settings under Advanced. */
const EXECUTOR_SETTINGS_PATH = '/devices/this';

/**
 * The shell store, composed of its two parts: the views and the overlays' paths, and the host's
 * prompts.
 */

export function createShellStore(deps: ShellStoreDeps): ShellStore {
  const { reactivity, platform } = deps;
  const views = createShellViews({ reactivity, platform });
  /*
    The host asks for the executor's settings from outside the window (Electron's tray menu). They
    are on this device's Settings page, which holds them under Advanced.
  */
  const stopExecutorSettings = platform.executor?.onOpenSettings?.(() =>
    views.members.openView('settings', EXECUTOR_SETTINGS_PATH),
  );
  if (stopExecutorSettings) reactivity.onCleanup(stopExecutorSettings);
  const prompts = createShellPrompts({ reactivity, platform, prompts: deps.prompts });
  return { ...views.members, ...prompts.members };
}
