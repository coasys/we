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
 * Mount as the `root` prop of <MemoryRouter>. Calls useNavigate()/useLocation()
 * from inside the router context and wires them into the ShellRouteStore signals.
 */
export function ShellRouterRoot(
  props: ParentProps<{
    store: ShellRouteStore;
    /** The guards the overlay's pages hold — the overlay's own, not the composition's. */
    leaveGuards: Pick<LeaveGuards, 'blocking'>;
  }>,
): JSX.Element {
  // The overlay's store for the overlay's life: another overlay is another ShellRouterRoot.
  const store = untrack(() => props.store);
  const shell = useStore('shellStore');
  const navigate = useNavigate();
  const location = useLocation();

  /*
    Claimed synchronously, here in setup, rather than inside `onMount`.

    Effects run in creation order and `onMount` is one of them, so the location effect below fires
    first — with the *fresh* router's `/`, since a remounted `MemoryRouter` starts there. Asking
    afterwards therefore returned `/`: the answer had been overwritten by the question. Reading it
    before any effect exists is what makes the restore survive its own bookkeeping.
  */
  const restoreTo = shell.takePendingPath();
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
  askBeforeLeaving(
    untrack(() => props.leaveGuards),
    async (message, to) => {
      const leave = await shell.requestLeave(message);
      // Stay answers the open that asked for the refused destination: it stays open no longer
      // pending, so a remount does not replay a move the person just declined.
      if (!leave && typeof to === 'string') shell.acknowledgeOpenPath?.(to);
      return leave;
    },
  );
  createEffect(() => {
    store.setCurrentPath(location.pathname);
    // Reported upwards on every move, because this store does not outlive the overlay and the
    // question "where was I" is asked after it has already been destroyed. See `rememberShellPath`.
    shell.rememberShellPath(location.pathname + location.search);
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
  // A page asked for while this overlay is already up — host mode's rail moving between the host
  // pages — is gone to here, since nothing remounts to take it. Not taken: a remount right after
  // (a route table rebuilt) still finds it pending and opens there.
  const asked = untrack(() => shell.openRequests?.() ?? 0);
  createEffect(() => {
    const count = shell.openRequests?.() ?? 0;
    if (count === asked) return;
    const path = untrack(() => shell.peekPendingPath?.());
    if (!path) return;
    // Already standing where the open asked: the request is answered, so it is acknowledged rather
    // than left pending — a remount taking it would open a page the person has since left.
    if (path === untrack(() => location.pathname + location.search)) shell.acknowledgeOpenPath?.(path);
    else navigate(path);
  });

  return <>{props.children}</>;
}
