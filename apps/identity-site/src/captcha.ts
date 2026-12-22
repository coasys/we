import { button, node } from './look/parts';

/** A solved check, for one request: the provider's token and the nonce it was made with. */
export interface CaptchaAnswer {
  token: string;
  nonce: string;
}

/** The check on the email step, as its screen uses it. */
export interface CaptchaBox {
  element: HTMLElement;
  /** The solved check. `undefined`: there is none now. */
  answer(): CaptchaAnswer | undefined;
  /** It cannot be done here: the services decide whether they go on without one. */
  failed(): boolean;
  /** Says that it comes first, and moves the focus to it. */
  ask(): void;
}

/** How long the frame may take before it counts as blocked. */
const LOAD_MS = 10_000;
/** The narrowest screen with room for the wide widget (300 px and the page's sides). */
const NARROW = '(width < 348px)';

const ERRORS = new Map(
  Object.entries({
    load: 'The check could not load. A blocker or your network may stop challenges.cloudflare.com.',
    unsupported: 'This browser cannot do the check. Please use another one.',
  }),
);

const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/** What a token is made for: one DID and one nonce. Only this hash leaves the page, so the provider learns neither. */
export async function captchaBinding(did: string, nonce: string): Promise<string> {
  const text = new TextEncoder().encode(`coasys:captcha:v1\n${nonce}\n${did}`);
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', text)));
}

/**
 * The captcha in front of a code mail: a frame of the identity services' widget page, which is on an origin of
 * its own (`page`), so that the provider's script never runs where a key is kept. The contract is
 * in the captcha document of coasys/identity-services. A box is good for one `email/start`: the screen after it makes
 * a new one.
 */
export class Captcha implements CaptchaBox {
  readonly element = node('div', '', 'captcha');
  private readonly line = node('p', '', 'muted small');
  private frame?: HTMLIFrameElement;
  private solved?: CaptchaAnswer;
  private broken = false;
  private stop?: () => void;

  constructor(
    private readonly page: string,
    private readonly did: string,
  ) {
    this.line.setAttribute('role', 'status');
    this.open();
  }

  answer(): CaptchaAnswer | undefined {
    return this.solved;
  }

  failed(): boolean {
    return this.broken;
  }

  ask(): void {
    this.line.textContent = 'First complete the check above.';
    this.frame?.focus();
  }

  private fail(code: string): void {
    this.solved = undefined;
    this.broken = true;
    // A blocked page is a white box.
    if (this.frame) this.frame.hidden = code === 'load';
    this.line.textContent = ERRORS.get(code) ?? 'The check did not work.';
    // The frame stays in its place: moving it in the page would load it again.
    if (!this.element.querySelector('button')) this.element.append(button('Try again', () => this.open(), 'txt'));
  }

  /** A new frame with a new nonce, in place of the one before. */
  private open(): void {
    this.stop?.();
    this.solved = undefined;
    this.broken = false;
    const nonce = base64url(crypto.getRandomValues(new Uint8Array(16)));
    const binding = captchaBinding(this.did, nonce);
    const size = matchMedia(NARROW).matches ? 'compact' : 'flexible';
    const frame = node('iframe', '', size);
    this.frame = frame;
    frame.title = 'Check that you are human';
    // `allow-same-origin` gives the page its own origin, not this one. No `allow`: it may never ask for a passkey.
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
    frame.referrerPolicy = 'no-referrer';
    frame.src = `${this.page}/`;

    let timer = setTimeout(() => this.fail('load'), LOAD_MS);
    let expected: string | undefined;
    const hear = (event: MessageEvent): void => {
      // The screen is gone, and with it the frame.
      if (!frame.isConnected) return this.stop?.();
      if (event.origin !== this.page || event.source !== frame.contentWindow) return;
      const message = event.data as Record<string, unknown> | null;
      if (message?.source !== 'coasys-captcha' || message.v !== 1) return;
      if (expected === undefined || message.binding !== expected) return;
      clearTimeout(timer);
      this.take(message, nonce);
    };
    // In a cross-origin isolated page, Firefox (seen in Playwright's build) hangs on the way to the next page while
    // Turnstile's frame is there.
    const leave = () => frame.remove();
    window.addEventListener('message', hear);
    window.addEventListener('beforeunload', leave);
    this.stop = () => {
      clearTimeout(timer);
      window.removeEventListener('message', hear);
      window.removeEventListener('beforeunload', leave);
    };
    frame.addEventListener('load', () => {
      void binding.then((value) => {
        expected = value;
        clearTimeout(timer);
        if (!frame.contentWindow) return this.stop?.();
        timer = setTimeout(() => this.fail('load'), LOAD_MS);
        const init = { source: 'coasys-captcha', v: 1, type: 'init', binding: value, theme: 'auto', size };
        frame.contentWindow.postMessage(init, this.page);
      });
    });
    this.line.textContent = '';
    this.element.replaceChildren(frame, this.line);
  }

  /** The last message wins: there is a token only until it runs out or fails. */
  private take({ type, token, code }: Record<string, unknown>, nonce: string): void {
    if (type === 'error') return this.fail(String(code));
    if (this.broken) this.line.textContent = '';
    this.broken = false;
    if (this.frame) this.frame.hidden = false;
    this.element.querySelector('button')?.remove();
    if (type === 'ready') return;
    this.solved = type === 'token' && typeof token === 'string' ? { token, nonce } : undefined;
    if (this.solved) this.line.textContent = 'Check complete.';
    else if (type === 'interactive') this.line.textContent = 'Please confirm that you are human, in the frame above.';
    else if (type === 'expired') this.line.textContent = 'The check ran out.';
  }
}
