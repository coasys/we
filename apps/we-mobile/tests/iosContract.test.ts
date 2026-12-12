/**
 * What the iOS `DeviceKey` plugin has to share with the Android one and with WE's page, checked from
 * the sources, so it holds on a machine with no Xcode. What the Swift does is checked by the XCTests
 * in `ios/App/AppTests`.
 */
import { describe, expect, it, vi } from 'vitest';

import seedFile from '../../../scripts/seed.cjs';
import coasysSeed from '../../../seeds/coasys.seed.json?raw';
import pageBridge from '../../we-web/src/platform/deviceKey.ts?raw';
import { IDENTITY_PAGE } from '../../we-web/src/platform/phoneCustody';
import androidCaller from '../android/app/src/main/java/org/coasys/app/devicekey/CallerDocument.kt?raw';
import androidPlugin from '../android/app/src/main/java/org/coasys/app/devicekey/DeviceKeyPlugin.kt?raw';
import project from '../ios/App/App.xcodeproj/project.pbxproj?raw';
import caller from '../ios/App/App/DeviceKey/CallerDocument.swift?raw';
import callerPage from '../ios/App/App/DeviceKey/CallerPage.swift?raw';
import plugin from '../ios/App/App/DeviceKey/DeviceKeyPlugin.swift?raw';
import info from '../ios/App/App/Info.plist?raw';
import rustBuild from '../scripts/build-ios-rust.sh?raw';

