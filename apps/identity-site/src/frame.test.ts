import { describe, expect, it, vi } from 'vitest';

import { cleanCapabilities, describeCapabilities, type LoginAsk, startFrame, type WebSigner } from './frame.ts';
import type { RegisteredApp } from './registry.ts';
import { Screen } from './ui.ts';

const APP_ORIGIN = 'https://notes.example';
const APP: RegisteredApp = { appId: 'notes', name: 'Notes', origins: [APP_ORIGIN], firstParty: false };
const CAPS = [{ with: { domain: '*', pointers: ['*'] }, can: ['READ'] }];
const request = (over: Record<string, unknown> = {}) => ({
  type: 'connect',
  app: { appId: 'notes', name: 'Page-chosen name', description: 'd' },
  origin: APP_ORIGIN,
  capabilities: CAPS,
  state: 's1',
  codeChallenge: 'pkce',
  ...over,
});

/** A frame over two fake windows; `send` delivers a message the way the browser would. */
function setup(opts: { signer?: WebSigner; visible?: (() => Promise<boolean>) | null; apps?: RegisteredApp[] } = {}) {
  let listener: ((event: MessageEvent) => void) | undefined;
  const host = { postMessage: vi.fn() };
  const self = {
    addEventListener: (_: string, l: (event: MessageEvent) => void) => void (listener = l),
    removeEventListener: () => void (listener = undefined),
  };
  const root = document.createElement('div');
  const stop = startFrame({
    self: self as unknown as Window,
    host: host as unknown as Window,
    screen: new Screen(root),
    registry: async (id) => (opts.apps ?? [APP]).find((a) => a.appId === id),
    signer: opts.signer,
    visible: opts.visible === undefined ? async () => true : opts.visible,
    now: () => 1_700_000_000_000,
  });
  const send = (data: unknown, origin = APP_ORIGIN, source: unknown = host) =>
    listener?.({ source, origin, data } as unknown as MessageEvent);
  const answers = () => host.postMessage.mock.calls.slice(1).map(([message]) => message);
  const settle = () => new Promise((r) => setTimeout(r, 10));
  const click = async () => {
    root.querySelector('button')!.click();
    await settle();
  };
  return { send, answers, settle, click, root, host, stop };
}

const signer = (
  login: WebSigner['login'] = async () => ({ executor: 'wss://x.test', code: 'c1', did: 'did:scid:coasys:1:abc' }),
) => ({
  login: vi.fn(login),
  renew: vi.fn(async () => ({ renewed: true }) as never),
});

