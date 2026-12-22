import {
  bodyHash,
  type EncKey,
  KelChain,
  newR,
  OwnKeyLink,
  recordMoved,
  recoveryKey,
  requestBytes,
  requestHeader,
  signStoreRequest,
  SiteRecord,
} from '@coasys/identity-wasm';

import { type BrowserKey, type BrowserKeyVault, type LinkedKey, makeKey, sign, withEnc } from './browserKey';
import { type MasterVault, withMaster } from './masterVault';
import { indexedDbSlot, type Slot } from './slot';
import { appendBody, appendPath, type StoreClient } from './store';
import { ready } from './wasm';

/**
 * The person's private record: the encrypted list of their hosts and browsers, by name. The page with the
 * master key writes it (`PhoneRecord`); a linked browser reads it (`readAsLinked`). The store cannot open
 * it. Nothing here logs or shows any of it: the screens get `Listed`.
 *
 * Everything a page does with the record runs under one lock of the origin, so two tabs never add two keys,
 * and never put older marks over newer ones.
 */

/** A host as the core cleaned it: `url` is https, or http on loopback. `name` is still only somebody's word. */
export interface RecordHost {
  keyId: string;
  name: string;
  kind: HostKind;
  url: string;
  /** Works only in a browser on the computer that runs the host. */
  loopback: boolean;
}

/** The record as `SiteRecord.read` answers it. */
export interface Listed {
  /** Texts in here are not cleaned: `shownName` before a person sees one. */
  record: { devices: Record<string, { name?: string; address?: string | null }> };
  hosts: RecordHost[];
  /** Live device keys that the record does not name. */
  unlisted: string[];
  stale: boolean;
  recoverable: boolean;
  /** The key id that wrote it. */
  writer?: string;
}

export type HostKind = 'server' | 'community-host' | 'coasys-cloud' | 'desktop-app';
/** What the record should say of a key. */
export type DeviceName =
  { type: 'host'; name: string; kind: HostKind; address: string } | { type: 'browser'; name: string };

/** What a page keeps between visits. */
export interface RecordState {
  scid: string;
  /** What the page accepted last, so that an older record or log is refused. */
  marks?: unknown;
  /** The master-key page's own device key: the record is sealed to device keys. A linked browser's is in its own vault. */
  key?: BrowserKey;
  /** The public recovery key of the 12 words, so that a write after the words are gone still installs it. */
  recovery?: string;
  /** Names that are not in the record yet, by signing key. They stay until a write took them. */
  pending?: { sign: string; device: DeviceName }[];
}

export type RecordVault = Slot<RecordState>;
export const indexedDbRecordVault: RecordVault = indexedDbSlot<RecordState>('coasys-private-record');

/** Why the list is not there although nothing is broken. */
export type NoList =
  /** The newest version is not sealed to this browser's key. */
  | 'not-shared'
  /** Another device removed this page's own key. */
  | 'removed';

export class RecordClosed extends Error {
  constructor(readonly why: NoList) {
    super(why === 'removed' ? 'This browser was removed from your list.' : 'This browser cannot open your list yet.');
    this.name = 'RecordClosed';
  }
}

const NAME_MAX = 64;
/** A name from the record or a host, for a person to read: one short line with nothing invisible in it. */
export const shownName = (text: string): string =>
  [...text.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim()].slice(0, NAME_MAX).join('').trimEnd();

const TRIES = 5;
const RETRY_MS = 300;
const REQUEST_SECONDS = 60;
const encoder = new TextEncoder();
const reasonIs = (failure: unknown, ...reasons: string[]): boolean =>
  !(failure instanceof Error) && reasons.includes((failure as { reason?: string } | null)?.reason ?? '');

interface RecordDeps {
  state: RecordVault;
  store: StoreClient;
  /** Unix ms. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const eventsOf = async (store: StoreClient, scid: string): Promise<unknown[]> => {
  const events = await store.events(scid);
  if (!events) throw new Error('The identity store has no log for this identity.');
  return events;
};

/** The id of the live key `sign`, and whether the log ever revoked it. */
function keyIn(events: unknown[], sign: string): { id?: string; revoked: boolean } {
  const chain = KelChain.fold(events);
  try {
    const id = chain.deviceKeyId(sign);
    const { keys } = chain.state() as { keys: Record<string, { sign: string }> };
    return { id, revoked: !id && Object.values(keys).some((key) => key.sign === sign) };
  } finally {
    chain.free();
  }
}

/** Runs `attempt` again while it answers `again`: the record or the log moved under it. */
async function settled<T>(deps: RecordDeps, attempt: () => Promise<T | 'again'>): Promise<T> {
  const sleep = deps.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let tries = 1; tries <= TRIES; tries++) {
    try {
      const done = await attempt();
      if (done !== 'again') return done;
    } catch (failure) {
      if (reasonIs(failure, 'NotAReader', 'NotListed', 'open')) throw new RecordClosed('not-shared');
      if (!reasonIs(failure, 'OlderLog')) throw failure;
    }
    if (tries < TRIES) await sleep(RETRY_MS * tries);
  }
  throw new Error('Your list changed at the same time somewhere else.');
}

