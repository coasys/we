import { font, radius, shadow, space } from '@we/tokens';

/**
 * The names each token scale takes, read from the token tables, for references that list them.
 *
 * The agent reference used to list the steps by hand, and the list drifted: spacing gained half steps
 * above 500 and the reference went on saying there were none, so an agent kept to the steps it was
 * told about and wrote lengths for the rest.
 */
export const SCALE_STEPS = {
  space: Object.keys(space),
  radius: Object.keys(radius),
  fontSize: Object.keys(font.size).filter((k) => k !== 'base'),
  shadow: Object.keys(shadow),
} as const satisfies Record<string, string[]>;

/** A scale's names quoted and comma-separated: `"0", "50", "100"`. */
export const quotedSteps = (steps: readonly string[]): string => steps.map((s) => `"${s}"`).join(', ');
