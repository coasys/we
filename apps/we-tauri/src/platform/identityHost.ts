/**
 * The main window's side of the custody service: the Tauri host's `identity`.
 *
 * The main window may do three things and the capability allows no more: open the identity window on
 * a step (`identity_open`), read public custody state (`identity_public_state`), and have the master
 * key of an identity this computer left deleted (`identity_forget_unlinked`). How the step ended
 * arrives as the `identity-step-done` event when the identity window closes. No word, passphrase,
 * key or offer link ever comes this way.
 */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Ad4mCustodyHost, Ad4mCustodyState } from '@we/backend-ad4m';

type IdentityChange = Parameters<Ad4mCustodyHost['open']>[0];
type IdentityChangeOutcome = Awaited<ReturnType<Ad4mCustodyHost['open']>>;

interface StepDone {
  step: string;
  outcome: IdentityChangeOutcome;
}

export const tauriIdentityHost: Ad4mCustodyHost = {
  async open(step: IdentityChange): Promise<IdentityChangeOutcome> {
    // Listen first, so a window that ends at once cannot finish before anyone is listening.
    let resolve!: (outcome: IdentityChangeOutcome) => void;
    const done = new Promise<IdentityChangeOutcome>((r) => (resolve = r));
    const unlisten = await listen<StepDone>('identity-step-done', (event) => resolve(event.payload.outcome));
    try {
      const { opened } = await invoke<{ opened: boolean }>('identity_open', { step });
      // A window already open runs its own step; this call did not start one.
      if (!opened) return 'cancelled';
      return await done;
    } finally {
      unlisten();
    }
  },

  publicState: () => invoke<Ad4mCustodyState>('identity_public_state'),
  forgetUnlinked: () => invoke<void>('identity_forget_unlinked'),
};
