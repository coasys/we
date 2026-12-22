import { liveKeys, removeKey } from '../browsers';
import { eraseIdentity, heldId, type Kept } from '../erase';
import { within } from '../hosts';
import {
  actions,
  button,
  caution,
  choices,
  linkTo,
  paragraph,
  problem,
  quiet,
  reasonOf,
  type Stage,
} from '../look/parts';
import type { PhoneRecord } from '../record';
import type { StoreClient } from '../store';
import { showUnlinked } from './link';

export interface RemoveDeps extends Kept {
  stage: Stage;
  store: StoreClient;
  record: Pick<PhoneRecord, 'ownKey'>;
  /** The way back: the person keeps the ID. */
  onKeep: () => void;
  /** Told once it is erased, for the other tabs. */
  onRemoved: () => void;
}

/** How long the store may take to end this browser's own entry. Without it the removal goes on. */
const REVOKE_MS = 8_000;

/** What became of this browser's entry in the person's list. */
type Entry = 'ended' | 'left' | 'none';

/**
 * Takes the person's ID out of this browser. The ID itself lives on: nothing is erased at the store. It takes two
 * steps, because the 12 words may be the only way back: what it means, then a yes to having the words.
 */
export async function runRemove(deps: RemoveDeps): Promise<void> {
  const { stage, vault, store, record } = deps;
  const scid = await heldId(deps);
  if (!scid) return window.location.assign('/');
  const phone = !!(await vault.load()) || !!(await vault.next());

  const meaning = (): void =>
    stage.show(
      'Remove this ID from this phone?',
      paragraph('This erases the key in this browser. Your ID lives on.'),
      caution('If no other place holds your key, only your 12 words bring it back.'),
      actions(button('Go on', confirm, 'danger'), button('Keep it', deps.onKeep)),
    );

  const confirm = async (error?: string): Promise<void> => {
    const own = (await vault.load()) && (await record.ownKey());
    const sure = choices('checkbox', 'Before you go on', [
      { value: 'words', title: 'I have them, or I don’t need this ID any more' },
      ...(own ? [{ value: 'entry', title: 'Take this phone off my list of devices too', chosen: true }] : []),
    ]);
    const go = async (): Promise<void> => {
      const said = sure.chosen();
      if (!said.includes('words'))
        return confirm('Tick the first line to go on. Without your words you can lose this ID.');
      stage.wait('Removing');
      await erase(own ? (said.includes('entry') ? await endEntry(own) : 'left') : 'none');
    };
    stage.show(
      'Do you have your 12 words?',
      quiet('We can’t show them again or replace them.'),
      ...(error ? [problem(error)] : []),
      sure.element,
      actions(button('Remove this ID', go, 'danger'), button('Keep it', deps.onKeep)),
    );
  };

  /** Ends this browser's own entry in the key log, while the key that can is still here. It may fail: offline, say. */
  const endEntry = async (sign: string): Promise<Entry> => {
    try {
      const entry = (await within(REVOKE_MS, liveKeys(store, scid))).find((key) => key.sign === sign);
      if (!entry) return 'none';
      await within(REVOKE_MS, removeKey({ vault, store }, scid, entry.id));
      return 'ended';
    } catch {
      return 'left';
    }
  };

  const erase = async (entry: Entry): Promise<void> => {
    try {
      await eraseIdentity(deps, scid);
    } catch (failure) {
      stage.show(
        'Could not remove it',
        problem(reasonOf(failure)),
        actions(
          button('Try again', () => erase(entry), 'main'),
          button('Back', deps.onKeep),
        ),
      );
      return;
    }
    deps.onRemoved();
    if (!phone) return showUnlinked(stage, () => window.location.assign('/link'));
    stage.show(
      'Removed from this phone',
      ...(entry === 'left'
        ? [caution('This phone stays in your list until you remove it on another device that holds your key.')]
        : []),
      actions(linkTo('Create an ID', '/create', 'main'), linkTo('I already have one', '/restore')),
    );
  };

  if (phone) return meaning();
  stage.show(
    'Unlink this computer?',
    paragraph('It can no longer sign in as you.'),
    actions(
      button('Unlink it', () => erase('left'), 'danger'),
      button('Keep it', deps.onKeep),
    ),
  );
}
