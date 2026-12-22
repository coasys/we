import { BrowserLink } from '@coasys/identity-wasm';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { base58, linkStore, mePage, phoneWithIdentity, unbase58 } from '../tests/linkStore.ts';
import { person } from '../tests/page.ts';
import { memoryBrowserKeyVault, memoryMasterVault } from '../tests/vault.ts';
import { isDeviceLink, openBrowserLink } from './approveLink.ts';
import { forget, linkStatus } from './browserKey.ts';
import { liveKeys } from './browsers.ts';
import { browserSigner, pageSigner } from './browserSigner.ts';
import { CameraError } from './camera.ts';
import { type LoginAsk, NeedsLink, type WebSigner } from './frame.ts';
import { browserName, runLink } from './link.ts';
import { Stage } from './look/parts.ts';
import { idGroups } from './look/parts.ts';
import { runApprovePage } from './screens/approve.ts';
import { Screen } from './screens/connect.ts';
import { runLinkPage } from './screens/link.ts';
import { runMePage } from './screens/me.ts';
import type { Executor } from './session.ts';

const ORIGIN = 'https://coasys.test';

/** What `checkMessage` refuses with. The wasm makes no ticket for an app's key that a test could send. */
const refusal = vi.hoisted(() => ({ reason: '' }));
vi.mock('@coasys/identity-wasm', async (original) => {
  const real = await original<typeof import('@coasys/identity-wasm')>();
  return {
    ...real,
    checkMessage: (...args: Parameters<typeof real.checkMessage>) => {
      const checked: unknown = real.checkMessage(...args);
      if (refusal.reason) throw { code: 'link', reason: refusal.reason, detail: '' };
      return checked;
    },
  };
});

/** The device string of a browser's link, as an app would show it: the same keys, `kind: "device"`. */
function asApp(link: string): string {
  const text = link.split('#')[1];
  const prefix = 'coasys:device:1:';
  const device = JSON.parse(unbase58(text.slice(prefix.length))) as { kind: string };
  expect(device.kind).toBe('browser');
  return prefix + base58(JSON.stringify({ ...device, kind: 'device' }));
}

/** The computer's page and the phone's page over one store. The phone's camera sees the code `scanned`. */
async function world() {
  const net = linkStore();
  onTestFinished(net.close);
  const phone = await phoneWithIdentity(net);
  const kept = memoryBrowserKeyVault();
  const codes: string[] = [];
  const clock = { offset: 0 };

  const computer = async () => {
    const root = document.createElement('div');
    await Promise.race([
      runLinkPage({
        stage: new Stage(root),
        masterVault: memoryMasterVault().vault,
        vault: kept.vault,
        store: net.store,
        unlink: (key) => forget(kept.vault, key.signMultikey),
        hint: 'Firefox on Linux',
        origin: ORIGIN,
        run: (run) =>
          runLink({
            ...run,
            now: () => Date.now() + clock.offset,
            sleep: async () => undefined,
            onCode: (link) => {
              codes.push(link);
              run.onCode(link);
            },
          }),
      }),
      vi.waitFor(() => expect(root.childElementCount).toBeGreaterThan(0)),
    ]);
    return { root, ...person(root) };
  };
  const phonePage = async (
    opened?: string,
    scan = async (_v: HTMLVideoElement, onText: (t: string) => void) => {
      onText(codes.at(-1)!);
      return () => undefined;
    },
  ) => {
    const root = document.createElement('div');
    await runApprovePage({
      stage: new Stage(root),
      vault: phone.vault,
      store: net.store,
      record: phone.record,
      opened,
      scan,
    });
    return { root, ...person(root) };
  };
  /** Both pages, up to the point where the phone asks for the code. */
  const toCode = async () => {
    const pc = await computer();
    await vi.waitFor(() => expect(codes).toHaveLength(1));
    const mobile = await phonePage();
    await mobile.press('Scan the code');
    await pc.press('Yes, it is mine');
    await mobile.sees('Type the code');
    await vi.waitFor(() => expect(pc.root.querySelector('.match')).not.toBeNull());
    return { pc, mobile, code: pc.root.querySelector('.match')!.textContent };
  };
  return { net, phone, kept, codes, clock, computer, phonePage, toCode };
}

