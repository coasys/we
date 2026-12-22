import { describe, expect, it } from 'vitest';

import { ANY_DEVICE, anyDeviceSwitch, looksLikePhone, offersIdentityPages, readDeviceHints } from './device.ts';
import { pageAddress, runsHere } from './gate.ts';
import { Stage } from './look/parts.ts';
import { LINK_ROUTE } from './screens/computer.ts';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';
const DESKTOP = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

describe('looksLikePhone', () => {
  it('trusts the browser when it says mobile or not', () => {
    expect(looksLikePhone({ mobile: true, userAgent: DESKTOP })).toBe(true);
    expect(looksLikePhone({ mobile: false, userAgent: IPHONE })).toBe(false);
  });

  it('reads a phone from the user agent', () => {
    expect(looksLikePhone({ userAgent: IPHONE })).toBe(true);
    expect(looksLikePhone({ userAgent: ANDROID })).toBe(true);
    expect(looksLikePhone({ userAgent: DESKTOP })).toBe(false);
  });

  it('reads an iPad that sends a Mac user agent from its touch screen', () => {
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15';
    expect(looksLikePhone({ userAgent: mac, platform: 'MacIntel', maxTouchPoints: 5 })).toBe(true);
    expect(looksLikePhone({ userAgent: mac, platform: 'MacIntel', maxTouchPoints: 0 })).toBe(false);
  });

  it('falls back on a coarse pointer that cannot hover, and only on both', () => {
    expect(looksLikePhone({ userAgent: DESKTOP, coarsePointer: true, noHover: true })).toBe(true);
    // A laptop with a touch screen still has a mouse that hovers.
    expect(looksLikePhone({ userAgent: DESKTOP, coarsePointer: true, noHover: false })).toBe(false);
    expect(looksLikePhone({ userAgent: DESKTOP, coarsePointer: false, noHover: true })).toBe(false);
    expect(looksLikePhone({})).toBe(false);
  });
});

describe('readDeviceHints', () => {
  it('reads the user agent, the mobile flag and the pointer queries of a window', () => {
    const win = {
      navigator: { userAgent: ANDROID, platform: 'Linux armv8l', maxTouchPoints: 5, userAgentData: { mobile: true } },
      matchMedia: (query: string) => ({ matches: query === '(pointer: coarse)' }),
    } as unknown as Window;
    expect(readDeviceHints(win)).toEqual({
      userAgent: ANDROID,
      mobile: true,
      platform: 'Linux armv8l',
      maxTouchPoints: 5,
      coarsePointer: true,
      noHover: false,
    });
  });
});

describe('the development switch', () => {
  it('is off in a build without it, whatever the address or storage says', () => {
    const storage = memoryStorage({ [ANY_DEVICE]: '1' });
    expect(anyDeviceSwitch(false, `?${ANY_DEVICE}=1`, storage)).toBe(false);
    // It reads and writes nothing there.
    expect(storage.getItem(ANY_DEVICE)).toBe('1');
    const empty = memoryStorage();
    anyDeviceSwitch(false, `?${ANY_DEVICE}=1`, empty);
    expect(empty.getItem(ANY_DEVICE)).toBeNull();
  });

  it('is on with the query parameter, and stays on for the next page', () => {
    const storage = memoryStorage();
    expect(anyDeviceSwitch(true, '', storage)).toBe(false);
    expect(anyDeviceSwitch(true, `?${ANY_DEVICE}=1`, storage)).toBe(true);
    expect(anyDeviceSwitch(true, '', storage)).toBe(true);
  });

  it('goes off with =0', () => {
    const storage = memoryStorage({ [ANY_DEVICE]: '1' });
    expect(anyDeviceSwitch(true, `?${ANY_DEVICE}=0`, storage)).toBe(false);
    expect(anyDeviceSwitch(true, '', storage)).toBe(false);
  });
});

describe('offersIdentityPages and runsHere', () => {
  const windowOf = (userAgent: string, search = '', stored: Record<string, string> = {}) =>
    ({
      navigator: { userAgent },
      location: { origin: 'https://coasys.test', pathname: '/create', search },
      localStorage: memoryStorage(stored),
    }) as unknown as Window;

  it('offers create and restore on a phone', () => {
    expect(offersIdentityPages(windowOf(IPHONE))).toBe(true);
  });

  it('offers nothing on a computer, until the development switch is on', () => {
    expect(offersIdentityPages(windowOf(DESKTOP))).toBe(false);
    expect(offersIdentityPages(windowOf(DESKTOP, `?${ANY_DEVICE}=1`))).toBe(true);
    expect(offersIdentityPages(windowOf(DESKTOP, '', { [ANY_DEVICE]: '1' }))).toBe(true);
  });

  it('shows the phone guidance on a computer and lets the page run on a phone', () => {
    const root = document.createElement('main');
    expect(runsHere(new Stage(root), windowOf(DESKTOP, '?x=1'))).toBe(false);
    expect(root.querySelector('h1')?.textContent).toBe('Do this on your phone');
    expect(root.querySelector('.address')?.textContent).toBe('coasys.test/create');
    expect(root.querySelector('a.btn')?.getAttribute('href')).toBe(LINK_ROUTE);

    const phone = document.createElement('main');
    expect(runsHere(new Stage(phone), windowOf(IPHONE))).toBe(true);
    expect(phone.childElementCount).toBe(0);
  });

  it('names the page without its query or fragment', () => {
    expect(pageAddress({ origin: 'https://coasys.test', pathname: '/restore' })).toBe('https://coasys.test/restore');
  });
});
