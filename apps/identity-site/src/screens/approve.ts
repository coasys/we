import { isDeviceLink, openBrowserLink, type OpenLink } from '../approveLink';
import { CameraError, scan as scanCamera } from '../camera';
import { LIST_WAIT_MS, SAVE_WAIT_MS, within } from '../hosts';
import type { MasterVault } from '../masterVault';
import { type PhoneRecord, shownName } from '../record';
import type { StoreClient } from '../store';
import { linkTo, node } from '../ui';
import { button, field, paragraph, problem, reasonOf, row, show } from './form';
import { identity } from './link';

export interface ApprovePageDeps {
  root: HTMLElement;
  vault: MasterVault;
  store: StoreClient;
  /** The person's list of devices, which the linked computer reads. */
  record: Pick<PhoneRecord, 'sync' | 'note'>;
  /** The device link this page was opened with (by the phone's camera), taken out of the address. */
  opened?: string;
  /** The camera; the default is the real one. */
  scan?: typeof scanCamera;
}

/** What a linked browser's key is good for: it signs `client: web` statements only. */
const WEB_ONLY = 'This link only signs you in on web pages.';

/** What the person must know before anything is sent. The same words for both ways of scanning. */
const warning = () => [
  paragraph('This signs in ANOTHER computer as you. It stays signed in until you remove it.', 'warning'),
  paragraph(WEB_ONLY),
  paragraph(
    'Continue only if that computer is in front of you and you opened coasys.id on it yourself. If someone sent you a code or a link, stop.',
  ),
];

const reasons: Record<string, string> = {
  WrongCode: 'That was not the code on the computer. Nothing was linked.',
  Expired: 'The code ran out. Nothing was linked.',
  TooLong: 'That code is not valid. Check the clock on both devices.',
  OtherStore: 'That code is from another Coasys site.',
  Malformed: 'That is not a Coasys link code.',
  Gone: 'The link ended. Nothing was linked.',
  AsksForMaster: 'That computer asked for more than a link. Nothing was linked.',
  MasterNotAllowed: 'A web page cannot keep the key that controls your identity. Nothing was linked.',
  NotABrowser:
    'That code is from an app, and this page links only browsers. On the computer, open coasys.id in a browser and scan the code there.',
  NotMaster: 'This phone holds an old key. Restore your identity from your recovery phrase.',
};

const why = (failure: unknown): string => {
  const { reason, code } = (failure ?? {}) as { reason?: string; code?: string };
  return reasons[reason ?? ''] ?? reasons[code ?? ''] ?? reasonOf(failure);
};

/**
 * `/d`, the phone's side. The code comes from the camera only: the page has no field to paste a link into,
 * and a link the phone's own camera opened gets the same warning and does nothing before the person goes on.
 */