describe('linking a browser', () => {
  it('links the computer when the person types its code on the phone', async () => {
    const w = await world();
    const pc = await w.computer();
    await pc.sees('Use your ID in this browser');
    expect(pc.root.querySelector('img.qr')).not.toBeNull();
    const mobile = await w.phonePage();
    // The warning is there before the scan.
    expect(mobile.text()).toContain('ANOTHER browser');
    await mobile.press('Scan the code');

    // The computer names the identity first; until the person agrees it claims nothing and shows no code.
    await pc.sees('Is this your ID?');
    await mobile.sees('Look at the computer');
    expect(pc.text()).toContain(idGroups(w.phone.scid));
    expect(mobile.text()).toContain(idGroups(w.phone.scid));
    expect(pc.root.querySelector('.match')).toBeNull();
    expect([...w.net.offers.values()].some((o) => o.state === 'claimed')).toBe(false);
    await pc.press('Yes, it is mine');

    await mobile.sees('Firefox on Linux');
    await vi.waitFor(() => expect(pc.root.querySelector('.match')).not.toBeNull());
    const code = pc.root.querySelector('.match')!.textContent;
    expect(mobile.text()).not.toContain(code);
    expect(w.kept.saved()).toBeUndefined();
    mobile.type(code.toLowerCase());
    await mobile.press('Add this browser');
    await mobile.sees('Browser added');
    await pc.sees('This browser is linked');
    expect(w.kept.saved()).toMatchObject({ scid: w.phone.scid, keyId: 'd2' });
    expect((await linkStatus(w.kept.vault, w.net.store)).state).toBe('linked');
  });

  it('adds nothing for a wrong code, takes no second one, and tells the computer', async () => {
    const w = await world();
    const { pc, mobile, code } = await w.toCode();
    mobile.type(code === 'AAA AAA' ? 'BBB BBB' : 'AAA AAA');
    await mobile.press('Add this browser');
    await mobile.sees('That was not the code on the computer');
    expect(mobile.root.querySelector('input')).toBeNull();
    await pc.sees('Your phone did not approve');
    // Event 0 and the phone's own key.
    expect(w.net.logs.get(w.phone.scid)).toHaveLength(2);
    // The first offer was for the phone's own key.
    expect([...w.net.offers.values()].map((o) => o.state)).toEqual(['spent', 'cancelled']);
    expect(w.kept.saved()).toBeUndefined();
  });

  it('deletes the offer when the phone cancels, and the computer says so', async () => {
    const w = await world();
    const { pc, mobile } = await w.toCode();
    await mobile.press('Cancel');
    await mobile.sees('Linking cancelled');
    await pc.sees('Your phone did not approve');
    // Event 0 and the phone's own key.
    expect(w.net.logs.get(w.phone.scid)).toHaveLength(2);
  });

  it('claims nothing when the person says on the computer that the identity is not theirs', async () => {
    const w = await world();
    const pc = await w.computer();
    const mobile = await w.phonePage();
    await vi.waitFor(() => expect(w.codes).toHaveLength(1));
    await mobile.press('Scan the code');
    await pc.press('No');
    await pc.sees('Linking cancelled');
    await new Promise((r) => setTimeout(r, 20));
    expect([...w.net.offers.values()].some((o) => o.state === 'claimed')).toBe(false);
    await mobile.press('Cancel');
  });

  it('ends a code nobody scanned after five minutes, and shows a new one on request', async () => {
    const w = await world();
    const pc = await w.computer();
    await vi.waitFor(() => expect(w.codes).toHaveLength(1));
    w.clock.offset = 301_000;
    await pc.sees('This code ran out');
    w.clock.offset = 0;
    await pc.press('Show a new code');
    await vi.waitFor(() => expect(w.codes).toHaveLength(2));
    expect(w.codes[1]).not.toBe(w.codes[0]);
    await pc.press('Cancel');
    await pc.sees('Linking cancelled');
  });

  it('says that the code ran out when the computer slept past its end during a call', async () => {
    const w = await world();
    w.net.fail('GET /v1/inbox');
    const pc = await w.computer();
    await vi.waitFor(() => expect(w.codes).toHaveLength(1));
    w.clock.offset = 301_000;
    await pc.sees('This code ran out');
  });

  it('goes on after a lost call to the store, on both sides', async () => {
    const w = await world();
    w.net.fail('GET /v1/inbox');
    const { pc, mobile, code } = await w.toCode();
    w.net.fail(`POST /v1/logs/${w.phone.scid}/events`);
    mobile.type(code);
    await mobile.press('Add this browser');
    await mobile.sees('Could not save the link');
    await mobile.press('Try again');
    await mobile.sees('Browser added');
    await pc.sees('This browser is linked');
    expect(w.net.logs.get(w.phone.scid)).toHaveLength(3);
  });
});

