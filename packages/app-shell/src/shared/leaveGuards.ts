/**
 * The leave guards a composition holds: one for each mounted node whose `leaveGuard` the renderer
 * handed over (`$leaveGuards` in the template bag), asked before a navigation whether any has work
 * to lose. See docs/spec/template/routing.md, "Leaving with unsaved work".
 *
 * One per composition, made with the stores and handed to the routers that ask it, so two
 * compositions in one process (two windows' worth, or two tests) never answer for each other. A
 * shell overlay with a router of its own makes its own, so a guard on a page in the overlay holds
 * that router and not the one under it.
 *
 * It keeps no state of its own beyond the guards: whether one is active is read from the guard at
 * the moment of asking, which is when a navigation happens and never between.
 */
import type { HeldLeaveGuard, LeaveGuardsBinding } from '@we/schema-shared';

export interface LeaveGuards extends LeaveGuardsBinding {
  /**
   * Whether leaving should be asked about, and what the first active guard (in the order they were
   * mounted) says is at stake — `''` when it says nothing, and the host's prompt words it. Null when
   * no guard is active.
   */
  blocking: () => { message: string } | null;
}

export function createLeaveGuards(): LeaveGuards {
  // A Set keeps insertion order, which is mount order: the outermost guard on a page speaks first.
  const held = new Set<HeldLeaveGuard>();
  return {
    hold: (guard) => {
      held.add(guard);
      return () => {
        held.delete(guard);
      };
    },
    blocking: () => {
      for (const guard of held) if (guard.active()) return { message: guard.message ?? '' };
      return null;
    },
  };
}
