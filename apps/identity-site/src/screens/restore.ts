import { createLog, currentMaster, masterEntropyFromWords } from '@coasys/identity-wasm';

import { type MasterVault, sealMaster } from '../masterVault';
import type { StoreClient } from '../store';
import { ready } from '../wasm';
import { button, field, paragraph, problem, reasonOf, row, show } from './form';

export interface RestoreDeps {
  root: HTMLElement;
  vault: MasterVault;
  store: StoreClient;
  onDone?: (scid: string) => void;
}

/** The words as the wasm wants them: lower case, split on any white space. */
export const wordsOf = (text: string): string[] => text.trim().toLowerCase().split(/\s+/).filter(Boolean);

/**
 * The restore page: the 12 words give the entropy, the entropy gives the identity's id, the store
 * gives the log, and `currentMaster` picks the master key the log holds now (the words may be older
 * than the last rotation). Only that derived key is sealed, replacing any sealed one; the entropy
 * is zeroed before the page shows anything else.
 */
export async function runRestore(deps: RestoreDeps): Promise<void> {
  const { root, vault, store } = deps;
  await ready();

  const ask = (error?: string): void => {
    const words = field('Recovery phrase', { multiline: true });
    show(
      root,
      'Restore your identity',
      paragraph('Enter your 12-word recovery phrase.'),
      ...(error ? [problem(error)] : []),
      words.label,
      row(button('Restore', () => void restore(words.input.value), true)),
    );
  };

  const restore = async (text: string): Promise<void> => {
    let entropy: Uint8Array;
    try {
      entropy = masterEntropyFromWords(wordsOf(text));
    } catch {
      ask('That recovery phrase is not valid. Check the words and their order.');
      return;
    }
    show(root, 'Restoring', paragraph('This takes a moment.'));
    try {
      const { scid } = createLog(entropy) as { scid: string };
      const events = await store.events(scid);
      if (!events) {
        ask('No identity was found for this recovery phrase.');
        return;
      }
      const master = currentMaster(entropy, events) as { index: number; secret: Uint8Array };
      await sealMaster(vault, scid, master, { replace: true });
      show(
        root,
        'Identity restored',
        paragraph('Your identity is back in this browser. You can go back to the app now.'),
      );
      deps.onDone?.(scid);
    } catch (failure) {
      const reason = (failure as { code?: string } | null)?.code === 'NotMaster';
      ask(reason ? 'This recovery phrase no longer controls that identity.' : reasonOf(failure));
    } finally {
      entropy.fill(0);
    }
  };

  ask();
}
