/**
 * The way back into an ended call, in the call page's bar: Pick it back up, immediately left of the
 * switches for the side panes (Transcript, Interpretation). An ended call has no media: its canvas is the
 * main view, so there is no switch for it.
 */
import { wayIn } from './coasysCallBarWayIn.mjs';

export const name = "an ended call's bar: Pick it back up, left of the pane switches";
export const scenario = 'coasys:call-bar-ended';
export const widths = [900];

export const check = (api) => wayIn(api, 'coasys-call-bar-ended', 'Pick it back up', ['Transcript', 'Interpretation']);
