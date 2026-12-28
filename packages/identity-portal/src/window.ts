/**
 * The identity window: its own bundle and the only page that may run an identity flow, in the Tauri
 * app and the Electron app alike. It draws the custody service's screens and sends back what the
 * person typed; the custody service, behind the shell's main process, holds every secret and does
 * every signing and network call. Each host gives it an `IdentityTransport` and nothing else.
 *
 * Plain DOM with `textContent` only — no template engine, no `innerHTML` — so the window's CSP can
 * forbid every script but its own and every string sink (`require-trusted-types-for 'script'`).
 * Fields are cleared once their call returns, except the 12 words: a refused phrase stays in its
 * fields so the person corrects the word named, and they are cleared once any other screen comes.
 */
import '@we/tokens/css';
import 'virtual:we-identity-theme.css';
import './identity.css';

import brand from 'virtual:we-identity-brand';

import {
  blankThen,
  canDateRevocation,
  delayLeft,
  deviceMatchActions,
  deviceMatchNote,
  type DeviceNoun,
  heading,
  isLast,
  oneAtATime,
  type PageFrames,
  painted,
  refusedField,
  remaining,
  type Screen,
  screenTurns,
  sinceMs,
  spreadWords,
  type StepInput,
  targetLine,
  vouchedLine,
  wordNumber,
} from './screens';

/**
 * How the window reaches the custody service: the four calls the host's main process answers for
 * this window only. `start` runs the step the main window opened it on; the window cannot choose.
 */
export interface IdentityTransport {
  start(): Promise<Screen>;
  step(input: StepInput): Promise<Screen>;
  /**
   * Ends the step and closes the window: `null`. A step that could not be ended (a new device that had
   * already joined, a cancel the identity service did not confirm) answers the screen to show instead,
   * and the window stays. The window's screen is blank before this is called, and `drawn` resolves
   * once a frame shows it so (never while the page is hidden): the step is ended at once, and only
   * what would show the screen to others (a screenshot) waits for `drawn`.
   */
  cancel(drawn: Promise<void>): Promise<Screen | null>;
  /** Closes the window after the step's last screen. As [`cancel`](IdentityTransport.cancel) for `drawn`. */
  finish(drawn: Promise<void>): Promise<void>;
  /**
   * Reads a QR code with the device's camera: the text of one that starts with `prefix`, or `null`
   * when the person closed the camera. Rejects with why the camera could not be used. Absent where
   * there is none to use (the desktop): the window then offers only the field to paste into.
   */
  scan?(prefix: string): Promise<string | null>;
  /**
   * What this device is, in the words a person reads on the screens that speak of it ("This phone
   * is linked"). Absent means a computer: the desktop windows.
   */
  deviceNoun?: DeviceNoun;
}

let host: IdentityTransport;
let root: HTMLElement;
let offerTimer: number | undefined;
/** The 12 word fields while the words entry is up, so a refusal keeps what was typed. */
let wordFields: HTMLInputElement[] | null = null;
/** The passphrase's first field as last sent, so a refused pair keeps it; cleared once another screen is drawn. */
let keptPassphrase: string | null = null;
/**
 * The "missing since" the person last sent, and for which devices, drawn again when the custody
 * service answers with a screen that revokes the same devices (a wrong passphrase, a refused time,
 * the retry of a revoke a rotation left): a retry without it would revoke from now, and a revocation
 * cannot be redone. Kept under the devices (`devicesKey`) on every screen, a revoke's and a
 * restore's alike, so the retry finds it.
 */
let picked: { key: string; value: string } | undefined;

/** Where a time picked for revoking the device keys `keyIds` is kept: the same set, in any order. */
function devicesKey(keyIds: string[]): string {
  return [...keyIds].sort().join(' ');
}

/**
 * The "missing since" picker, filled with what the person sent last for `key` when it is drawn again.
 * "Leave empty for now" is said only while it starts empty: a filled one is a time to correct.
 */
function sincePicker(key: string): { label: HTMLLabelElement; input: HTMLInputElement } {
  const input = el('input', { type: 'datetime-local' });
  if (picked?.key === key) input.value = picked.value;
  const text = input.value ? 'Missing since' : 'Missing since (leave empty to use now)';
  return { label: el('label', {}, text, input), input };
}

/** The picker's time in ms: `undefined` for now, `null` (after saying so) for a time not finished. */
function pickedSince(input: HTMLInputElement, key: string, again: () => void): number | undefined | null {
  const at = sinceMs(input.value, input.validity.badInput);
  if (at === null) again();
  else picked = { key, value: input.value };
  return at;
}

/** What a time not finished says. */
const HALF_TIME = 'Enter the whole date and time, or clear it to lock out from now.';

/**
 * Names `line` as what is wrong with `input`, or takes that back for `null`. `aria-invalid` is a
 * token, not a boolean attribute: present and empty would mean "true" to some readers and nothing to
 * others, so a refused field says "true" and the others carry none.
 */
function refuse(input: HTMLInputElement, line: HTMLElement | null) {
  if (line) {
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', line.id);
    input.setAttribute('aria-errormessage', line.id);
  } else {
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
    input.removeAttribute('aria-errormessage');
  }
}

