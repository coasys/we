/**
 * The way back into an ended call, in the call page's bar: Pick it back up, immediately left of the
 * switches for the panes (Transcript, Canvas, Interpretation): an ended call still has its canvas.
 */
import { wayIn } from './coasysCallBarWayIn.mjs';

export const name = "an ended call's bar: Pick it back up, left of the pane switches";
export const scenario = 'coasys:call-bar-ended';
export const widths = [900];

export const check = (api) =>
  wayIn(api, 'coasys-call-bar-ended', 'Pick it back up', ['Transcript', 'Canvas', 'Interpretation']);
