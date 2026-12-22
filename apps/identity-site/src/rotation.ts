import {
  currentMaster,
  listDevices,
  sendMaster,
  settleRotation,
  signStoreRequest,
  SiteRecord,
  WordsRotation,
} from '@coasys/identity-wasm';

import { within } from './hosts';
import {
  type MasterKey,
  type MasterVault,
  type SealedNext,
  sealMaster,
  sealNext,
  unsealed,
  withMaster,
} from './masterVault';
import type { HostKind, Listed, PhoneRecord, RecordVault } from './record';
import { type StoreClient, StoreRefused } from './store';
import { ready } from './wasm';

/**
 * What the 12 words can do on a page: put the key of their identity in this browser, and change the
 * identity's master key, which shuts a lost phone out. The order of the calls is the one that
 * `@coasys/identity-wasm` prescribes ("Change the master key with the 12 words"): the new key and its
 * pending change are sealed here before anything is published, so a page that closes in between goes on at
 * the next visit (`finishChange`), with no words.
 */
export interface WordsDeps {
  vault: MasterVault;
  state: RecordVault;
  store: StoreClient;
  record: Pick<PhoneRecord, 'restore' | 'sync' | 'ownKey'>;
  /** Unix ms. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const TRIES = 4;
const RETRY_MS = 400;
/** How long one publish may take. The log tells later what became of it. */
const PUBLISH_MS = 30_000;

/** A device key that the log counts, for the screen that asks which ones stay. */
export interface KnownDevice {
  keyId: string;
  key: string;
  added: number;
  life: 'device' | 'browser' | 'bot';
  /** Somebody's word. */
  name?: string;
  kind?: HostKind;
}

/** What stays and what is locked out, by key id. Every device is in one of the two. */
export interface Choice {
  keep: string[];
  revoke: string[];
}

/** The end of a change that is on its way, as the key log tells it. */
export type ChangeEnd =
  | 'none'
  | 'done'
  /** Another change took its place: the words are needed again. */
  | 'again';

type Settled = { state: 'done' } | { state: 'send'; events: unknown[] } | { state: 'again' };
type Sent = { path: string; body: string; header: string };

/** The store took none of the change: `message` says why, and nothing waits any more. */
export class ChangeRefused extends Error {
  constructor(reason: string) {
    super(`The change was refused (${reason}). Nothing changed.`);
    this.name = 'ChangeRefused';
  }
}

const reason = (failure: unknown): string | undefined => (failure as { reason?: string } | null)?.reason;
const pause = (deps: Pick<WordsDeps, 'sleep'>, ms: number) =>
  (deps.sleep ?? ((wait) => new Promise<void>((r) => setTimeout(r, wait))))(ms);
const seconds = (deps: Pick<WordsDeps, 'now'>) => Math.floor((deps.now ?? Date.now)() / 1000);

async function logOf(store: StoreClient, scid: string): Promise<unknown[]> {
  const events = await store.events(scid);
  if (!events) throw new Error('The identity store has no log for this identity.');
  return events;
}

const marksOf = async (state: RecordVault, scid: string): Promise<unknown> => {
  const kept = await state.load();
  return kept?.scid === scid ? kept.marks : undefined;
};

/** The identity of 12 words, while the person decides. `close` wipes the words; every way out calls it. */
export class Words {
  /** What the person can pick from. */
  devices: KnownDevice[] = [];
  /** The person's list, where the words open it. */
  listed?: Listed;
  private refused?: unknown;

  private constructor(
    private readonly deps: WordsDeps,
    readonly scid: string,
    private readonly entropy: Uint8Array,
    private readonly rotation: WordsRotation,
  ) {}

  /** `undefined`: no identity has these words. Takes `entropy` over, and zeroes it when it is done. */
  static async open(deps: WordsDeps, entropy: Uint8Array): Promise<Words | undefined> {
    await ready();
    const rotation = new WordsRotation(entropy);
    let words: Words | undefined;
    try {
      const did = (await deps.store.keyOwner(rotation.firstKey))?.did;
      const scid = did?.split(':').pop();
      if (!scid) return undefined;
      words = new Words(deps, scid, entropy, rotation);
      await words.look();
      return words;
    } catch (failure) {
      words = undefined;
      throw failure;
    } finally {
      if (!words) {
        rotation.free();
        entropy.fill(0);
      }
    }
  }

  close(): void {
    this.rotation.free();
    this.entropy.fill(0);
  }

  /** Reads the log and the list again: what the person sees when they choose. */
  async look(): Promise<void> {
    const { store } = this.deps;
    const events = await logOf(store, this.scid);
    // It throws for words that do not make this log's master key, whatever the store said.
    const master = currentMaster(this.entropy, events) as MasterKey;
    this.listed = undefined;
    const marks = await marksOf(this.deps.state, this.scid);
    let record: SiteRecord | undefined;
    try {
      record = SiteRecord.withWords(this.scid, store.storeKey, marks, this.entropy);
      const header = signStoreRequest(
        master,
        events,
        store.storeKey,
        'GET',
        record.path,
        new Uint8Array(),
        seconds(this.deps),
      );
      this.listed = record.read(events, await store.getRecord(record.path, header)) as Listed | undefined;
    } catch {
      // Without the list the devices have no names; they can be locked out all the same.
    } finally {
      record?.free();
      master.secret.fill(0);
    }
    this.devices = (listDevices(events, this.listed?.record) as KnownDevice[]).sort((a, b) => b.added - a.added);
  }

