import {
  createLog,
  currentMaster,
  KelChain,
  masterEntropyFromWords,
  masterWords,
  recoveryKey,
} from '@coasys/identity-wasm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { hostOn, linkStore, mePage, phoneWithIdentity, recordOn } from '../../tests/linkStore.ts';
import { person } from '../../tests/page.ts';
import { memoryBrowserKeyVault, memoryMasterVault, memoryRecordVault } from '../../tests/vault.ts';
import type { LinkedKey } from '../browserKey.ts';
import { liveKeys } from '../browsers.ts';
import type { CaptchaAnswer, CaptchaBox } from '../captcha.ts';
import { PhoneHosts } from '../hosts.ts';
import { checkFile } from '../keyLog.ts';
import { Stage } from '../look/parts.ts';
import { sealMaster, sealNext, withMaster } from '../masterVault.ts';
import type { PhoneRecord } from '../record.ts';
import { finishChange, Words } from '../rotation.ts';
import { StoreClient } from '../store.ts';
import { VouchError, type VouchFailure } from '../vouch.ts';
import { masterSigner } from '../webSigner.ts';
import { Screen } from './connect.ts';
import { type CreateDeps, runCreate } from './create.ts';
import { runMePage } from './me.ts';
import { type RestoreDeps, runRestore, wordsOf } from './restore.ts';
import { resumeChange } from './resume.ts';

type Net = ReturnType<typeof linkStore>;
const secretOf = (vault: ReturnType<typeof memoryMasterVault>['vault']) =>
  withMaster(vault, (master) => Array.from(master.secret));

