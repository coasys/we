/**
 * The same check as `callSettingsSmallCard`, from a call card with room for the panel inside it — the
 * normal size, where Call settings was never clipped and must not have moved somewhere worse.
 */
import { checkCallSettings } from './callSettingsSmallCard.mjs';

export const name = 'call settings and the More menu are all on screen from a tall call card';
export const scenario = 'call:stage-tall-card';
export const widths = [360, 900];

export const check = checkCallSettings('tall');
