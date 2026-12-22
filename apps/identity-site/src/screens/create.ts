import { createLog, masterWords, newMaster, recoveryKey } from '@coasys/identity-wasm';

import { LIST_WAIT_MS, within } from '../hosts';
import {
  actions,
  bold,
  button,
  field,
  form,
  linkTo,
  node,
  paragraph,
  problem,
  reasonOf,
  type Stage,
  step,
  why,
} from '../look/parts';
import { paintStrand } from '../look/strand';
import { type MasterVault, sealMaster } from '../masterVault';
import type { PhoneRecord } from '../record';
import { type StoreClient, StoreRefused } from '../store';
import { type VouchClient, VouchError, vouchMessage } from '../vouch';
import { ready } from '../wasm';

/** What a person came for before they had an ID here: the last screen of a flow leads back to it. */
export interface GoOn {
  /** The button's text. */
  text: string;
  go: () => void;
}

export interface CreateDeps {
  stage: Stage;
  vault: MasterVault;
  store: StoreClient;
  vouch: Pick<VouchClient, 'start' | 'verify'>;
  /** The person's list of devices, which starts with this browser. */
  record: Pick<PhoneRecord, 'begin'>;
  /** Which words the person is asked for, as 0-based positions of the 12; random by default. */
  pickPositions?: () => number[];
  goOn?: GoOn;
  /** The way to `/restore`, for a person who has an ID; the default is a link to it. */
  onRestore?: () => void;
}

const random = (below: number): number => crypto.getRandomValues(new Uint32Array(1))[0] % below;
const sample = (from: number[], count: number): number[] => {
  const left = [...from];
  return Array.from({ length: count }, () => left.splice(random(left.length), 1)[0]);
};
const ALL = Array.from({ length: 12 }, (_, i) => i);

const messageOf = (failure: unknown): string =>
  failure instanceof VouchError ? vouchMessage(failure.failure) : reasonOf(failure);

/**
 * The create page. The email check comes first, so that a used address shows up before anybody writes 12
 * words. The words are shown once and checked, and only then does event #0 go to the store with the check's
 * token. The derived master key is sealed in this browser after that. The list of devices comes last, because
 * it can wait. The 16 bytes behind the words are zeroed as soon as the person's paper is checked; the page
 * keeps nothing but the derived key until it is sealed.
 */