describe('the create page', () => {
  const vouching = (verify: () => Promise<string> = async () => 'tok-1') => ({
    start: vi.fn(async (_email: string, _did: string, _captcha?: CaptchaAnswer): Promise<void> => undefined),
    verify: vi.fn(async (_email: string, _did: string, _code: string) => verify()),
  });
  const refuses = (failure: VouchFailure) => vouching(() => Promise.reject(new VouchError(failure)));

  const start = async (over: Partial<CreateDeps> = {}) => {
    const root = document.createElement('div');
    const kept = memoryMasterVault();
    const net = linkStore();
    const vouch = vouching();
    const record = { begin: vi.fn(async () => ({})) as unknown as PhoneRecord['begin'] };
    let checks = 0;
    /** A captcha that is solved at once; each box has a token of its own. */
    const captcha = (did: string): CaptchaBox => {
      expect(did).toMatch(/^did:scid:coasys:1:/);
      const answer = { token: `t${++checks}`, nonce: 'n' };
      return {
        element: document.createElement('div'),
        answer: () => answer,
        failed: () => false,
        ask: () => undefined,
      };
    };
    await runCreate({
      stage: new Stage(root),
      vault: kept.vault,
      linked: memoryBrowserKeyVault().vault,
      vouch,
      store: net.store,
      record,
      captcha,
      pickPlaces: (from) => (from.includes(0) ? [0, 5, 11] : [1, 6, 10]),
      ...over,
    });
    const page = person(root);
    const toCode = async () => {
      page.type('a@example.org');
      await page.press('Send me a code');
      await page.sees('Enter the code');
      page.type('123 456');
      await page.press('Continue');
    };
    const shown = () => [...root.querySelectorAll('.words li')].map((li) => li.textContent);
    /** Taps `words` at the places the page asks for. */
    const tap = async (words: string[]) => {
      for (const group of root.querySelectorAll('.pick')) {
        const position = Number(/\d+/.exec(group.getAttribute('aria-label')!)![0]) - 1;
        [...group.querySelectorAll('button')].find((b) => b.textContent === words[position])!.click();
      }
      await page.press('Done');
    };
    return { root, kept, vouch, record, net, page, toCode, shown, tap };
  };

  it('asks for the email first: no words are shown and nothing is published before the check is done', async () => {
    const { page, root, net, kept } = await start();
    await page.sees('What’s your email?');
    expect(root.querySelector('.words')).toBeNull();
    expect(net.calls).toEqual([]);
    expect(kept.saved()).toBeUndefined();
  });

  it('checks the email, shows 12 words, checks the paper, and only then publishes and seals', async () => {
    const w = await start();
    await w.toCode();
    await w.page.sees('Write these 12 words on paper');
    const words = w.shown();
    expect(words).toHaveLength(12);
    const [email, did, captcha] = w.vouch.start.mock.calls[0];
    expect(captcha).toEqual({ token: 't1', nonce: 'n' });
    expect([email, did]).toEqual(['a@example.org', expect.stringMatching(/^did:scid:coasys:1:/)]);
    expect(w.vouch.verify).toHaveBeenCalledWith('a@example.org', did, '123456');
    expect(w.net.calls).toEqual([]);

    const posts: { events: unknown[]; vouch?: string }[] = [];
    const append = w.net.store.appendEvents.bind(w.net.store);
    vi.spyOn(w.net.store, 'appendEvents').mockImplementation(async (scid, events, vouch, header) => {
      posts.push({ events, vouch });
      expect(header).toBeUndefined();
      // Nothing is sealed before the store has the identity.
      expect(w.kept.saved()).toBeUndefined();
      await append(scid, events, vouch, header);
    });
    await w.page.press('I wrote them down');
    expect(w.shown()).toEqual([]);
    await w.tap(words);
    await w.page.sees('Your ID is ready');
    expect(posts).toMatchObject([{ vouch: 'tok-1', events: [{}] }]);
    const sealed = w.kept.saved()!;
    expect(`did:scid:coasys:1:${sealed.scid}`).toBe(did);
    expect(Object.keys(sealed).sort()).toEqual(['createdAt', 'index', 'scid', 'wrapKey', 'wrapped']);
    // The words are the real way back: the sealed key is the one they derive.
    const derived = currentMaster(masterEntropyFromWords(words), posts[0].events) as { secret: Uint8Array };
    expect(await secretOf(w.kept.vault)).toEqual(Array.from(derived.secret));
  });

  it('says that an address is used before anybody writes a word', async () => {
    const w = await start({ vouch: refuses({ kind: 'already-vouched' }) });
    await w.toCode();
    await w.page.sees('This address belongs to another ID');
    expect(w.shown()).toEqual([]);
    expect(w.net.calls).toEqual([]);
    expect([...w.root.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'I already have an ID',
      'Use another address',
    ]);
    await w.page.press('Use another address');
    await w.page.sees('One email address, one Coasys ID.');
  });

  it('keeps the person at the code step when the code is wrong, and sends a new one to the same address', async () => {
    const vouch = refuses({ kind: 'code', triesLeft: 2 });
    const w = await start({ vouch });
    await w.toCode();
    await w.page.sees('That code is not right. 2 tries left.');
    expect(w.shown()).toEqual([]);
    await w.page.press('I got no code');
    await w.page.sees('Look in your spam folder');
    await w.page.press('Send me a code');
    await w.page.sees('Enter the code');
    const [first, second] = vouch.start.mock.calls;
    expect(second.slice(0, 2)).toEqual(first.slice(0, 2));
    // Each mail takes a captcha of its own.
    expect([first[2]?.token, second[2]?.token]).toEqual(['t1', 't2']);
  });

  it('leads back to the address when the code is over, and sends nothing before the captcha is done', async () => {
    const ask = vi.fn();
    const w = await start({
      captcha: () => ({ element: document.createElement('div'), answer: () => undefined, failed: () => false, ask }),
    });
    w.page.type('a@example.org');
    await w.page.press('Send me a code');
    expect(ask).toHaveBeenCalledOnce();
    expect(w.vouch.start).not.toHaveBeenCalled();
    const over = await start({ vouch: refuses({ kind: 'expired' }) });
    await over.toCode();
    await over.page.sees('That code ran out. Ask for a new code.');
    expect(over.root.querySelector<HTMLInputElement>('input[type=email]')?.value).toBe('a@example.org');
  });

  it('does not go on when a tapped word is wrong, and shows the words again on request', async () => {
    const w = await start();
    await w.toCode();
    await w.page.sees('Write these');
    const words = w.shown();
    await w.page.press('I wrote them down');
    await w.page.press('Done');
    await w.page.sees('Not quite. Look at your paper again.');
    // Other places than before, each with the right word and five that are not in the phrase.
    const groups = [...w.root.querySelectorAll('.pick')];
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(['Word 2', 'Word 7', 'Word 11']);
    for (const [i, group] of groups.entries()) {
      const offered = [...group.querySelectorAll('button')].map((b) => b.textContent);
      expect(offered).toHaveLength(6);
      expect(offered.filter((word) => words.includes(word))).toEqual([words[[1, 6, 10][i]]]);
    }
    expect(w.net.calls).toEqual([]);
    await w.page.press('Show the words again');
    expect(w.shown()).toEqual(words);
  });

  it('asks for the email once more when the check ran out meanwhile, and keeps the same words', async () => {
    const w = await start();
    await w.toCode();
    await w.page.sees('Write these');
    const words = w.shown();
    const real = w.net.store.appendEvents.bind(w.net.store);
    const refusing = new StoreClient(
      'https://store.test',
      'did:key:z',
      (async () => new Response('{"error":"vouch"}', { status: 403 })) as typeof fetch,
    );
    vi.spyOn(w.net.store, 'appendEvents')
      .mockImplementationOnce((...args) => refusing.appendEvents(...args))
      .mockImplementation(real);
    await w.page.press('I wrote them down');
    await w.tap(words);
    await w.page.sees('The email check ran out');
    expect(w.kept.saved()).toBeUndefined();
    await w.toCode();
    await w.page.sees('Your ID is ready');
    const { scid } = createLog(masterEntropyFromWords(words)) as { scid: string };
    expect(w.kept.saved()).toMatchObject({ scid });
  });

  it('offers to try again when the store does not answer, and seals nothing before it does', async () => {
    const w = await start();
    await w.toCode();
    await w.page.sees('Write these');
    const words = w.shown();
    await w.page.press('I wrote them down');
    w.net.fail('POST /v1/logs');
    await w.tap(words);
    await w.page.sees('Could not create your ID');
    expect(w.kept.saved()).toBeUndefined();
    await w.page.press('Try again');
    await w.page.sees('Your ID is ready');
  });

  it('keeps the identity when the list of devices cannot be saved, and says that it comes later', async () => {
    const w = await start({ record: { begin: () => Promise.reject(new TypeError('Failed to fetch')) } });
    await w.toCode();
    await w.page.sees('Write these');
    const words = w.shown();
    await w.page.press('I wrote them down');
    await w.tap(words);
    await w.page.sees('not saved yet');
    expect(w.kept.saved()).toBeDefined();
  });

  it.each([
    ['"I already have an ID"', async (page: ReturnType<typeof person>) => page.press('I already have an ID')],
    ['leaving the page', async () => void window.dispatchEvent(new Event('pagehide'))],
  ] as const)('wipes the new key and its words on %s', async (_name, leave) => {
    const onRestore = vi.fn();
    const w = await start({ onRestore });
    const fill = vi.spyOn(Uint8Array.prototype, 'fill');
    await leave(w.page);
    const zeroed = fill.mock.contexts
      .filter((_, i) => fill.mock.calls[i][0] === 0)
      .map((bytes) => (bytes as Uint8Array).length);
    fill.mockRestore();
    // The 16 bytes behind the words, and the 32 of the key.
    expect(zeroed).toEqual(expect.arrayContaining([16, 32]));
  });

  it('seals nothing that was wiped when the page was left during the publish', async () => {
    const w = await start();
    await w.toCode();
    await w.page.sees('Write these');
    const words = w.shown();
    const append = w.net.store.appendEvents.bind(w.net.store);
    vi.spyOn(w.net.store, 'appendEvents').mockImplementation(async (...args) => {
      window.dispatchEvent(new Event('pagehide'));
      await append(...args);
    });
    await w.page.press('I wrote them down');
    await w.tap(words);
    await w.page.sees('Your ID exists, but not here');
    expect(w.kept.saved()).toBeUndefined();
  });

  it('leads back to the app that sent the person', async () => {
    const go = vi.fn();
    const w = await start({ goOn: { text: 'Go on to Coasys', go } });
    await w.toCode();
    await w.page.sees('Write these');
    const words = w.shown();
    await w.page.press('I wrote them down');
    await w.tap(words);
    await w.page.press('Go on to Coasys');
    expect(go).toHaveBeenCalledOnce();
  });

  it('publishes no second ID when another tab got one while the person was writing', async () => {
    const w = await start();
    await w.toCode();
    await w.page.sees('Write these');
    const words = w.shown();
    await w.page.press('I wrote them down');
    await sealMaster(w.kept.vault, 'other', { index: 0, secret: new Uint8Array(32).fill(7) });
    await w.tap(words);
    await w.page.sees('You already have an ID here');
    expect(w.net.calls).toEqual([]);
    expect(w.kept.saved()).toMatchObject({ scid: 'other' });
  });

  it('does not start in a linked browser, which has an ID too', async () => {
    const w = await start({ linked: { load: async () => ({ scid: 'QmLinked' }) as LinkedKey } });
    expect(w.page.text()).toContain('You already have an ID here');
  });

  it('does not start when this browser already holds an identity', async () => {
    const kept = memoryMasterVault();
    await sealMaster(kept.vault, 'old', { index: 0, secret: new Uint8Array(32).fill(7) });
    const w = await start({ vault: kept.vault });
    expect(w.page.text()).toContain('You already have an ID here');
    // Two ways on: to it, or away from it.
    expect([...w.root.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Open it', '/me'],
      ['Use a different ID', '/me#remove'],
    ]);
    expect(w.vouch.start).not.toHaveBeenCalled();
  });
});