describe('a code or an offer that is for an app', () => {
  it('on the phone: says that the code is an app’s, and opens no offer', async () => {
    const w = await world();
    await w.computer();
    await vi.waitFor(() => expect(w.codes).toHaveLength(1));
    const mobile = await w.phonePage(undefined, async (_video, onText) => {
      onText(asApp(w.codes[0]));
      return () => undefined;
    });
    await mobile.press('Scan the code');
    await mobile.sees('That code is from an app');
    expect([...w.net.offers.values()].filter((o) => o.state !== 'spent')).toEqual([]);
  });

  it('on the phone: says that a web page cannot keep the master key', async () => {
    const w = await world();
    await w.computer();
    await vi.waitFor(() => expect(w.codes).toHaveLength(1));
    const open = vi.spyOn(BrowserLink, 'open').mockImplementation(() => {
      throw { code: 'link', reason: 'MasterNotAllowed', detail: '' };
    });
    const mobile = await w.phonePage();
    await mobile.press('Scan the code');
    await mobile.sees('A web page cannot keep the key that controls your ID');
    open.mockRestore();
  });

  it('on the computer: ends the link, claims nothing and keeps no key', async () => {
    const w = await world();
    const pc = await w.computer();
    refusal.reason = 'NotABrowserOffer';
    const mobile = await w.phonePage();
    await vi.waitFor(() => expect(w.codes).toHaveLength(1));
    await mobile.press('Scan the code');
    await pc.sees('This link is for an app');
    refusal.reason = '';
    expect([...w.net.offers.values()].some((o) => o.state === 'claimed')).toBe(false);
    expect(w.kept.saved()).toBeUndefined();
    await pc.press('Show a new code');
    await vi.waitFor(() => expect(w.codes).toHaveLength(2));
    await pc.press('Cancel');
    await mobile.press('Cancel');
  });

  it('on the computer: a message that fails another check is no ticket, and the page waits on', async () => {
    const w = await world();
    const pc = await w.computer();
    refusal.reason = 'BadSignature';
    const mobile = await w.phonePage();
    await vi.waitFor(() => expect(w.codes).toHaveLength(1));
    await mobile.press('Scan the code');
    await mobile.sees('Look at the computer');
    await new Promise((r) => setTimeout(r, 50));
    refusal.reason = '';
    expect(pc.text()).toContain('Waiting for your phone…');
    await mobile.press('Cancel');
    await pc.press('Cancel');
  });
});

describe('the phone page', () => {
  it('says before the scan, and again before the code, that the link only signs in on web pages', async () => {
    const w = await world();
    const intro = await w.phonePage();
    expect(intro.text()).toContain('on web pages only');
    const { pc, mobile } = await w.toCode();
    expect(mobile.text()).toContain('on web pages only');
    await mobile.press('Cancel');
    await pc.sees('Your phone did not approve');
  });

  it('does nothing with a link its camera opened until the person has read the warning and goes on', async () => {
    const w = await world();
    await w.computer();
    await vi.waitFor(() => expect(w.codes).toHaveLength(1));
    const before = w.net.calls.filter((c) => c.includes('/offers')).length;
    const mobile = await w.phonePage(w.codes[0]);
    expect(mobile.text()).toContain('ANOTHER browser');
    expect(mobile.text()).toContain('in front of you');
    await new Promise((r) => setTimeout(r, 20));
    expect(w.net.calls.filter((c) => c.includes('/offers'))).toHaveLength(before);
    await mobile.press('Yes, it’s in front of me');
    await mobile.sees('Look at the computer');
  });

  it('has no field to paste a link into, and refuses what is no device link', async () => {
    const w = await world();
    const mobile = await w.phonePage();
    expect(mobile.root.querySelector('input,textarea')).toBeNull();
    const wrong = await w.phonePage(`${ORIGIN}/d#coasys:offer:1:abc`);
    expect(wrong.text()).toContain('not a Coasys link code');
    expect(isDeviceLink('https://coasys.id/d#coasys:device:1:abc')).toBe(true);
    expect(isDeviceLink('https://coasys.id/d?x#coasys:device:1:abc')).toBe(false);
    expect(isDeviceLink('https://example.org')).toBe(false);
  });

  it('keeps scanning past another QR code, and stops the camera on Cancel', async () => {
    const w = await world();
    const stop = vi.fn();
    const mobile = await w.phonePage(undefined, async (_video, onText) => {
      onText('https://example.org');
      return stop;
    });
    await mobile.press('Scan the code');
    await mobile.sees('That is not a Coasys link code.');
    expect(stop).not.toHaveBeenCalled();
    await mobile.press('Cancel');
    expect(stop).toHaveBeenCalled();
  });

  it.each([
    ['denied', 'The camera is blocked'],
    ['none', 'no camera this page can use'],
    ['failed', 'did not start'],
  ] as const)('says what to do when the camera is %s', async (kind, text) => {
    const w = await world();
    const mobile = await w.phonePage(undefined, () => Promise.reject(new CameraError(kind)));
    await mobile.press('Scan the code');
    await mobile.sees(text);
  });

  it('sends a device with no identity away', async () => {
    const w = await world();
    const root = document.createElement('div');
    await runApprovePage({
      stage: new Stage(root),
      vault: memoryMasterVault().vault,
      store: w.net.store,
      record: w.phone.record,
      opened: 'x',
    });
    expect(root.textContent).toContain('No ID on this phone');
    expect(w.net.calls).toEqual([]);
  });

  it('refuses a code of another store', async () => {
    const w = await world();
    await w.computer();
    await vi.waitFor(() => expect(w.codes).toHaveLength(1));
    const other = Object.assign(Object.create(w.net.store) as typeof w.net.store, { base: 'https://other.test' });
    await expect(openBrowserLink({ vault: w.phone.vault, store: other }, w.codes[0])).rejects.toMatchObject({
      reason: 'OtherStore',
    });
    expect(w.net.offers.size).toBe(0);
  });
});