export async function runCreate(deps: CreateDeps): Promise<void> {
  const { stage, vault, store, vouch, record } = deps;
  await ready();

  if ((await vault.load()) || (await vault.next())) {
    stage.show(
      'You already have an ID here',
      paragraph('This browser holds one ID. To use another one here, bring it back with its 12 words.'),
      actions(linkTo('My ID', '/me', 'main')),
    );
    return;
  }

  // Made now, because the email check is for this one ID. Nobody sees the words, and nothing is published,
  // before the check is done.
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
  /** The person's paper is right: from here on the words are gone from the page. */
  let written = false;

  const showEmail = (error?: string, typed = ''): void => {
    const email = field('Email address', { type: 'email', inputMode: 'email', autocomplete: 'email', value: typed });
    const send = async (): Promise<void> => {
      const address = email.input.value.trim();
      if (!address.includes('@')) return showEmail('Enter your email address.', address);
      try {
        await vouch.start(address, log.did);
      } catch (failure) {
        return showEmail(messageOf(failure), address);
      }
      showCode(address);
    };
    stage.show(
      'What’s your email?',
      step(1, 3, 'email'),
      why(
        bold('Why we ask:'),
        ' so that one person can’t create thousands of IDs. It is not your login, and it can’t bring your ID back.',
      ),
      ...(error ? [problem(error)] : []),
      form('Send me a code', send, email.label),
      ...(written
        ? []
        : [
            actions(
              deps.onRestore
                ? button('I already have an ID', deps.onRestore, 'txt')
                : linkTo('I already have an ID', '/restore', 'txt'),
            ),
          ]),
    );
    if (error) email.input.focus();
  };

  const showCode = (address: string, error?: string, note?: string): void => {
    const code = field('Code', { inputMode: 'numeric', autocomplete: 'one-time-code', code: true });
    const verify = async (): Promise<void> => {
      let token: string;
      try {
        token = await vouch.verify(address, log.did, code.input.value.replace(/\s/g, ''));
      } catch (failure) {
        if (failure instanceof VouchError && failure.failure.kind === 'already-vouched') {
          return showUsed(address);
        }
        return showCode(address, messageOf(failure));
      }
      if (written) await publish(token);
      else showWords(token);
    };
    const resend = async (): Promise<void> => {
      try {
        await vouch.start(address, log.did);
        showCode(address, undefined, 'A new code is on its way.');
      } catch (failure) {
        showCode(address, messageOf(failure));
      }
    };
    stage.show(
      'Enter the code',
      step(1, 3, 'email'),
      paragraph('We sent it to ', bold(address), '.'),
      ...(note ? [why(note)] : []),
      ...(error ? [problem(error)] : []),
      form('Continue', verify, code.label),
      actions(
        button('Send a new code', resend, 'txt'),
        button('Use another address', () => showEmail(undefined, address), 'txt'),
      ),
    );
    if (error) code.input.focus();
  };

  const showUsed = (address: string): void =>
    stage.show(
      'This address has an ID already',
      step(1, 3, 'email'),
      paragraph('An ID was created with ', bold(address), '. If it is yours, bring it back with its 12 words.'),
      actions(
        deps.onRestore
          ? button('Bring my ID back', deps.onRestore, 'main')
          : linkTo('Bring my ID back', '/restore', 'main'),
        button('Use another address', () => showEmail()),
      ),
    );

  const showWords = (token: string): void => {
    const list = node('ol', '', 'words');
    list.append(...words.map((word) => node('li', word)));
    stage.show(
      'Write these 12 words on paper',
      step(2, 3, 'your 12 words'),
      why(
        bold('Your spare key.'),
        ' If you lose this phone, only these words bring your ID back. We show them once and can’t replace them.',
      ),
      list,
      paragraph('Anyone who has them is you. No photo, no chat, no email.'),
      actions(button('I wrote them down', () => showCheck(token), 'main')),
    );
  };

  /** Three words, each to pick from three of the person's own 12: only the paper says which one stands where. */
  const showCheck = (token: string, error?: string): void => {
    const positions = (deps.pickPositions ?? (() => sample(ALL, 3).sort((a, b) => a - b)))();
    const picked = new Map<number, string>();
    const groups = positions.map((position) => {
      const others = sample(
        ALL.filter((i) => words[i] !== words[position]),
        2,
      );
      const group = node('div', '', 'pick');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', `Word ${position + 1}`);
      const options = node('div');
      for (const i of sample([position, ...others], 3)) {
        const option = node('button', words[i]);
        option.type = 'button';
        option.setAttribute('aria-pressed', 'false');
        option.addEventListener('click', () => {
          picked.set(position, words[i]);
          for (const each of options.children) each.setAttribute('aria-pressed', String(each === option));
        });
        options.append(option);
      }
      group.append(node('b', `Word ${position + 1}`), options);
      return group;
    });
    const check = async (): Promise<void> => {
      if (!positions.every((position) => picked.get(position) === words[position])) {
        // Other places next time, so that nobody gets through by trying.
        return showCheck(token, 'Not quite. Look at your paper again.');
      }
      written = true;
      made.entropy.fill(0);
      words.fill('');
      await publish(token);
    };
    stage.show(
      'Look at your paper',
      step(2, 3, 'your 12 words'),
      paragraph('Tap the word that stands at each place. This checks that your paper is right.'),
      ...(error ? [problem(error)] : []),
      ...groups,
      actions(
        button('Done', check, 'main'),
        button('Show the words again', () => showWords(token), 'txt'),
      ),
    );
  };

  const publish = async (token: string): Promise<void> => {
    stage.wait('Creating your ID');
    try {
      await store.appendEvents(log.scid, log.events, token);
    } catch (failure) {
      if (failure instanceof StoreRefused && failure.error === 'vouch') {
        // The email check is good for a short time only, and writing on paper takes as long as it takes.
        return showEmail('The email check ran out. Do it once more. Your 12 words stay the same.');
      }
      stage.show(
        'Could not create your ID',
        problem(reasonOf(failure)),
        actions(button('Try again', () => publish(token), 'main')),
      );
      return;
    }
    try {
      await sealMaster(vault, log.scid, log.master);
    } catch {
      stage.show(
        'Your ID exists, but not here',
        problem('This browser could not keep its key. Bring your ID back with your 12 words to use it here.'),
        actions(linkTo('Bring my ID back', '/restore', 'main')),
      );
      return;
    }
    // The identity stands without the list. What fails here is done on the next visit.
    const listed = await within(LIST_WAIT_MS, record.begin(recovery)).then(
      () => true,
      () => false,
    );
    const first = firstLine();
    stage.show(
      'Your ID is ready',
      step(3, 3, 'done'),
      first,
      why(
        bold('The first line of your key log.'),
        ' Every device you add becomes a new line. The key stays in this browser. If the browser is ever cleared, your 12 words bring it back.',
      ),
      ...(listed
        ? []
        : [paragraph('Your list of devices is not saved yet. This phone saves it the next time you use it.')]),
      actions(deps.goOn ? button(deps.goOn.text, deps.goOn.go, 'main') : linkTo('See my ID', '/me', 'main')),
    );
    paintStrand(first, [{ kind: 'start' }]);
  };

  showEmail();
}

function firstLine(): HTMLOListElement {
  const list = node('ol', '', 'strand');
  const line = node('div', '', 'line');
  line.append(node('strong', 'You created your ID'), node('span', 'on this phone, today'));
  const item = node('li');
  item.append(line);
  list.append(item);
  return list;
}
