/**
 * The way back into an ended call, in the call page's bar: Pick it back up, immediately left of the
 * Interpretation button (the transcript download is in the drawer, not the bar). The call's Canvas
 * button ends the bar: an ended call still has its canvas.
 */
import { wayIn } from './coasysCallBarWayIn.mjs';

export const name = "an ended call's bar: Pick it back up, left of Interpretation";
export const scenario = 'coasys:call-bar-ended';
export const widths = [900];

export const check = (api) =>
  wayIn(api, 'coasys-call-bar-ended', 'Pick it back up', ['Interpretation', 'canvas']);
