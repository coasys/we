/**
 * The app's id and name are the seed's: Capacitor's config, the Android build and the error page
 * each take them from the seed this build is for.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { build } from 'vite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import seedFile from '../../../scripts/seed.cjs';
import coasysSeed from '../../../seeds/coasys.seed.json?raw';
import weSeed from '../../../we-seed.json?raw';
import appBuild from '../android/app/build.gradle?raw';
import iosProject from '../ios/App/App.xcodeproj/project.pbxproj?raw';
import { errorPageConfig } from '../scripts/error-page.mjs';

/** Relative to the repository root, as `WE_SEED` is read. */
const OTHER_SEED = 'apps/we-mobile/tests/fixtures/other.seed.json';

/** Capacitor's config as the CLI would read it for the seed `WE_SEED` names. */
async function configFor(seed: string | undefined) {
  vi.stubEnv('WE_SEED', seed);
  vi.resetModules();
  return (await import('../capacitor.config')).default;
}

// The plain names are production's; the staging ones are tested under "the universe" below.
beforeEach(() => {
  vi.stubEnv('WE_UNIVERSE', 'production');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the universe', () => {
  it('is development unless WE_UNIVERSE says staging or production, and nothing else', () => {
    vi.stubEnv('WE_UNIVERSE', '');
    expect(seedFile.universeOf()).toBe('development');
    vi.stubEnv('WE_UNIVERSE', 'staging');
    expect(seedFile.universeOf()).toBe('staging');
    vi.stubEnv('WE_UNIVERSE', 'production');
    expect(seedFile.universeOf()).toBe('production');
    vi.stubEnv('WE_UNIVERSE', 'dev');
    expect(() => seedFile.universeOf()).toThrow(/development, staging or production/);
    vi.stubEnv('WE_UNIVERSE', 'mainnet');
    expect(() => seedFile.universeOf()).toThrow(/development, staging or production/);
    expect(() => seedFile.mobileOf({})).toThrow(/development, staging or production/);
  });

  it('makes a development app its own app: name, application id, executor data folder and port', () => {
    vi.stubEnv('WE_UNIVERSE', 'development');
    const coasys = JSON.parse(coasysSeed);
    expect(seedFile.mobileOf(coasys)).toMatchObject({ appId: 'org.we.app.dev', productName: 'Coasys Dev' });
    expect(seedFile.desktopOf(coasys)).toMatchObject({ appId: 'org.we.app.dev', productName: 'Coasys Dev' });
    expect(seedFile.tauriOf(coasys)).toMatchObject({ identifier: 'org.we.app.dev', formerIdentifier: null });
    expect(seedFile.ad4mDataPathOf(coasys)).toBe('~/.coasys-dev');
    expect(seedFile.ad4mDataPathOf({})).toBe('~/.ad4m-dev');
    expect(seedFile.mobileOf({})).toMatchObject({ appId: 'io.weco.we.dev', productName: 'WE Dev' });
  });

  it('gives each universe its own Electron port, production keeping the one it always had', () => {
    expect(seedFile.launcherPortOf('production')).toBe(9080);
    expect(seedFile.launcherPortOf('staging')).toBe(9081);
    expect(seedFile.launcherPortOf('development')).toBe(9082);
    vi.stubEnv('WE_UNIVERSE', '');
    expect(seedFile.launcherPortOf()).toBe(9082);
  });

  it('makes a staging app its own app: name, application id and executor data folder', () => {
    vi.stubEnv('WE_UNIVERSE', 'staging');
    const coasys = JSON.parse(coasysSeed);
    expect(seedFile.mobileOf(coasys)).toMatchObject({ appId: 'org.we.app.staging', productName: 'Coasys Staging' });
    expect(seedFile.desktopOf(coasys)).toMatchObject({ appId: 'org.we.app.staging', productName: 'Coasys Staging' });
    expect(seedFile.tauriOf(coasys)).toMatchObject({ identifier: 'org.we.app.staging', formerIdentifier: null });
    expect(seedFile.ad4mDataPathOf(coasys)).toBe('~/.coasys-staging');
    expect(seedFile.ad4mDataPathOf({})).toBe('~/.ad4m-staging');
  });

  it('leaves a production app with the plain names and data folder', () => {
    const coasys = JSON.parse(coasysSeed);
    expect(seedFile.mobileOf(coasys)).toMatchObject({ appId: 'org.we.app', productName: 'Coasys' });
    expect(seedFile.desktopOf(coasys)).toMatchObject({ appId: 'org.we.app', productName: 'Coasys' });
    expect(seedFile.tauriOf(coasys)).toMatchObject({
      identifier: 'org.we.app',
      formerIdentifier: 'org.we.app.tauri',
    });
    expect(seedFile.ad4mDataPathOf(coasys)).toBe('~/.coasys');
    expect(seedFile.ad4mDataPathOf({})).toBe('~/.ad4m');
  });

  it("is Capacitor's: a development build syncs the .dev id and name into the Android project", async () => {
    vi.stubEnv('WE_UNIVERSE', 'development');
    expect(await configFor(undefined)).toMatchObject({ appId: 'org.we.app.dev', appName: 'Coasys Dev' });
  });

  it("is Capacitor's: a staging build syncs the staging id and name into the Android project", async () => {
    vi.stubEnv('WE_UNIVERSE', 'staging');
    expect(await configFor(undefined)).toMatchObject({ appId: 'org.we.app.staging', appName: 'Coasys Staging' });
  });
});

describe("the app's id and name", () => {
  it("are org.we.app and Coasys for WE's own seed and for the Coasys seed", () => {
    for (const seed of [weSeed, coasysSeed]) {
      expect(seedFile.mobileOf(JSON.parse(seed))).toMatchObject({ appId: 'org.we.app', productName: 'Coasys' });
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
    expect(await configFor(undefined)).toMatchObject({ appId: 'org.we.app', appName: 'Coasys' });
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

  it("is the iOS project's bundle id, which states the production id of WE's own seed for every universe", () => {
    const ids = [...iosProject.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g)].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids)).toEqual(new Set([seedFile.mobileOf(JSON.parse(weSeed)).appId]));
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
