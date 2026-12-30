/**
 * The Coasys platform the seed names (`platformApi`), or none.
 *
 * None is the closed-beta default: the platform pages do not show and the app calls nothing. The
 * address follows the same rule as the hosting index (`hostingIndexProblem`, which the seed check
 * applies too): an `https://` origin, no path, no credentials. A rejected address reads as none.
 */
import { hostingIndexProblem } from '@we/csp/hosting-index';

import type { WeSeedFile } from '../types/seed';
import { getSeed } from './seedRegistry';

/** The seed, or nothing when the host has not supplied one yet (a unit test, a tool). */
function seedOrNothing(): Pick<WeSeedFile, 'platformApi'> | null {
  try {
    return getSeed();
  } catch {
    return null;
  }
}

/** The platform's origin, without a trailing slash, or null. */
export function platformApiOf(seed: Pick<WeSeedFile, 'platformApi'> | null = seedOrNothing()): string | null {
  const url = seed?.platformApi;
  if (typeof url !== 'string' || !url.trim() || hostingIndexProblem(url) !== null) return null;
  return url.trim().replace(/\/+$/, '');
}