/**
 * The error line under a form with a "missing since" picker, set in place. A time not finished is said
 * here and the form is never drawn again for it: a redraw would rebuild every tick, the name and the
 * passphrase from the screen the service sent, and a device the person unticked would be ticked again.
 * The picker is marked invalid, described by the line and focused, until its time is whole or cleared.
 */
function errorSlot(
  input: HTMLInputElement,
  text: string | null,
): { line: HTMLParagraphElement; show: (message: string) => void } {
  const line = el('p', { className: 'error', textContent: text ?? '' });
  line.id = 'since-error';
  line.hidden = !text;
  const recheck = () => {
    if (!input.hasAttribute('aria-invalid') || sinceMs(input.value, input.validity.badInput) === null) return;
    refuse(input, null);
    line.hidden = true;
    line.textContent = '';
  };
  // `keyup` and `blur` too: emptying a half-filled picker changes no value, so no `input` comes.
  for (const event of ['input', 'change', 'keyup', 'blur']) input.addEventListener(event, recheck);
  return {
    line,
    show: (message) => {
      line.textContent = message;
      line.hidden = false;
      refuse(input, line);
      input.focus();
    },
  };
}

/**
 * What a form that revokes shows and sends for "since when": the picker, filled for the devices
 * `drawnFor`, its label (`field`) and error line (`problem`), and `read` for the devices sent. A
 * device that cannot date a revocation has no picker: `problem` is the service's `error` alone, and
 * the time is always now.
 */
function sinceForm(
  drawnFor: string[],
  error: string | null,
): { field: Child[]; problem: Child[]; read: (keyIds: string[]) => number | undefined | null } {
  if (!canDateRevocation(host.deviceNoun ?? 'computer')) {
    return { field: [], problem: errorLine(error), read: () => undefined };
  }
  const since = sincePicker(devicesKey(drawnFor));
  const problem = errorSlot(since.input, error);
  return {
    field: [since.label],
    problem: [problem.line],
    read: (keyIds) => pickedSince(since.input, devicesKey(keyIds), () => problem.show(HALF_TIME)),
  };
}

/**
 * Marked at each screen drawn, each step sent and each cancel: a step's or a wait's answer is drawn
 * only while it holds.
 */
const turn = screenTurns();

type Child = Node | string;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Record<'className' | 'type' | 'textContent' | 'autocomplete' | 'placeholder', string>> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'className') node.className = value;
    else if (key === 'textContent') node.textContent = value;
    else node.setAttribute(key, value);
  }
  for (const child of children) node.append(child);
  return node;
}

/** A button whose handler may be a step: `run` draws its outcome, failures included. */
function button(
  label: string,
  onClick: () => unknown,
  kind: 'primary' | 'primary start' | 'danger' | '' = '',
): HTMLButtonElement {
  const b = el('button', { className: kind, type: 'button', textContent: label });
  b.addEventListener('click', () => void onClick());
  return b;
}

function secretField(label: string): { label: HTMLLabelElement; input: HTMLInputElement } {
  const input = el('input', { type: 'password', autocomplete: 'off' });
  return { label: el('label', {}, label, input), input };
}

/**
 * Runs a call, draws the screen it answers, and clears the fields it read. The buttons are off while
 * it runs, but those in `live`. An answer that comes after a cancel is not drawn.
 */
async function run(call: () => Promise<Screen>, clear: HTMLInputElement[] = [], live: HTMLButtonElement[] = []) {
  turn.mark();
  for (const b of Array.from(root.querySelectorAll('button'))) if (!live.includes(b)) b.disabled = true;
  const current = turn.hold();
  try {
    const screen = await call();
    if (current()) draw(screen);
  } catch (error) {
    if (current()) draw({ screen: 'failed', message: String(error) });
  } finally {
    for (const input of clear) input.value = '';
  }
}

const step = (input: StepInput, clear: HTMLInputElement[] = [], live: HTMLButtonElement[] = []) =>
  run(() => host.step(input), clear, live);
/*
  Cancel and Done close the window through the host. Where the host cannot be reached (its custody
  service has stopped), the window says so and closes itself, rather than leaving a button that does
  nothing and a window the person has to close by hand. A cancel that could not end the step answers
  the screen to show instead, and the window stays on it. While a cancel is out the window's buttons
  are off, and a second click answers the cancel already sent rather than sending another. A cancel
  ends the turn of the step that runs: its answer, if one comes, is not drawn.

  Both blank the screen first and call the host at once, with the promise of a frame that shows it
  blank: the phone's host ends the step straight away and lets screenshots in again only after that
  frame, for the words must not be on the screen then.
*/
function blank() {
  keptPassphrase = null;
  if (offerTimer !== undefined) {
    window.clearInterval(offerTimer);
    offerTimer = undefined;
  }
  forgetWords();
  root.replaceChildren();
}

/** The page's frames, for [`painted`]: a blank screen counts as shown only while the page is. */
const page: PageFrames = {
  hidden: () => document.visibilityState === 'hidden',
  shown(then) {
    const seen = () => {
      if (document.visibilityState === 'hidden') return;
      document.removeEventListener('visibilitychange', seen);
      then();
    };
    document.addEventListener('visibilitychange', seen);
  },
  frame: (then) => void requestAnimationFrame(() => then()),
};

