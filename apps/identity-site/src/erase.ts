import type { BrowserKeyVault } from './browserKey';
import type { MasterVault } from './masterVault';
import type { RecordVault } from './record';
import { forgetHosts } from './usedHosts';

/** Everything this browser keeps of an identity. */
export interface Kept {
  vault: MasterVault;
  linked: BrowserKeyVault;
  state: RecordVault;
  storage?: Storage;
}

/** The identity this browser holds a key of: the master key, a change of it on its way, or a link's own key. */
export async function heldId({
  vault,
  linked,
}: {
  vault: Pick<MasterVault, 'load' | 'next'>;
  linked: Pick<BrowserKeyVault, 'load'>;
}): Promise<string | undefined> {
  return ((await vault.load()) ?? (await vault.next()) ?? (await linked.load()))?.scid;
}

/**
 * Erases the identity `scid` from this browser: the sealed master key and a change of it on its way, a link's own
 * key, this browser's key and marks for the list of devices, and the hosts it used. Nothing goes to the store.
 *
 * All of it is under the locks that every other tab writes under, and the lock of the list comes first, as in
 * `PhoneRecord`: a tab that is writing finishes, and one that waits finds no identity and writes nothing back. The
 * master key goes last, so an erase that fails can be done again. It refuses when another tab has put another identity
 * here since the person was asked.
 */
export async function eraseIdentity({ vault, linked, state, storage }: Kept, scid: string): Promise<void> {
  await state.exclusive((list) =>
    linked.exclusive((link) =>
      vault.exclusive(async (master) => {
        const held = await heldId({ vault, linked });
        if (held !== undefined && held !== scid)
          throw new Error('This browser holds another ID now. Nothing was removed.');
        forgetHosts(storage);
        await list.clear();
        await link.clear();
        await master.clear();
      }),
    ),
  );
}

const CHANNEL = 'coasys-identity';
const REMOVED = 'removed';
let channel: BroadcastChannel | undefined;
/** One for the page: a channel does not hear itself. */
const tabs = () => (channel ??= new BroadcastChannel(CHANNEL));

/** Tells every other tab of this site that the identity is gone from this browser. */
export const tellRemoved = (): void => tabs().postMessage(REMOVED);

/** Runs `react` once when another tab removed the identity. */
export function onRemoved(react: () => void): void {
  const hear = ({ data }: MessageEvent): void => {
    if (data !== REMOVED) return;
    tabs().removeEventListener('message', hear);
    react();
  };
  tabs().addEventListener('message', hear);
}
