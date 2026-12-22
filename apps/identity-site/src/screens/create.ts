import { createLog, masterWords, newMaster, recoveryKey } from '@coasys/identity-wasm';

import { LIST_WAIT_MS, within } from '../hosts';
import { type MasterVault, sealMaster } from '../masterVault';
import type { PhoneRecord } from '../record';
import type { StoreClient } from '../store';
import { type VouchClient, VouchError, vouchMessage } from '../vouch';
import { ready } from '../wasm';
import { button, field, paragraph, problem, reasonOf, row, show } from './form';

export interface CreateDeps {
  root: HTMLElement;
  vault: MasterVault;
  store: StoreClient;
  vouch: Pick<VouchClient, 'start' | 'verify'>;
  /** The person's list of devices, which starts with this browser. */
  record: Pick<PhoneRecord, 'begin'>;
  /** Which words the person is asked for, as 0-based positions of the 12; random by default. */
  pickPositions?: () => number[];
  /** Called once the identity is published and sealed. */
  onDone?: (scid: string) => void;
}

const randomPositions = (): number[] => {
  const picked = new Set<number>();
  while (picked.size < 3) picked.add(crypto.getRandomValues(new Uint32Array(1))[0] % 12);
  return [...picked].sort((a, b) => a - b);
};

/**
 * The create page. The recovery phrase is shown once and checked, then the email check runs, then
 * event #0 goes to the store with the check's token, and only then is the derived master key sealed
 * in this browser. The list of devices comes last, because it can wait. The 16 bytes behind the phrase are zeroed as soon as the phrase is confirmed; the
 * page keeps nothing but the derived key until it is sealed.
 */
export async function runCreate(deps: CreateDeps): Promise<void> {
  const { root, vault, store, vouch, record } = deps;
  await ready();

  if (await vault.load()) {
    show(
      root,
      'Already set up',
      paragraph('This browser already holds an identity. To use a different one, restore it from its recovery phrase.'),
    );
    return;
  }

  const made = newMaster() as { entropy: Uint8Array };
  const words = masterWords(made.entropy);
  // Public: with it the words can open the list later.
  const recovery = recoveryKey(made.entropy);
  const log = createLog(made.entropy) as {
    scid: string;
    did: string;
    events: unknown[];
    master: { index: number; secret: Uint8Array };
  };

  const showWords = (): void => {
    const list = document.createElement('ol');
    list.className = 'words';
    for (const word of words) {
      const item = document.createElement('li');
      item.textContent = word;
      item.className = 'word';
      list.append(item);
    }
    show(
      root,
      'Write down your recovery phrase',
      paragraph(
        'These 12 words are the only way to get your identity back. Write them on paper and keep them safe. We will not show them again.',
      ),
      list,
      row(button('Continue', () => showConfirm(), true)),
    );
  };

  const showConfirm = (error?: string): void => {
    const positions = (deps.pickPositions ?? randomPositions)();
    const fields = positions.map((position) => ({ position, ...field(`Word ${position + 1}`) }));
    const check = (): void => {
      const right = fields.every(({ position, input }) => input.value.trim().toLowerCase() === words[position]);
      if (!right) {
        showConfirm('Those words do not match. Check your notes and try again.');
        return;
      }
      made.entropy.fill(0);
      showEmail();
    };
    show(
      root,
      'Check your phrase',
      paragraph('Enter these words from your recovery phrase.'),
      ...(typeof error === 'string' ? [problem(error)] : []),
      ...fields.map(({ label }) => label),
      row(button('Check', check, true), button('Show again', showWords)),
    );
  };

  const showEmail = (error?: string): void => {
    const email = field('Email', { type: 'email', inputMode: 'email' });
    const send = async (): Promise<void> => {
      const address = email.input.value.trim();
      if (!address) {
        showEmail('Enter your email address.');
        return;
      }
      try {
        await vouch.start(address, log.did);
      } catch (failure) {
        showEmail(failure instanceof VouchError ? vouchMessage(failure.failure) : reasonOf(failure));
        return;
      }
      showCode(address);
    };
    show(
      root,
      'Confirm your email',
      paragraph('We send a code to this address to check that you are a person. It is not stored with your identity.'),
      ...(error ? [problem(error)] : []),
      email.label,
      row(button('Send code', () => void send(), true)),
    );
  };

  const showCode = (address: string, error?: string, note?: string): void => {
    const code = field('Code', { inputMode: 'numeric' });
    const verify = async (): Promise<void> => {
      let token: string;
      try {
        token = await vouch.verify(address, log.did, code.input.value.trim());
      } catch (failure) {
        showCode(address, failure instanceof VouchError ? vouchMessage(failure.failure) : reasonOf(failure));
        return;
      }
      await publish(token);
    };
    const resend = async (): Promise<void> => {
      try {
        await vouch.start(address, log.did);
        showCode(address, undefined, 'A new code is on its way.');
      } catch (failure) {
        showCode(address, failure instanceof VouchError ? vouchMessage(failure.failure) : reasonOf(failure));
      }
    };
    show(
      root,
      'Enter the code',
      paragraph(`We sent a code to ${address}.`),
      ...(note ? [paragraph(note)] : []),
      ...(error ? [problem(error)] : []),
      code.label,
      row(
        button('Verify', () => void verify(), true),
        button('Resend code', () => void resend()),
        button('Change email', () => showEmail()),
      ),
    );
  };

  const publish = async (token: string): Promise<void> => {
    show(root, 'Creating your identity', paragraph('This takes a moment.'));
    try {
      await store.appendEvents(log.scid, log.events, token);
    } catch (failure) {
      show(
        root,
        'Could not create your identity',
        problem(reasonOf(failure)),
        row(button('Try again', () => void publish(token), true)),
      );
      return;
    }
    try {
      await sealMaster(vault, log.scid, log.master);
    } catch {
      show(
        root,
        'Identity created',
        problem(
          'Your identity exists, but this browser could not keep its key. Restore it from your recovery phrase to use it here.',
        ),
      );
      return;
    }
    // The identity stands without the list. What fails here is done on the next visit.
    const listed = await within(LIST_WAIT_MS, record.begin(recovery)).then(
      () => true,
      () => false,
    );
    show(
      root,
      'You are all set',
      paragraph('Your identity is ready. You can go back to the app now.'),
      ...(listed
        ? []
        : [paragraph('Your list of devices is not saved yet. This phone saves it the next time you use it.')]),
    );
    deps.onDone?.(log.scid);
  };

  showWords();
}
