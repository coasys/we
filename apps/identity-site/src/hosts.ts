import { type BrowserKeyVault, linkStatus } from './browserKey';
import { liveKeys } from './browsers';
import { ENDED } from './browserSigner';
import { NeedsLink } from './frame';
import type { AddedHost } from './hostJoin';
import { type Listed, type NoList, type PhoneRecord, readAsLinked, RecordClosed, type RecordVault } from './record';
import type { HostInfo } from './session';
import type { StoreClient } from './store';
import { type HostKeeper, hostUrl } from './webSigner';

/** One of the person's hosts, as the sign-in window offers it. */
export interface HostOption {
  /** Somebody's word: text only, always with `address` beside it. */
  name: string;
  /** What the signer dials. */
  url: string;
  /** `url` as a person reads it: with its scheme only where that is not https. */
  address: string;
  /** Only a browser on the computer that runs this host reaches it. */
  onlyThere: boolean;
}

/** Why a list has nothing to offer. */
export type NoHosts =
  /** The person has no host yet. */
  | 'none'
  /** They have some, but the list does not say where. */
  | 'unnamed'
  | NoList
  /** The list could not be read. */
  | 'failed';

export interface HostList {
  /** The last used first. */
  options: HostOption[];
  /** Set when `options` is empty. */
  why?: NoHosts;
  /** This browser holds the master key: a new address is added to the list by using it. */
  canAdd: boolean;
}

/** How long a person waits for the list before the window goes on without it. */
export const LIST_WAIT_MS = 10_000;
/** How long a sign-in waits for the list to be saved. The rest is done on the next visit. */
export const SAVE_WAIT_MS = 6_000;

/** `work`, or a failure after `ms`. The work itself goes on. */
export const within = <T>(ms: number, work: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('It took too long.')), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

/** An address without the scheme a person does not need to read. */
export const shownAddress = (url: string): string => url.replace(/^https:\/\//, '');

const keyNumber = (id: string): number => Number(id.replace(/\D/g, '')) || 0;

/** The hosts to offer: those this browser used first, the last used on top, then the newest. */
export function hostOptions(listed: Listed, used: Record<string, number>): HostOption[] {
  const usedAt = (url: string) => used[url] ?? used[hostUrl(url)] ?? 0;
  return [...listed.hosts]
    .sort((a, b) => usedAt(b.url) - usedAt(a.url) || keyNumber(b.keyId) - keyNumber(a.keyId))
    .map(({ name, url, loopback }) => ({ name, url, address: shownAddress(url), onlyThere: loopback }));
}

const listOf = (listed: Listed | undefined, used: Record<string, number>, canAdd: boolean): HostList => {
  if (!listed) return { options: [], why: 'not-shared', canAdd };
  const options = hostOptions(listed, used);
  if (options.length) return { options, canAdd };
  return { options, why: listed.unlisted.length ? 'unnamed' : 'none', canAdd };
};

const failed = (failure: unknown, canAdd: boolean): HostList => ({
  options: [],
  why: failure instanceof RecordClosed ? failure.why : 'failed',
  canAdd,
});

/** The hosts of a linked browser: the record as the phone last sealed it. Throws only `NeedsLink`, for a link that is over. */
export async function linkedHosts(
  deps: { vault: BrowserKeyVault; state: RecordVault; store: StoreClient },
  used: Record<string, number>,
): Promise<HostList> {
  try {
    const status = await linkStatus(deps.vault, deps.store);
    // Said here: reading the status erases a removed key, so the signer could not tell why any more.
    if (status.state !== 'linked') throw new NeedsLink(ENDED[status.state]);
    return listOf(await within(LIST_WAIT_MS, readAsLinked(deps, status.key)), used, false);
  } catch (failure) {
    if (failure instanceof NeedsLink) throw failure;
    return failed(failure, false);
  }
}

/** The hosts on the page with the master key: `list` also finishes what an earlier visit left undone. */
export class PhoneHosts implements HostKeeper {
  private latest?: Promise<Listed>;

  constructor(
    private readonly record: Pick<PhoneRecord, 'sync' | 'note' | 'noteLog'>,
    private readonly store: StoreClient,
    private readonly scid: () => Promise<string | undefined>,
  ) {}

  /** Never throws. */
  async list(used: Record<string, number>): Promise<HostList> {
    try {
      return listOf(await within(LIST_WAIT_MS, this.sync()), used, true);
    } catch (failure) {
      return failed(failure, true);
    }
  }

  private sync(): Promise<Listed> {
    this.latest = this.record.sync();
    this.latest.catch(() => undefined);
    return this.latest;
  }

  async idle(): Promise<void> {
    if (this.latest) await within(SAVE_WAIT_MS, this.latest).catch(() => undefined);
  }

  async added(address: string, host: AddedHost): Promise<void> {
    await this.save(host.deviceKey, address, host, host.events);
  }

  /**
   * A host that knew the person before their list did. Nothing at a host says which key of the log is its
   * own, so this names a key only when just one is without a name; `/browsers` asks for the others.
   */
  async signedIn(address: string, info: () => Promise<HostInfo>): Promise<void> {
    try {
      // An app that names its host asks for no list, so this may be the visit's first look at it.
      const listed = await within(SAVE_WAIT_MS, this.latest ?? this.sync());
      if (!listed.unlisted.length || listed.hosts.some((host) => hostUrl(host.url) === address)) return;
      const scid = await this.scid();
      const unnamed = scid
        ? (await liveKeys(this.store, scid)).filter((key) => !key.browser && listed.unlisted.includes(key.id))
        : [];
      if (unnamed.length === 1) await this.save(unnamed[0].sign, address, await within(SAVE_WAIT_MS, info()));
    } catch {
      // The person is signed in; the list asks for this host later.
    }
  }

  /** The name is kept in this browser first, so a write that fails now is done on a later visit. */
  private async save(
    sign: string,
    address: string,
    { name, runByCoasys }: { name: string; runByCoasys: boolean },
    events?: unknown[],
  ): Promise<void> {
    try {
      const kind = runByCoasys ? 'coasys-cloud' : 'server';
      await this.record.note(sign, { type: 'host', name: name || new URL(address).host, kind, address });
      if (events) await this.record.noteLog(events);
      await within(SAVE_WAIT_MS, this.sync());
    } catch {
      // Kept for the next visit.
    }
  }
}
