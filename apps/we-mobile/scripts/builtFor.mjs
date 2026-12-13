/**
 * Whether a web build's page is the one a seed builds.
 *
 * `apps/we-web/dist` holds whichever seed was built last, and a plain `pnpm build` builds it for WE's
 * own, so the phone app checks before it ships the directory. The page's `<title>` is the seed's
 * desktop product name, which the apps' Vite plugin writes there (`scripts/seed-vite.mjs`), and "WE"
 * where a seed names none.
 */
import { escapeHtml } from '../../../scripts/seed-vite.mjs';

export function builtFor(html, seed) {
  const title = /<title>([^<]*)<\/title>/.exec(html)?.[1];
  return title === escapeHtml(seed.desktop?.productName ?? 'WE');
}
