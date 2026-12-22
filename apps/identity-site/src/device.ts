/**
 * Whether this page runs on a phone, and the development switch that shows the phone-only pages on
 * any device.
 *
 * The phone check is guidance, not a security rule: it decides what the page offers first (create
 * and restore on a phone; "open this on your phone" on a computer), and anyone can fool it. Nothing
 * here protects a key. The master key's custody is `masterVault.ts` and the key rules in `AGENTS.md`.
 *
 * The switch exists only in development and e2e builds (`__DEV_SWITCH__`, set in `vite.config.ts`):
 * in production and staging the constant is `false`, the bundler drops the branch, and the switch's
 * name is not in the built files (`tests/build.test.ts` reads them for it).
 */

declare const __DEV_SWITCH__: boolean;

/** The query parameter and `localStorage` key of the development switch. */
export const ANY_DEVICE = 'coasys-any-device';

/** What the browser says about the device: every field is optional, as every browser says a different part. */
export interface DeviceHints {
  userAgent?: string;
  /** `navigator.userAgentData.mobile` (Chromium). It is the browser's own word, so it wins when present. */
  mobile?: boolean;
  /** `navigator.platform`, for an iPad that sends a Mac user agent. */
  platform?: string;
  maxTouchPoints?: number;
  /** `(pointer: coarse)` matches. */
  coarsePointer?: boolean;
  /** `(hover: none)` matches. */
  noHover?: boolean;
}

const PHONE_OR_TABLET = /iPhone|iPad|iPod|Android|Windows Phone|Mobile|BlackBerry|Opera Mini/i;

/** Whether the hints describe a phone or a tablet held in the hand. Guidance only. */
export function looksLikePhone(hints: DeviceHints): boolean {
  if (typeof hints.mobile === 'boolean') return hints.mobile;
  if (hints.userAgent && PHONE_OR_TABLET.test(hints.userAgent)) return true;
  // An iPad asks for the desktop site and sends a Mac user agent; only it has a Mac and a touch screen.
  if (hints.platform === 'MacIntel' && (hints.maxTouchPoints ?? 0) > 1) return true;
  return hints.coarsePointer === true && hints.noHover === true;
}

/** The hints of the running browser. */
export function readDeviceHints(win: Window = window): DeviceHints {
  const nav = win.navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  const matches = (query: string) => (typeof win.matchMedia === 'function' ? win.matchMedia(query).matches : undefined);
  return {
    userAgent: nav.userAgent,
    mobile: nav.userAgentData?.mobile,
    platform: nav.platform,
    maxTouchPoints: nav.maxTouchPoints,
    coarsePointer: matches('(pointer: coarse)'),
    noHover: matches('(hover: none)'),
  };
}

/**
 * Whether the development switch is on: `?coasys-any-device=1` on the page's address (it is kept in
 * `localStorage`, so the next page of the site sees it; `=0` removes it), or the `localStorage` flag
 * itself. With `enabled` false (a production or staging build) it is always off and reads nothing.
 */
export function anyDeviceSwitch(
  enabled: boolean,
  search: string,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): boolean {
  if (!enabled) return false;
  const asked = new URLSearchParams(search).get(ANY_DEVICE);
  if (asked === '1') storage.setItem(ANY_DEVICE, '1');
  else if (asked === '0') storage.removeItem(ANY_DEVICE);
  return storage.getItem(ANY_DEVICE) === '1';
}

/** Whether this page offers create and restore: on a phone, or with the development switch. */
export function offersIdentityPages(win: Window = window): boolean {
  if (looksLikePhone(readDeviceHints(win))) return true;
  return __DEV_SWITCH__ && anyDeviceSwitch(__DEV_SWITCH__, win.location.search, win.localStorage);
}
