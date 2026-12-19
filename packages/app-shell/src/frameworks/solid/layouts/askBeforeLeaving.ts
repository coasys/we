/**
 * Asking before a router leaves work a template's guard holds — the half of `leaveGuard` that a
 * router owns. Called inside a router by the layout it roots (`TemplateLayout`, `ShellRouterRoot`).
 *
 * Every navigation the router makes is asked about here before it happens: a link, a store's
 * `navigate`, and Back and Forward, which the router undoes and replays once it has an answer. While
 * any guard it was handed is active the navigation is held, the host's prompt asks, and on "Leave"
 * the same navigation is retried past the guards; on "Stay" it is simply dropped, so the page and
 * whatever was typed in it are left as they were.
 *
 * The rule is deliberately the simple one: a guard asks whatever the navigation, even one that would
 * leave the guarded node mounted (a change of a layout route's child). Knowing which nodes a
 * navigation unmounts would mean matching the route table twice, and a question asked once too
 * often costs a click where one not asked costs somebody's work.
 */
import type { LeaveGuards } from '@shared/leaveGuards';
import { useBeforeLeave } from '@solidjs/router';

export function askBeforeLeaving(
  guards: Pick<LeaveGuards, 'blocking'>,
  /** `to` is the resolved destination the router was asked for — the caller's to drop if refused. */
  ask: (message: string, to: string | number) => Promise<boolean>,
): void {
  useBeforeLeave((event) => {
    // Another listener already held it; one question per navigation.
    if (event.defaultPrevented) return;
    const blocking = guards.blocking();
    if (!blocking) return;
    event.preventDefault();
    void ask(blocking.message, event.to).then((leave) => {
      if (leave) event.retry(true);
    });
  });
}