const swiftFiles = import.meta.glob<string>(['../ios/App/App/**/*.swift', '../ios/App/AppTests/*.swift'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

const androidMethods = [...androidPlugin.matchAll(/@PluginMethod\s+fun (\w+)\(call: PluginCall\)/g)].map((m) => m[1]);

/** The body of one `@objc func` of the Swift plugin. */
function method(name: string): string {
  const found = new RegExp(`@objc func ${name}\\(_ call: CAPPluginCall\\) \\{\\n[\\s\\S]*?\\n {4}\\}`).exec(plugin);
  expect(found, name).not.toBeNull();
  return found![0];
}

describe('the iOS app of a network', () => {
  // ad4m's scripts/build-we.sh passes both for the network it builds (`.staging` and "Staging" on a
  // staging build), so a staging and a production app install side by side. The checked-in values
  // are staging's, what an unset WE_NETWORK means: a build that skips the script (a direct `cap
  // sync` and `xcodebuild`) is a staging app, matching its staging seed, never a production one.
  it('takes its display name from a build setting, which defaults to the staging name', () => {
    expect(info).toMatch(/<key>CFBundleDisplayName<\/key>\s*<string>\$\(APP_DISPLAY_NAME\)<\/string>/);
    expect(project.match(/APP_DISPLAY_NAME = "Coasys Staging";/g)).toHaveLength(2);
  });

  it('defaults to what the producer gives the network an unset WE_NETWORK names', () => {
    vi.stubEnv('WE_NETWORK', '');
    const { appId, productName } = seedFile.mobileOf(JSON.parse(coasysSeed));
    vi.unstubAllEnvs();
    expect(appId).toBe('org.coasys.app.staging');
    expect(project.match(new RegExp(`APP_BUNDLE_ID = ${appId.replaceAll('.', '\\.')};`, 'g'))).toHaveLength(2);
    expect(project.match(new RegExp(`APP_DISPLAY_NAME = "${productName}";`, 'g'))).toHaveLength(2);
  });

  it('takes its bundle id from a build setting, which defaults to the staging id, and leaves the test bundle its own', () => {
    expect(info).toMatch(/<key>CFBundleIdentifier<\/key>\s*<string>\$\(PRODUCT_BUNDLE_IDENTIFIER\)<\/string>/);
    expect(project.match(/APP_BUNDLE_ID = org\.coasys\.app\.staging;/g)).toHaveLength(2);
    expect(project.match(/PRODUCT_BUNDLE_IDENTIFIER = "\$\(APP_BUNDLE_ID\)";/g)).toHaveLength(2);
    expect(project.match(/PRODUCT_BUNDLE_IDENTIFIER = org\.coasys\.app\.tests;/g)).toHaveLength(2);
  });
});

describe('the iOS DeviceKey plugin', () => {
  it('has the methods of the Android plugin, each registered with Capacitor', () => {
    const list = /let pluginMethods: \[CAPPluginMethod\] = \[([\s\S]*?)\]\.map/.exec(plugin)?.[1] ?? '';
    const registered = [...list.matchAll(/"(\w+)"/g)].map((m) => m[1]);
    const written = [...plugin.matchAll(/@objc func (\w+)\(_ call: CAPPluginCall\)/g)].map((m) => m[1]);
    expect(androidMethods.length).toBeGreaterThan(15);
    expect(registered.sort()).toEqual([...androidMethods].sort());
    expect(written.sort()).toEqual([...androidMethods].sort());
  });

  it('answers each method to the same pages as Android', () => {
    for (const name of androidMethods) {
      const android = new RegExp(`fun ${name}\\(call: PluginCall\\) = run\\(call, Caller\\.(\\w+)`).exec(androidPlugin);
      // startMake, startRestore and startRotate share one `start`, checked below.
      if (!android || name.startsWith('start')) continue;
      const caller = android[1] === 'IDENTITY_PAGE' ? '.identityPage' : '.app';
      expect(method(name), name).toContain(`run(call, ${caller}`);
    }
    for (const name of ['startMake', 'startRestore', 'startRotate']) expect(method(name)).toContain('start(call)');
    expect(plugin).toMatch(/private func start\(_ call[^\n]*\n\s+run\(call, \.identityPage/);
    expect(method('setSecure')).toContain('requireCaller(.identityPage)');
  });

  // `call.resolve(data)` goes to whatever document the web view holds by then.
  it('hands data only to the document that asked, by the mark the page sends, as Android does', () => {
    const mark = /const DOCUMENT_MARK = '(\w+)';/.exec(pageBridge)?.[1];
    expect(mark).toBeTruthy();
    expect(caller).toContain(`static let property = "${mark}"`);
    expect(androidCaller).toContain(`const val PROPERTY = "${mark}"`);
    expect(plugin).not.toMatch(/call\.resolve\(\s*[^)\s]/);
    expect(plugin).toMatch(/CallerDelivery\.script\([\s\S]*?call\.getString\("document"\)/);
  });

  it('pins the identity page to the path WE leaves for', () => {
    expect(callerPage).toContain(`static let identityPath = "${IDENTITY_PAGE}"`);
  });

  it('takes the code of a device to add from the camera, never from the call', () => {
    expect(method('scanDevice')).toContain('self.scan(');
    expect(method('scanDevice')).not.toMatch(/call\.get/);
  });

  it('says why it asks for Face ID and the camera, without which iOS ends the app', () => {
    for (const key of ['NSFaceIDUsageDescription', 'NSCameraUsageDescription']) {
      expect(info).toMatch(new RegExp(`<key>${key}</key>\\s*<string>[^<]+</string>`));
    }
  });

  // CARGO_TARGET_DIR, `--config build.target-dir` and a cargo config file all move it.
  it('reads the Rust libraries from the folder cargo says it builds into', () => {
    expect(rustBuild).toMatch(/target_dir="\$\(cargo metadata "\$\{cargo_args\[@\]\}"[^\n]*--no-deps/);
    expect(rustBuild).not.toContain('$crate/target');
  });

  it('builds every Swift file, which the project lists one by one', () => {
    expect(Object.keys(swiftFiles).length).toBeGreaterThan(20);
    for (const path of Object.keys(swiftFiles)) {
      const name = path.slice(path.lastIndexOf('/') + 1);
      expect(project, name).toContain(`/* ${name} in Sources */`);
    }
  });
});
