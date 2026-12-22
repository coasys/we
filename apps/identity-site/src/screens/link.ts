import {
  type BrowserKeyVault,
  forget,
  keysSupported,
  type LinkedKey,
  type LinkStatus,
  linkStatus,
} from '../browserKey';
import { LinkEnded, type LinkRun, runLink } from '../link';
import {
  actions,
  beside,
  bold,
  button,
  identity,
  linkTo,
  node,
  paragraph,
  type Piece,
  problem,
  quiet,
  reasonOf,
  type Stage,
  status,
  why,
} from '../look/parts';
import type { MasterVault } from '../masterVault';
import type { StoreClient } from '../store';
import { qrImage } from './computer';

export interface LinkPageDeps {
  stage: Stage;
  masterVault: Pick<MasterVault, 'load'>;
  vault: BrowserKeyVault;
  store: StoreClient;
  hint: string;
  origin: string;
  /** Goes on with what the person came for, once this browser is linked. Absent: the page says it is done. */
  onLinked?: () => void;
  /** The link flow; the default is the real one. */
  run?: (run: LinkRun) => Promise<LinkedKey>;
}

const REMOVED = 'This browser was removed from your ID.';

/**
 * `/link`, the computer's side: a QR code, the identity it would join, the code to type on the phone, and
 * how it ended. The page keeps nothing of a link that did not finish: a reload starts a new one.
 */
export async function runLinkPage(deps: LinkPageDeps): Promise<void> {
  const { stage, vault, store } = deps;

  if (await deps.masterVault.load()) {
    stage.show(
      'Your ID is already here',
      paragraph('This browser holds your key, so it needs no link. You can add another computer from it.'),
      actions(linkTo('Add a computer', '/d', 'main'), linkTo('My ID', '/me')),
    );
    return;
  }
  if (!(await keysSupported())) {
    stage.show('This browser is too old', paragraph('It cannot keep a key safely. Update it, or use another one.'));
    return;
  }

  const check = async (): Promise<void> => {
    let found: LinkStatus;
    try {
      found = await linkStatus(vault, store);
    } catch (failure) {
      stage.show(
        'Could not check this browser',
        problem(reasonOf(failure)),
        actions(button('Try again', () => check(), 'main')),
      );
      return;
    }
    if (found.state === 'linked') showLinked(found.key);
    else await start(found.state === 'removed' ? REMOVED : undefined);
  };

  const showLinked = (key: LinkedKey, fresh = false): void => {
    if (fresh && deps.onLinked) return deps.onLinked();
    stage.show(
      'This computer is linked',
      paragraph('It counts as you and can sign in to apps. If you lose it, remove it on your phone.'),
      identity(key.scid),
      actions(
        linkTo('My ID', '/me', 'main'),
        button('Unlink this computer', () => unlink(key), 'txt'),
      ),
    );
  };

  const unlink = async (key: LinkedKey): Promise<void> => {
    await forget(vault, key.signMultikey);
    showUnlinked(stage, () => void start());
  };

  const start = async (note?: string): Promise<void> => {
    const stop = new AbortController();
    const cancel = button(
      'Cancel',
      () => {
        stop.abort();
        ended('cancelled');
      },
      'txt',
    );
    try {
      const key = await (deps.run ?? runLink)({
        store,
        vault,
        hint: deps.hint,
        origin: deps.origin,
        signal: stop.signal,
        onCode: (link) => {
          if (stop.signal.aborted) return;
          const ways = node('ol');
          ways.append(
            line('Open ', bold('coasys.id'), ' on your phone.'),
            line('Tap ', bold('Add a computer'), '.'),
            line('Scan this code.'),
          );
          stage.show(
            'Link this computer',
            beside(
              qrImage(link, 'QR code to scan with your phone', 'L'),
              ...(note ? [problem(note)] : []),
              ways,
              why(
                'This computer gets a key of its own. It can sign in as you. It cannot add devices or change your ID.',
              ),
              ...(deps.onLinked ? [quiet('No ID yet? Scan the same code. Your phone helps you create one.')] : []),
              status('Waiting for your phone…'),
              actions(cancel),
            ),
          );
        },
        onIdentity: (scid) =>
          new Promise((resolve) => {
            stop.signal.addEventListener('abort', () => resolve(false), { once: true });
            stage.show(
              'Is this your ID?',
              paragraph('This computer will join the ID below. Your phone must show the same one.'),
              identity(scid),
              actions(
                button('Yes, it is mine', () => resolve(true), 'main'),
                button('No', () => {
                  stop.abort();
                  ended('cancelled');
                }),
              ),
            );
          }),
        onMatch: (code) => {
          if (stop.signal.aborted) return;
          stage.show(
            'Type this code on your phone',
            node('p', code, 'match'),
            paragraph('Only on your own phone. Do not read it out to anyone.'),
            status('Waiting for your phone…'),
            actions(cancel),
          );
        },
      });
      showLinked(key, true);
    } catch (failure) {
      // The person's own Cancel has shown its screen, and may have started a new link since.
      if (stop.signal.aborted) return;
      if (failure instanceof LinkEnded) ended(failure.end);
      else
        stage.show(
          'Could not link',
          problem(reasonOf(failure)),
          actions(button('Try again', () => void start(), 'main')),
        );
    }
  };

  const ended = (end: LinkEnded['end']): void => {
    const [title, text] = {
      expired: ['This code ran out', 'A code works for a few minutes.'],
      refused: ['Your phone did not approve', 'The code was wrong, or the link was cancelled on the phone.'],
      cancelled: ['Linking cancelled', 'This computer was not linked.'],
      'app-offer': [
        'This link is for an app',
        'Your phone offered this browser the rights of an app, which a web page must not have. This computer was not linked. On your phone, open coasys.id and scan a new code there.',
      ],
      ended: ['The link ended', 'This computer was not linked.'],
    }[end];
    stage.show(title, paragraph(text), actions(button('Show a new code', () => void start(), 'main')));
  };

  await check();
}

const line = (...pieces: Piece[]): HTMLLIElement => {
  const element = node('li');
  element.append(...pieces);
  return element;
};

/** After the person unlinked this computer. */
export function showUnlinked(stage: Stage, again: () => void): void {
  stage.show(
    'This computer is unlinked',
    paragraph('Its key is erased here. Remove it on your phone too, so that it leaves your list.'),
    actions(button('Link again', again)),
  );
}
