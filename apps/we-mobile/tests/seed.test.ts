/**
 * The app's id and name are the seed's: Capacitor's config, the Android build and the error page
 * each take them from the seed this build is for.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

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
      expect(seedFile.mobileOf(JSON.parse(seed))).toMatchObject({ appId: 'org.coasys.app', productName: 'Coasys' });
    }
  });

  it("fall back to WE's own, and never to the desktop's id", () => {
    expect(seedFile.mobileOf({})).toEqual({ appId: 'io.weco.we', productName: 'WE', icon: null });
    expect(seedFile.mobileOf({ desktop: { productName: 'My App', appId: 'io.example.app' } })).toEqual({
      appId: 'io.weco.we',
      productName: 'My App',
      icon: null,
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

describe("the app's launcher icon", () => {
  const root = (file: string) => fileURLToPath(new URL(`../../../${file}`, import.meta.url));

  it("is Coasys's for WE's own seed and for the Coasys seed", () => {
    for (const seed of [weSeed, coasysSeed]) {
      expect(seedFile.mobileOf(JSON.parse(seed)).icon).toBe(
        root('packages/templates/cartridges/src/coasys/assets/icon.svg'),
      );
    }
  });

  it("is the seed's `mobile.icon`, else its desktop icon, else none (WE's own)", () => {
    expect(seedFile.mobileOf({ mobile: { icon: 'a.svg' }, desktop: { icon: 'b.svg' } }).icon).toBe(root('a.svg'));
    expect(seedFile.mobileOf({ desktop: { icon: 'b.svg' } }).icon).toBe(root('b.svg'));
    expect(seedFile.mobileOf({ mobile: {} }).icon).toBeNull();
  });

  it('is only what `@we/brand` rendered for the seed: the Android project holds no icon of its own', () => {
    expect(appBuild).toContain('main.res.srcDirs += seedRes');
    const res = new URL('../android/app/src/main/res/', import.meta.url);
    const own = readdirSync(res, { recursive: true }).map(String);
    expect(own.filter((file) => /ic_launcher.*\.png$|splash/.test(file))).toEqual([]);
    expect(readFileSync(new URL('mipmap-anydpi-v26/ic_launcher.xml', res), 'utf8')).toContain(
      '@mipmap/ic_launcher_foreground',
    );
  });
});
