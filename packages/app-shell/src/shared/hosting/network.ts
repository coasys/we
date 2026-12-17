/**
 * The network this build belongs to, and the hosting index that goes with it.
 *
 * One network per build, fixed when the build is made (`WE_NETWORK`, see `scripts/seed-vite.mjs`):
 * `production`, `staging` or `development`, each with its own services (coasys/ops DEPLOYMENT.md,
 * "Services per environment"). There is no switch at run time. A build nobody labelled is a development
 * build, so it is never taken for a release.
 */

export type BuildNetwork = 'development' | 'staging' | 'production';

declare const __WE_NETWORK__: string | undefined;

/** The hosting index of each network. */
export const HOSTING_INDEXES: Readonly<Record<BuildNetwork, string>> = Object.freeze({
  production: 'https://hosting.coasys.app',
  staging: 'https://hosting-staging.coasys.app',
  development: 'https://hosting-dev.coasys.app',
});

/** The network a build constant names; development for anything it does not name. */
export function networkOf(value: unknown): BuildNetwork {
  return value === 'production' || value === 'staging' ? value : 'development';
}

/** The hosting index a network uses. */
export function hostingIndexOf(network: BuildNetwork): string {
  return HOSTING_INDEXES[network];
}

/** The network this build belongs to. */
export const BUILD_NETWORK: BuildNetwork = networkOf(
  typeof __WE_NETWORK__ !== 'undefined' ? __WE_NETWORK__ : undefined,
);
