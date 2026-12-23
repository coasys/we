import { custodyDevice, deviceNoun } from '@shared/identityRows';
import { evaluateExpression, getFunction, parseExpression } from '@we/schema-shared';
import { settingsTemplate } from '@we/template-shell';
import { describe, expect, it } from 'vitest';

/**
 * Devices' master-key cards name the device they are on. On a phone they said "No master key on
 * this computer", because the words were written for the desktop; they now read
 * `weApp.devices.deviceNoun`, and on the desktop they say exactly what they said before.
 */

/** Every expression in the tree that names this device. */
function namingExpressions(node: unknown, found: string[] = []): string[] {
  if (Array.isArray(node)) for (const child of node) namingExpressions(child, found);
  else if (node && typeof node === 'object') {
    const source = (node as { $?: unknown }).$;
    if (typeof source === 'string' && source.includes('weApp.devices.deviceNoun')) found.push(source);
    for (const value of Object.values(node)) namingExpressions(value, found);
  }
  return found;
}

const evaluate = (source: string, noun: string) =>
  evaluateExpression(parseExpression(source), {
    root: (name: string) =>
      name === 'weApp' ? { bound: true, value: { devices: { deviceNoun: noun } } } : { bound: false, value: undefined },
    call: (name: string, args: unknown[]) => getFunction(name)?.impl(args, {} as never),
  });

describe('the master-key cards name the device they are on', () => {
  it('is a phone where the custody service answers for a phone, and a computer otherwise', () => {
    expect(deviceNoun(null)).toBe('computer');
    expect(deviceNoun(custodyDevice({ thisDevice: { keyId: 'd2', kind: 'phone-app', form: 'phone' } } as never))).toBe(
      'phone',
    );
    expect(
      deviceNoun(custodyDevice({ thisDevice: { keyId: 'd2', kind: 'desktop-app', form: 'computer' } } as never)),
    ).toBe('computer');
    // The backend says which; the shell reads no record kind of its own.
    expect(deviceNoun(custodyDevice({ thisDevice: { keyId: 'd2', kind: 'handset', form: 'phone' } } as never))).toBe(
      'phone',
    );
  });

  it('says on the desktop what it said, and "phone" on a phone', () => {
    // Words only: the phone-only line under Your devices tests the noun, it does not say it.
    const sources = namingExpressions(settingsTemplate).filter((s) => !s.includes('deviceNoun =='));
    const desktop = sources.map((s) => evaluate(s, 'computer'));
    expect(desktop).toEqual([
      'Show this computer’s code, then enter it on a device you already use. Lost all your devices? Use your recovery phrase.',
      'Master key sent to this computer',
      'Accept it so this computer can add and remove devices.',
      'Finish setting up this computer',
      'No master key on this computer',
    ]);
    const phone = sources.map((s) => evaluate(s, 'phone'));
    expect(phone).toContain('No master key on this phone');
    for (const words of phone) expect(words).not.toMatch(/computer/);
  });
});