describe('the Connect frame', () => {
  it('says ready to anyone, and nothing else', () => {
    const { host } = setup();
    expect(host.postMessage).toHaveBeenCalledWith({ type: 'ready' }, '*');
    expect(host.postMessage).toHaveBeenCalledTimes(1);
  });

  it('refuses without an answer a request from an origin the registry does not list for the app', async () => {
    const s = signer();
    const { send, answers, settle, root } = setup({ signer: s });
    send(request({ origin: 'https://evil.example' }), 'https://evil.example');
    await settle();
    expect(answers()).toEqual([]);
    expect(root.textContent).toContain('Request refused');
    expect(s.login).not.toHaveBeenCalled();
  });

  it('refuses a request whose own origin field disagrees with the browser’s', async () => {
    const s = signer();
    const { send, answers, settle } = setup({ signer: s });
    send(request({ origin: 'https://other.example' }));
    await settle();
    expect(answers()).toEqual([]);
    expect(s.login).not.toHaveBeenCalled();
  });

  it('refuses an unknown app', async () => {
    const { send, answers, settle } = setup({ signer: signer() });
    send(request({ app: { appId: 'nope', name: 'x' } }));
    await settle();
    expect(answers()).toEqual([]);
  });

  it('denies a request with no usable capabilities', async () => {
    const { send, answers, settle } = setup({ signer: signer() });
    send(request({ capabilities: [{ with: { domain: 1 }, can: [] }] }));
    await settle();
    expect(answers()).toEqual([{ type: 'denied', state: 's1', reason: 'no-capabilities' }]);
  });

  it('shows the registry’s name and the exact origin, and asks nothing of the signer before a click', async () => {
    const s = signer();
    const { send, settle, root } = setup({ signer: s });
    send(request());
    await settle();
    expect(root.querySelector('.origin')?.textContent).toBe(
      `Notes at ${APP_ORIGIN} wants to connect to your Coasys. It asks for READ on everything.`,
    );
    expect(s.login).not.toHaveBeenCalled();
  });

  it('has no password, email or key-link field', async () => {
    const { send, settle, root } = setup({ signer: signer() });
    send(request());
    await settle();
    expect(root.querySelectorAll('input').length).toBe(0);
  });

  it('after the click hands the signer the checked request and answers the origin with its code', async () => {
    const s = signer();
    const { send, settle, click, answers } = setup({ signer: s });
    send(request());
    await settle();
    await click();
    const ask = s.login.mock.calls[0][0] as LoginAsk;
    expect(ask).toMatchObject({ origin: APP_ORIGIN, capabilities: CAPS, nowSeconds: 1_700_000_000, app: APP });
    expect(ask.request.codeChallenge).toBe('pkce');
    expect(answers()).toEqual([
      { type: 'connected', state: 's1', executor: 'wss://x.test', code: 'c1', did: 'did:scid:coasys:1:abc' },
    ]);
  });

  it('signs nothing while the window is covered', async () => {
    const s = signer();
    const { send, settle, click, answers } = setup({ signer: s, visible: async () => false });
    send(request());
    await settle();
    await click();
    expect(s.login).not.toHaveBeenCalled();
    expect(answers()).toEqual([{ type: 'denied', state: 's1', reason: 'This window is covered or hidden' }]);
  });

  it('where the browser cannot check the cover it signs, and the consent line says so', async () => {
    const s = signer();
    const { send, settle, click, root } = setup({ signer: s, visible: null });
    send(request());
    await settle();
    expect(root.querySelector('.origin')?.textContent).toContain("can't check that no other page covers");
    await click();
    expect(s.login).toHaveBeenCalledTimes(1);
  });

  it('denies with the signer’s reason when it fails', async () => {
    const s = signer(async () => {
      throw new Error('wrong passphrase');
    });
    const { send, settle, click, answers } = setup({ signer: s });
    send(request());
    await settle();
    await click();
    expect(answers()).toEqual([{ type: 'denied', state: 's1', reason: 'wrong passphrase' }]);
  });

  it('with no signer plugged in answers denied and holds no key of its own', async () => {
    const { send, settle, answers } = setup();
    send(request());
    await settle();
    expect(answers()).toEqual([{ type: 'denied', state: 's1', reason: 'no-signer' }]);
  });

  it('renews only for the origin and session that connected, and forgets on sign-out', async () => {
    const s = signer();
    const { send, settle, click, answers } = setup({ signer: s });
    send(request());
    await settle();
    await click();
    const renew = {
      type: 'renew',
      state: 's1',
      executor: 'wss://x.test',
      grantId: 'g1',
      challenge: { challenge: 'ch', executor: 'e' },
    };
    send(renew, 'https://evil.example');
    await settle();
    expect(s.renew).not.toHaveBeenCalled();
    send(renew);
    await settle();
    expect(s.renew).toHaveBeenCalledWith({
      origin: APP_ORIGIN,
      executor: 'wss://x.test',
      challenge: renew.challenge,
      grantId: 'g1',
      nowSeconds: 1_700_000_000,
    });
    expect(answers().at(-1)).toEqual({ type: 'renewed', state: 's1', proof: { renewed: true } });
    const before = answers().length;
    send({ type: 'sign-out', state: 's1' });
    send(renew);
    await settle();
    expect(answers().length).toBe(before);
  });

  it('ignores messages from any window but the host', async () => {
    const s = signer();
    const { send, settle, answers, root } = setup({ signer: s });
    send(request(), APP_ORIGIN, {});
    await settle();
    expect(answers()).toEqual([]);
    expect(root.textContent).toBe('');
    expect(s.login).not.toHaveBeenCalled();
  });
});

describe('capabilities', () => {
  it('cleans to the known members only', () => {
    expect(cleanCapabilities([{ with: { domain: 'd', pointers: ['p'], extra: 1 }, can: ['READ'], extra: 2 }])).toEqual([
      { with: { domain: 'd', pointers: ['p'] }, can: ['READ'] },
    ]);
    expect(cleanCapabilities([])).toBeUndefined();
    expect(cleanCapabilities('x')).toBeUndefined();
  });

  it('puts full access first and names every capability', () => {
    const text = describeCapabilities([
      { with: { domain: 'perspective', pointers: ['p1'] }, can: ['READ'] },
      { with: { domain: '*', pointers: ['*'] }, can: ['*'] },
    ]);
    expect(text).toBe('full access to everything; READ on perspective (only p1)');
  });
});
