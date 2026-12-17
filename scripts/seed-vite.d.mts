import type { Plugin } from 'vite';

/** The seed this build is for, as an absolute path. */
export function seedPath(): string;
/** The seed as an app's Vite build sees it. See `seed-vite.mjs`. */
export function weSeed(): Plugin;
/** The deployment's app before a session: its first theme and its brand, from the seed's bundles. */
export function seedBase(
  seed?: { bundles?: string[]; host?: { ui?: { app?: string } } },
  bundlesDir?: string,
): { theme?: { overrides: Record<string, unknown> }; brand?: { name: string; mark?: string } };
/** Whether a build has developer features: always while serving, in a build only when asked for. */
export function devFeatures(command: 'serve' | 'build', env?: Record<string, string | undefined>): boolean;
/** The network a build is for: `WE_NETWORK`, `staging` when unset. Throws on any other value. */
export function buildNetwork(env?: Record<string, string | undefined>): 'dev' | 'staging' | 'production';
/** The identity store of each network: its URL and the keys that sign its heads (none for production here). */
export const IDENTITY_STORES: Readonly<
  Record<'dev' | 'staging' | 'production', Readonly<{ url: string; keys: readonly string[] }>>
>;
/** The identity store a browser of this build links through: its network's, or `AD4M_IDENTITY_STORE_URL`/`_KEYS`; `null` with no key. */
export function identityStore(
  env?: Record<string, string | undefined>,
  network?: 'dev' | 'staging' | 'production',
): { url: string; keys: string[] } | null;
/** The same registry redirect, for esbuild (tsup). */
export function weSeedEsbuild(): { name: string; setup(build: unknown): void };
export function generatedRegistry(source: string, importer: string): string | null;
export function seedRegistryFile(generated: string, name: string): string;
