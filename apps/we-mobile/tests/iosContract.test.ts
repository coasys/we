/**
 * What the iOS `DeviceKey` plugin has to share with the Android one and with WE's page, checked from
 * the sources, so it holds on a machine with no Xcode. What the Swift does is checked by the XCTests
 * in `ios/App/AppTests`.
 */
import { describe, expect, it } from 'vitest';

import { IDENTITY_PAGE } from '../../we-web/src/platform/phoneCustody';
import androidPlugin from '../android/app/src/main/java/org/coasys/app/devicekey/DeviceKeyPlugin.kt?raw';
import project from '../ios/App/App.xcodeproj/project.pbxproj?raw';
import callerPage from '../ios/App/App/DeviceKey/CallerPage.swift?raw';
import plugin from '../ios/App/App/DeviceKey/DeviceKeyPlugin.swift?raw';
import info from '../ios/App/App/Info.plist?raw';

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

  it('builds every Swift file, which the project lists one by one', () => {
    expect(Object.keys(swiftFiles).length).toBeGreaterThan(20);
    for (const path of Object.keys(swiftFiles)) {
      const name = path.slice(path.lastIndexOf('/') + 1);
      expect(project, name).toContain(`/* ${name} in Sources */`);
    }
  });
});
