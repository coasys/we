/**
 * The network this build belongs to, and the hosting index the app names for it.
 *
 * One network per build, fixed when the build is made (`WE_NETWORK`, see `scripts/seed-vite.mjs`):
 * `production`, `staging` or `development`. There is no switch at run time. A build nobody labelled
 * is a development build, so it is never taken for a release.
 *
 * The hosting index is the app's, not WE's: the seed names one per network (`hostingIndex`), and an
 * app whose seed names none lists no hosts and offers no listing. The unit its prices are in is the
 * seed's too (`hostingIndexUnit`).
 */
import { hostingIndexProblem } from '@we/csp/hosting-index';

import type { WeSeedFile } from '../../types/seed';
import { getSeed } from '../seedRegistry';

export type BuildNetwork = 'development' | 'staging' | 'production';

declare const __WE_NETWORK__: string | undefined;

/** The network a build constant names; development for anything it does not name. */
export function networkOf(value: unknown): BuildNetwork {
  return value === 'production' || value === 'staging' ? value : 'development';
}

/** The network this build belongs to. */
export const BUILD_NETWORK: BuildNetwork = networkOf(
  typeof __WE_NETWORK__ !== 'undefined' ? __WE_NETWORK__ : undefined,
);

/** The seed, or nothing when the host has not supplied one yet (a unit test, a tool). */
function seedOrNothing(): Pick<WeSeedFile, 'hostingIndex' | 'hostingIndexUnit'> | null {
  try {
    return getSeed();
  } catch {
    return null;
  }
}

/**
 * The hosting index the seed names for a network, or null when it names none, or when what it names
 * is not a valid address (`hostingIndexProblem`, the rule the seed check applies too). A rejected
 * setting then reads as no index: the host choice lists no hosts and the shell still opens.
 */
export function hostingIndexOf(
  network: BuildNetwork,
  seed: Pick<WeSeedFile, 'hostingIndex'> | null = seedOrNothing(),
): string | null {
  const url = seed?.hostingIndex?.[network];
  return typeof url === 'string' && url.trim() && hostingIndexProblem(url) === null ? url.trim() : null;
}

/** The unit the seed says the hosting index prices in, or empty when it names none. */
export function hostingIndexUnit(seed: Pick<WeSeedFile, 'hostingIndexUnit'> | null = seedOrNothing()): string {
  const unit = seed?.hostingIndexUnit;
  return typeof unit === 'string' ? unit.trim() : '';
}
