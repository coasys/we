/**
 * What a linked browser can say of the identity it is a device of, as Settings reaches it.
 *
 * A browser keeps no master key, so this is the read-only half of the phone's custody service
 * (`phoneCustody.ts`): who this browser is, and the devices that are listed. It takes no change:
 * adding or removing a device, rotating the master key and the 12 words are the Coasys app's, on a
 * phone or computer that keeps the key. The one thing a browser does is link itself, from a page of
 * its own ({@link LINK_PAGE}), which is the shared identity window over the browser's device key.
 */
import type { Ad4mCustodyHost, Ad4mCustodyState } from '@we/backend-ad4m';

import type { DeviceKeyError, LinkedDeviceKey } from './deviceKey';
import { custodyDevices } from './phoneCustody';

/** The page that links this browser, as `apps/we-web` builds it. */
export const LINK_PAGE = '/link/';

/** The kind the private record gives a browser (ad4m's `ad4m-browser-custody`). */
export const BROWSER_KIND = 'browser';

/** Said where a change is asked of a browser: the Coasys app that keeps the master key makes it. */
export const CHANGE_ON_THE_APP = 'A browser can’t change your identity. Use the Coasys app on your phone or computer.';

/** The link page's address, coming back to `back`. */
export function linkPageUrl(back: string): string {
  const params = new URLSearchParams({ join: '', back });
  return `${LINK_PAGE}?${params.toString()}`;
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return typeof error === 'string' ? error : 'no details';
}

/** The read-only custody service over a browser's device key. */
export function browserCustodyHost(key: LinkedDeviceKey): Ad4mCustodyHost {
  return {
    takesWords: false,
    open: () => Promise.reject(new Error(CHANGE_ON_THE_APP)),

    async publicState(): Promise<Ad4mCustodyState> {
      const thisDevice = { keyId: null, kind: BROWSER_KIND };
      const base = { holdsMaster: null, unlock: null, encMismatch: false } as const;
      let status;
      try {
        status = await key.identityStatus();
      } catch (error) {
        const code = (error as DeviceKeyError).code;
        // Linked to nothing: no identity, which is the first run, not a fault.
        if (code === 'NoIdentity' || code === 'NoKeys') return { did: null, ...base, thisDevice };
        return {
          did: null,
          ...base,
          blocked: `Can’t load your devices. Try again later. (${messageOf(error)})`,
          thisDevice,
        };
      }
      const here = { keyId: status.keyId, kind: BROWSER_KIND };
      if (status.revoked !== null) {
        return {
          did: status.did,
          ...base,
          thisDevice: here,
          blocked: 'This browser was removed from your identity. Link it again from the Coasys app.',
        };
      }
      const { devices } = await key.devices();
      return {
        did: status.did,
        ...base,
        thisDevice: here,
        devices: custodyDevices(devices),
        requests: [],
        endedHolders: [],
        masterWaiting: false,
        recordOwed: false,
      };
    },
  };
}
