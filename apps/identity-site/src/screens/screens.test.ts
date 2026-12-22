import { createLog, currentMaster, masterEntropyFromWords } from '@coasys/identity-wasm';
import { describe, expect, it, vi } from 'vitest';

import { memoryMasterVault } from '../../tests/vault.ts';
import { sealMaster, withMaster } from '../masterVault.ts';
import type { PhoneRecord } from '../record.ts';
import { StoreClient } from '../store.ts';
import { VouchError } from '../vouch.ts';
import { runCreate } from './create.ts';
import { runRestore, wordsOf } from './restore.ts';

const settle = () => new Promise((r) => setTimeout(r, 30));
/** The sealed key, once the page has sealed it: sealing runs after the store and WebCrypto answer, which a slow runner takes longer than `settle` for. */
const sealedIn = (kept: ReturnType<typeof memoryMasterVault>) =>
  vi.waitFor(() => {
    const sealed = kept.saved();
    if (!sealed) throw new Error('not sealed yet');
    return sealed;
  });
const click = async (root: HTMLElement, text: string) => {
  const button = [...root.querySelectorAll('button')].find((b) => b.textContent === text);
  if (!button) throw new Error(`no "${text}" button; the page says: ${root.textContent}`);
  button.click();
  await settle();
};
const fill = (root: HTMLElement, label: string, value: string) => {
  const found = [...root.querySelectorAll('label')].find((l) => l.firstChild?.textContent === label);
  if (!found) throw new Error(`no "${label}" field; the page says: ${root.textContent}`);
  (found.querySelector('input,textarea') as HTMLInputElement).value = value;
};

/** A store over a fake `fetch` that keeps what was posted and serves what was appended. */
function fakeStore() {
  const posts: { url: string; body: { events: unknown[]; vouch?: string }; headers: Record<string, string> }[] = [];
  const logs = new Map<string, unknown[]>();
  const http = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const text = String(url);
    const scid = decodeURIComponent(/\/v1\/logs\/([^/?]+)/.exec(text)?.[1] ?? '');
    if (init?.method === 'POST') {
      const body = JSON.parse(init.body as string);
      posts.push({ url: text, body, headers: init.headers as Record<string, string> });
      logs.set(scid, body.events);
      return new Response('{}', { status: 201 });
    }
    const events = logs.get(scid);
    return events ? new Response(JSON.stringify({ events })) : new Response('{}', { status: 404 });
  });
  return { store: new StoreClient('https://store.test', 'did:key:zStore', http as typeof fetch), posts, logs };
}

/** The person's list; what goes in it is tested in `record.test.ts`. */
const recordFake = (work: () => Promise<unknown> = async () => ({})) => ({
  begin: vi.fn(work) as unknown as PhoneRecord['begin'],
  restore: vi.fn(work) as unknown as PhoneRecord['restore'],
});

const vouchFake = (verify: () => Promise<string> = async () => 'tok-1') => ({
  start: vi.fn(async (_email: string, _did: string): Promise<void> => undefined),
  verify: vi.fn(async (_email: string, _did: string, _code: string) => verify()),
});

/** Walks the create page to the code step; returns the 12 words it showed. */
async function toCodeStep(root: HTMLElement, positions = [0, 5, 11]) {
  const words = [...root.querySelectorAll('li')].map((li) => li.textContent!);
  await click(root, 'Continue');
  for (const p of positions) fill(root, `Word ${p + 1}`, words[p]);
  await click(root, 'Check');
  fill(root, 'Email', 'a@example.org');
  await click(root, 'Send code');
  return words;
}