describe('a person’s own page', () => {
  async function linkedWorld() {
    const w = await world();
    const { mobile, pc, code } = await w.toCode();
    mobile.type(code);
    await mobile.press('Add this browser');
    await pc.sees('This browser is linked');
    await mobile.sees('Browser added');
    expect(mobile.root.querySelector('[role=alert]')).toBeNull();
    return w;
  }

  it('names the browsers this phone linked, and Remove ends the computer’s link', async () => {
    const w = await linkedWorld();
    const root = document.createElement('div');
    await runMePage(mePage(w.net, w.phone, new Stage(root)));
    const list = person(root);
    expect(list.text()).toContain('Firefox on Linux');
    // The phone's own line says so, and offers no Remove.
    expect(list.text()).toContain('This phone');
    expect(list.text()).toContain('You added Firefox on Linux');
    await list.open('This phone');
    expect([...root.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Back',
      'Remove this ID from this phone',
    ]);
    await list.press('Back');
    await list.open('Firefox on Linux');
    await list.press('Remove it');
    await list.sees('Firefox on Linux no longer counts as you.');
    expect(list.text()).toContain('You removed a browser');
    expect(await liveKeys(w.net.store, w.phone.scid)).toMatchObject([{ id: 'd1' }]);

    const pc = await w.computer();
    await pc.sees('This browser was removed from your ID.');
    expect(pc.root.querySelector('img.qr')).not.toBeNull();
    expect(w.kept.saved()).toBeUndefined();
    await pc.press('Cancel');
  });

  it('lists the browser without its name, and can still remove it, when the record does not load', async () => {
    const w = await linkedWorld();
    w.net.fail('GET /v1/private');
    const root = document.createElement('div');
    await runMePage(mePage(w.net, w.phone, new Stage(root)));
    const list = person(root);
    expect(list.text()).toContain('The names did not load');
    await list.open('A browser (d2)');
    await list.sees('Remove it');
    await list.press('Keep it');
    await list.sees('Firefox on Linux');
  });

  it('unlinks on the computer itself', async () => {
    const w = await linkedWorld();
    const pc = await w.computer();
    await pc.press('Unlink this browser');
    await pc.sees('This browser is unlinked');
    expect(w.kept.saved()).toBeUndefined();
  });

  describe('signing in with the linked key', () => {
    const ask = (): LoginAsk => ({
      request: { codeChallenge: 'pkce', app: { appId: 'we' } } as never,
      app: { origin: 'https://coasys.app', name: 'Coasys', callbacks: ['https://coasys.app/'] },
      origin: 'https://coasys.app',
      capabilities: [],
      host: 'host.example',
      mayAdd: true,
      screen: new Screen(new Stage(document.createElement('div'))),
      nowSeconds: 1_700_000_000,
    });
    const host = (refusal?: string) =>
      ({
        sessionChallenge: vi.fn(async () => ({ challenge: 'ch', executor: 'did:key:zExec' }) as never),
        loginWithKeyForWeb: vi.fn(async () => {
          if (refusal) throw new Error(refusal);
          return { code: 'code-1' };
        }),
        hostJoin: vi.fn(),
        close: vi.fn(),
      }) as unknown as Executor;

    it('signs a web statement with this browser’s key', async () => {
      const w = await linkedWorld();
      const executor = host();
      const signer = browserSigner({
        vault: w.kept.vault,
        store: w.net.store,
        executor: () => executor,
      });
      const key = w.kept.saved()!;
      expect(await signer.login(ask())).toEqual({
        executor: 'https://host.example',
        code: 'code-1',
        did: `did:scid:coasys:1:${w.phone.scid}`,
      });
      const [proof] = vi.mocked(executor.loginWithKeyForWeb).mock.calls[0];
      expect(proof.statement).toMatchObject({
        key: key.signMultikey,
        client: { kind: 'web', origin: 'https://coasys.app' },
      });
      const renewed = await signer.renew({
        origin: 'https://coasys.app',
        executor: 'https://host.example',
        challenge: { challenge: 'c2', executor: 'did:key:zExec' } as never,
        grantId: 'g1',
        nowSeconds: 1_700_000_000,
      });
      expect(renewed.statement).toMatchObject({ purpose: 'renew', key: key.signMultikey, grant: 'g1' });
    });

    it('sends the person to the phone for a host that does not know them, and joins nothing', async () => {
      const w = await linkedWorld();
      const executor = host('login refused: not-known');
      const signer = browserSigner({ vault: w.kept.vault, store: w.net.store, executor: () => executor });
      await expect(signer.login(ask())).rejects.toThrow('Sign in to it once on your phone');
      expect(executor.hostJoin).not.toHaveBeenCalled();
    });

    it('signs nothing once the link is over, and asks to link again', async () => {
      const w = await linkedWorld();
      const executor = host();
      const signer = browserSigner({ vault: w.kept.vault, store: w.net.store, executor: () => executor });
      const { id } = (await liveKeys(w.net.store, w.phone.scid)).find((key) => key.browser)!;
      const root = document.createElement('div');
      await runMePage(mePage(w.net, w.phone, new Stage(root)));
      const list = person(root);
      await list.open('Firefox on Linux');
      await list.press('Remove it');
      await list.sees('no longer counts as you.');
      expect(w.kept.saved()!.keyId).toBe(id);
      const failure = await signer.login(ask()).catch((e: unknown) => e);
      expect(failure).toBeInstanceOf(NeedsLink);
      expect(String(failure)).toContain('removed from your ID');
      await expect(signer.login(ask())).rejects.toThrow('no ID in this browser');
      expect(executor.sessionChallenge).not.toHaveBeenCalled();
    });
  });
});