export interface PhoneRecordDeps extends RecordDeps {
  vault: MasterVault;
  /** What this browser is called in the list. */
  name: string;
}

/** The record on the page that holds the master key. */
export class PhoneRecord {
  constructor(private readonly deps: PhoneRecordDeps) {}

  /**
   * After a create: keeps the public recovery key of the words, then makes the record. The words themselves
   * are not needed again, so a `sync` later finishes what fails here.
   */
  async begin(recovery: string): Promise<Listed> {
    await this.locked((tx, state) => tx.save({ ...state, recovery }));
    return this.sync();
  }

  /**
   * After a restore, while the words' `entropy` is there: only the words open a record that other devices
   * wrote. This browser gets a key, and the record is sealed to it. The caller zeroes `entropy`; this works
   * on a copy, because a zeroed one in the middle of a write would put the recovery key of all-zero words in.
   *
   * `startOver` begins an empty list where the words do not open the one that is there: every name and
   * address in it is lost, so the person agrees first.
   */
  async restore(entropy: Uint8Array, { startOver = false }: { startOver?: boolean } = {}): Promise<Listed> {
    const words = Uint8Array.from(entropy);
    try {
      await ready();
      const recovery = recoveryKey(words);
      await this.locked((tx, state) => tx.save({ ...state, recovery }));
      return await this.locked((tx, state) => this.write(tx, state, words, startOver));
    } catch (failure) {
      if (!(failure instanceof RecordClosed) || startOver) throw failure;
    } finally {
      words.fill(0);
    }
    // The words do not open it: it was written before they had a key in it. This browser's own key may.
    return this.sync();
  }

  /** Keeps a name for the key `sign` until the record has it. No network: it cannot be lost to a failed call. */
  async note(sign: string, device: DeviceName): Promise<void> {
    await this.locked((tx, state) =>
      tx.save({
        ...state,
        pending: [
          ...(state.pending ?? []).filter((p) => p.sign !== sign),
          { sign, device: { ...device, name: shownName(device.name) } },
        ],
      }),
    );
  }

  /** Raises the log mark to `events`, which hold an event of this page that the store took. */
  async noteLog(events: unknown[]): Promise<void> {
    await ready();
    await this.locked(async (tx, state) => {
      if (!state.key) return;
      const record = await this.open(state, state.key);
      try {
        record.noteLog(events);
        await tx.save({ ...state, marks: record.marks() });
      } finally {
        record.free();
      }
    });
  }

  /**
   * The list, after everything the record is owed: this browser's own key, the names that wait, and a new
   * seal when the log's keys changed. Each part is kept until it is done, so any later call goes on.
   */
  async sync(): Promise<Listed> {
    await ready();
    return this.locked((tx, state) => this.write(tx, state));
  }

  /** The signing key of this browser's own entry. */
  async ownKey(): Promise<string | undefined> {
    return (await this.deps.state.load())?.key?.signMultikey;
  }

  private async locked<T>(
    work: (tx: { save(state: RecordState): Promise<void> }, state: RecordState) => Promise<T>,
  ): Promise<T> {
    return this.deps.state.exclusive(async (tx) => {
      // Asked inside the lock: another tab may have removed the identity while this one waited.
      const sealed = await this.deps.vault.load();
      if (!sealed) throw new Error('There is no ID in this browser.');
      const kept = await tx.load();
      return work(tx, kept?.scid === sealed.scid ? kept : { scid: sealed.scid });
    });
  }

  private seconds = (): number => Math.floor((this.deps.now ?? Date.now)() / 1000);

  private header(events: unknown[], method: string, path: string, body = ''): Promise<string> {
    return withMaster(this.deps.vault, (master) =>
      signStoreRequest(master, events, this.deps.store.storeKey, method, path, encoder.encode(body), this.seconds()),
    );
  }

  private open(state: RecordState, key: BrowserKey, entropy?: Uint8Array): Promise<SiteRecord> {
    const { store, name } = this.deps;
    return withEnc(key, (enc: EncKey) =>
      entropy
        ? SiteRecord.withWords(state.scid, store.storeKey, state.marks, entropy)
        : SiteRecord.withKey(state.scid, store.storeKey, state.marks, enc, name, state.recovery),
    );
  }