async function leave(call: (drawn: Promise<void>) => Promise<Screen | null | void>) {
  try {
    const instead = await blankThen(blank, () => painted(page), call);
    if (instead) draw(instead);
  } catch (error) {
    draw({ screen: 'failed', message: String(error) });
    window.close();
  }
}
const cancel = oneAtATime(() => {
  turn.mark();
  for (const b of Array.from(root.querySelectorAll('button'))) b.disabled = true;
  return leave((drawn) => host.cancel(drawn));
});
const finish = () => void leave((drawn) => host.finish(drawn));

function textField(label: string, value = '', placeholder = ''): { label: HTMLLabelElement; input: HTMLInputElement } {
  const input = el('input', { type: 'text', autocomplete: 'off', placeholder });
  input.value = value;
  return { label: el('label', {}, label, input), input };
}

/** The trimmed text of `input`, or nothing when it is blank. */
function typed(input: HTMLInputElement | null): string | undefined {
  const text = input?.value.trim();
  return text ? text : undefined;
}

/**
 * A code or link the other device needs, as a QR code and as text with a copy button, and how long it
 * still works.
 */
function shareable(text: string, qrSvg: string, alt: string, expires: number, waiting: string, withQr = true): Child[] {
  // The link itself is long and means nothing to read: "Copy link" and the code carry it. It shows only
  // when the copy fails, so the person can select it and copy it by hand.
  const link = el('div', { className: 'link', textContent: text });
  link.hidden = true;
  const problem = el('p', { className: 'error', textContent: "Couldn't copy the link. Select it below and copy it." });
  problem.hidden = true;
  const copy = button('Copy link', async () => {
    try {
      // With no clipboard API, this throws a TypeError, which takes the same path as a refused write.
      await navigator.clipboard.writeText(text);
      copy.textContent = 'Copied';
      problem.hidden = true;
    } catch {
      copy.textContent = 'Copy link';
      problem.hidden = false;
      link.hidden = false;
    }
  });
  const parts: Child[] = [countdown(expires, waiting)];
  if (withQr) {
    const qr = el('img', { className: 'qr' });
    qr.alt = alt;
    qr.src = `data:image/svg+xml;utf8,${encodeURIComponent(qrSvg)}`;
    parts.push(qr);
  }
  parts.push(problem, link, el('div', { className: 'row' }, copy, button('Cancel', cancel)));
  return parts;
}

/**
 * A code as a QR code (when it fits one) and a copy button. The text means nothing to read: it shows
 * only when the copy fails, so the person can select it by hand.
 */
function copyable(code: string, qrSvg: string, alt: string, label = 'Copy code'): Child[] {
  const parts: Child[] = [];
  if (qrSvg) {
    const qr = el('img', { className: 'qr' });
    qr.alt = alt;
    qr.src = `data:image/svg+xml;utf8,${encodeURIComponent(qrSvg)}`;
    parts.push(qr);
  }
  const text = el('div', { className: 'link', textContent: code });
  text.hidden = true;
  const copy = button(label, async () => {
    try {
      await navigator.clipboard.writeText(code);
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = label;
      text.hidden = false;
    }
  });
  parts.push(copy, text);
  return parts;
}

/** A field for one code the person pastes, sent as `input` by the button `go`. */
function codeEntry(label: string, error: string | null, input: (text: string) => StepInput, go = 'Continue'): Child[] {
  const field = textField(label);
  const send = () => step(input(field.input.value.trim()), [field.input]);
  return [
    field.label,
    ...errorLine(error),
    el('div', { className: 'row' }, button(go, send, 'primary'), button('Cancel', cancel)),
  ];
}

/** "Single use · Expires in 4:52 · Waiting…", ticking. */
function countdown(expires: number, waiting: string): HTMLParagraphElement {
  const left = el('p', { className: 'note' });
  const tick = () =>
    (left.textContent = `Single use · Expires in ${remaining(expires, Date.now() / 1000)} · ${waiting}`);
  tick();
  offerTimer = window.setInterval(tick, 1000);
  return left;
}

/**
 * Asks the custody service to wait for what the other device does next, once this screen is drawn,
 * leaving the buttons live so the person can still copy or cancel while it waits. Its answer is
 * dropped once another screen was drawn or a step sent (`screenTurns`).
 */
function waitFor(input: StepInput) {
  queueMicrotask(() => {
    const current = turn.hold();
    void host.step(input).then(
      (screen) => current() && draw(screen),
      (error: unknown) => current() && draw({ screen: 'failed', message: String(error) }),
    );
  });
}

function errorLine(error: string | null): Child[] {
  return error ? [el('p', { className: 'error', textContent: error })] : [];
}

/**
 * The 12 word fields, numbered as the words grid numbers them. A whole phrase pasted into any field
 * spreads over the fields from there. The words never leave the fields but in the step that sends
 * them.
 */
