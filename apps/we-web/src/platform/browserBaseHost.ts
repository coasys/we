/**
 * The hosts of a browser that has a device key: the identity source a browser has, and the host of
 * one that is linked.
 *
 * A browser is always a linked device of an identity made in the Coasys app on a phone or a computer.
 * It makes no identity and restores none, so the first run's "Create new identity" and "Restore with
 * recovery phrase" are drawn closed and say where to do that, and "Link to another device" opens the
 * browser's link page (`LINK_PAGE`, the shared identity window over this browser's device key).
 *
 * Once linked the browser signs in to a host with its key, like the phone (`keyBaseHost`); until
 * then it is the email browser of `webBaseHost`, with the same identity source so the first run can
 * say how to link it.
 */
import { type BaseHost, type BaseIdentitySource } from '@we/app-shell/shared';
import { readCustody } from '@we/backend-ad4m';

import { browserCustodyHost, linkPageUrl } from './browserCustody';
import { browserKeyProblem } from './browserDeviceKey';
import type { LinkedDeviceKey } from './deviceKey';
import { joinDeclined } from './keyHost';
import { keyBaseHost, type KeyHostDeps } from './phoneBaseHost';
import { browserNav, type PageNav } from './phoneCustody';

/** Said where a browser is asked to make or restore an identity: the Coasys app does that. */
export const MAKE_ON_THE_APP =
  'Make your identity in the Coasys app on your phone or computer, then link this browser from there.';

/**
 * A browser's identity: who it is a device of (nobody, until linked), and its doors. Make and restore
 * are closed with the sentence that says where they are; link opens the link page, or is closed with
 * the reason this browser cannot keep a key.
 */
export function browserIdentitySource(
  key: LinkedDeviceKey | null,
  options: { nav?: PageNav; problem?: string | null; joinDeclined?: () => boolean } = {},
): BaseIdentitySource {
  const nav = options.nav ?? browserNav;
  const declined = options.joinDeclined ?? joinDeclined;
  const problem = options.problem === undefined ? browserKeyProblem() : options.problem;
  const custody = key ? browserCustodyHost(key) : null;
  return {
    state: async () => {
      if (!custody) return readCustody({ did: null, holdsMaster: null, unlock: null, encMismatch: false });
      const state = await custody.publicState();
      if (state.did === null && state.blocked) throw new Error(state.blocked);
      return readCustody(state);
    },
    doors: {
      make: { step: null, note: MAKE_ON_THE_APP },
      link: key && !problem ? { step: { kind: 'join' } } : { step: null, note: problem ?? MAKE_ON_THE_APP },
      words: { step: null, note: MAKE_ON_THE_APP },
    },
    open(step) {
      if (step.kind === 'join') {
        nav.assign(linkPageUrl(nav.here()));
        // The page is left; the app boots again when the link page sends the person back.
        return new Promise(() => {});
      }
      return Promise.reject(new Error(MAKE_ON_THE_APP));
    },
    // "Not now" on the link page is the same answer as "Skip for now" here.
    skipped: declined,
  };
}

/** The host of a linked browser: the key's login to the hosts the person added. */
export function linkedBrowserHost(deps: Omit<KeyHostDeps, 'kind' | 'identity'>): BaseHost {
  return keyBaseHost({
    ...deps,
    kind: 'browser',
    identity: browserIdentitySource(deps.plugin, { nav: deps.nav }),
  });
}
