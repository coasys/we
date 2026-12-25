/**
 * The identity window's life, as the Tauri app's `identity_open` runs it (`apps/we-tauri/src-tauri/src/
 * commands/identity.rs`).
 *
 * The main window may open the window on a step, read public custody state (which takes no step),
 * and, around its own unlink of this computer, ask custody to delete the master key left behind.
 * It may also read the credentials of the private record and hand custody the sealed text of a vouch
 * message to keep (`credentials`, `keepCredential`; custody answers `busy` while a step is open).
 * Nothing else.
 * The identity window runs that step and no other, against the custody sidecar. One window at a
 * time: asking again focuses the one open and starts nothing. Closing the window ends the step: an
 * unfinished one is cancelled in custody, and the main window hears how it ended — never a screen.
 *
 * The window itself is made by `openWindow({ onClosed })` (`main.js`), so this file holds no Electron.
 */

import { relative, resolve, sep } from 'path';

/**
 * Where the window's bundle is served from: a scheme of its own (registered in `main.js`), so the
 * window shares an origin, storage and session with nothing else, the app included.
 */
export const IDENTITY_SCHEME = 'we-identity';
export const IDENTITY_PAGE = `${IDENTITY_SCHEME}://window/index.html`;

/** Whether the identity window may show `url`: its own page and nothing else. */
export function isIdentityPage(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}` === IDENTITY_PAGE && !parsed.search;
  } catch {
    return false;
  }
}

/**
 * The file in the bundle folder `dir` that `url` names on the identity scheme, or null for anything
 * outside it.
 */
export function identityFile(url, dir) {
  let parsed, path;
  try {
    parsed = new URL(url);
    path = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
  if (parsed.protocol !== `${IDENTITY_SCHEME}:` || parsed.host !== 'window') return null;
  const file = resolve(dir, `.${path}`);
  const inside = relative(dir, file);
  if (!inside || inside.startsWith('..') || inside.split(sep).includes('..')) return null;
  return file;
}

/** The steps the main window may ask for, as `ad4m_custody::IdentityStep` reads them. */
function isIdentityStep(step) {
  if (PLAIN_STEPS.has(step?.kind)) return true;
  if (step?.kind === 'answer-request') return typeof step.id === 'string';
  if (step?.kind === 'add-cloud-device') return isCloudHost(step.host);
  if (step?.kind === 'cancel-pending') return typeof step.id === 'string' && step.id !== '';
  return (
    (step?.kind === 'unlink' || step?.kind === 'revoke' || step?.kind === 'rename') && typeof step.keyId === 'string'
  );
}

/** The host an `add-cloud-device` step names: Coasys cloud, or an address the person typed. */
function isCloudHost(host) {
  return host?.kind === 'coasys' || (host?.kind === 'address' && typeof host.url === 'string');
}

/** The steps that name nothing but their kind. */
const PLAIN_STEPS = new Set([
  'create',
  'add-device',
  'scan-device',
  'show-code',
  'take-master',
  'ask-master',
  'retry-send',
  'rotate-master',
  'restore',
  'remove-master',
  'add-bot',
  'choose-guardians',
  'approve-recovery',
  'recover-with-guardians',
  // Not a step of the custody service: the window takes the code and the service keeps the share.
  'accept-share',
]);

/** The step that is the window's own: it starts no step of the custody service. */
const SHARE_STEP = 'accept-share';

/**
 * `custody()` is the running sidecar's client, or null; it changes when the executor restarts.
 * `openWindow({ onClosed })` makes the identity window and calls `onClosed` once it is gone.
 */
export function createIdentity({ custody, openWindow }) {
  /**
   * The open window's run: the window, the step it was opened on and how that step ended. Each
   * call keeps the run it came from, so an answer that arrives after its window closed changes
   * nothing of the next one.
   */
  let run = null;
  /** The cancels still unanswered. The next step asks custody nothing until they are, so none ends it. */
  let ending = null;

  const service = () => {
    const client = custody();
    if (!client) throw new Error('the custody service is not running');
    return client;
  };

  const cancelStep = (client) => {
    const sent = client.call('cancel');
    const settled = Promise.all([ending, sent.catch(() => {})]).then(() => {
      if (ending === settled) ending = null;
    });
    ending = settled;
    return sent;
  };

  /** A request of the step `of` runs, once every cancel before it is answered, and never after its window closed. */
  const ask = async (of, method, params) => {
    while (ending) await ending;
    if (of !== run) throw new Error('the identity window was closed');
    return service().call(method, params);
  };

  /** Hands the window its screen, keeping how the step ended when the screen is its last. */
  const shown = (of, { screen, outcome: ended }) => {
    if (ended && of) of.outcome = ended;
    return screen;
  };

  /**
   * A guardian keeps the share an owner handed over: the code the window sent goes to the custody
   * service's `acceptShare`, which answers with no step open. The code stays between this window and
   * the service; the main window never sees it. A refusal is a sentence the window shows on the same
   * screen.
   */
  const keepShare = async (of, input) => {
    if (input?.kind !== 'share' || typeof input.code !== 'string') throw new Error('not a share');
    try {
      await ask(of, 'acceptShare', { code: input.code });
    } catch (error) {
      if (of !== run) throw error;
      const message = String(error?.message ?? error);
      if (message === 'the custody service is not running') throw error;
      return shown(of, { screen: { screen: 'enter-share', error: message }, outcome: null });
    }
    return shown(of, { screen: { screen: 'share-kept' }, outcome: 'done' });
  };

  /** Closes the window of `of`, never one opened after it. */
  const close = (of) => {
    if (of?.window && !of.window.isDestroyed()) of.window.close();
  };

  return {
    /** The identity window, while one is open. */
    window: () => (run?.window && !run.window.isDestroyed() ? run.window : null),

    async open(asked) {
      if (!isIdentityStep(asked)) throw new Error('not an identity step');
      service();
      if (run?.window && !run.window.isDestroyed()) {
        // The step already in it goes on; this call did not start one.
        run.window.focus();
        return 'cancelled';
      }
      const opened = { step: asked, outcome: null, window: null };
      run = opened;
      return new Promise((resolve) => {
        opened.window = openWindow({
          onClosed: () => {
            if (run === opened) run = null;
            const ended = opened.outcome ?? 'cancelled';
            if (ended === 'cancelled') {
              const client = custody();
              if (client) cancelStep(client).catch(() => {});
            }
            resolve(ended);
          },
        });
      });
    },

    publicState: async () => service().call('publicState'),

    forgetUnlinked: async () => service().call('forgetUnlinked'),

    /** The credentials of the private record (`credentials`): opens no window; custody refuses with a step open. */
    credentials: async () => service().call('credentials'),

    /** Writes the credential a sealed vouch message holds to the record (`keepCredential`). */
    keepCredential: async (sealed) => {
      if (typeof sealed !== 'string' || !sealed.trim()) throw new Error('not a sealed credential');
      return service().call('keepCredential', { sealed });
    },

    /** Starts the step the main window opened this window for. The window cannot choose another. */
    async start() {
      const of = run;
      if (!of) throw new Error('no step was asked for');
      if (of.step.kind === SHARE_STEP)
        return shown(of, { screen: { screen: 'enter-share', error: null }, outcome: null });
      return shown(of, await ask(of, 'start', { step: of.step }));
    },

    async step(input) {
      const of = run;
      if (of?.step.kind === SHARE_STEP) return keepShare(of, input);
      return shown(of, await ask(of, 'step', { input }));
    },

    /**
     * Cancels the step and closes the window, once custody says the step ended (`null`). A step that
     * could not be ended (a new device that had already joined, a cancel the executor did not
     * confirm) answers the screen to show instead, and the window stays.
     */
    async cancel() {
      const of = run;
      const instead = await cancelStep(service());
      if (instead) return shown(of, instead);
      close(of);
      return null;
    },

    /** Closes the window after the step's last screen. */
    async finish() {
      close(run);
    },
  };
}
