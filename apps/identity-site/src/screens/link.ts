import {
  type BrowserKeyVault,
  forget,
  keysSupported,
  type LinkedKey,
  type LinkStatus,
  linkStatus,
} from '../browserKey';
import { idGroups, LinkEnded, type LinkRun, runLink } from '../link';
import type { MasterVault } from '../masterVault';
import { qrDataUri } from '../qr';
import type { StoreClient } from '../store';
import { linkTo, node } from '../ui';
import { button, paragraph, problem, reasonOf, row, show } from './form';

export interface LinkPageDeps {
  root: HTMLElement;
  masterVault: Pick<MasterVault, 'load'>;
  vault: BrowserKeyVault;
  store: StoreClient;
  hint: string;
  origin: string;
  /** The link flow; the default is the real one. */
  run?: (run: LinkRun) => Promise<LinkedKey>;
}

const NOTES: Partial<Record<LinkStatus['state'], string>> = {
  removed: 'This browser was removed from your identity.',
};

/**
 * `/link`, the computer's side: a QR code, the identity it would join, the code to type on the phone, and
 * how it ended. The page keeps nothing of a link that did not finish: a reload starts a new one.
 */
export async function runLinkPage(deps: LinkPageDeps): Promise<void> {
  const { root, vault, store } = deps;

  if (await deps.masterVault.load()) {
    show(
      root,
      'Your identity is here',
      paragraph('This browser holds your identity, so it does not need a link. You can link another computer from it.'),
      row(linkTo('Link a computer', '/d', true), linkTo('Your devices', '/browsers')),
    );
    return;
  }
  if (!(await keysSupported())) {
    show(root, 'This browser is too old', paragraph('It cannot keep a key safely. Update it, or use another one.'));
    return;
  }

  const check = async (): Promise<void> => {
    let status: LinkStatus;
    try {
      status = await linkStatus(vault, store);
    } catch (failure) {
      show(
        root,
        'Could not check this browser',
        problem(reasonOf(failure)),
        row(button('Try again', () => void check(), true)),
      );
      return;
    }
    if (status.state === 'linked') showLinked(status.key);
    else await start(NOTES[status.state]);
  };

  const showLinked = (key: LinkedKey, fresh = false): void => {
    show(
      root,
      'This browser is linked',
      paragraph(fresh ? 'Go back to the app and connect again.' : 'You can sign in to apps from this browser.'),
      identity(key.scid),
      row(button('Unlink', () => void unlink(key))),
    );
  };

  const unlink = async (key: LinkedKey): Promise<void> => {
    await forget(vault, key.signMultikey);
    show(
      root,
      'This browser is unlinked',
      paragraph('Its key is erased. You can also remove it from the list on your phone.'),
      row(button('Link again', () => void start(), true)),
    );
  };

  const start = async (note?: string): Promise<void> => {
    const stop = new AbortController();
    const cancel = button('Cancel', () => {
      stop.abort();
      ended('cancelled');
    });
    try {
      const key = await (deps.run ?? runLink)({
        store,
        vault,
        hint: deps.hint,
        origin: deps.origin,
        signal: stop.signal,
        onCode: (link) => {
          if (stop.signal.aborted) return;
          show(
            root,
            'Link this browser',
            ...(note ? [paragraph(note)] : []),
            paragraph('On your phone, open coasys.id and press “Link a computer”. Then scan this code.'),
            codeImage(link),
            paragraph('Waiting for your phone…', 'status'),
            row(cancel),
          );
        },
        onIdentity: (scid) =>
          new Promise((resolve) => {
            stop.signal.addEventListener('abort', () => resolve(false), { once: true });
            show(
              root,
              'Is this your identity?',
              paragraph('This browser will join the identity below. Check that your phone shows the same one.'),
              identity(scid),
              row(
                button('Yes, it is mine', () => resolve(true), true),
                button('No', () => {
                  stop.abort();
                  ended('cancelled');
                }),
              ),
            );
          }),
        onMatch: (code) => {
          if (stop.signal.aborted) return;
          show(
            root,
            'Type this code on your phone',
            paragraph(code, 'code match'),
            paragraph('Type it only on your own phone. Do not read it out to anyone.'),
            paragraph('Waiting for your phone…', 'status'),
            row(cancel),
          );
        },
      });
      showLinked(key, true);
    } catch (failure) {
      // The person's own Cancel has shown its screen, and may have started a new link since.
      if (stop.signal.aborted) return;
      if (failure instanceof LinkEnded) ended(failure.end);
      else show(root, 'Could not link', problem(reasonOf(failure)), row(button('Try again', () => void start(), true)));
    }
  };

  const ended = (end: LinkEnded['end']): void => {
    const [title, text] = {
      expired: ['This code ran out', 'A code works for a few minutes.'],
      refused: ['Your phone did not approve', 'The code was wrong, or the link was cancelled on the phone.'],
      cancelled: ['Linking cancelled', 'This browser was not linked.'],
      'app-offer': [
        'This link is for an app',
        'Your phone offered this browser the rights of an app, which a web page must not have. This browser was not linked. On your phone, open coasys.id and scan a new code there.',
      ],
      ended: ['The link ended', 'This browser was not linked.'],
    }[end];
    show(root, title, paragraph(text), row(button('Show a new code', () => void start(), true)));
  };

  await check();
}

/** The device link as a QR code, drawn large: it holds far more than an address. */
function codeImage(link: string): HTMLElement {
  const image = node('img', '', 'qr large');
  image.alt = 'QR code to scan with your phone';
  image.src = qrDataUri(link, 'L');
  return image;
}

/** An identity's id, in groups that a person can compare. */
export const identity = (scid: string): HTMLElement => paragraph(idGroups(scid), 'identity');