function wordsEntry(
  position: number | null,
  error: string | null,
): { fields: HTMLInputElement[]; grid: HTMLElement; problem: Child[] } {
  const fields =
    wordFields ??
    Array.from({ length: 12 }, (_, i) => {
      const input = el('input', { type: 'text', autocomplete: 'off' });
      input.spellcheck = false;
      input.setAttribute('autocapitalize', 'none');
      input.setAttribute('aria-label', `Word ${i + 1}`);
      return input;
    });
  const line = error ? el('p', { className: 'error', textContent: error }) : null;
  if (line) line.id = 'words-error';
  fields.forEach((input, i) => {
    input.onpaste = (event) => {
      const spread = spreadWords(event.clipboardData?.getData('text') ?? '', i);
      if (!spread.length) return;
      event.preventDefault();
      for (const [at, word] of spread) fields[at].value = word;
    };
    refuse(input, refusedField(position, i) ? line : null);
  });
  wordFields = fields;
  const grid = el(
    'div',
    { className: 'words' },
    ...fields.map((input, i) =>
      el('label', { className: 'word' }, el('span', { className: 'n', textContent: wordNumber(i) }), input),
    ),
  );
  return { fields, grid, problem: line ? [line] : [] };
}

/** Empties the word fields and lets them go. */
function forgetWords() {
  for (const input of wordFields ?? []) input.value = '';
  wordFields = null;
}

/** Who asks, as both devices show it: the request's code, and the asking key from the key log. */
function whoAsks(screen: { keyId: string; fingerprint: string; code: string }): Child[] {
  return [
    el('div', { className: 'code', textContent: screen.code }),
    el('p', { className: 'note', textContent: `${screen.keyId} · key ${screen.fingerprint}` }),
  ];
}

/**
 * The code field's scan button, where the host has a camera: what it reads goes into `field` and is
 * sent as if typed. Why the camera could not be used shows under the field, which stays usable.
 */
function scanInto(prefix: string, field: HTMLInputElement, go: () => unknown): { buttons: Child[]; problem: Child[] } {
  const scan = host.scan?.bind(host);
  if (!scan) return { buttons: [], problem: [] };
  const problem = el('p', { className: 'error' });
  problem.hidden = true;
  const read = async () => {
    problem.hidden = true;
    try {
      const text = await scan(prefix);
      if (text === null) return;
      field.value = text;
      await go();
    } catch (error) {
      problem.textContent = error instanceof Error ? error.message : String(error);
      problem.hidden = false;
    }
  };
  return { buttons: [button('Scan code', read, 'primary')], problem: [problem] };
}

/** Where a guardian's approval is pasted, on the waiting screen of a recovery. */
function approvalEntry(error: string | null): Child[] {
  const field = textField('Approval code');
  const add = () => step({ kind: 'approval', code: field.input.value.trim() }, [field.input]);
  return [field.label, ...errorLine(error), el('div', { className: 'row' }, button('Add approval', add))];
}

