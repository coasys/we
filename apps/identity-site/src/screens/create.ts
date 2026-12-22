import { createLog, masterWords, newMaster, recoveryKey } from '@coasys/identity-wasm';

import type { BrowserKeyVault } from '../browserKey';
import type { CaptchaBox } from '../captcha';
import { heldId } from '../erase';
import { LIST_WAIT_MS, within } from '../hosts';
import {
  actions,
  bold,
  button,
  type ButtonKind,
  field,
  form,
  linkTo,
  node,
  paragraph,
  problem,
  quiet,
  reasonOf,
  type Stage,
  step,
  why,
} from '../look/parts';
import { paintStrand } from '../look/strand';
import { type MasterVault, sealMaster } from '../masterVault';
import { PaperCheck } from '../paper';
import type { PhoneRecord } from '../record';
import { type StoreClient, StoreRefused } from '../store';
import { type VouchClient, VouchError, vouchMessage } from '../vouch';
import { ready } from '../wasm';
import { DIFFERENT, REMOVE } from './resume';

/** What a person came for before they had an ID here: the last screen of a flow leads back to it. */
export interface GoOn {
  /** The button's text. */
  text: string;
  go: () => void;
}

export interface CreateDeps {
  stage: Stage;
  vault: MasterVault;
  /** A browser that is linked already has an identity too. */
  linked: Pick<BrowserKeyVault, 'load'>;
  store: StoreClient;
  vouch: Pick<VouchClient, 'start' | 'verify'>;
  /** The check before each code mail, for one DID. */
  captcha: (did: string) => CaptchaBox;
  /** The person's list of devices, which starts with this browser. */
  record: Pick<PhoneRecord, 'begin'>;
  /** Which places of the paper are asked for, out of these (0 is the first); random by default. */
  pickPlaces?: (from: number[]) => number[];
  goOn?: GoOn;
  /** The way to `/restore`, for a person who has an ID; the default is a link to it. */
  onRestore?: () => void;
}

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
  const { stage, vault, store, vouch, record, captcha } = deps;
  await ready();

  /** One browser holds one identity: the way is to it, or to its removal. */
  const already = async (): Promise<boolean> => {
    if (!(await heldId({ vault, linked: deps.linked }))) return false;
    stage.show('You already have an ID here', actions(linkTo('Open it', '/me', 'main'), linkTo(DIFFERENT, REMOVE)));
    return true;
  };
  if (await already()) return;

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
  /** The person left, or got another ID: nothing of this one is kept, and nothing of it may be sealed. */
  let over = false;
  const wipe = (): void => {
    over = true;
    made.entropy.fill(0);
    log.master.secret.fill(0);
    words.fill('');
    window.removeEventListener('pagehide', wipe);
  };
  // A page the browser keeps for the Back button starts again.
  window.addEventListener('pagehide', wipe);
  window.addEventListener('pageshow', (event) => over && event.persisted && window.location.reload());
  /** Every way to `/restore` from here. */
  const toRestore = (text: string, kind: ButtonKind): HTMLElement =>
    button(
      text,
      () => {
        wipe();
        if (deps.onRestore) deps.onRestore();
        else window.location.assign('/restore');
      },
      kind,
    );

  /** Every way to a code mail leads here: each mail takes a new captcha. */
  const showEmail = (error?: string, typed = '', note?: string): void => {
    const email = field('Email address', { type: 'email', inputMode: 'email', autocomplete: 'email', value: typed });
    const human = captcha(log.did);
    const send = async (): Promise<void> => {
      const address = email.input.value.trim();
      if (!address.includes('@')) return showEmail('Enter your email address.', address);
      // A check that cannot be done here is for the services to judge: they send nothing where they want one.
      if (!human.answer() && !human.failed()) return human.ask();
      try {
        await vouch.start(address, log.did, human.answer());
      } catch (failure) {
        return showEmail(messageOf(failure), address);
      }
      showCode(address);
    };
    stage.show(
      'What’s your email?',
      step(1, 3, 'email'),
      paragraph('One email address, one Coasys ID.'),
      quiet('It only checks that a person is here. It is not your login and can’t bring your ID back.'),
      quiet('We keep a fingerprint of the address, not the address itself.'),
      ...(note ? [why(note)] : []),
      ...(error ? [problem(error)] : []),
      form('Send me a code', send, email.label, human.element),
      ...(written ? [] : [actions(toRestore('I already have an ID', 'txt'))]),
    );
    if (error) email.input.focus();
  };

  const showCode = (address: string, error?: string): void => {
    const code = field('Code', { inputMode: 'numeric', autocomplete: 'one-time-code', code: true });
    const verify = async (): Promise<void> => {
      let token: string;
      try {
        token = await vouch.verify(address, log.did, code.input.value.replace(/\s/g, ''));
      } catch (failure) {
        if (failure instanceof VouchError && failure.failure.kind === 'already-vouched') {
          return showUsed(address);
        }
        // This code is over: only a new one helps.
        if (failure instanceof VouchError && ['tries', 'expired'].includes(failure.failure.kind)) {
          return showEmail(messageOf(failure), address);
        }
        return showCode(address, messageOf(failure));
      }
      if (written) await publish(token);
      else showWords(token);
    };
    stage.show(
      'Enter the code',
      step(1, 3, 'email'),
      paragraph('We sent it to ', bold(address), '.'),
      ...(error ? [problem(error)] : []),
      form('Continue', verify, code.label),
      actions(
        button(
          'I got no code',
          () => showEmail(undefined, address, 'Look in your spam folder, or send a new code.'),
          'txt',
        ),
      ),
    );
    if (error) code.input.focus();
  };

  const showUsed = (address: string): void =>
    stage.show(
      'This address belongs to another ID',
      step(1, 3, 'email'),
      paragraph(bold(address), ' already has its one Coasys ID.'),
      actions(
        toRestore('I already have an ID', 'main'),
        button('Use another address', () => showEmail()),
      ),
    );

  const showWords = (token: string): void => {
    const list = node('ol', '', 'words');
    list.append(...words.map((word) => node('li', word)));
    stage.show(
      'Write these 12 words on paper',
      step(2, 3, 'your 12 words'),
      paragraph('Only they bring your ID back if you lose this phone. We show them once.'),
      list,
      quiet('Keep them secret. Don’t photograph or send them.'),
      actions(button('I wrote them down', () => showCheck(token), 'main')),
    );
  };

  const paper = new PaperCheck(words, deps.pickPlaces);
  /** Three places of the paper: only it says which of the offered words stands there. */
  const showCheck = (token: string, error?: string): void => {
    const picked = new Map<number, string>();
    const groups = paper.ask().map(({ place, offered }) => {
      const group = node('div', '', 'pick');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', `Word ${place + 1}`);
      const options = node('div');
      for (const word of offered) {
        const option = node('button', word);
        option.type = 'button';
        option.setAttribute('aria-pressed', 'false');
        option.addEventListener('click', () => {
          picked.set(place, word);
          for (const each of options.children) each.setAttribute('aria-pressed', String(each === option));
        });
        options.append(option);
      }
      group.append(node('b', `Word ${place + 1}`), options);
      return group;
    });
    const check = async (): Promise<void> => {
      if (!paper.right(picked)) {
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
      paragraph('Tap the right word for each number.'),
      ...(error ? [problem(error)] : []),
      ...groups,
      actions(
        button('Done', check, 'main'),
        button('Show the words again', () => showWords(token), 'txt'),
      ),
    );
  };

  const publish = async (token: string): Promise<void> => {
    // Another tab may have got one meanwhile: a second ID could not be kept here.
    if (await already()) return wipe();
    stage.wait('Creating your ID');
    try {
      await store.appendEvents(log.scid, log.events, token);
    } catch (failure) {
      if (failure instanceof StoreRefused && failure.error === 'vouch') {
        // The email check is good for a short time only, and writing on paper takes as long as it takes.
        return showEmail('The email check ran out. Do it once more. Your words stay the same.');
      }
      stage.show(
        'Could not create your ID',
        problem(reasonOf(failure)),
        actions(button('Try again', () => publish(token), 'main')),
      );
      return;
    }
    try {
      if (over) throw new Error('the page was left');
      await sealMaster(vault, log.scid, log.master);
    } catch {
      stage.show(
        'Your ID exists, but not here',
        problem('This browser could not keep its key.'),
        actions(linkTo('Bring my ID back', '/restore', 'main')),
      );
      return;
    }
    window.removeEventListener('pagehide', wipe);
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
      quiet('If this browser is cleared, your 12 words bring it back.'),
      ...(listed ? [] : [paragraph('Your list of devices is not saved yet. That happens on your next visit.')]),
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
