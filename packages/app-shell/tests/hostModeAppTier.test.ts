import { describe, expect, it } from 'vitest';

import { APP_TIER, TEMPLATE_SURFACE } from '../src/shared/registries/templateSurface';

/**
 * The Coasys app — a bundle the deployment builds in — is drawn at `APP_TIER`. Its rail swaps to the
 * host pages on `weApp.runtime.hostMode`, and opens them through `shell`. While `hostMode` was a
 * `runtime-admin` member the app read it as absent and kept showing the spaces in host mode.
 */
describe('host mode at the app tier', () => {
  const groupOf = (store: string, member: string) =>
    (TEMPLATE_SURFACE[store]?.[member] as { group?: string } | undefined)?.group;

  it('lets an app read whether the node hosts', () => {
    expect(APP_TIER).toContain(groupOf('runtimeStore', 'hostMode'));
  });

  it('lets an app open the host pages and see which one stands', () => {
    for (const member of ['activeView', 'viewPath', 'openView'])
      expect(APP_TIER).toContain(groupOf('shellStore', member));
  });
});