function body(screen: Screen): Child[] {
  switch (screen.screen) {
    case 'show-words': {
      const understood = el('input', { type: 'checkbox' });
      const next = button('Continue', () => step({ kind: 'words-written' }), 'primary');
      next.disabled = true;
      understood.addEventListener('change', () => (next.disabled = !understood.checked));
      return [
        el(
          'div',
          { className: 'words' },
          ...screen.words.map((w, i) =>
            el('div', { className: 'word' }, el('span', { className: 'n', textContent: wordNumber(i) }), w),
          ),
        ),
        el('p', {
          className: 'note',
          textContent: "Don't take a screenshot or save them in a password manager that syncs.",
        }),
        el(
          'label',
          { className: 'check' },
          understood,
          "I understand that no one can restore my identity without my recovery phrase, not even the app's developers.",
        ),
        el('div', { className: 'row' }, next, button('Cancel', cancel)),
      ];
    }
    case 'confirm-words': {
      const [a, b] = screen.positions;
      const first = el('input', { type: 'text', autocomplete: 'off', placeholder: `Type word ${a}` });
      const second = el('input', { type: 'text', autocomplete: 'off', placeholder: `Type word ${b}` });
      const confirm = () => step({ kind: 'words', answers: [first.value, second.value] }, [first, second]);
      return [
        el('label', {}, `Word ${a}`, first),
        el('label', {}, `Word ${b}`, second),
        ...errorLine(screen.error),
        el('div', { className: 'row' }, button('Confirm', confirm, 'primary'), button('Cancel', cancel)),
      ];
    }
    case 'set-passphrase': {
      const p = secretField('Passphrase (at least 15 characters)');
      const again = secretField('Confirm passphrase');
      // A refused pair keeps the first field, so a mismatch is retyped once rather than twice; the
      // second is always emptied. Held only until another screen is drawn (`draw`).
      if (screen.error && keptPassphrase !== null) p.input.value = keptPassphrase;
      const go = () => {
        keptPassphrase = p.input.value;
        void step({ kind: 'passphrase', passphrase: p.input.value, confirm: again.input.value }, [again.input]);
      };
      return [
        p.label,
        again.label,
        ...errorLine(screen.error),
        el('div', { className: 'row' }, button('Continue', go, 'primary'), button('Cancel', cancel)),
      ];
    }
    case 'enter-passphrase': {
      const p = secretField('Passphrase');
      const go = () => step({ kind: 'passphrase', passphrase: p.input.value }, [p.input]);
      return [
        p.label,
        ...errorLine(screen.error),
        el('div', { className: 'row' }, button('Unlock', go, 'primary'), button('Cancel', cancel)),
      ];
    }
    case 'offer':
      // The claim can come at any moment: wait for it now.
      waitFor({ kind: 'wait-claim' });
      return shareable(
        screen.link,
        screen.qrSvg,
        'QR code for the link',
        screen.expires,
        screen.bot ? 'Waiting for the bot…' : 'Waiting for your device…',
        !screen.bot,
      );
    case 'enter-code': {
      const code = textField('Link', '', 'Paste the link from the new device');
      const go = () => step({ kind: 'code', code: code.input.value.trim() }, [code.input]);
      const scan = scanInto('coasys:device:1:', code.input, go);
      return [
        code.label,
        ...errorLine(screen.error),
        ...scan.problem,
        el(
          'div',
          { className: 'row' },
          ...scan.buttons,
          button('Continue', go, scan.buttons.length ? '' : 'primary'),
          button('Cancel', cancel),
        ),
      ];
    }
    case 'enter-offer': {
      const link = textField('Link', screen.link ?? '', 'coasys:offer:1:…');
      const go = () => step({ kind: 'offer', link: link.input.value.trim() }, [link.input]);
      const scan = scanInto('coasys:offer:1:', link.input, go);
      return [
        link.label,
        ...errorLine(screen.error),
        ...scan.problem,
        el(
          'div',
          { className: 'row' },
          ...scan.buttons,
          button('Continue', go, scan.buttons.length ? '' : 'primary'),
          button('Not now', cancel),
        ),
      ];
    }
    case 'code-sent':
      waitFor({ kind: 'wait-claim' });
      return [
        el('div', { className: 'row' }, button('Cancel', cancel)),
        countdown(screen.expires, 'Waiting for your device…'),
      ];
    case 'device-code':
      // A device of the identity can link this one at any moment: wait for it now.
      waitFor({ kind: 'wait-link' });
      return shareable(
        screen.code,
        screen.qrSvg,
        `QR code for this ${host.deviceNoun ?? 'computer'}`,
        screen.expires,
        'Waiting for your other device…',
      );
    case 'device-match': {
      const actions = deviceMatchActions(screen);
      if (actions.wait) waitFor({ kind: 'wait-join' });
      const note = deviceMatchNote(screen);
      const accept = actions.accept ? [button('Confirm', () => step({ kind: 'accept' }), 'primary')] : [];
      return [
        ...(screen.notice ? [el('p', { className: 'error', textContent: screen.notice })] : []),
        el('div', { className: 'code', textContent: screen.code }),
        el('div', { className: 'link', textContent: screen.did }),
        ...(note ? [el('p', { className: 'note', textContent: note })] : []),
        el('div', { className: 'row' }, ...accept, button('Cancel', cancel)),
      ];
    }
    case 'match': {
      const name = screen.bot
        ? textField('Bot name', screen.hint ?? '', 'Notes bot')
        : textField('Device name', screen.hint ?? '', 'Work laptop');
      const own = screen.ownName ? textField('Name for this computer', '', 'Home desktop') : null;
      const keep = screen.canKeep ? el('input', { type: 'checkbox' }) : null;
      const confirm = () =>
        step({
          kind: 'confirm',
          name: typed(name.input),
          keepMaster: keep?.checked ?? false,
          thisName: typed(own?.input ?? null),
        });
      return [
        el('div', { className: 'code', textContent: screen.code }),
        name.label,
        ...(own ? [own.label] : []),
        ...(keep
          ? [
              el('label', { className: 'check' }, keep, 'Send it the master key'),
              el('p', {
                className: 'note',
                textContent: 'It can then add and remove devices. Choose this only for a device you keep safe.',
              }),
            ]
          : []),
        el('p', { textContent: 'It will be able to:' }),
        el(
          'ul',
          {},
          ...(screen.bot
            ? [el('li', { textContent: 'Post, send messages and edit for you, marked as a bot' })]
            : [
                el('li', { textContent: 'Post, send messages and edit as you' }),
                el('li', { textContent: 'Join your spaces' }),
              ]),
        ),
        el('p', {
          className: 'note',
          textContent: screen.bot ? 'Only add a bot you trust.' : 'Only link a device you own or have with you.',
        }),
        el(
          'div',
          { className: 'row' },
          button(screen.bot ? 'Add' : 'Link', confirm, 'primary'),
          button('Deny', cancel),
        ),
      ];
    }
    case 'request': {
      const p = screen.passphrase ? secretField('Passphrase') : null;
      const go = () => step({ kind: 'answer', ...(p ? { passphrase: p.input.value } : {}) }, p ? [p.input] : []);
      const yes = screen.kind === 'send-master' ? button('Send', go, 'primary') : button('Lock out', go, 'danger');
      return [
        ...whoAsks(screen),
        ...(screen.kind === 'confirm-revoke'
          ? [el('ul', {}, ...screen.targets.map((t) => el('li', { textContent: targetLine(t) })))]
          : []),
        ...(p ? [p.label] : []),
        ...errorLine(screen.error),
        el('p', { className: 'note', textContent: 'Not now keeps the request open until it expires.' }),
        el('div', { className: 'row' }, yes, button('Not now', cancel)),
      ];
    }
    case 'rename': {
      const name = textField('Name', screen.name);
      const go = () => step({ kind: 'name', name: name.input.value.trim() });
      return [
        name.label,
        ...errorLine(screen.error),
        el('div', { className: 'row' }, button('Save', go, 'primary'), button('Cancel', cancel)),
      ];
    }
    case 'unlink-confirm': {
      const p = screen.passphrase ? secretField('Passphrase') : null;
      const go = () => step({ kind: 'unlink', ...(p ? { passphrase: p.input.value } : {}) }, p ? [p.input] : []);
      return [
        ...(p ? [p.label] : []),
        ...errorLine(screen.error),
        el('div', { className: 'row' }, button('Remove', go, 'primary'), button('Cancel', cancel)),
      ];
    }
    case 'revoke-confirm': {
      const p = screen.passphrase ? secretField('Passphrase') : null;
      const since = sinceForm([screen.keyId], screen.error);
      const rotate = el('input', { type: 'checkbox' });
      rotate.checked = screen.rotate;
      // With "Also rotate master key" the rotation comes first and the revoke follows it, from the
      // same time: the picker stays.
      const go = () => {
        const at = since.read([screen.keyId]);
        if (at === null) return;
        void step(
          {
            kind: 'revoke',
            rotate: rotate.checked,
            ...(p ? { passphrase: p.input.value } : {}),
            ...(at === undefined ? {} : { since: at }),
          },
          p ? [p.input] : [],
        );
      };
      // What rotating the master key adds, said only while it is ticked: unticked, no phrase is asked.
      const rotateNote = el('p', {
        className: 'note',
        textContent: `Any copy this device has stops working. You'll enter your recovery phrase next, and the device is locked out ${since.field.length ? 'from the time above ' : ''}after your master key is replaced.`,
      });
      rotateNote.hidden = !rotate.checked;
      rotate.addEventListener('change', () => (rotateNote.hidden = !rotate.checked));
      return [
        ...since.field,
        el('label', { className: 'check' }, rotate, 'Also replace master key'),
        rotateNote,
        ...(p ? [p.label] : []),
        ...since.problem,
        el('div', { className: 'row' }, button('Lock out', go, 'danger'), button('Cancel', cancel)),
      ];
    }
    case 'enter-words': {
      const { fields, grid, problem } = wordsEntry(screen.position, screen.error);
      const go = () => step({ kind: 'twelve-words', words: fields.map((f) => f.value.trim()).join(' ') });
      return [
        grid,
        ...problem,
        el('div', { className: 'row' }, button('Continue', go, 'primary'), button('Cancel', cancel)),
      ];
    }
    case 'restore-devices': {
      const ticks = screen.devices.map((d) => {
        const box = el('input', { type: 'checkbox' });
        box.checked = d.lockOut;
        return { keyId: d.keyId, box, label: d.name || d.keyId };
      });
      const noun = host.deviceNoun ?? 'computer';
      const name = textField(`Name for this ${noun}`, '', noun === 'phone' ? 'My phone' : 'Home desktop');
      // Drawn for the devices ticked to start with, which is how the service sends the screen again.
      const since = sinceForm(
        screen.devices.filter((d) => d.lockOut).map((d) => d.keyId),
        null,
      );
      const go = () => {
        const keyIds = ticks.filter((t) => t.box.checked).map((t) => t.keyId);
        const at = since.read(keyIds);
        if (at === null) return;
        void step({
          kind: 'lock-out',
          keyIds,
          name: typed(name.input),
          ...(at === undefined ? {} : { since: at }),
        });
      };
      // No DID here: the person knows the identity by its devices, and sees a DID only where it is made.
      return [
        ...ticks.map((t) => el('label', { className: 'check' }, t.box, `Lock out ${t.label}`)),
        ...since.field,
        name.label,
        ...since.problem,
        el('div', { className: 'row' }, button('Restore', go, 'primary'), button('Cancel', cancel)),
      ];
    }
    case 'remove-master':
      return [
        ...errorLine(screen.error),
        el(
          'div',
          { className: 'row' },
          button('Remove', () => step({ kind: 'remove' }), 'danger'),
          button('Cancel', cancel),
        ),
      ];
    case 'master-not-kept':
      // The rotation stands: closing leaves it, and trying again needs the words once more.
      return [
        el(
          'div',
          { className: 'row' },
          button('Enter recovery phrase', () => step({ kind: 'try-again' }), 'primary'),
          button('Close', cancel),
        ),
      ];
    case 'rotated-not-revoked': {
      // The rotation stands: closing leaves it; trying again publishes only the revoke.
      const since = sinceForm(screen.keyIds, null);
      const go = () => {
        const at = since.read(screen.keyIds);
        if (at === null) return;
        void step({ kind: 'retry-revoke', ...(at === undefined ? {} : { since: at }) });
      };
      return [
        ...since.field,
        ...since.problem,
        el('div', { className: 'row' }, button('Lock out now', go, 'primary'), button('Close', cancel)),
      ];
    }
    case 'restore-not-linked':
      return [
        el(
          'div',
          { className: 'row' },
          button('Try again', () => step({ kind: 'try-again' }), 'primary'),
          button('Close', cancel),
        ),
      ];
    case 'enter-email': {
      const email = textField('Email address', '', 'you@example.org');
      email.input.type = 'email';
      email.input.setAttribute('autocomplete', 'email');
      const go = () => step({ kind: 'email', email: email.input.value.trim() });
      return [
        email.label,
        ...errorLine(screen.error),
        el('div', { className: 'row' }, button('Send the code', go, 'primary'), button('Not now', cancel)),
      ];
    }
    case 'enter-email-code': {
      const code = textField('Code', '', '123456');
      code.input.setAttribute('inputmode', 'numeric');
      code.input.setAttribute('autocomplete', 'one-time-code');
      const go = () => step({ kind: 'email-code', code: code.input.value.trim() }, [code.input]);
      return [
        code.label,
        ...errorLine(screen.error),
        el('div', { className: 'row' }, button('Check', go, 'primary'), button('Not now', cancel)),
        el(
          'div',
          { className: 'row' },
          button('Send a new code', () => step({ kind: 'new-code' }, [code.input])),
          button('Change email', () => step({ kind: 'change-email' }, [code.input])),
        ),
      ];
    }
    case 'name-device': {
      const name = textField('Name', screen.name);
      // This step publishes to the store, which can be slow to answer: Cancel stays live while it
      // runs, and reaches the flow's cancel.
      const stop = button('Cancel', cancel);
      const go = () => step({ kind: 'name-device', name: typed(name.input) }, [], [stop]);
      return [name.label, el('div', { className: 'row' }, button('Continue', go, 'primary'), stop)];
    }
    case 'make-stopped': {
      // Closing leaves a pending identity pending: it is published when the app next opens. The publish
      // tried again can be slow to answer too, so Close stays live while it runs.
      const close = button('Close', cancel);
      return [
        el(
          'div',
          { className: 'row' },
          button('Try again', () => step({ kind: 'try-again' }, [], [close]), 'primary'),
          close,
        ),
      ];
    }
    case 'restored':
    case 'master-rotated':
    case 'master-removed':
      return [];
    case 'pending-refused':
      return [
        el('div', { className: 'link', textContent: screen.did }),
        el(
          'div',
          { className: 'row' },
          button('Discard', () => step({ kind: 'discard' }), 'danger'),
          button('Cancel', cancel),
        ),
      ];
    case 'guardians-choose': {
      const ticks = screen.candidates.map((person) => {
        const box = el('input', { type: 'checkbox' });
        box.checked = person.chosen;
        // A person whose credential is too young cannot be chosen yet.
        box.disabled = !person.eligible;
        if (!person.eligible) box.checked = false;
        return { person, box };
      });
      const count = el('input', { type: 'text', autocomplete: 'off' });
      count.inputMode = 'numeric';
      count.value = String(screen.threshold);
      const go = () =>
        step({
          kind: 'guardians',
          dids: ticks.filter((t) => t.box.checked).map((t) => t.person.did),
          threshold: Number(count.value) || 0,
        });
      return [
        el(
          'div',
          { className: 'devices' },
          ...ticks.map(({ person, box }) =>
            el(
              'label',
              { className: 'check' },
              box,
              person.eligible ? person.name : `${person.name} can't be a guardian yet. ${person.reason ?? ''}`.trim(),
            ),
          ),
        ),
        el('label', {}, 'How many must agree', count),
        ...errorLine(screen.error),
        el('div', { className: 'row' }, button('Choose', go, 'primary'), button('Cancel', cancel)),
      ];
    }
    case 'recovery-request':
      return [
        ...(screen.code ? [el('div', { className: 'code', textContent: screen.code })] : []),
        ...errorLine(screen.error),
        el(
          'div',
          { className: 'row' },
          button('Approve', () => step({ kind: 'approve' }), 'primary'),
          button('Not now', cancel),
        ),
      ];
    case 'recover-start':
      return [
        ...errorLine(screen.error),
        el(
          'div',
          { className: 'row' },
          button('Ask guardians', () => step({ kind: 'start-recovery' }), 'primary'),
          button('Cancel', cancel),
        ),
      ];
    case 'recover-waiting':
      return [
        el(
          'ul',
          {},
          ...screen.guardians.map((g) => {
            const row = el('li', {
              className: 'ask',
              textContent: `${g.name}: ${g.approved ? 'approved' : 'not yet'}`,
            });
            if (g.ask && !g.approved) row.append(...copyable(g.ask.code, g.ask.qrSvg, `Code for ${g.name}`));
            return row;
          }),
        ),
        ...(screen.entry ? approvalEntry(screen.entry.error) : []),
        el(
          'div',
          { className: 'row' },
          button('Check again', () => step({ kind: 'check-recovery' }), 'primary'),
          button('Cancel', cancel),
        ),
      ];
    case 'recover-delay': {
      const left = el('div', { className: 'code', textContent: delayLeft(screen.ends, Date.now() / 1000) });
      return [
        left,
        el(
          'div',
          { className: 'row' },
          button('Check again', () => step({ kind: 'check-recovery' }), 'primary'),
          button('Cancel', cancel),
        ),
      ];
    }
    case 'guardians-queued':
      return [
        ...(screen.handovers ?? []).flatMap((h) => [
          el('p', { className: 'note', textContent: h.name }),
          ...copyable(h.code, h.qrSvg, `Code for ${h.name}`),
        ]),
        ...(screen.card
          ? [
              el('p', { className: 'note', textContent: 'Your recovery card' }),
              ...copyable(screen.card, '', '', 'Copy card'),
            ]
          : []),
      ];
    case 'recovery-approved':
      return screen.approval ? copyable(screen.approval.code, screen.approval.qrSvg, 'Approval code') : [];
    case 'enter-share':
      return codeEntry('Code', screen.error, (code) => ({ kind: 'share', code }), 'Keep code');
    case 'enter-ask':
      return codeEntry('Ask code', screen.error, (code) => ({ kind: 'ask', code }));
    case 'enter-identity':
      return codeEntry('Identity', screen.error, (did) => ({ kind: 'identity', did }));
    case 'enter-policy':
      return codeEntry('Recovery card', screen.error, (card) => ({ kind: 'policy', card }));
    case 'share-kept':
    case 'pending-cancelled':
    case 'recovered':
    case 'recover-cancelled':
      return [];
    case 'cloud-invite': {
      const invite = textField('Invite', '', 'https://…#…');
      const go = () => step({ kind: 'invite', code: invite.input.value.trim() }, [invite.input]);
      return [
        invite.label,
        ...errorLine(screen.error),
        el('div', { className: 'row' }, button('Continue', go, 'primary'), button('Cancel', cancel)),
      ];
    }
    case 'cloud-joining':
      // The host claims the offer when asked: ask now.
      waitFor({ kind: 'wait-claim' });
      return [el('progress'), el('div', { className: 'row' }, button('Cancel', cancel))];
    case 'cloud-match': {
      const name = textField('Name', screen.host, screen.host);
      const confirm = () => step({ kind: 'confirm', name: typed(name.input) });
      return [
        el('div', { className: 'code', textContent: screen.code }),
        name.label,
        el('div', { className: 'row' }, button('Add', confirm, 'primary'), button('Cancel', cancel)),
      ];
    }
    case 'cloud-added':
      return [];
    case 'identity-ready':
      // No identifier and no log entry: the person is told the identity exists, and whether its email is checked.
      // A `div`, not a `p`: the screen has no lead, and nothing sits where one would.
      return [el('div', { className: 'note', textContent: vouchedLine(screen.vouched) })];
    case 'email-checked':
      return [];
    case 'joined':
    case 'master-taken':
      // The identifier is shown once, when the identity is made; a device joining it needs no copy.
      return [];
    case 'asked':
      return whoAsks(screen);
    case 'linked':
    case 'unlinked':
    case 'revoked':
    case 'master-sent':
    case 'request-answered':
    case 'renamed':
    case 'failed':
      return [];
  }
}

