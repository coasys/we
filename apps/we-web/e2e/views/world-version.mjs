/**
 * The version of the world. A baseline belongs to one version; a change to what is seeded is a new one.
 * Kept apart from `world.mjs` so that promoting a run (which seeds nothing) loads no backend package.
 */
export const WORLD_VERSION = 'world-v1';