it('uses the master key where the page holds it, else the browser’s key', async () => {
  const signer = (code: string): WebSigner => ({
    login: async () => ({ executor: 'x', code, did: 'd' }),
    renew: async () => ({ code }) as never,
  });
  const none = memoryMasterVault().vault;
  const { vault } = await phoneWithIdentity(linkStore());
  const both = [signer('master'), signer('browser')] as const;
  expect((await pageSigner(vault, ...both).login({} as never)).code).toBe('master');
  expect((await pageSigner(none, ...both).login({} as never)).code).toBe('browser');
  expect(await pageSigner(none, ...both).renew({} as never)).toEqual({ code: 'browser' });
});

it('never asks to keep the master key in its claim', async () => {
  const w = await world();
  await w.toCode();
  expect([...w.net.offers.values()][0].claim).toMatchObject({ canKeepMaster: false });
});

it('says on a page that holds the master key that it needs no link', async () => {
  const w = await world();
  const root = document.createElement('div');
  await runLinkPage({
    stage: new Stage(root),
    masterVault: w.phone.vault,
    vault: w.kept.vault,
    store: w.net.store,
    unlink: (key) => forget(w.kept.vault, key.signMultikey),
    hint: '',
    origin: ORIGIN,
  });
  expect(root.textContent).toContain('This browser needs no link');
  expect(w.codes).toEqual([]);
});

it('names a browser by its user agent', () => {
  expect(browserName('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe(
    'Firefox on Linux',
  );
  expect(browserName('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0')).toBe(
    'Edge on Windows',
  );
  expect(browserName('curl')).toBe('A browser');
});