  /** Whether this browser holds a key of these words' identity already. */
  async isHere(): Promise<boolean> {
    return (await this.deps.vault.load())?.scid === this.scid;
  }

  /** The key id of this browser's own entry in the log, where it has one. */
  async ownKeyId(): Promise<string | undefined> {
    const kept = await this.deps.state.load();
    const sign = kept?.scid === this.scid ? kept.key?.signMultikey : undefined;
    return sign && this.devices.find((device) => device.key === sign)?.keyId;
  }

  /** Puts the current master key in this browser and changes nothing in the log. */
  async keep(): Promise<void> {
    const master = currentMaster(this.entropy, await logOf(this.deps.store, this.scid)) as MasterKey;
    await sealMaster(this.deps.vault, this.scid, master, { replace: true });
  }

  /**
   * Changes the master key and locks out `choice.revoke`. When it returns, the log has both and this browser
   * holds the new key. It throws the core's `NewDevices` when the log has a device the person was not asked
   * about: `look` again, and ask again.
   */
  async change(choice: Choice): Promise<void> {
    const { store, vault, state } = this.deps;
    // A change that was sent before and has no known end goes first.
    const waiting = await vault.next();
    if (waiting?.scid === this.scid) {
      if ((await finishChange(this.deps)) === 'done') {
        await this.look();
        if (!this.devices.some((device) => choice.revoke.includes(device.keyId))) return;
      } else this.refused = waiting.pending; // It lost its place: the next key has to go one further.
    }
    for (let tries = 1; ; tries++) {
      const events = await logOf(store, this.scid);
      let built: { master: MasterKey; pending: unknown };
      try {
        const owner = (await store.keyOwner(this.rotation.nextKey(events))) ?? null;
        built = this.rotation.build(
          await marksOf(state, this.scid),
          events,
          owner,
          choice,
          seconds(this.deps),
          this.refused,
        ) as typeof built;
      } catch (failure) {
        if (tries === TRIES || !['LogBehind', 'OlderLog'].includes(reason(failure) ?? '')) throw failure;
        await pause(this.deps, RETRY_MS * tries);
        continue;
      }
      await sealNext(vault, this.scid, built.master, built.pending);
      if ((await finishChange(this.deps)) === 'done') return;
      this.refused = built.pending;
      if (tries === TRIES) throw new Error('Your ID changes at the same time somewhere else. Try again.');
    }
  }

  /**
   * After the key is here: this browser's own entry, the list sealed again with the words, and the new key
   * for the apps that kept the old one. `startOver` begins an empty list, when the person agreed.
   */
  async saveList(startOver = false): Promise<Listed> {
    const listed = await this.deps.record.restore(this.entropy, { startOver });
    this.listed = listed;
    await shareMaster(this.deps, this.scid, listed);
    return listed;
  }
}

/**
 * Goes on with a change of the master key until the log says how it ended. It needs no words, so every page
 * that uses the master key calls it first. A lost answer is no failure: the log decides. An `Error` means
 * that the end is not known, and the change stays for the next visit.
 */
export async function finishChange(deps: Pick<WordsDeps, 'vault' | 'state' | 'store' | 'sleep'>): Promise<ChangeEnd> {
  const { vault, state, store } = deps;
  await ready();
  const next = await vault.next();
  if (!next) return 'none';
  for (let tries = 1; tries <= TRIES; tries++) {
    if (tries > 1) await pause(deps, RETRY_MS * tries);
    const events = await logOf(store, next.scid);
    let end: Settled;
    try {
      const marks = await marksOf(state, next.scid);
      end = await unsealed(next, (master) => settleRotation(next.scid, marks, master, next.pending, events) as Settled);
    } catch (failure) {
      if (reason(failure) !== 'OlderLog') throw failure;
      continue;
    }
    if (end.state === 'done') {
      // Another tab may have sealed a newer change since `next` was read: then that one is to be finished.
      if (await vault.exclusive((tx) => tx.keepNext(next))) return 'done';
      return finishChange(deps);
    }
    if (end.state === 'again') return 'again';
    await publish(deps, next, end.events);
  }
  throw new Error('The identity store did not confirm the change yet.');
}

/** One try to publish. Only a refusal for good (400) is a failure here; the log says what became of the rest. */
async function publish(deps: Pick<WordsDeps, 'vault' | 'store'>, next: SealedNext, events: unknown[]): Promise<void> {
  try {
    await within(PUBLISH_MS, deps.store.appendEvents(next.scid, events));
  } catch (failure) {
    if (!(failure instanceof StoreRefused) || failure.status !== 400) return;
    // The change of the key alone still fits in a full log, and stops the devices without a `revoke`.
    if (failure.error === 'log-too-large' && events.length > 1) return publish(deps, next, events.slice(0, 1));
    await deps.vault.exclusive((tx) => tx.dropNext(next));
    throw new ChangeRefused(failure.error || String(failure.status));
  }
}

/** Sends the new master key to the apps that proved they kept the one before. What fails here changes nothing else. */
export async function shareMaster(
  deps: Pick<WordsDeps, 'vault' | 'store' | 'now'>,
  scid: string,
  listed: Listed,
): Promise<void> {
  const { vault, store } = deps;
  try {
    const events = await logOf(store, scid);
    const sent = await withMaster(
      vault,
      (master) => sendMaster(master, events, listed.record, store.storeKey, seconds(deps)) as Sent[],
    );
    for (const { path, body, header } of sent) await store.putMessage(path, body, header).catch(() => undefined);
  } catch {
    // Such an app then asks for the 12 words.
  }
}
