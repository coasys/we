import { statementBytes } from '@coasys/identity-wasm';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { browserSignature, FakeExecutor, fakeRegistry, FakeStore, fixtureKey, world } from '../tests/fakes.ts';
import { type BrowserKey, KEY_MAX_AGE_MS, type KeyVault, type RecordSeen } from './browserKey.ts';
import { startFrame } from './frame.ts';
import { pickerList } from './record.ts';
import { platformRegistry } from './registry.ts';
import { StoreClient } from './store.ts';
import { Screen, TOO_OLD } from './ui.ts';

const APP = 'https://app.test';
const EXEC = world.executorAddress;
const EXEC_ORIGIN = 'http://127.0.0.1:4403';
const CAPS = [{ with: { domain: '*', pointers: ['*'] }, can: ['READ'] }];
const request = (over: Record<string, unknown> = {}) => ({
  type: 'connect',
  app: { appId: 'app1', name: 'Notes', description: 'Notes' },
  origin: APP,
  capabilities: CAPS,
  state: 'state-1',
  codeChallenge: 'pkce-challenge',
  ...over,
});

const until = async (check: () => boolean, what: string) => {
  for (let i = 0; i < 300; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`timed out waiting for ${what}`);
};

let stops: (() => void)[] = [];
afterEach(() => {
  stops.forEach((stop) => stop());
  stops = [];
});

const NOW = world.now * 1000;

async function setup(
  options: {
    supported?: boolean;
    /** `null`: the browser cannot check whether the window is covered. */
    visible?: boolean | null;
    executorRefuses?: boolean;
    linked?: boolean;
    storeFor?: (store: FakeStore) => typeof fetch;
  } = {},
) {
  const store = new FakeStore('https://store.test');
  const executor = new FakeExecutor(EXEC_ORIGIN);
  const linked = options.linked
    ? { ...(await fixtureKey(NOW)), scid: world.scid, keyId: world.browser.keyId }
    : undefined;
  if (linked) store.claimed = { offerId: world.browser.offerId };
  let saved: BrowserKey | undefined = linked ?? (await fixtureKey(NOW));
  const vault: KeyVault = {
    load: async () => saved,
    save: async (k) => void (saved = k),
    clear: async () => void (saved = undefined),
  };
  const clock = { now: NOW };
  const host = { postMessage: vi.fn() } as unknown as Window & { postMessage: ReturnType<typeof vi.fn> };
  const root = document.createElement('div');
  document.body.append(root);
  stops.push(
    startFrame({
      self: window,
      host,
      screen: new Screen(root),
      registry: platformRegistry(
        'https://platform.test',
        fakeRegistry({ app1: { name: 'Notes', origins: [APP], firstParty: false } }) as typeof fetch,
      ),
      store: new StoreClient(
        store.base,
        store.storeKey,
        options.storeFor?.(store) ?? (store.fetch as typeof fetch),
        () => clock.now,
      ),
      hint: 'Browser',
      vault,
      supported: async () => options.supported ?? true,
      visible: options.visible === null ? null : async () => options.visible ?? true,
      now: () => clock.now,
      executor: () => ({
        sessionChallenge: async () => executor.sessionChallenge(),
        loginWithKeyForWeb: async (proof) => {
          const answer = options.executorRefuses ? 'origin' : executor.login(proof as never);
          if (typeof answer === 'string') throw new Error(answer);
          return answer;
        },
        close() {},
      }),
    }),
  );
  const send = (data: unknown, origin = APP, source: unknown = host) =>
    window.dispatchEvent(new MessageEvent('message', { data, origin, source: source as MessageEventSource }));
  const posted = () => host.postMessage.mock.calls.filter(([m]) => (m as { type: string }).type !== 'ready');
  const text = () => root.textContent ?? '';
  const picker = () => !!root.querySelector('.devices');
  /** Runs a whole connect: link the browser (when it has no scid), pick the executor, wait for the answer. */
  async function connect(state = 'state-1') {
    send(request({ state }));
    await until(() => picker() || /coasys:device:1:/.test(root.innerHTML), 'the link or the picker');
    if (!picker()) {
      store.offer();
      await until(picker, 'the picker');
    }
    root.querySelector<HTMLButtonElement>('.devices button')!.click();
    await until(() => posted().length > 0, 'the answer');
  }
  return { store, executor, host, root, send, posted, text, picker, connect, clock, vault: () => saved };
}