describe('the create page', () => {
  const start = async (over: Partial<Parameters<typeof runCreate>[0]> = {}) => {
    const root = document.createElement('div');
    const kept = memoryMasterVault();
    const net = fakeStore();
    const vouch = vouchFake();
    await runCreate({
      root,
      vault: kept.vault,
      vouch,
      record: recordFake(),
      pickPositions: () => [0, 5, 11],
      ...net,
      ...over,
    });
    return { root, kept, vouch, ...net };
  };

  it('shows twelve words once and publishes nothing before the email check', async () => {
    const { root, posts, kept } = await start();
    expect(root.textContent).toContain('Write down your recovery phrase');
    expect(root.querySelectorAll('li')).toHaveLength(12);
    expect(posts).toEqual([]);
    expect(kept.saved()).toBeUndefined();
  });

  it('does not go on when the checked words are wrong, and shows the words again on request', async () => {
    const { root } = await start();
    await click(root, 'Continue');
    fill(root, 'Word 1', 'wrong');
    fill(root, 'Word 6', 'wrong');
    fill(root, 'Word 12', 'wrong');
    await click(root, 'Check');
    expect(root.querySelector('[role=alert]')?.textContent).toContain('do not match');
    expect(root.textContent).not.toContain('Confirm your email');
    await click(root, 'Show again');
    expect(root.querySelectorAll('li')).toHaveLength(12);
  });

  it('asks the email check for the new did, publishes event 0 with the token, and seals only the derived key', async () => {
    const { root, kept, vouch, posts } = await start();
    const words = await toCodeStep(root);
    expect(vouch.start).toHaveBeenCalledWith('a@example.org', expect.stringMatching(/^did:scid:coasys:1:/));
    expect(posts).toEqual([]);
    fill(root, 'Code', '123456');
    await click(root, 'Verify');

    const did = vouch.start.mock.calls[0][1] as string;
    expect(vouch.verify).toHaveBeenCalledWith('a@example.org', did, '123456');
    expect(posts).toHaveLength(1);
    expect(posts[0].body.vouch).toBe('tok-1');
    expect(posts[0].body.events).toHaveLength(1);
    expect(posts[0].headers['X-Coasys-Request']).toBeUndefined();

    const sealed = await sealedIn(kept);
    expect(`did:scid:coasys:1:${sealed.scid}`).toBe(did);
    expect(Object.keys(sealed).sort()).toEqual(['createdAt', 'index', 'scid', 'wrapKey', 'wrapped']);
    // The words are the real way back: the sealed key is the one they derive.
    const derived = currentMaster(masterEntropyFromWords(words), posts[0].body.events) as {
      index: number;
      secret: Uint8Array;
    };
    expect(sealed.index).toBe(derived.index);
    expect(await withMaster(kept.vault, (m) => Array.from(m.secret))).toEqual(Array.from(derived.secret));
    expect(root.textContent).toContain('You are all set');
  });

  it('keeps the identity when the list of devices cannot be saved, and says that it comes later', async () => {
    const { root, kept } = await start({ record: recordFake(() => Promise.reject(new TypeError('Failed to fetch'))) });
    await toCodeStep(root);
    fill(root, 'Code', '1');
    await click(root, 'Verify');
    expect(root.textContent).toContain('You are all set');
    expect(root.textContent).toContain('not saved yet');
    expect(kept.saved()).toBeDefined();
  });

  it('keeps the person at the code step, publishing nothing, when the code is wrong', async () => {
    const { root, posts, kept } = await start({
      vouch: vouchFake(async () => Promise.reject(new VouchError({ kind: 'code', triesLeft: 2 }))),
    });
    await toCodeStep(root);
    fill(root, 'Code', '000000');
    await click(root, 'Verify');
    expect(root.querySelector('[role=alert]')?.textContent).toBe('That code is not right. 2 tries left.');
    expect(posts).toEqual([]);
    expect(kept.saved()).toBeUndefined();
  });

  it('sends a new code on request, to the same address and did', async () => {
    const { root, vouch } = await start();
    await toCodeStep(root);
    await click(root, 'Resend code');
    expect(vouch.start).toHaveBeenCalledTimes(2);
    expect(vouch.start.mock.calls[1]).toEqual(vouch.start.mock.calls[0]);
    expect(root.textContent).toContain('A new code is on its way.');
  });

  it('says so when the store refuses the log, and seals nothing', async () => {
    const root = document.createElement('div');
    const kept = memoryMasterVault();
    const store = new StoreClient(
      'https://store.test',
      'did:key:zStore',
      (async () => new Response('{"error":"vouch"}', { status: 403 })) as typeof fetch,
    );
    await runCreate({
      root,
      vault: kept.vault,
      store,
      record: recordFake(),
      vouch: vouchFake(),
      pickPositions: () => [0, 5, 11],
    });
    await toCodeStep(root);
    fill(root, 'Code', '1');
    await click(root, 'Verify');
    expect(root.querySelector('[role=alert]')?.textContent).toContain('the store refused the log (403 vouch)');
    expect(kept.saved()).toBeUndefined();
  });

  it('does not start when this browser already holds an identity', async () => {
    const root = document.createElement('div');
    const kept = memoryMasterVault();
    await sealMaster(kept.vault, 'old', { index: 0, secret: new Uint8Array(32).fill(7) });
    await runCreate({ root, vault: kept.vault, ...fakeStore(), record: recordFake(), vouch: vouchFake() });
    expect(root.textContent).toContain('Already set up');
    expect(root.querySelectorAll('li')).toHaveLength(0);
  });
});

