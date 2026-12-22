import { offersIdentityPages } from './device';
import type { Stage } from './look/parts';
import { showComputerGuidance } from './screens/computer';

/** The address of a page without its query or fragment: what a phone is sent to open. */
export function pageAddress(location: Pick<Location, 'origin' | 'pathname'>): string {
  return `${location.origin}${location.pathname}`.replace(/\/$/, '');
}

/**
 * Whether the create or restore page runs here. On a phone, or with the development switch, it does.
 * On a computer the page shows the guidance (open this on your phone, or use the ID in this browser) and
 * returns false. Guidance only: the master key's custody does not rest on this check.
 */
export function runsHere(stage: Stage, win: Window = window): boolean {
  if (offersIdentityPages(win)) return true;
  showComputerGuidance(stage, pageAddress(win.location));
  return false;
}