/** An old phone with a list and one host, and a new phone whose person has the 12 words. */
async function twoPhones() {
  const net = linkStore();
  const old = await phoneWithIdentity(net);
  await old.record.begin(recoveryKey(old.entropy));
  const garden = hostOn(net);
  const signIn = (phone: Pick<typeof old, 'vault' | 'record'>) =>
    masterSigner({
      vault: phone.vault,
      store: net.store,
      executor: () => garden.executor,
      hosts: new PhoneHosts(phone.record, net.store, async () => old.scid),
    }).login({
      request: { codeChallenge: 'pkce', app: { appId: 'we' } } as never,
      app: { origin: 'https://coasys.app', name: 'Coasys', callbacks: ['https://coasys.app/'] },
      origin: 'https://coasys.app',
      capabilities: [],
      host: 'garden.example',
      mayAdd: true,
      screen: new Screen(new Stage(document.createElement('div'))),
      nowSeconds: 1_700_000_000,
    });
  await signIn(old);
  const kept = memoryMasterVault();
  const fresh = { ...kept, ...recordOn(net, kept.vault) };
  return { net, old, fresh, signIn, words: masterWords(old.entropy) };
}

function restoreOn(
  net: Net,
  phone: Pick<Awaited<ReturnType<typeof twoPhones>>['fresh'], 'vault' | 'state' | 'record'>,
) {
  const deps = (over: Partial<RestoreDeps> = {}): RestoreDeps => ({
    stage: new Stage(document.createElement('div')),
    vault: phone.vault,
    state: phone.state.vault,
    store: net.store,
    record: phone.record,
    sleep: async () => undefined,
    ...over,
  });
  const open = async (over: Partial<RestoreDeps> = {}) => {
    const all = deps(over);
    await runRestore(all);
    const page = person(all.stage.root);
    const give = async (words: string[], submit = 'Bring my ID back') => {
      page.type(words.join(' '));
      await page.press(submit);
    };
    const tick = (name: string) => {
      const line = [...all.stage.root.querySelectorAll('.choices label')].find((l) => l.textContent.includes(name))!;
      line.querySelector('input')!.checked = true;
    };
    return { root: all.stage.root, page, give, tick };
  };
  return { open, deps };
}
const masters = (net: Net, scid: string) => {
  const chain = KelChain.fold(net.logs.get(scid)!);
  const { masters } = chain.state() as { masters: { sign: string }[] };
  chain.free();
  return masters.length;
};

