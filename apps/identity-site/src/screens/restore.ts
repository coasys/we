import { masterEntropyFromWords } from '@coasys/identity-wasm';

import { shownAddress, within } from '../hosts';
import {
  actions,
  bold,
  button,
  caution,
  choices,
  field,
  form,
  items,
  linkTo,
  node,
  paragraph,
  problem,
  quiet,
  reasonOf,
  type Stage,
  why,
} from '../look/parts';
import { RecordClosed, type RecordHost, shownName } from '../record';
import { ChangeRefused, type KnownDevice, Words, type WordsDeps } from '../rotation';
import { TimeLimit, TimeUp } from '../timeLimit';
import { ready } from '../wasm';
import type { GoOn } from './create';

/** Why the person gives their 12 words: `list` opens the list of devices, `change` changes the key. */
export type RestoreFor = 'restore' | 'list' | 'change';

export interface RestoreDeps extends WordsDeps {
  stage: Stage;
  wants?: RestoreFor;
  goOn?: GoOn;
}

/** Reading and sealing the list again is a few calls to the store. */
const LIST_MS = 30_000;

/** The words as the wasm wants them: lower case, split on any white space. */
export const wordsOf = (text: string): string[] => text.trim().toLowerCase().split(/\s+/).filter(Boolean);

const TITLES: Record<RestoreFor, string> = {
  restore: 'Type your 12 words',
  list: 'Open your list with your 12 words',
  change: 'Change your key with your 12 words',
};

/**
 * The restore page: the 12 words find the identity and prove it. Then the person says what happened to the old
 * phone. Lost: they pick what stays, and the master key changes, which locks out the rest. Still there: the
 * current key is put in this browser and the log does not change. Either way the words also open the list of
 * devices. They are in memory while the person decides, and wiped at every end.
 */
