import { recoveryKey } from '@coasys/identity-wasm';
import { describe, expect, it, vi } from 'vitest';

import { linkStore, phoneWithIdentity, recordOn } from '../tests/linkStore.ts';
import { person } from '../tests/page.ts';
import { memoryBrowserKeyVault, memoryMasterVault } from '../tests/vault.ts';
import { type LinkedKey, makeKey } from './browserKey.ts';
import { liveKeys } from './browsers.ts';
import { eraseIdentity } from './erase.ts';
import { Stage } from './look/parts.ts';
import { sealMaster, sealNext } from './masterVault.ts';
import { readAsLinked } from './record.ts';
import { runRemove } from './screens/remove.ts';
import { rememberHost } from './usedHosts.ts';

const key = () => ({ index: 1, secret: new Uint8Array(32).fill(5) });

/** A phone with a list, a used host and, to have it all, a key change on its way and a link's key. */
async function world() {
  const net = linkStore();
  const phone = await phoneWithIdentity(net);
  await phone.record.begin(recoveryKey(phone.entropy));
  await sealNext(phone.vault, phone.scid, key(), { events: [] });
  const linked = memoryBrowserKeyVault({ ...(await makeKey()), scid: phone.scid, keyId: 'd9' });
  window.localStorage.clear();
  rememberHost(window.localStorage, 'https://garden.example');
  const kept = { vault: phone.vault, linked: linked.vault, state: phone.state.vault, storage: window.localStorage };
  const nothingLeft = async () => {
    expect(await phone.vault.load()).toBeUndefined();
    expect(await phone.vault.next()).toBeUndefined();
    expect(linked.saved()).toBeUndefined();
    expect(phone.state.saved()).toBeUndefined();
    expect(window.localStorage.length).toBe(0);
  };
  return { net, phone, linked, kept, nothingLeft };
}

describe('erasing an identity from a browser', () => {
  it('leaves nothing of it, and asks the store nothing', async () => {
    const w = await world();
    const calls = w.net.calls.length;
    await eraseIdentity(w.kept, w.phone.scid);
    await w.nothingLeft();
    expect(w.net.calls).toHaveLength(calls);
  });

  it('lets a tab that is writing the list finish, and none that waited writes anything back', async () => {
    const w = await world();
    const writing = w.phone.record.sync();
    await vi.waitFor(() => expect(w.phone.state.state.running).toBe(1), { interval: 1 });
    const erased = eraseIdentity(w.kept, w.phone.scid);
    const late = w.phone.record.note('z6Mk', { type: 'browser', name: 'Late' });
    const results = await Promise.allSettled([writing, erased, late]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'rejected']);
    await w.nothingLeft();
  });

  it('a linked browser’s read that waited keeps no marks', async () => {
    const w = await world();
    const link: LinkedKey = w.linked.saved()!;
    const erased = eraseIdentity(w.kept, w.phone.scid);
    const read = readAsLinked({ state: w.kept.state, store: w.net.store, vault: w.kept.linked }, link);
    await expect(read).rejects.toMatchObject({ why: 'removed' });
    await erased;
    await w.nothingLeft();
  });

  it('refuses when another tab has put another identity here since', async () => {
    const w = await world();
    await sealMaster(w.phone.vault, 'other', key(), { replace: true });
    await expect(eraseIdentity(w.kept, w.phone.scid)).rejects.toThrow('another ID');
    expect(await w.phone.vault.load()).toMatchObject({ scid: 'other' });
  });
});

describe('"Remove this ID from this phone"', () => {
  const open = async (w: Awaited<ReturnType<typeof world>>) => {
    const root = document.createElement('div');
    const onKeep = vi.fn();
    const onRemoved = vi.fn();
    await runRemove({
      ...w.kept,
      stage: new Stage(root),
      store: w.net.store,
      record: w.phone.record,
      onKeep,
      onRemoved,
    });
    const tick = (name: string) =>
      [...root.querySelectorAll('label')]
        .find((l) => l.textContent.includes(name))!
        .querySelector('input')!
        .click();
    return { root, onKeep, onRemoved, tick, ...person(root) };
  };

  it('says what is lost, and goes on only with a yes to having the 12 words', async () => {
    const w = await world();
    const page = await open(w);
    expect(page.text()).toContain('Your ID lives on.');
    expect(page.text()).toContain('only your 12 words bring it back');
    await page.press('Go on');
    await page.press('Remove this ID');
    await page.sees('Tick the first line');
    expect(await w.phone.vault.load()).toBeDefined();
    await page.press('Keep it');
    expect(page.onKeep).toHaveBeenCalledOnce();
    expect(page.onRemoved).not.toHaveBeenCalled();
  });

  it('ends this browser’s own entry first, then erases, and tells the other tabs', async () => {
    const w = await world();
    const page = await open(w);
    await page.press('Go on');
    await page.sees('Take this phone off my list');
    page.tick('I have them');
    await page.press('Remove this ID');
    await page.sees('Removed from this phone');
    expect(page.text()).not.toContain('stays in your list');
    expect(await liveKeys(w.net.store, w.phone.scid)).toEqual([]);
    expect(page.onRemoved).toHaveBeenCalledOnce();
    await w.nothingLeft();
  });

  it('erases all the same when the store does not answer, and says that the phone stays in the list', async () => {
    const w = await world();
    w.net.fail('GET /v1/logs');
    const page = await open(w);
    await page.press('Go on');
    await page.sees('Take this phone off my list');
    page.tick('I have them');
    await page.press('Remove this ID');
    await page.sees('This phone stays in your list');
    expect(await liveKeys(w.net.store, w.phone.scid)).toHaveLength(1);
    await w.nothingLeft();
  });

  it('leaves the entry when the person says so', async () => {
    const w = await world();
    const page = await open(w);
    await page.press('Go on');
    await page.sees('Take this phone off my list');
    page.tick('Take this phone off my list');
    page.tick('I have them');
    await page.press('Remove this ID');
    await page.sees('This phone stays in your list');
    expect(await liveKeys(w.net.store, w.phone.scid)).toHaveLength(1);
  });

  it('is one step, Unlink, on a linked computer', async () => {
    const w = await world();
    const none = memoryMasterVault().vault;
    const page = await open({ ...w, kept: { ...w.kept, vault: none } });
    expect(page.text()).toContain('Unlink this computer?');
    await page.press('Unlink it');
    await page.sees('This computer is unlinked');
    expect(w.linked.saved()).toBeUndefined();
    expect(w.phone.state.saved()).toBeUndefined();
  });

  it('gives a new identity a clean start in the same browser', async () => {
    const w = await world();
    await eraseIdentity(w.kept, w.phone.scid);
    const next = await phoneWithIdentity(w.net, 8);
    await sealMaster(w.phone.vault, next.scid, key());
    const { record } = recordOn(w.net, next.vault, w.phone.state);
    expect(await record.begin(recoveryKey(next.entropy))).toMatchObject({ hosts: [], stale: false });
    expect(w.phone.state.saved()).toMatchObject({ scid: next.scid });
  });
});
