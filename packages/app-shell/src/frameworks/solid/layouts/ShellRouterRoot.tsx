/**
 * The shell overlay's router binding, under Solid: mounted as the `root` of its <MemoryRouter>, it
 * fills the overlay's route store (`shared/stores/ShellRouteStore.ts`) from the router's location, as
 * `TemplateLayout` does for the main Router.
 */
import type { LeaveGuards } from '@shared/leaveGuards';
import type { ShellRouteStore } from '@shared/stores/ShellRouteStore';
import { useLocation, useNavigate } from '@solidjs/router';
import { createEffect, type JSX, onCleanup, onMount, type ParentProps, untrack } from 'solid-js';

import { useStore } from '../stores/useStore';
import { askBeforeLeaving } from './askBeforeLeaving';

/**
 * Where a view's router starts and what it reports as it moves. The overlay's are the shell store's
 * (`takePendingPath`, `takeAskedPath`, `rememberShellPath`); a panel holding a view keeps its own.
 */
export interface ShellPaths {
  /** Where to start: a path asked for, else where it was last left. */
  take(): string | null;
  /** A path asked for while the view is already up, taken as it arrives. */
  takeAsked(): string | null;
  /** Where it now stands. */
  remember(at: string): void;
}

/**
 * Mount as the `root` prop of <MemoryRouter>. Calls useNavigate()/useLocation()
 * from inside the router context and wires them into the ShellRouteStore signals.
 */
export function ShellRouterRoot(
  props: ParentProps<{
    store: ShellRouteStore;
    /** The guards the overlay's pages hold — the overlay's own, not the composition's. */
    leaveGuards: Pick<LeaveGuards, 'blocking'>;
    /** The overlay's when not given. */
    paths?: ShellPaths;
  }>,
): JSX.Element {
  // The overlay's store for the overlay's life: another overlay is another ShellRouterRoot.
  const store = untrack(() => props.store);
  const shell = useStore('shellStore');
  const paths: ShellPaths = untrack(() => props.paths) ?? {
    take: () => shell.takePendingPath(),
    takeAsked: () => shell.takeAskedPath(),
    remember: (at) => shell.rememberShellPath(at),
  };
  const navigate = useNavigate();
  const location = useLocation();

  /*
    Claimed synchronously, here in setup, rather than inside `onMount`.

    Effects run in creation order and `onMount` is one of them, so the location effect below fires
    first — with the *fresh* router's `/`, since a remounted `MemoryRouter` starts there. Asking
    afterwards therefore returned `/`: the answer had been overwritten by the question. Reading it
    before any effect exists is what makes the restore survive its own bookkeeping.
  */
  const restoreTo = paths.take();
  /*
    Its query too, before the pages under it are set up: a page's `syncParam` state reads the address
    once, as it mounts, and the router only moves there in `onMount`, after them. Opened at
    `/parts?shelf=mine`, the shelf was read from `/` and opened on the marketplace's.
  */
  if (restoreTo?.includes('?')) store.setSearch(restoreTo.slice(restoreTo.indexOf('?')));

  // The overlay's own router, taken back when the overlay closes — see `RouteStore`, which had the
  // same slot and the same missing half.
  onCleanup(store.setNavigateFunction(navigate));
  /*
    Ask before a page in the overlay with a guard on it is left, as the main router does. Moves
    inside the overlay only: closing the overlay is not a navigation of this router, and is not
    asked about.
  */
  const leaveGuards = untrack(() => props.leaveGuards);
  askBeforeLeaving(leaveGuards, (message) => shell.requestLeave(message));
  createEffect(() => {
    store.setCurrentPath(location.pathname);
    // Reported upwards on every move, because this store does not outlive the overlay and the
    // question "where was I" is asked after it has already been destroyed. See `rememberShellPath`.
    const at = location.pathname + location.search;
    // Untracked: it reads which view is up, and a view opening is not a move of this router. Tracked,
    // opening another page of the view reported the page it was leaving as where it stood.
    untrack(() => paths.remember(at));
  });
  createEffect(() => store.setSearch(location.search));

  // A control outside the overlay can ask for a page inside it — see `ShellStore.openView`.
  // Claimed here rather than by the opener because this is the first moment `navigate` exists, and
  // taken rather than read so a later open with no path does not replay the last one.
  //
  // With nothing pending this returns where the overlay was last standing, which is what makes a
  // remount survivable: `TemplateLayout` hosts this router, so rebuilding the main route table —
  // adding or removing a section, switching template — takes the overlay down and a fresh
  // `MemoryRouter` starts at `/`. Without this you were on a space's settings page and are now on
  // the account page, having asked for neither.
  onMount(() => {
    if (restoreTo && restoreTo !== location.pathname + location.search) navigate(restoreTo, { replace: true });
  });
  /*
    And a page asked for while the overlay is already up: `openView('marketplace', path)` from a
    control outside it, or the assistant opening a thing's page in the library. The overlay is not
    remounted for it, so nothing above would ever read the path. Taken as it arrives, so the first
    run (the one `restoreTo` already claimed) takes nothing.
  */
  createEffect(() => {
    const asked = paths.takeAsked();
    if (!asked || asked === untrack(() => location.pathname + location.search)) return;
    // Remembered at once: a rebuild that lands before the move is reported puts it back here. Not
    // while a guard holds the page: the person is asked first, and on Stay the move never happens,
    // so remembering it would name a page nobody is on and a remount would open it.
    if (!untrack(() => leaveGuards.blocking())) untrack(() => paths.remember(asked));
    navigate(asked);
  });

  return <>{props.children}</>;
}