export async function runRestore(deps: RestoreDeps): Promise<void> {
  const { stage, vault } = deps;
  const wants = deps.wants ?? 'restore';
  await ready();

  /** Runs from the first letter of the words until they are wiped. */
  let limit: TimeLimit | undefined;

  /**
   * Shows a screen and waits for one of its buttons, or throws `TimeUp`. The limit ends questions only: a step that is
   * running, such as the change of the key, goes on to its end, which each of its calls to the store limits.
   */
  const ask = <T>(screen: (answer: (value: T) => void) => void) =>
    new Promise<T>((resolve, reject) => {
      limit?.then(() => reject(new TimeUp()));
      if (!limit?.over) screen(resolve);
    }).finally(() => limit?.then(() => undefined));

  const askWords = (error?: string): void => {
    limit?.stop();
    limit = undefined;
    const words = field('12 words', { multiline: true });
    const count = node('p', '0 of 12 words', 'muted small');
    count.setAttribute('aria-live', 'polite');
    words.input.addEventListener('input', () => {
      count.textContent = `${wordsOf(words.input.value).length} of 12 words`;
      limit ??= new TimeLimit();
      limit.then(() => {
        words.input.value = '';
        askWords(new TimeUp().message);
      });
    });
    stage.show(
      TITLES[wants],
      paragraph('From your paper, in the same order.'),
      ...(error ? [problem(error)] : []),
      form(wants === 'restore' ? 'Bring my ID back' : 'Continue', () => take(words.input), words.label, count),
      caution('Only on your own phone. We never ask for them in a message.'),
    );
    if (error) words.input.focus();
  };

  const take = async (input: HTMLInputElement | HTMLTextAreaElement): Promise<void> => {
    const typed = wordsOf(input.value);
    // Every answer below shows a new field; the words do not stay in the old one.
    input.value = '';
    if (typed.length !== 12)
      return askWords(`That is ${typed.length} ${typed.length === 1 ? 'word' : 'words'}. You need all 12.`);
    let entropy: Uint8Array;
    try {
      entropy = masterEntropyFromWords(typed);
    } catch {
      return askWords('These words don’t fit together. Check the spelling and the order.');
    }
    // From here on the limit wipes what the words became.
    limit ??= new TimeLimit();
    limit.then(() => undefined);
    stage.wait('Looking for your ID');
    let words: Words | undefined;
    try {
      words = await Words.open(deps, entropy);
      if (!words) return askWords('No ID has these words.');
      await decide(words);
    } catch (failure) {
      askWords(reasonOf(failure));
    } finally {
      words?.close();
      limit?.stop();
    }
  };

  const decide = async (words: Words): Promise<void> => {
    const here = await vault.load();
    if (here && here.scid !== words.scid && !(await replaces())) return askWords();
    if (wants === 'change') return change(words, false);
    if (wants === 'list' && here?.scid === words.scid) return keep(words);
    if (await isLost()) return change(words, true);
    return keep(words);
  };

  const replaces = () =>
    ask<boolean>((answer) =>
      stage.show(
        'This browser holds another ID',
        caution('It will be replaced. Only its own 12 words bring it back.'),
        actions(
          button('Replace it', () => answer(true), 'danger'),
          button('Stop', () => answer(false)),
        ),
      ),
    );

  const isLost = () =>
    ask<boolean>((answer) =>
      stage.show(
        'Where is your old phone?',
        paragraph('It can still act as you.'),
        actions(
          button('It’s lost or stolen: lock it out', () => answer(true), 'main'),
          button('I still have it: keep both', () => answer(false)),
        ),
        quiet('You removed your ID there yourself? Then nothing has to be locked out: keep both.'),
      ),
    );

  // ---- Restore only.

  const keep = async (words: Words): Promise<void> => {
    stage.wait('Bringing your ID back');
    await words.keep();
    await finish(words, 'Welcome back', []);
  };

  // ---- Lock out what the person does not pick.

  const change = async (words: Words, lost: boolean): Promise<void> => {
    const who = lost ? 'the lost phone' : 'the old key';
    let kept: string[] = [];
    let note: string | undefined;
    for (;;) {
      const own = await words.ownKeyId();
      const known = words.devices.filter((device) => device.keyId !== own);
      const picked = known.length || note ? await whatStays(known, kept, lost, note) : [];
      const choice = {
        keep: [...picked, ...(own ? [own] : [])],
        revoke: known.map((device) => device.keyId).filter((id) => !picked.includes(id)),
      };
      const before = words.listed;
      stage.show(
        'Changing your key',
        paragraph('Keep this page open.'),
        caution(bold(`Until this is done, ${who} can still act as you.`)),
      );
      try {
        await words.change(choice);
      } catch (failure) {
        const { reason } = failure as { reason?: string };
        if (reason !== 'NewDevices') {
          if (await again(failure, who)) {
            await words.look();
            continue;
          }
          return askWords();
        }
        await words.look();
        kept = picked;
        note = 'A device was added while you were choosing. If it is not yours, leave it unticked.';
        continue;
      }
      return finish(
        words,
        lost ? 'The old phone is locked out' : 'Your key is changed',
        changed(choice.revoke.length),
        {
          hosts: before?.hosts.filter((host) => choice.keep.includes(host.keyId)) ?? [],
          // The lost phone could write the list, too.
          doubted: before?.writer !== undefined && !choice.keep.includes(before.writer),
        },
      );
    }
  };

  const again = (failure: unknown, who: string) =>
    ask<boolean>((answer) =>
      stage.show(
        'Your key is not changed yet',
        problem(reasonOf(failure)),
        ...(failure instanceof ChangeRefused ? [] : [caution(`Until this is done, ${who} can still act as you.`)]),
        actions(
          button('Try again', () => answer(true), 'main'),
          button('Stop', () => answer(false), 'txt'),
        ),
      ),
    );

  const whatStays = (known: KnownDevice[], kept: string[], lost: boolean, note?: string) =>
    ask<string[]>((answer) => {
      const list = choices(
        'checkbox',
        'Your devices',
        known.map((device) => ({
          value: device.keyId,
          title: nameOf(device),
          details: [detailOf(device)],
          chosen: kept.includes(device.keyId),
        })),
      );
      stage.show(
        'What do you still have?',
        paragraph('Tick what you have. Everything else is locked out.'),
        ...(note ? [problem(note)] : []),
        list.element,
        ...(lost ? [caution(bold('Leave the lost phone unticked.'), ' It can act as you until you finish.')] : []),
        actions(button('Lock out the rest', () => answer(list.chosen()), 'main')),
      );
    });

  const changed = (out: number): HTMLElement[] => [
    paragraph(
      out
        ? `${out === 1 ? 'One device' : `${out} devices`} no longer ${out === 1 ? 'counts' : 'count'} as you. Your 12 words stay the same.`
        : 'Only this browser holds the new key. Your 12 words stay the same.',
    ),
    why('Apps there can take several minutes to sign out.'),
  ];

  // ---- The end of both.

  const finish = async (
    words: Words,
    title: string,
    said: HTMLElement[],
    check?: { hosts: RecordHost[]; doubted: boolean },
  ): Promise<void> => {
    stage.wait('Opening your list of devices');
    let trouble: unknown;
    for (let startOver = false; ;) {
      try {
        await within(LIST_MS, words.saveList(startOver));
        trouble = undefined;
      } catch (failure) {
        trouble = failure;
        if (failure instanceof RecordClosed && !startOver && (await emptyList().catch(() => false))) {
          startOver = true;
          stage.wait('Starting a new list');
          continue;
        }
      }
      break;
    }
    const hosts = check?.hosts ?? [];
    stage.show(
      title,
      ...said,
      ...(hosts.length
        ? [
            node('h2', 'Check these addresses'),
            check?.doubted
              ? caution('A device you locked out wrote this list last. It could have changed an address.')
              : paragraph('Your devices sign in there.'),
            items(
              ...hosts.map(({ name, url }) => ({
                icon: 'server' as const,
                counts: true,
                title: shownName(name),
                details: [shownAddress(url)],
              })),
            ),
          ]
        : []),
      ...(trouble ? [problem('Your list of devices did not open. Type your 12 words once more to try again.')] : []),
      actions(
        ...(trouble ? [button('Type the words', () => askWords())] : []),
        deps.goOn ? button(deps.goOn.text, deps.goOn.go, 'main') : linkTo('See my ID', '/me', 'main'),
      ),
    );
  };

  const emptyList = () =>
    ask<boolean>((answer) =>
      stage.show(
        'Your list does not open',
        paragraph('Your 12 words do not open the names and addresses of your devices.'),
        caution('In a new list all names and addresses are lost. Your devices stay.'),
        actions(
          button('Start a new list', () => answer(true), 'danger'),
          button('Leave it for now', () => answer(false)),
        ),
      ),
    );

  askWords();
}

const KINDS: Record<KnownDevice['life'], string> = { device: 'An app or a host', browser: 'A browser', bot: 'A bot' };
const nameOf = (device: KnownDevice): string =>
  shownName(device.name ?? '') || `${KINDS[device.life]} (${device.keyId})`;
const detailOf = (device: KnownDevice): string => `${KINDS[device.life]}, line ${device.added} of your log`;