describe('the Connect frame', () => {
  it('announces itself to its host', async () => {
    const t = await setup();
    expect(t.host.postMessage).toHaveBeenCalledWith({ type: 'ready' }, '*');
  });

  it('refuses an origin the registry does not list, and answers nothing', async () => {
    const t = await setup();
    t.send(request({ origin: 'https://evil.test' }), 'https://evil.test');
    await until(() => t.text().includes('Request refused'), 'the refusal');
    expect(t.posted()).toEqual([]);
  });

  it('refuses a request whose origin field differs from the browser-reported origin', async () => {
    const t = await setup();
    // From the registered origin, so only the request's own field is wrong.
    t.send(request({ origin: 'https://other.test' }), APP);
    await until(() => t.text().includes('Request refused'), 'the refusal');
    expect(t.posted()).toEqual([]);
  });

  it('refuses an app the registry does not know', async () => {
    const t = await setup();
    t.send(request({ app: { appId: 'nobody', name: 'X', description: 'X' } }));
    await until(() => t.text().includes('Request refused'), 'the refusal');
    expect(t.posted()).toEqual([]);
  });

  it('ignores a message that does not come from its host window', async () => {
    const t = await setup();
    t.send(request(), APP, {});
    await new Promise((r) => setTimeout(r, 50));
    expect(t.text()).toBe('');
    expect(t.posted()).toEqual([]);
  });

  it('ignores a request without a state', async () => {
    const t = await setup();
    t.send(request({ state: '' }));
    await new Promise((r) => setTimeout(r, 50));
    expect(t.text()).toBe('');
  });

  it('shows "too old" and does not touch the key when the browser lacks Ed25519', async () => {
    const t = await setup({ supported: false });
    t.send(request());
    await until(() => t.text().includes(TOO_OLD), 'the too-old screen');
    expect(t.text()).toContain('https://app.test');
    expect(t.posted()).toEqual([]);
  });

  it("links the browser, lists only the person's executors, and answers the exact origin", async () => {
    const t = await setup();
    await t.connect();
    expect(t.root.querySelector('input[type=password]')).toBeNull();
    expect(t.executor.logins).toHaveLength(1);
    expect(t.executor.logins[0].proof.statement).toMatchObject({
      v: 1,
      purpose: 'login',
      key: world.browser.signMultikey,
      scid: `did:scid:coasys:1:${world.scid}`,
      audience: EXEC_ORIGIN,
      executor: t.executor.did,
      codeChallenge: 'pkce-challenge',
      client: { kind: 'web', origin: APP },
      // the app and what it asks are inside the signed bytes: the executor grants exactly these
      app: { appId: 'app1', capabilities: CAPS },
    });
    expect(t.executor.logins[0]).toMatchObject({ appId: 'app1', capabilities: CAPS });
    expect(t.posted()).toEqual([
      [
        { type: 'connected', state: 'state-1', executor: EXEC, code: 'code-1', did: `did:scid:coasys:1:${world.scid}` },
        APP,
      ],
    ]);
    expect(t.vault()).toMatchObject({ scid: world.scid, keyId: world.browser.keyId });
    expect(t.store.refused).toEqual([]);
  });

  it('waits for the holder to seal the private record to a browser it has just linked', async () => {
    const t = await setup();
    t.store.recordLag = 2;
    await t.connect();
    expect(t.store.recordLag).toBe(0);
    expect(t.posted()).toEqual([
      [
        { type: 'connected', state: 'state-1', executor: EXEC, code: 'code-1', did: `did:scid:coasys:1:${world.scid}` },
        APP,
      ],
    ]);
  });

  it('keeps what it accepted of the private record in the vault, and refuses an older record afterwards', async () => {
    const t = await setup({ linked: true });
    await t.connect();
    expect(t.vault()?.seen).toMatchObject({ version: 1 });

    const fake = new FakeStore('https://store.test');
    fake.claimed = { offerId: world.browser.offerId };
    const store = new StoreClient(fake.base, fake.storeKey, fake.fetch as typeof fetch, () => NOW);
    let saved: BrowserKey | undefined;
    const vault: KeyVault = {
      load: async () => saved,
      save: async (k) => void (saved = k),
      clear: async () => void (saved = undefined),
    };
    const key = { ...(await fixtureKey(NOW)), scid: world.scid, keyId: world.browser.keyId };
    expect(await pickerList(store, key, vault, world.browser.keyId, world.scid)).toHaveLength(1);
    expect(saved?.seen).toMatchObject({ version: 1 });

    // the store serves version 1 again to a browser that has accepted version 2
    const ahead = { ...key, seen: { ...(saved?.seen as RecordSeen), version: 2 } };
    await expect(pickerList(store, ahead, vault, world.browser.keyId, world.scid)).rejects.toBeDefined();
  });

  it('shows the device link of the browser key, and lists only the device that runs an executor', async () => {
    const t = await setup();
    t.send(request());
    await until(() => /coasys:device:1:/.test(t.root.innerHTML), 'the link');
    expect(t.text()).toContain('Notes at https://app.test wants to connect');
    // The holder lists the device as a browser only when it reads this web link (`browser_link` in ad4m).
    expect(t.root.querySelector('.link')?.textContent).toMatch(
      new RegExp(`^${window.location.origin.replace(/[.:/]/g, '\\$&')}/link#coasys:device:1:`),
    );
    expect(window.location.origin).toMatch(/^https?:\/\//);
    t.store.offer();
    await until(t.picker, 'the picker');
    // The executor's address is on the button: it is what the login is signed for.
    expect([...t.root.querySelectorAll('.devices button')].map((b) => b.textContent)).toEqual([
      `MacBook Pro · Computer · ${new URL(EXEC).host}`,
    ]);
  });

  it('shows the match code the holder shows', async () => {
    const t = await setup();
    t.send(request());
    await until(() => /coasys:device:1:/.test(t.root.innerHTML), 'the link');
    t.store.offer();
    await until(() => t.text().includes('Compare this code') || t.picker(), 'the match code');
    expect(t.store.claimed).toBeDefined();
    expect(t.store.match()).toMatch(/^[A-Z2-7]{3} [A-Z2-7]{3}$/);
  });

  it('drops a message that is not a ticket from the inbox and keeps waiting', async () => {
    const t = await setup();
    t.send(request());
    await until(() => /coasys:device:1:/.test(t.root.innerHTML), 'the link');
    t.store.offer('not-a-sealed-message');
    await new Promise((r) => setTimeout(r, 300));
    expect(t.store.claimed).toBeUndefined();
    expect(t.picker()).toBe(false);
    t.store.offer();
    await until(t.picker, 'the picker');
  });

  it('goes straight to the picker when the browser key is linked', async () => {
    const t = await setup({ linked: true });
    t.send(request({ state: 's2' }));
    await until(t.picker, 'the picker');
    expect(t.text()).not.toContain('Link this browser');
  });

  it('drops a key older than 30 days and makes a new one to link', async () => {
    const t = await setup({ linked: true });
    t.clock.now += KEY_MAX_AGE_MS + 1000;
    t.send(request({ state: 's2' }));
    // The fake store knows only the fixture key, so it refuses the new key's inbox read: what counts is the new key.
    await until(() => t.vault()?.signMultikey !== world.browser.signMultikey, 'a new key');
    expect(t.vault()?.scid).toBeUndefined();
  });

  it('keeps a key just inside 30 days', async () => {
    const t = await setup({ linked: true });
    t.clock.now += KEY_MAX_AGE_MS - 1000;
    t.send(request({ state: 's2' }));
    await until(t.picker, 'the picker');
  });

  it('answers "denied" and lists nothing when the record is not the one the store signed for', async () => {
    const t = await setup({
      linked: true,
      storeFor: (store) => async (input, init) => {
        const response = await store.fetch(input, init);
        if (!new URL(new Request(input).url).pathname.startsWith('/v1/private/')) return response;
        const body = await response.json();
        return new Response(JSON.stringify({ ...body, record: { ...body.record, version: body.record.version + 1 } }), {
          status: 200,
        });
      },
    });
    t.send(request());
    await until(() => t.posted().length > 0, 'the denial');
    expect(t.posted()).toEqual([[{ type: 'denied', state: 'state-1', reason: expect.any(String) }, APP]]);
    expect(t.picker()).toBe(false);
    expect(t.executor.logins).toEqual([]);
  });

  it('signs nothing and answers "denied" when its window is covered or hidden', async () => {
    const t = await setup({ linked: true, visible: false });
    await t.connect();
    expect(t.executor.logins).toEqual([]);
    expect(t.posted()).toEqual([
      [{ type: 'denied', state: 'state-1', reason: 'This window is covered or hidden' }, APP],
    ]);
  });

  it('signs where the browser cannot check for a cover, and says so on the consent line', async () => {
    const t = await setup({ linked: true, visible: null });
    await t.connect();
    expect(t.text()).toContain("This browser can't check that no other page covers this window.");
    expect(t.executor.logins).toHaveLength(1);
  });

  it('does not say it could not check where the browser checks', async () => {
    const t = await setup({ linked: true });
    await t.connect();
    expect(t.text()).not.toContain("can't check");
  });

  it('says which app is connected by the name the registry gives it, not the name the page sent', async () => {
    const t = await setup({ linked: true });
    t.send(request({ app: { appId: 'app1', name: 'Your bank', description: 'x' } }));
    await until(t.picker, 'the picker');
    t.root.querySelector<HTMLButtonElement>('.devices button')!.click();
    await until(() => t.text().includes('is connected'), 'the success line');
    expect(t.text()).toContain('Notes is connected.');
    expect(t.text()).not.toContain('Your bank');
  });

  it('signs only the capability fields it knows, and shows what the app asks for', async () => {
    const t = await setup({ linked: true });
    const asked = [{ with: { domain: '*', pointers: ['*'], extra: 1 }, can: ['READ'], sneaky: true }];
    t.send(request({ capabilities: asked }));
    await until(t.picker, 'the picker');
    expect(t.text()).toContain('It asks for');
    t.root.querySelector<HTMLButtonElement>('.devices button')!.click();
    await until(() => t.posted().length > 0, 'the answer');
    expect(t.executor.logins[0].capabilities).toEqual(CAPS);
  });

  it('shows every capability it signs, with its pointers, and full access first', async () => {
    const t = await setup({ linked: true });
    const narrow = (n: number) => ({ with: { domain: 'perspective', pointers: [`p${n}`] }, can: ['READ'] });
    const asked = [narrow(1), narrow(2), narrow(3), narrow(4), { with: { domain: '*', pointers: ['*'] }, can: ['*'] }];
    t.send(request({ capabilities: asked }));
    await until(t.picker, 'the picker');
    expect(t.text()).toContain(
      'It asks for full access to everything; READ on perspective (only p1); READ on perspective (only p2); ' +
        'READ on perspective (only p3); READ on perspective (only p4).',
    );
    expect(t.text()).not.toContain('more');
  });

  it('answers "denied" when the app asks for no capability', async () => {
    const t = await setup({ linked: true });
    t.send(request({ capabilities: [] }));
    await until(() => t.posted().length > 0, 'the denial');
    expect(t.posted()).toEqual([[{ type: 'denied', state: 'state-1', reason: 'no-capabilities' }, APP]]);
    expect(t.executor.logins).toEqual([]);
  });

  it('answers "denied" at the exact origin when the executor refuses', async () => {
    const t = await setup({ executorRefuses: true, linked: true });
    await t.connect();
    expect(t.posted()).toEqual([[{ type: 'denied', state: 'state-1', reason: 'origin' }, APP]]);
  });

  describe('renew and sign-out', () => {
    const renew = (t: Awaited<ReturnType<typeof setup>>, over: Record<string, unknown> = {}) => ({
      type: 'renew',
      state: 'state-1',
      executor: EXEC,
      challenge: t.executor.sessionChallenge(),
      grantId: 'grant-9',
      ...over,
    });

    it('signs a renew statement for the grant and answers the exact origin', async () => {
      const t = await setup({ linked: true });
      await t.connect();
      t.host.postMessage.mockClear();
      const message = renew(t);
      t.send(message);
      await until(() => t.posted().length > 0, 'the renewed message');
      const [[answer, target]] = t.posted() as [
        [{ type: string; state: string; proof: { statement: Record<string, unknown>; sig: string } }, string],
      ];
      expect(target).toBe(APP);
      expect(answer).toMatchObject({ type: 'renewed', state: 'state-1' });
      expect(answer.proof.statement).toMatchObject({
        purpose: 'renew',
        grant: 'grant-9',
        audience: EXEC_ORIGIN,
        client: { kind: 'web', origin: APP },
        challenge: message.challenge.challenge,
      });
      expect(answer.proof.statement.codeChallenge).toBeUndefined();
      expect(answer.proof.sig).toBe(browserSignature(statementBytes(answer.proof.statement)));
    });

    it('answers "denied" at the exact origin when it cannot sign the renew', async () => {
      const t = await setup({ linked: true });
      await t.connect();
      t.host.postMessage.mockClear();
      t.send(renew(t, { executor: 'not a url' }));
      await until(() => t.posted().length > 0, 'the denial');
      expect(t.posted()).toEqual([[{ type: 'denied', state: 'state-1', reason: expect.any(String) }, APP]]);
    });

    it('ignores a renew for a state it never opened', async () => {
      const t = await setup({ linked: true });
      await t.connect();
      t.host.postMessage.mockClear();
      t.send(renew(t, { state: 'other' }));
      await new Promise((r) => setTimeout(r, 80));
      expect(t.posted()).toEqual([]);
    });

    it('ignores a renew from an origin other than the one that connected', async () => {
      const t = await setup({ linked: true });
      await t.connect();
      t.host.postMessage.mockClear();
      t.send(renew(t), 'https://evil.test');
      await new Promise((r) => setTimeout(r, 80));
      expect(t.posted()).toEqual([]);
    });

    it('forgets the session on sign-out, and only for the origin that owns it', async () => {
      const t = await setup({ linked: true });
      await t.connect();
      t.host.postMessage.mockClear();
      t.send({ type: 'sign-out', state: 'state-1' }, 'https://evil.test');
      t.send(renew(t));
      await until(() => t.posted().length > 0, 'a renewal after a foreign sign-out');
      t.host.postMessage.mockClear();
      t.send({ type: 'sign-out', state: 'state-1' });
      t.send(renew(t));
      await new Promise((r) => setTimeout(r, 80));
      expect(t.posted()).toEqual([]);
    });
  });
});