describe('the restore page', () => {
  it('puts the key back and opens the list when the old phone is still there, and changes nothing in the key', async () => {
    const { net, old, fresh, words } = await twoPhones();
    const r = await restoreOn(net, fresh).open();
    await r.give([`  ${words.join('  ').toUpperCase()}\n`]);
    // The field is empty as soon as the words are read.
    await r.page.sees('Where is your old phone?');
    expect(r.root.querySelector('textarea')).toBeNull();
    await r.page.press('I still have it: keep both');
    await r.page.sees('Welcome back');
    expect(fresh.saved()).toMatchObject({ scid: old.scid, index: 0 });
    expect(await secretOf(fresh.vault)).toEqual(await secretOf(old.vault));
    expect(masters(net, old.scid)).toBe(1);
    expect((await fresh.record.sync()).hosts.map((h) => h.name)).toEqual(['Garden']);
  });

  it('locks the lost phone out, keeps the host the person ticked, and shows its address', async () => {
    const { net, old, fresh, words, signIn } = await twoPhones();
    const r = await restoreOn(net, fresh).open();
    await r.give(words);
    await r.page.press('It’s lost or stolen: lock it out');
    await r.page.sees('What do you still have?');
    // Nothing is ticked for the person.
    expect(r.root.querySelectorAll('input:checked')).toHaveLength(0);
    expect(r.page.text()).toContain('It can act as you until you finish.');
    r.tick('Garden');
    await r.page.press('Lock out the rest');
    await r.page.sees('The old phone is locked out');
    expect(r.page.text()).toContain('garden.example');
    expect(r.page.text()).toContain('several minutes');

    expect(masters(net, old.scid)).toBe(2);
    expect(fresh.saved()).toMatchObject({ scid: old.scid, index: 1 });
    expect(fresh.waiting()).toBeUndefined();
    const live = (await liveKeys(net.store, old.scid)).map((k) => k.id).sort();
    expect(live).toEqual(['d2', 'd3']);
    expect((await fresh.record.sync()).hosts.map((h) => h.name)).toEqual(['Garden']);
    expect((await signIn(fresh)).code).toBe('code-1');
    await expect(signIn(old)).rejects.toThrow('This browser holds an old key');
    // The old phone's own page says what happened.
    const root = document.createElement('div');
    await runMePage(mePage(net, old, new Stage(root)));
    expect(root.textContent).toContain('This browser no longer holds your ID');
  });

  it('has the new key sealed before anything is published, and goes on after a closed page without the words', async () => {
    const { net, old, fresh, words } = await twoPhones();
    const { open, deps } = restoreOn(net, fresh);
    // The page closes while the store does not answer: the append is lost, and so is every read after it.
    const append = vi.spyOn(net.store, 'appendEvents').mockImplementation(async () => {
      expect(fresh.waiting()).toMatchObject({ index: 1, scid: old.scid });
      throw new TypeError('Failed to fetch');
    });
    const r = await open();
    await r.give(words);
    await r.page.press('It’s lost or stolen: lock it out');
    await r.page.press('Lock out the rest');
    await r.page.sees('Your key is not changed yet');
    expect(r.page.text()).toContain('can still act as you');
    expect(masters(net, old.scid)).toBe(1);
    expect(JSON.stringify(fresh.waiting()!.pending)).not.toContain(words[0]);
    append.mockRestore();

    // The next visit, of any page.
    const stage = new Stage(document.createElement('div'));
    await resumeChange(stage, deps());
    expect(masters(net, old.scid)).toBe(2);
    expect(fresh.saved()).toMatchObject({ index: 1 });
    expect(fresh.waiting()).toBeUndefined();
  });

  it('counts a change whose answer was lost as done, when the log has it', async () => {
    const { net, old, fresh, words } = await twoPhones();
    const append = net.store.appendEvents.bind(net.store);
    let lost = 0;
    vi.spyOn(net.store, 'appendEvents').mockImplementation(async (...args) => {
      await append(...args);
      if (!lost++) throw new TypeError('Failed to fetch');
    });
    const r = await restoreOn(net, fresh).open();
    await r.give(words);
    await r.page.press('It’s lost or stolen: lock it out');
    await r.page.press('Lock out the rest');
    await r.page.sees('The old phone is locked out');
    expect(masters(net, old.scid)).toBe(2);
  });

  it('asks again when a device was added while the person was choosing', async () => {
    const { net, old, fresh, words } = await twoPhones();
    const r = await restoreOn(net, fresh).open();
    await r.give(words);
    await r.page.press('It’s lost or stolen: lock it out');
    await r.page.sees('What do you still have?');
    r.tick('Garden');
    // The thief is faster: a key of their own, added with the old master key.
    await recordOn(net, old.vault, memoryRecordVault())
      .record.sync()
      .catch(() => undefined);
    await r.page.press('Lock out the rest');
    await r.page.sees('A device was added while you were choosing');
    expect(masters(net, old.scid)).toBe(1);
    // What was ticked stays ticked; the new one is not.
    expect(r.root.querySelectorAll('.choices label')).toHaveLength(3);
    expect(r.root.querySelectorAll('input:checked')).toHaveLength(1);
    await r.page.press('Lock out the rest');
    await r.page.sees('The old phone is locked out');
    expect((await liveKeys(net.store, old.scid)).map((k) => k.id).sort()).toEqual(['d2', 'd4']);
  });

  it('builds the change again when another one took its place', async () => {
    const { net, old, fresh, words } = await twoPhones();
    const append = net.store.appendEvents.bind(net.store);
    const { removeKey } = await import('../browsers.ts');
    let first = true;
    vi.spyOn(net.store, 'appendEvents').mockImplementation(async (scid, events, ...rest) => {
      if (first) {
        first = false;
        // The old phone removes the host just before the change arrives.
        await removeKey({ vault: old.vault, store: net.store }, old.scid, 'd2');
      }
      await append(scid, events, ...rest);
    });
    const r = await restoreOn(net, fresh).open();
    await r.give(words);
    await r.page.press('It’s lost or stolen: lock it out');
    await r.page.sees('What do you still have?');
    await r.page.press('Lock out the rest');
    await r.page.sees('The old phone is locked out');
    // One key further than the first try: the store has noted a fork for that one.
    expect(fresh.saved()).toMatchObject({ index: 2 });
    expect((await liveKeys(net.store, old.scid)).map((k) => k.id)).toEqual(['d3']);
  });

  it('keeps the change that settled and no other, when a second tab has sealed a newer one', async () => {
    const { old } = await twoPhones();
    const seal = (index: number) =>
      sealNext(old.vault, old.scid, { index, secret: new Uint8Array(32).fill(index) }, { events: [index] });
    await seal(1);
    const settled = (await old.vault.next())!;
    await seal(1);
    expect(await old.vault.exclusive((tx) => tx.keepNext(settled))).toBe(false);
    await old.vault.exclusive((tx) => tx.dropNext(settled));
    expect((await old.vault.load())!.index).toBe(0);
    const newer = (await old.vault.next())!;
    expect(newer.wrapped.iv).not.toEqual(settled.wrapped.iv);
    expect(await old.vault.exclusive((tx) => tx.keepNext(newer))).toBe(true);
    expect((await old.vault.load())!.index).toBe(1);
  });

  it('leaves nothing waiting when the store refuses the change for good', async () => {
    const { net, old, fresh, words } = await twoPhones();
    const refusing = new StoreClient(
      'https://store.test',
      'did:key:z',
      (async () => new Response('{"error":"pow"}', { status: 400 })) as typeof fetch,
    );
    vi.spyOn(net.store, 'appendEvents').mockImplementation((...args) => refusing.appendEvents(...args));
    const r = await restoreOn(net, fresh).open();
    await r.give(words);
    await r.page.press('It’s lost or stolen: lock it out');
    await r.page.press('Lock out the rest');
    await r.page.sees('The change was refused (pow). Nothing changed.');
    expect(fresh.waiting()).toBeUndefined();
    expect(masters(net, old.scid)).toBe(1);
    expect(await finishChange(restoreOn(net, fresh).deps())).toBe('none');
  });

  it('changes the key on a phone that is still there, and keeps that phone without asking', async () => {
    const { net, old, words } = await twoPhones();
    const r = await restoreOn(net, old).open({ wants: 'change' });
    await r.give(words, 'Continue');
    await r.page.sees('What do you still have?');
    // This phone's own entry is not in the question.
    expect(r.root.querySelectorAll('.choices label')).toHaveLength(1);
    r.tick('Garden');
    await r.page.press('Lock out the rest');
    await r.page.sees('Your key is changed');
    expect((await liveKeys(net.store, old.scid)).map((k) => k.id).sort()).toEqual(['d1', 'd2']);
    expect((await old.record.sync()).hosts.map((h) => h.name)).toEqual(['Garden']);
  });

  it('starts a new list only when the person agrees, when the words do not open the one there is', async () => {
    const net = linkStore();
    const old = await phoneWithIdentity(net);
    // Whoever holds the key can seal the list to other words.
    await old.record.begin(recoveryKey(new Uint8Array(16).fill(9)));
    const kept = memoryMasterVault();
    const fresh = { ...kept, ...recordOn(net, kept.vault) };
    const words = masterWords(old.entropy);
    const r = await restoreOn(net, fresh).open();
    await r.give(words);
    await r.page.press('It’s lost or stolen: lock it out');
    await r.page.press('Lock out the rest');
    await r.page.sees('Your list does not open');
    expect(r.page.text()).toContain('all names and addresses are lost');
    await r.page.press('Start a new list');
    await r.page.sees('The old phone is locked out');
    expect((await fresh.record.sync()).recoverable).toBe(true);
  });

  it('asks before it replaces another identity', async () => {
    const { net, old, fresh, words } = await twoPhones();
    await sealMaster(fresh.vault, 'other', { index: 0, secret: new Uint8Array(32).fill(9) });
    const r = await restoreOn(net, fresh).open();
    await r.give(words);
    await r.page.sees('This browser holds another ID');
    expect(fresh.saved()).toMatchObject({ scid: 'other' });
    await r.page.press('Replace it');
    await r.page.press('I still have it: keep both');
    await r.page.sees('Welcome back');
    expect(fresh.saved()).toMatchObject({ scid: old.scid });
  });

  it('restores the identity when the list does not load, and asks for the words again', async () => {
    const { net, old, fresh, words } = await twoPhones();
    const restore = vi.fn((_entropy: Uint8Array) => Promise.reject(new TypeError('Failed to fetch')));
    const r = await restoreOn(net, fresh).open({ record: Object.assign(Object.create(fresh.record), { restore }) });
    await r.give(words);
    await r.page.press('I still have it: keep both');
    await r.page.sees('did not open');
    expect(fresh.saved()).toMatchObject({ scid: old.scid });
    // The words are not kept for the retry.
    await vi.waitFor(() => expect(restore.mock.calls[0][0].every((b) => b === 0)).toBe(true));
    await r.page.press('Type the words');
    expect(r.root.querySelector('textarea')?.value).toBe('');
  });

  it('refuses words that are not 12 of the list, and fetches nothing', async () => {
    const { net, fresh } = await twoPhones();
    const before = net.calls.length;
    const r = await restoreOn(net, fresh).open();
    await r.give(['one', 'two', 'three']);
    await r.page.sees('That is 3 words. You need all 12.');
    await r.give(Array.from({ length: 12 }, () => 'zebra'));
    await r.page.sees('These words don’t fit together');
    expect(net.calls).toHaveLength(before);
  });

  it('says so when no identity has the words, and seals nothing', async () => {
    const { net, fresh } = await twoPhones();
    const r = await restoreOn(net, fresh).open();
    await r.give(masterWords(new Uint8Array(16).fill(77)));
    await r.page.sees('No ID has these words.');
    expect(fresh.saved()).toBeUndefined();
  });

  describe('the time limit', () => {
    const MINUTE = 60_000;
    /** The page is out of sight, or back. */
    const hide = (hidden: boolean) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    beforeEach(
      () => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], shouldAdvanceTime: true }),
    );
    afterEach(() => {
      hide(false);
      vi.useRealTimers();
    });
    /** Every buffer that a flow of the words closed, to see that it is wiped. */
    const watched = () => vi.spyOn(Words, 'open');
    const entropyOf = (open: ReturnType<typeof watched>) => open.mock.calls[0][1];

    async function asked() {
      const w = await twoPhones();
      const open = watched();
      const r = await restoreOn(w.net, w.fresh).open();
      await r.give(w.words);
      await r.page.sees('Where is your old phone?');
      expect(entropyOf(open).some((b) => b !== 0)).toBe(true);
      return { ...w, ...r, entropy: entropyOf(open) };
    }

    it('wipes the words after ten minutes, and goes back to the start', async () => {
      const w = await asked();
      await vi.advanceTimersByTimeAsync(9 * MINUTE);
      expect(w.page.text()).toContain('Where is your old phone?');
      await vi.advanceTimersByTimeAsync(MINUTE + 1000);
      await w.page.sees('The time ran out, so your words were wiped.');
      expect(w.entropy.every((b) => b === 0)).toBe(true);
      expect(w.root.querySelector('textarea')?.value).toBe('');
      expect(w.fresh.saved()).toBeUndefined();
      // The start works again, with a new limit.
      await w.give(w.words);
      await w.page.press('I still have it: keep both');
      await w.page.sees('Welcome back');
    });

    it('wipes them when the page was out of sight for two minutes, not for a short look away', async () => {
      const w = await asked();
      hide(true);
      await vi.advanceTimersByTimeAsync(MINUTE);
      hide(false);
      await vi.advanceTimersByTimeAsync(5 * MINUTE);
      expect(w.page.text()).toContain('Where is your old phone?');
      hide(true);
      await vi.advanceTimersByTimeAsync(2 * MINUTE + 1000);
      expect(w.entropy.every((b) => b === 0)).toBe(true);
      expect(w.page.text()).toContain('The time ran out');
    });

    it('wipes them at once when a phone wakes up whose timers slept', async () => {
      const w = await asked();
      hide(true);
      vi.setSystemTime(Date.now() + 60 * MINUTE);
      hide(false);
      await w.page.sees('The time ran out');
      expect(w.entropy.every((b) => b === 0)).toBe(true);
    });

    it('wipes them when the person leaves the page', async () => {
      const w = await asked();
      window.dispatchEvent(new Event('pagehide'));
      await w.page.sees('The time ran out');
      expect(w.entropy.every((b) => b === 0)).toBe(true);
    });

    it('empties the field of words that were typed and not sent', async () => {
      const w = await twoPhones();
      const r = await restoreOn(w.net, w.fresh).open();
      const input = r.root.querySelector('textarea')!;
      input.value = w.words.slice(0, 5).join(' ');
      input.dispatchEvent(new Event('input'));
      await vi.advanceTimersByTimeAsync(10 * MINUTE + 1000);
      expect(input.value).toBe('');
      expect(r.root.querySelector('textarea')?.value).toBe('');
      expect(r.page.text()).toContain('The time ran out');
    });

    it('does not cut a key change off: it ends, and then the words go', async () => {
      const w = await asked();
      await w.page.press('It’s lost or stolen: lock it out');
      await w.page.sees('What do you still have?');
      const append = w.net.store.appendEvents.bind(w.net.store);
      let release = () => undefined as void;
      vi.spyOn(w.net.store, 'appendEvents').mockImplementationOnce(async (...args) => {
        await new Promise<void>((resolve) => (release = resolve));
        await append(...args);
      });
      await vi.advanceTimersByTimeAsync(10 * MINUTE - 5000);
      await w.page.press('Lock out the rest');
      await w.page.sees('Changing your key');
      await vi.waitFor(() => expect(w.fresh.waiting()).toBeDefined());
      await vi.advanceTimersByTimeAsync(10_000);
      expect(w.page.text()).toContain('Changing your key');
      release();
      await w.page.sees('The old phone is locked out');
      expect(masters(w.net, w.old.scid)).toBe(2);
      await vi.waitFor(() => expect(w.entropy.every((b) => b === 0)).toBe(true));
    });
  });

  it('splits words on any white space', () => {
    expect(wordsOf(' A  b\nC\t d ')).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('a saved key log', () => {
  it('is saved from the person’s page, verifies, and does not when one letter of it changed', async () => {
    const { net, old } = await twoPhones();
    const saved: string[] = [];
    const root = document.createElement('div');
    await runMePage({
      ...mePage(net, old, new Stage(root)),
      download: (name, text) => {
        expect(name).toBe(`coasys-key-log-${old.scid}.json`);
        saved.push(text);
      },
    });
    const page = person(root);
    await page.open('Save my key log');
    await page.press('Save the file');
    await page.sees('Check your file');
    const [text] = saved;
    expect(await checkFile(text, old.scid, net.store.storeKey)).toMatchObject({ lines: 3, storeTrusted: true });
    // It says nothing that the store does not tell everyone.
    expect(text).not.toContain('Garden');

    const changed = text.replace('"seq":1', '"seq":7');
    expect(changed).not.toBe(text);
    await expect(checkFile(changed, old.scid, net.store.storeKey)).rejects.toThrow('changed or damaged');
    await expect(checkFile(text, 'QmSomebodyElse', net.store.storeKey)).rejects.toThrow('another ID');
    await expect(checkFile('{}', old.scid, net.store.storeKey)).rejects.toThrow('not a key log');
  });
});