export async function runApprovePage(deps: ApprovePageDeps): Promise<void> {
  const { root, vault, store, record } = deps;

  if (!(await vault.load())) {
    show(
      root,
      'No identity on this device',
      paragraph('Open this page on the phone that holds your identity.'),
      row(linkTo('Restore an identity', '/restore')),
    );
    return;
  }

  const intro = (): void =>
    show(
      root,
      'Link a computer',
      ...warning(),
      paragraph('On the computer, open coasys.id and press “Link this computer”. Then scan the code it shows.'),
      row(
        button('Scan the code', () => void camera(), true),
        linkTo('Your devices', '/browsers'),
      ),
    );

  const fromPhoneCamera = (link: string): void =>
    show(
      root,
      'Link a computer?',
      ...warning(),
      row(
        button('Continue', () => void open(link), true),
        button('Stop', intro),
      ),
    );

  const camera = async (): Promise<void> => {
    const video = node('video', '', 'camera');
    video.setAttribute('aria-label', 'Camera');
    const hint = paragraph('Point the camera at the code on the computer.', 'status');
    let stop: (() => void) | undefined;
    let left = false;
    const leave = () => {
      left = true;
      stop?.();
    };
    show(
      root,
      'Scan the code',
      video,
      hint,
      row(
        button('Cancel', () => {
          leave();
          intro();
        }),
      ),
    );
    try {
      stop = await (deps.scan ?? scanCamera)(video, (text) => {
        if (left) return;
        if (!isDeviceLink(text)) {
          hint.textContent = 'That is not a Coasys link code.';
          return;
        }
        leave();
        void open(text);
      });
      // The person left, or the first picture had the code, while the camera was starting.
      if (left) stop();
    } catch (failure) {
      if (left) return;
      const kind = failure instanceof CameraError ? failure.problem : 'failed';
      show(
        root,
        'No camera',
        problem(
          {
            denied: 'The camera is blocked. Allow it for this site in your browser settings, then try again.',
            none: 'This device has no camera this page can use.',
            failed: 'The camera did not start. Close other apps that use it, then try again.',
          }[kind],
        ),
        row(button('Try again', () => void camera(), true)),
      );
    }
  };

  const open = async (text: string): Promise<void> => {
    show(root, 'Linking', paragraph('This takes a moment.'));
    let link: OpenLink;
    // What an earlier visit left undone goes first: it may add this browser's own key to the log.
    await within(SAVE_WAIT_MS, record.sync()).catch(() => undefined);
    try {
      link = await openBrowserLink({ vault, store }, text);
    } catch (failure) {
      failed(failure);
      return;
    }
    const stop = new AbortController();
    const cancel = button('Cancel', () => {
      stop.abort();
      void end(link);
    });
    show(
      root,
      'Check the computer',
      paragraph('The computer now shows an identity. It must be this one:'),
      identity(link.scid),
      paragraph('If it is the same, say yes on the computer.'),
      paragraph('Waiting for the computer…', 'status'),
      row(cancel),
    );
    try {
      const { hint, deviceKey } = await link.claimed(stop.signal);
      askCode(link, deviceKey, shownName(hint ?? '') || 'A browser', cancel);
    } catch (failure) {
      if (stop.signal.aborted) return;
      await link.cancel().catch(() => undefined);
      failed(failure);
    }
  };

  const askCode = (link: OpenLink, deviceKey: string, name: string, cancel: HTMLElement): void => {
    const code = field('Code on the computer');
    code.input.autocapitalize = 'characters';
    code.input.className = 'typed';
    code.input.maxLength = 12;
    const approve = async (): Promise<void> => {
      if (!code.input.value.trim()) {
        code.input.focus();
        return;
      }
      const typed = code.input.value;
      show(root, 'Linking', paragraph('This takes a moment.'));
      await finish(link, deviceKey, name, typed);
    };
    show(
      root,
      'Type the code',
      paragraph('Type the code that the computer in front of you shows. You have one try.'),
      paragraph(`The computer calls itself “${name}”.`),
      paragraph(WEB_ONLY),
      code.label,
      row(
        button('Link this computer', () => void approve(), true),
        cancel,
      ),
    );
    code.input.focus();
  };

  const finish = async (link: OpenLink, deviceKey: string, name: string, typed: string): Promise<void> => {
    try {
      await link.approve(typed);
    } catch (failure) {
      // A plain `{code, reason}` is the core's refusal: the link is over. An `Error` is a lost call to the store.
      if (!(failure instanceof Error)) {
        failed(failure);
        return;
      }
      show(
        root,
        'Could not save the link',
        problem(reasonOf(failure)),
        row(
          button('Try again', () => void finish(link, deviceKey, name, typed), true),
          button('Cancel', () => void end(link)),
        ),
      );
      return;
    }
    await share(deviceKey, name);
  };

  /** Seals the list again, so that the linked computer reads it. The link stands without it. */
  const share = async (deviceKey: string, name: string): Promise<void> => {
    let shared = true;
    try {
      await record.note(deviceKey, { type: 'browser', name });
      await within(LIST_WAIT_MS, record.sync());
    } catch {
      shared = false;
    }
    show(
      root,
      'Computer linked',
      paragraph(
        shared
          ? 'It can now sign in as you, and it sees your hosts by name. If you lose it, remove it here.'
          : 'It can now sign in as you. If you lose it, remove it here.',
      ),
      ...(shared ? [] : [problem('Your list of hosts did not reach it yet.')]),
      row(
        ...(shared ? [] : [button('Send the list again', () => void share(deviceKey, name), true)]),
        linkTo('Your devices', '/browsers'),
      ),
    );
  };

  const end = async (link: OpenLink): Promise<void> => {
    show(
      root,
      'Linking cancelled',
      paragraph('Nothing was linked.'),
      row(button('Scan again', () => void camera(), true)),
    );
    await link.cancel().catch(() => undefined);
  };

  const failed = (failure: unknown): void =>
    show(root, 'Not linked', problem(why(failure)), row(button('Scan again', () => void camera(), true)));

  if (deps.opened !== undefined) {
    if (isDeviceLink(deps.opened)) fromPhoneCamera(deps.opened);
    else failed({ reason: 'Malformed' });
  } else intro();
}
