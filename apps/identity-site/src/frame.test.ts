import { describe, expect, it, vi } from 'vitest';

import {
  cleanCapabilities,
  describeCapabilities,
  type LoginAsk,
  NeedsLink,
  requestFromQuery,
  startFrame,
  type WebSigner,
} from './frame.ts';
import type { HostList } from './hosts.ts';
import { Stage } from './look/parts.ts';
import { type RegisteredApp, staticRegistry } from './registry.ts';
import { Screen } from './screens/connect.ts';

const APP_ORIGIN = 'https://notes.example';
const APP: RegisteredApp = { origin: APP_ORIGIN, name: 'Notes' };
const HOST = 'https://host.example';
const CAPS = [{ with: { domain: '*', pointers: ['*'] }, can: ['READ'] }];
const request = (over: Record<string, unknown> = {}) => ({
  type: 'connect',
  app: { appId: 'notes', name: 'Page-chosen name', description: 'd' },
  origin: APP_ORIGIN,
  capabilities: CAPS,
  state: 's1',
  codeChallenge: 'pkce',
  host: HOST,
  ...over,
});

/** A frame over two fake windows; `send` delivers a message the way the browser would. */
function setup(
  opts: {
    signer?: WebSigner;
    visible?: (() => Promise<boolean>) | null;
    apps?: RegisteredApp[];
    hosts?: () => Promise<HostList>;
    onboard?: (app: RegisteredApp, again?: boolean) => Promise<void>;
  } = {},
) {
  let listener: ((event: MessageEvent) => void) | undefined;
  const host = { postMessage: vi.fn() };
  const self = {
    addEventListener: (_: string, l: (event: MessageEvent) => void) => void (listener = l),
    removeEventListener: () => void (listener = undefined),
  };
  const root = document.createElement('div');
  // A form takes a submit only in a document.
  document.body.append(root);
  const stop = startFrame({
    self: self as unknown as Window,
    host: host as unknown as Window,
    screen: new Screen(new Stage(root)),
    registry: staticRegistry(Object.fromEntries((opts.apps ?? [APP]).map((a) => [a.origin, a.name]))),
    signer: opts.signer,
    hosts: opts.hosts,
    onboard: opts.onboard,
    visible: opts.visible === undefined ? async () => true : opts.visible,
    now: () => 1_700_000_000_000,
  });
  const send = (data: unknown, origin = APP_ORIGIN, source: unknown = host) =>
    listener?.({ source, origin, data } as unknown as MessageEvent);
  const answers = () => host.postMessage.mock.calls.slice(1).map(([message]) => message);
  const settle = () => new Promise((r) => setTimeout(r, 10));
  const click = async () => {
    [...root.querySelectorAll('button')].find((b) => b.textContent === 'Sign in')!.click();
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

  it('knows an app by the origin the browser reports and this build’s list, not by what the message says', async () => {
    const s = signer();
    const { send, answers, settle, root } = setup({ signer: s });
    const claims = { origin: APP_ORIGIN, listed: true, app: { appId: 'notes', name: 'Notes', origin: APP_ORIGIN } };
    send(request(claims), 'https://evil.example');
    await settle();
    expect(root.textContent).toContain('Request refused');
    expect(root.textContent).not.toContain('Notes');
    expect(answers()).toEqual([]);
    expect(s.login).not.toHaveBeenCalled();
  });

  it('takes one request for one window: a later message changes nothing the person sees or agrees to', async () => {
    const s = signer();
    const onboard = vi.fn(async () => undefined);
    const { send, answers, settle, click, root } = setup({ signer: s, onboard });
    send(request());
    await settle();
    const shown = root.innerHTML;
    send(request({ state: 's2', host: 'https://other.example', capabilities: [{ ...CAPS[0], can: ['*'] }] }));
    send({ type: 'renew', state: 's3', executor: HOST, grantId: 'g', challenge: { challenge: 'c' } });
    for (const type of ['approve', 'create', 'remove', 'restore', 'connected']) send({ type, state: 's1', host: HOST });
    await settle();
    expect(root.innerHTML).toBe(shown);
    expect(onboard).toHaveBeenCalledOnce();
    expect(s.login).not.toHaveBeenCalled();
    expect(s.renew).not.toHaveBeenCalled();
    expect(answers()).toEqual([]);
    await click();
    expect(s.login.mock.calls[0][0]).toMatchObject({ host: HOST, capabilities: CAPS });
    expect(answers()).toMatchObject([{ type: 'connected', state: 's1' }]);
  });

  it('refuses a request whose own origin field disagrees with the browser’s', async () => {
    const s = signer();
    const { send, answers, settle } = setup({ signer: s });
    send(request({ origin: 'https://other.example' }));
    await settle();
    expect(answers()).toEqual([]);
    expect(s.login).not.toHaveBeenCalled();
  });

  it('asks the person for the host when the app names none, and signs in to the one typed', async () => {
    const s = signer();
    const { send, settle, root, answers } = setup({ signer: s });
    send(request({ host: undefined }));
    await settle();
    const input = root.querySelector('input')!;
    input.value = 'typed.example';
    root.querySelector('button')!.click();
    await settle();
    expect((s.login.mock.calls[0][0] as LoginAsk).host).toBe('typed.example');
    expect(answers()).toHaveLength(1);
  });

  describe('with the person’s own hosts', () => {
    const option = (name: string) => ({
      name,
      url: `https://${name}.example`,
      address: `${name}.example`,
      onlyThere: false,
    });
    const open = async (list: HostList, over: Record<string, unknown> = { host: undefined }) => {
      const s = signer();
      const frame = setup({ signer: s, hosts: async () => list });
      frame.send(request(over));
      await frame.settle();
      const press = async (text: string) => {
        [...frame.root.querySelectorAll('button')].find((b) => b.textContent === text)!.click();
        await frame.settle();
      };
      return { ...frame, press, host: () => (s.login.mock.calls[0]?.[0] as LoginAsk | undefined)?.host };
    };

    it('picks the first and lets the person take another; no address is typed', async () => {
      const f = await open({ options: [option('garden'), option('attic')], canAdd: false });
      expect(f.root.querySelector('.from')).not.toBeNull();
      expect(f.root.querySelector('input[type=text]')).toBeNull();
      const radios = [...f.root.querySelectorAll<HTMLInputElement>('input[type=radio]')];
      expect(radios.map((r) => r.checked)).toEqual([true, false]);
      radios[1].click();
      radios[1].dispatchEvent(new Event('change'));
      expect(f.host()).toBeUndefined();
      await f.press('Sign in');
      expect(f.host()).toBe('https://attic.example');
    });

    it('shows the only host there is and waits for the click', async () => {
      const f = await open({ options: [option('garden')], canAdd: false });
      expect(f.root.textContent).toContain('garden.example');
      expect(f.host()).toBeUndefined();
      await f.press('Sign in');
      expect(f.host()).toBe('https://garden.example');
    });

    it('takes a typed address instead', async () => {
      const f = await open({ options: [option('garden')], canAdd: false });
      await f.press('Use another address');
      f.root.querySelector('input')!.value = 'other.example';
      await f.press('Sign in');
      expect(f.host()).toBe('other.example');
    });

    it('uses the host the app names, and offers no other', async () => {
      const f = await open({ options: [option('garden')], canAdd: false }, {});
      expect(f.root.querySelector('input')).toBeNull();
      await f.press('Sign in');
      expect(f.host()).toBe(HOST);
    });

    it('sends a browser whose link is over to the link page, and keeps the window open for it', async () => {
      const s = signer();
      const f = setup({ signer: s, hosts: () => Promise.reject(new NeedsLink('This browser was removed.')) });
      f.send(request({ host: undefined }));
      await f.settle();
      expect(f.root.querySelector('a[href="/link"]')).not.toBeNull();
      expect(f.root.textContent).toContain('This browser was removed.');
      expect(f.answers()).toEqual([]);
      expect(s.login).not.toHaveBeenCalled();
    });

    it('gives a browser with no key one first, in this window, and then goes on with the app’s request', async () => {
      const s = signer();
      const steps: string[] = [];
      let linked = false;
      const f = setup({
        signer: s,
        onboard: async (app, again) => {
          steps.push(`${app.name} ${again ?? false}`);
          if (again) linked = true;
        },
        hosts: () =>
          linked
            ? Promise.resolve({ options: [option('garden')], canAdd: false })
            : Promise.reject(new NeedsLink('This browser was removed.')),
      });
      f.send(request({ host: undefined }));
      await f.settle();
      expect(steps).toEqual(['Notes false']);
      const link = [...f.root.querySelectorAll('button')].find((b) => b.textContent === 'Link this computer')!;
      link.click();
      await f.settle();
      expect(steps).toEqual(['Notes false', 'Notes true']);
      await f.click();
      expect(s.login).toHaveBeenCalledTimes(1);
      expect(f.answers()).toMatchObject([{ type: 'connected' }]);
    });

    it('shows the text of a host’s name as text', async () => {
      const f = await open({ options: [{ ...option('x'), name: '<b>coasys.id</b>' }], canAdd: false });
      expect(f.root.querySelector('.choices b')).toBeNull();
      expect(f.root.querySelector('.choices')?.textContent).toBe('<b>coasys.id</b>x.example');
    });

    it.each([
      ['none', false, 'Sign in to a host on your phone once', false],
      ['none', true, 'Enter the address of one', true],
      ['unnamed', false, 'Add its address', false],
      ['not-shared', false, 'Open coasys.id', false],
      ['failed', false, 'did not load', true],
    ] as const)('says what to do when the list is empty: %s, master key here: %s', async (why, canAdd, text, field) => {
      const f = await open({ options: [], why, canAdd });
      expect(f.root.textContent).toContain(text);
      expect(f.root.querySelector('input') !== null).toBe(field);
      if (!field) await f.press('Use another address');
      expect(f.root.querySelector('input')).not.toBeNull();
    });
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
    expect(root.querySelector('.from')?.textContent).toBe(`Notes${APP_ORIGIN}`);
    expect(root.querySelector('h1')?.textContent).toBe('Sign in to Notes?');
    expect(root.textContent).toContain('It asks for READ on everything.');
    expect(s.login).not.toHaveBeenCalled();
  });

  it('with the host named by the app has no field at all: no password, email or key to type', async () => {
    const { send, settle, root } = setup({ signer: signer() });
    send(request());
    await settle();
    expect(root.querySelectorAll('input').length).toBe(0);
    expect(root.querySelector('.item')?.textContent).toContain(HOST);
  });

  it('after the click hands the signer the checked request and answers the origin with its code', async () => {
    const s = signer();
    const { send, settle, click, answers } = setup({ signer: s });
    send(request());
    await settle();
    await click();
    const ask = s.login.mock.calls[0][0] as LoginAsk;
    expect(ask).toMatchObject({
      origin: APP_ORIGIN,
      capabilities: CAPS,
      nowSeconds: 1_700_000_000,
      app: APP,
      host: HOST,
    });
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
    expect(root.textContent).toContain('can’t check that no other page covers');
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

  it('renews for a listed origin only, in a fresh popup that has connected nothing', async () => {
    const s = signer();
    const { send, settle, answers } = setup({ signer: s });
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
    expect(answers()).toHaveLength(1);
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

describe('a renewal in a freshly opened popup', () => {
  it('is signed from the stored master key though the popup holds no state of it', async () => {
    const s = signer();
    const { send, answers, settle } = setup({ signer: s });
    send({
      type: 'renew',
      state: 'never-seen',
      executor: HOST,
      grantId: 'g1',
      challenge: { challenge: 'c', executor: 'did:key:zE' },
    });
    await settle();
    expect(s.renew).toHaveBeenCalledOnce();
    expect(answers()).toEqual([{ type: 'renewed', state: 'never-seen', proof: { renewed: true } }]);
  });

  it('is refused for an origin the registry does not list', async () => {
    const s = signer();
    const { send, answers, settle } = setup({ signer: s });
    send({ type: 'renew', state: 's', executor: HOST, grantId: 'g1', challenge: {} }, 'https://evil.example');
    await settle();
    expect(s.renew).not.toHaveBeenCalled();
    expect(answers()).toEqual([]);
  });

  it('answers denied with the reason when the master key cannot sign', async () => {
    const s = signer();
    s.renew.mockRejectedValueOnce(new Error('There is no ID in this browser.'));
    const { send, answers, settle } = setup({ signer: s });
    send({ type: 'renew', state: 's', executor: HOST, grantId: 'g1', challenge: { challenge: 'c' } });
    await settle();
    expect(answers()).toEqual([{ type: 'denied', state: 's', reason: 'There is no ID in this browser.' }]);
  });
});

describe('the redirect fallback', () => {
  const query = (over: Record<string, string> = {}) =>
    '?' +
    new URLSearchParams({
      appId: 'notes',
      name: 'Page-chosen name',
      description: 'd',
      origin: APP_ORIGIN,
      capabilities: JSON.stringify(CAPS),
      state: 's1',
      codeChallenge: 'pkce',
      return: `${APP_ORIGIN}/back?x=1`,
      ...over,
    });

  function redirected(search: string, s: WebSigner | undefined, apps: RegisteredApp[] = [APP]) {
    const parsed = requestFromQuery(search)!;
    const go = vi.fn();
    const root = document.createElement('div');
    startFrame({
      self: { addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as Window,
      screen: new Screen(new Stage(root)),
      registry: staticRegistry(Object.fromEntries(apps.map((a) => [a.origin, a.name]))),
      signer: s,
      visible: async () => true,
      now: () => 1_700_000_000_000,
      redirect: { ...parsed, go },
    });
    const settle = () => new Promise((r) => setTimeout(r, 10));
    return { go, root, settle };
  }
  const answerIn = (url: string) => JSON.parse(new URLSearchParams(new URL(url).hash.slice(1)).get('coasys-connect')!);

  it('reads the request from the query', () => {
    const parsed = requestFromQuery(query({ host: HOST }))!;
    expect(parsed.returnUrl.href).toBe(`${APP_ORIGIN}/back?x=1`);
    expect(parsed.request).toMatchObject({
      type: 'connect',
      app: { appId: 'notes', name: 'Page-chosen name', description: 'd' },
      origin: APP_ORIGIN,
      capabilities: CAPS,
      state: 's1',
      codeChallenge: 'pkce',
      host: HOST,
    });
  });

  it('is no request when a field is missing, capabilities are not JSON, or return is not http(s)', () => {
    expect(requestFromQuery('')).toBeUndefined();
    expect(requestFromQuery(query({ capabilities: 'nope' }))).toBeUndefined();
    expect(requestFromQuery(query({ return: 'javascript:alert(1)' }))).toBeUndefined();
    expect(requestFromQuery(query({ state: '' }))).toBeUndefined();
  });

  it('signs in after the person’s click and returns to the app with the answer in the fragment', async () => {
    const s = signer();
    const { go, root, settle } = redirected(query({ host: HOST }), s);
    await settle();
    expect(root.textContent).toContain('Notes');
    expect(go).not.toHaveBeenCalled();
    root.querySelector('button')!.click();
    await settle();
    expect(go).toHaveBeenCalledOnce();
    const url = go.mock.calls[0][0] as string;
    expect(url.startsWith(`${APP_ORIGIN}/back?x=1#`)).toBe(true);
    expect(answerIn(url)).toEqual({
      type: 'connected',
      state: 's1',
      executor: 'wss://x.test',
      code: 'c1',
      did: 'did:scid:coasys:1:abc',
    });
  });

  it('returns denied with the reason when the sign-in fails', async () => {
    const s = signer(async () => {
      throw new Error('not-known');
    });
    const { go, root, settle } = redirected(query({ host: HOST }), s);
    await settle();
    root.querySelector('button')!.click();
    await settle();
    expect(answerIn(go.mock.calls[0][0])).toEqual({ type: 'denied', state: 's1', reason: 'not-known' });
  });

  it('refuses, and goes nowhere, when the return address is not the listed app’s origin', async () => {
    const s = signer();
    const { go, root, settle } = redirected(query({ return: 'https://evil.example/steal' }), s);
    await settle();
    expect(root.textContent).toContain('Request refused');
    expect(go).not.toHaveBeenCalled();
    expect(s.login).not.toHaveBeenCalled();
  });

  it('refuses when the request names another origin than the return address', async () => {
    const s = signer();
    const { go, root, settle } = redirected(query({ origin: 'https://other.example' }), s);
    await settle();
    expect(root.textContent).toContain('Request refused');
    expect(go).not.toHaveBeenCalled();
  });
});