function draw(screen: Screen) {
  turn.mark();
  if (offerTimer !== undefined) {
    window.clearInterval(offerTimer);
    offerTimer = undefined;
  }
  if (screen.screen !== 'enter-words') forgetWords();
  if (screen.screen !== 'set-passphrase') keptPassphrase = null;
  const { title, lead } = heading(screen, host.deviceNoun);
  const parts: Child[] = [
    el('h1', { textContent: title }),
    ...(lead ? [el('p', { textContent: lead })] : []),
    ...body(screen),
  ];
  if (isLast(screen)) {
    // The identity is made: the one button that leaves the window is the app's way in, drawn to say so.
    const start = screen.screen === 'identity-ready';
    parts.push(
      el(
        'div',
        { className: 'row' },
        start
          ? button(brand?.name ? `Start using ${brand.name}` : 'Get started', finish, 'primary start')
          : button('Done', finish, 'primary'),
      ),
    );
  }
  root.replaceChildren(...parts);
  // A closing screen says only what happened and how to leave: drawn in the middle of the window.
  root.classList.toggle('end', isLast(screen));
  // A refused word's field first, else the first field.
  (
    root.querySelector<HTMLInputElement>('input[aria-invalid="true"]') ??
    root.querySelector<HTMLInputElement>('input:not([type=checkbox])')
  )?.focus();
}

/** Draws the window into this page and starts its step. */
export function runIdentityWindow(transport: IdentityTransport): void {
  host = transport;
  root = el('main', {});
  root.id = 'screen';
  root.setAttribute('aria-live', 'polite');
  /*
    The app's mark and name, as its screens before a session draw them, handed in by the host's build.
    A deployment whose app brings none gets a plain mark, and its name stays the window's title.
  */
  const mark = brand?.mark ? el('img', { className: 'mark' }) : el('span', { className: 'mark plain' });
  if (mark instanceof HTMLImageElement && brand?.mark) {
    mark.alt = '';
    mark.src = brand.mark;
  } else mark.setAttribute('aria-hidden', 'true');
  document.body.replaceChildren(
    el(
      'header',
      { className: 'brand' },
      mark,
      // The app's name where its build hands one in; otherwise the window's title names the app, which
      // the host sets, and the page names none.
      el('strong', { textContent: brand?.name ?? 'Identity' }),
    ),
    root,
  );
  void run(() => host.start());
}
