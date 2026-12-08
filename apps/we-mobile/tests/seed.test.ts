/**
 * The app's id and name are the seed's: Capacitor's config, the Android build and the error page
 * each take them from the seed this build is for.
 */
import { existsSync } from 'node:fs';

import { build } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';

import seedFile from '../../../scripts/seed.cjs';
import coasysSeed from '../../../seeds/coasys.seed.json?raw';
import weSeed from '../../../we-seed.json?raw';
import appBuild from '../android/app/build.gradle?raw';
import { errorPageConfig } from '../scripts/error-page.mjs';

/** Relative to the repository root, as `WE_SEED` is read. */
const OTHER_SEED = 'apps/we-mobile/tests/fixtures/other.seed.json';

/** Capacitor's config as the CLI would read it for the seed `WE_SEED` names. */
async function configFor(seed: string | undefined) {
  vi.stubEnv('WE_SEED', seed);
  vi.resetModules();
  return (await import('../capacitor.config')).default;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the app's id and name", () => {
  it("are org.coasys.app and Coasys for WE's own seed and for the Coasys seed", () => {
    for (const seed of [weSeed, coasysSeed]) {
      expect(seedFile.mobileOf(JSON.parse(seed))).toEqual({ appId: 'org.coasys.app', productName: 'Coasys' });
    }
  });

  it("fall back to WE's own, and never to the desktop's id", () => {
    expect(seedFile.mobileOf({})).toEqual({ appId: 'io.weco.we', productName: 'WE' });
    expect(seedFile.mobileOf({ desktop: { productName: 'My App', appId: 'io.example.app' } })).toEqual({
      appId: 'io.weco.we',
      productName: 'My App',
    });
  });

  it("are Capacitor's, from the seed this build is for", async () => {
    expect(await configFor(undefined)).toMatchObject({ appId: 'org.coasys.app', appName: 'Coasys' });
    expect(await configFor(OTHER_SEED)).toMatchObject({ appId: 'io.example.phone', appName: "Ada's & Co" });
  });

  it("are the Android build's from what `cap sync` wrote, and are written nowhere else in it", () => {
    expect(appBuild).toContain("file('src/main/assets/capacitor.config.json')");
    expect(appBuild).toContain('applicationId seeded.appId');
    expect(appBuild).toContain('resValue "string", "app_name", resourceText(seeded.appName)');
    expect(appBuild).not.toMatch(/applicationId\s+["']/);
    // No strings.xml names the app: a fixed name there would override the seed's.
    for (const variant of ['main', 'debug'])
      expect(existsSync(new URL(`../android/app/src/${variant}/res/values/strings.xml`, import.meta.url))).toBe(false);
    // The code's own package, which no seed renames.
    expect(appBuild).toContain('namespace = "org.coasys.app"');
  });

  it('is on the error page as its title, which the page words its messages with', async () => {
    const appName = seedFile.mobileOf({ mobile: { productName: 'Tea <& Talk> $1' } }).productName;
    const config = errorPageConfig({ outDir: 'unwritten', appName });
    const result = await build({ ...config, build: { ...config.build, write: false } });
    const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => ('output' in r ? r.output : []));
    const page = outputs.find((o) => o.fileName === 'error.html');
    expect(page && 'source' in page ? String(page.source) : '').toContain('<title>Tea &lt;&amp; Talk&gt; $1</title>');
  });
});