describe('the restore page', () => {
  async function publishedIdentity() {
    const net = fakeStore();
    const root = document.createElement('div');
    const kept = memoryMasterVault();
    await runCreate({
      root,
      vault: kept.vault,
      record: recordFake(),
      vouch: vouchFake(),
      pickPositions: () => [0, 5, 11],
      ...net,
    });
    const words = await toCodeStep(root);
    fill(root, 'Code', '1');
    await click(root, 'Verify');
    return { ...net, words, scid: (await sealedIn(kept)).scid };
  }

  it('turns the words and the store’s log back into the sealed master key, replacing an older one', async () => {
    const { store, words, scid } = await publishedIdentity();
    const root = document.createElement('div');
    const kept = memoryMasterVault();
    await sealMaster(kept.vault, 'stale', { index: 0, secret: new Uint8Array(32).fill(9) });
    await runRestore({ root, vault: kept.vault, record: recordFake(), store });
    fill(root, 'Recovery phrase', `  ${words.join('  ').toUpperCase()}\n`);
    await click(root, 'Restore');
    await vi.waitFor(() => expect(root.textContent).toContain('Identity restored'));
    expect(kept.saved()).toMatchObject({ scid, index: 0 });
    const expected = (createLog(masterEntropyFromWords(words)) as { master: { secret: Uint8Array } }).master.secret;
    expect(await withMaster(kept.vault, (m) => Array.from(m.secret))).toEqual(Array.from(expected));
  });

  it('restores the identity when the list does not open, and offers the phrase again', async () => {
    const { store, words, scid } = await publishedIdentity();
    const root = document.createElement('div');
    const kept = memoryMasterVault();
    const record = recordFake(() => Promise.reject(new TypeError('Failed to fetch')));
    await runRestore({ root, vault: kept.vault, record, store });
    fill(root, 'Recovery phrase', words.join(' '));
    await click(root, 'Restore');
    expect(root.textContent).toContain('Identity restored');
    expect(root.querySelector('[role=alert]')?.textContent).toContain('did not open');
    expect(kept.saved()).toMatchObject({ scid });
    // The words are not kept for the retry.
    expect((vi.mocked(record.restore).mock.calls[0][0] as Uint8Array).every((b) => b === 0)).toBe(true);
    await click(root, 'Enter the phrase');
    expect(root.querySelector('textarea')?.value).toBe('');
  });

  it('refuses words that are not a recovery phrase, and fetches nothing', async () => {
    const http = vi.fn();
    const root = document.createElement('div');
    await runRestore({
      root,
      record: recordFake(),
      vault: memoryMasterVault().vault,
      store: new StoreClient('https://s.test', 'did:key:z', http),
    });
    fill(root, 'Recovery phrase', 'one two three');
    await click(root, 'Restore');
    expect(root.querySelector('[role=alert]')?.textContent).toContain('not valid');
    expect(http).not.toHaveBeenCalled();
  });

  it('says so when the store has no log for the words, and seals nothing', async () => {
    const { words } = await publishedIdentity();
    const root = document.createElement('div');
    const kept = memoryMasterVault();
    await runRestore({ root, vault: kept.vault, record: recordFake(), store: fakeStore().store });
    fill(root, 'Recovery phrase', words.join(' '));
    await click(root, 'Restore');
    expect(root.querySelector('[role=alert]')?.textContent).toContain('No identity was found');
    expect(kept.saved()).toBeUndefined();
  });

  it('splits words on any white space', () => {
    expect(wordsOf(' A  b\nC\t d ')).toEqual(['a', 'b', 'c', 'd']);
  });
});