  private async write(
    tx: { save(state: RecordState): Promise<void> },
    kept: RecordState,
    entropy?: Uint8Array,
    startOver = false,
  ): Promise<Listed> {
    const { store, vault, name } = this.deps;
    let state = kept;
    const save = (change: Partial<RecordState>) => tx.save((state = { ...state, ...change }));

    return settled(this.deps, async () => {
      let events = await eventsOf(store, state.scid);
      let own = state.key && keyIn(events, state.key.signMultikey);
      // Somebody took this browser off the list: only the person's words put it back.
      if (own?.revoked && !entropy) throw new RecordClosed('removed');
      if (!state.key || own?.revoked) {
        // Kept before it is published, so a page that closes in between goes on with the same key.
        await save({ key: await makeKey() });
        own = undefined;
      }
      const key = state.key!;
      const record = await this.open(state, key, entropy);
      try {
        if (!own?.id) {
          events = await this.addOwnKey(state.scid, key, events);
          record.noteLog(events);
          await save({ marks: record.marks() });
        }

        const read = (stored: unknown) => record.read(events, stored) as Listed | undefined;
        const stored = await store.getRecord(record.path, await this.header(events, 'GET', record.path));
        let listed: Listed | undefined;
        try {
          listed = read(stored);
          await save({ marks: record.marks() });
        } catch (failure) {
          // A revoke took the last writer's word back: the write below starts the record again.
          if (!reasonIs(failure, 'Distrusted') && !(startOver && !(failure instanceof Error))) throw failure;
        }

        const live = (state.pending ?? []).flatMap(({ sign: signKey, device }) => {
          const { id } = keyIn(events, signKey);
          return id ? [{ keyId: id, ...device }] : [];
        });
        // With the words there is always a write: it puts this browser and the words' key in.
        if (listed && !listed.stale && !live.length && !entropy) {
          if (state.pending?.length) await save({ pending: [] });
          return listed;
        }

        const changes = entropy
          ? [{ type: 'browser', keyId: keyIn(events, key.signMultikey).id, name }, ...live]
          : live;
        const write = await withMaster(vault, (master) =>
          startOver
            ? record.startOver(master, events, stored, changes, this.seconds())
            : record.write(master, events, stored, changes, this.seconds()),
        );
        try {
          const { status, body } = await store.putRecord(write.path, write.body, write.header);
          if (recordMoved(status, body)) return 'again';
          if (status !== 200) throw new Error(`the store refused the list (${status})`);
          record.written(write, events, body);
          await save({ marks: record.marks(), pending: [] });
          const { receipt } = body as { receipt: unknown };
          return read({ record: JSON.parse(write.body) as unknown, receipt })!;
        } finally {
          write.free();
        }
      } finally {
        record.free();
      }
    });
  }

  /** Puts this browser's own key in the log, and answers the log with it. */
  private async addOwnKey(scid: string, key: BrowserKey, events: unknown[]): Promise<unknown[]> {
    const { store, vault } = this.deps;
    const link = await withMaster(vault, (master) =>
      OwnKeyLink.open(master, events, key.signMultikey, key.encMultikey, this.seconds()),
    );
    try {
      await store.openOffer(scid, link.signedOffer());
      const coSig = await sign(key, link.claimBytes());
      const over = await store.claim(scid, link.offerId, link.claim(coSig));
      if (over) throw new Error('The store closed the offer for this browser.');
      const add = await withMaster(vault, (master): unknown => link.add(master, events, coSig));
      const header = await this.header(events, 'POST', appendPath(scid), appendBody([add]));
      await store.appendEvents(scid, [add], undefined, header);
      return [...events, add];
    } finally {
      link.free();
    }
  }
}

/** The record as a linked browser reads it, with its own key. `undefined`: the identity has none yet. */
export async function readAsLinked(
  deps: RecordDeps & { vault: Pick<BrowserKeyVault, 'load'> },
  key: LinkedKey,
): Promise<Listed | undefined> {
  await ready();
  const { store, state } = deps;
  return state.exclusive(async (tx) => {
    // As in `PhoneRecord.locked`: an unlinked browser keeps no marks.
    if ((await deps.vault.load())?.signMultikey !== key.signMultikey) throw new RecordClosed('removed');
    const kept = await tx.load();
    const marks = kept?.scid === key.scid ? kept.marks : undefined;
    const record = await withEnc(key, (enc: EncKey) =>
      SiteRecord.withKey(key.scid, store.storeKey, marks, enc, '', undefined),
    );
    try {
      return await settled(deps, async () => {
        const events = await eventsOf(store, key.scid);
        const stored = await store.getRecord(record.path, await linkedHeader(deps, key, events, record.path));
        const listed = record.read(events, stored) as Listed | undefined;
        await tx.save({ scid: key.scid, marks: record.marks() });
        return listed;
      });
    } finally {
      record.free();
    }
  });
}

/** The header of a read that a linked browser's own key signs. */
async function linkedHeader(deps: RecordDeps, key: LinkedKey, events: unknown[], path: string): Promise<string> {
  const chain = KelChain.fold(events);
  const head = chain.head() as { seq: number; hash: string };
  chain.free();
  const request = {
    did: `did:scid:coasys:1:${key.scid}`,
    store: deps.store.storeKey,
    keyId: key.keyId,
    kelSeq: head.seq,
    kelHash: head.hash,
    method: 'GET',
    path,
    bodyHash: bodyHash(new Uint8Array()),
    nonce: newR(),
    expires: Math.floor((deps.now ?? Date.now)() / 1000) + REQUEST_SECONDS,
  };
  return requestHeader(request, await sign(key, requestBytes(request)));
}
