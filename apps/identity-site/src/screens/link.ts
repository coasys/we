import { type BrowserKeyVault, keysSupported, type LinkedKey, type LinkStatus, linkStatus } from '../browserKey';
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
import { qrImage, USE_HERE } from './computer';
import { DIFFERENT, REMOVE } from './resume';

export interface LinkPageDeps {
  stage: Stage;
  masterVault: Pick<MasterVault, 'load'>;
  vault: BrowserKeyVault;
  store: StoreClient;
  hint: string;
  origin: string;
  /** Erases this browser's key and what it kept with it. */
  unlink: (key: LinkedKey) => Promise<void>;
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
      paragraph('This browser needs no link.'),
      actions(linkTo('Add a browser', '/d', 'main'), linkTo('My ID', '/me'), linkTo(DIFFERENT, REMOVE, 'txt')),
    );
    return;
  }
  if (!(await keysSupported())) {
    stage.show('This browser is too old', paragraph('Update it, or use another one.'));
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
      'This browser is linked',
      paragraph('If you lose this computer, remove the browser on your phone.'),
      identity(key.scid),
      actions(
        linkTo('My ID', '/me', 'main'),
        button('Unlink this browser', () => unlink(key), 'txt'),
      ),
    );
  };

  const unlink = async (key: LinkedKey): Promise<void> => {
    await deps.unlink(key);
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
            line('Tap ', bold('Add a browser'), '.'),
            line('Scan this code.'),
          );
          stage.show(
            'Use your ID in this browser',
            beside(
              qrImage(link, 'QR code to scan with your phone', 'L'),
              ...(note ? [problem(note)] : []),
              ways,
              why(
                'This browser gets a key of its own to sign in as you. Your main key stays on your phone. You can remove the browser there at any time.',
              ),
              ...(deps.onLinked ? [quiet('No ID yet? Scan the same code.')] : []),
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
              paragraph('Your phone must show the same one.'),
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
            paragraph('Only on your own phone. Don’t read it out.'),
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
      refused: ['Your phone did not approve', 'The code was wrong, or you cancelled there.'],
      cancelled: ['Linking cancelled', 'This browser was not linked.'],
      'app-offer': [
        'This link is for an app',
        'A web page must not have the rights of an app. This browser was not linked. Open coasys.id on your phone and scan a new code.',
      ],
      ended: ['The link ended', 'This browser was not linked.'],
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

/** After the person unlinked this browser. */
export function showUnlinked(stage: Stage, again: () => void): void {
  stage.show(
    'This browser is unlinked',
    paragraph('Remove it on your phone too.'),
    actions(button(USE_HERE, again), linkTo(DIFFERENT, '/', 'txt')),
  );
}
