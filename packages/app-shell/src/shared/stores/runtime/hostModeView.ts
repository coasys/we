/**
 * Host mode is the whole app: which shell view is up while this computer hosts other people.
 *
 * - Hosting turns on (at start, or from Settings → Hosting): the host view opens on the dashboard,
 *   or on its Node page when it was turned on from Settings, where setup continues.
 * - While hosting, the host view is up, or Settings over it, and nothing else. A view closed (Settings
 *   left) or any other view opened from wherever (a deep link, the assistant, a stale control) puts
 *   the host view back where it was left, so no way leads into the personal app and none ends
 *   anywhere without the host's rail (`hostRailPages` in `@we/template-kit`).
 * - Hosting turns off: the host view closes, and the normal app is back.
 */
import type { Accessor, ReactivityPort } from '@we/reactivity';

/** The views host mode allows: its own, and Settings, which the host's rail opens. */
export const HOST_MODE_VIEWS: ReadonlySet<string> = new Set(['host', 'settings']);

export function keepHostView(deps: {
  reactivity: Pick<ReactivityPort, 'effect' | 'untrack'>;
  hostMode: Accessor<boolean>;
  /**
   * The committed transition that turned hosting on came from `hostingSetEnabled` — the operator
   * turning it on in Settings — rather than the start-up read finding it already on. Read on the
   * transition, never inferred from which view happens to be open.
   */
  enabledFromSettings: Accessor<boolean>;
  shell: {
    activeView: Accessor<string | null>;
    openView?: (id: string, path?: string) => void;
    closeView?: () => void;
  };
}): void {
  const { effect, untrack } = deps.reactivity;
  const { shell } = deps;
  let wasHost = false;
  // One effect for both rules, so which runs first is never a question an engine answers its own way.
  effect(() => {
    const host = deps.hostMode();
    const view = shell.activeView() ?? '';
    untrack(() => {
      if (host !== wasHost) {
        wasHost = host;
        if (host) shell.openView?.('host', deps.enabledFromSettings() ? '/node' : '/');
        else if (view === 'host') shell.closeView?.();
        return;
      }
      if (host && !HOST_MODE_VIEWS.has(view)) shell.openView?.('host');
    });
  });
}
