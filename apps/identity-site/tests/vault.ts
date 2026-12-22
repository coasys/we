import type { BrowserKeyVault, LinkedKey } from '../src/browserKey.ts';
import { type MasterVault, sameSeal, type SealedMaster, type SealedNext } from '../src/masterVault.ts';
import type { RecordState } from '../src/record.ts';

interface Tx<T> {
  load(): Promise<T | undefined>;
  save(value: T): Promise<void>;
  clear(): Promise<void>;
}

/**
 * An in-memory slot whose `exclusive` runs one step at a time, as the Web Lock does across tabs.
 * `writes` counts the saves and clears; `mostRunning` the most steps that ran inside the lock at once
 * (1 when the lock holds).
 */
function memorySlot<T>(initial?: T) {
  let saved = initial;
  let queue: Promise<unknown> = Promise.resolve();
  const state = { writes: 0, running: 0, mostRunning: 0 };
  const exclusive = <R>(work: (tx: Tx<T>) => Promise<R>): Promise<R> => {
    const run = queue.then(async () => {
      state.running++;
      state.mostRunning = Math.max(state.mostRunning, state.running);
      try {
        return await work({
          load: async () => saved,
          save: async (value) => {
            state.writes++;
            saved = value;
          },
          clear: async () => {
            state.writes++;
            saved = undefined;
          },
        });
      } finally {
        state.running--;
      }
    });
    queue = run.catch(() => undefined);
    return run;
  };
  return {
    exclusive,
    load: async () => saved,
    state,
    saved: () => saved,
    set: (value: T | undefined) => void (saved = value),
  };
}

export function memoryMasterVault(initial?: SealedMaster) {
  const slot = memorySlot<SealedMaster>(initial);
  let next: SealedNext | undefined;
  const vault: MasterVault = {
    load: slot.load,
    next: async () => next,
    exclusive: (work) =>
      slot.exclusive((tx) =>
        work({
          load: tx.load,
          save: async (sealed) => {
            await tx.save(sealed);
            next = undefined;
          },
          saveNext: async (sealed) => void (next = sealed),
          keepNext: async (settled) => {
            if (!next || !sameSeal(next, settled)) return false;
            const { pending: _done, ...sealed } = next;
            await tx.save(sealed);
            next = undefined;
            return true;
          },
          dropNext: async (refused) => {
            if (next && sameSeal(next, refused)) next = undefined;
          },
          clear: async () => {
            await tx.clear();
            next = undefined;
          },
        }),
      ),
  };
  return { vault, state: slot.state, saved: slot.saved, set: slot.set, waiting: () => next };
}

export function memoryBrowserKeyVault(initial?: LinkedKey) {
  const slot = memorySlot<LinkedKey>(initial);
  const vault: BrowserKeyVault = { load: slot.load, exclusive: slot.exclusive };
  return { vault, state: slot.state, saved: slot.saved, set: slot.set };
}

export const memoryRecordVault = (initial?: RecordState) => {
  const slot = memorySlot<RecordState>(initial);
  return { vault: { load: slot.load, exclusive: slot.exclusive }, state: slot.state, saved: slot.saved, set: slot.set };
};
