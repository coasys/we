/**
 * HostingStore — the hosting index from both sides: the list a person reads to find a host, and, for
 * a device's operator, whether that device is listed ("Earn with it").
 *
 * **The list** is a public read of the platform API the deployment names (`platformApiUrl` in the
 * seed). It needs no backend. Coasys cloud comes first, then the hosts the index lists, then an
 * address typed in: the index is a convenience, never the only way to a host, so the address works
 * with the index down. Choosing an entry ({@link HostingStore.choose}) records it in `chosen` and
 * starts "Add a cloud device" with that host, in the one call `deviceStore.addCloudDevice(address)`.
 * This store does not join: the device store and the custody service do.
 *
 * **The listing** is the backend's `hosting` port. The operator types a name, a place, a description
 * and an address; the backend adds the AI models and rates from its own state and signs in to the
 * index itself. The listing's state follows the backend's `index-listing-changed` event, so a host
 * that stopped answering, or that the index took down, shows its state and the reason without a
 * reload. Withdrawing asks the index to take the listing down; `withdraw` answers `true` only once the index shows it
 * gone (otherwise the listing says "Removing" and Withdraw stays on offer). A publish and a withdrawal never overlap: each is refused while the other is on its way,
 * so a late publish cannot list again what a withdrawal just took down.
 *
 * Chrome tier only (`hosting` in `templateSurface.ts`): a space template never sees any of it.
 */
import type { BackendPorts, HostingStatusView, ListingText, OwnListingView } from '@we/backend-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';
import { LOADING, type ReadStatus, READY } from '@we/schema-shared';

import { type HostEntry, hostIndexUrl, normaliseHostAddress, readHostIndex } from '../hostIndex';
import {
  type HostRow,
  hostRow,
  listingLabel,
  listingLine,
  listingProblem,
  listingTone,
  rateLines,
  trimmedListing,
} from '../hostingRows';
import type { DeviceStore } from './DeviceStore';

/** What this store reads of the session: the backend's hosting port. */
export interface HostingSession {
  backendPorts: Accessor<Pick<BackendPorts, 'hosting'> | null>;
}

/** What a person chose to join: a host of the list, or an address typed in. */
export type HostChoice = { kind: 'listed'; host: HostEntry } | { kind: 'address'; url: string };

/** Where the host list stands. */
export type HostListState = 'idle' | 'loading' | 'ready' | 'down' | 'unconfigured';

/** The listing, worded, for the operator's page. */
export interface ListingCard {
  name: string;
  address: string;
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'neutral';
  line: string;
  /** What the host runs, as the index shows it. */
  models: string;
  rates: string[];
  /** The index answered; what shows is what the device remembers when it did not. */
  confirmed: boolean;
}

export interface HostingStore {
  // ── The host list ──────────────────────────────────────────────────────────
  hosts: Accessor<HostRow[]>;
  hostListState: Accessor<HostListState>;
  /** The line to show when the index did not answer; empty otherwise. */
  hostListError: Accessor<string>;
  /** The host list's read status: `loading` until the index answers, `error` when it is down or not named. */
  hostsRead: Accessor<ReadStatus>;
  /** The device's listing read status: `error` where the backend cannot list, `loading` until it answers. */
  listingRead: Accessor<ReadStatus>;
  loadHosts: () => Promise<void>;
  /** The address typed under "Add by its address". */
  address: Accessor<string>;
  setAddress: (value: string) => void;
  /** Why the typed address cannot be used; empty before anything is typed and when it can. */
  addressProblem: Accessor<string>;
  chosen: Accessor<HostChoice | null>;
  /**
   * Chooses a listed host by its id, and starts "Add a cloud device" with it (`deviceStore.addCloudDevice`:
   * Coasys cloud for the host Coasys runs, else the host's address) where this computer can add one.
   */
  choose: (id: string) => Promise<void>;
  /** Chooses the address typed, and starts "Add a cloud device" with it, as `choose` does. */
  chooseAddress: () => Promise<void>;
  clearChoice: () => void;

  // ── Earn with it ───────────────────────────────────────────────────────────
  /** This backend can list its device. */
  available: Accessor<boolean>;
  loaded: Accessor<boolean>;
  error: Accessor<string>;
  /** The device has an operator, and the index admits it: listing can be offered. */
  canOffer: Accessor<boolean>;
  /** The index does not admit this operator. */
  notAllowed: Accessor<boolean>;
  /** The device has no operator identity to list for. */
  noOperator: Accessor<boolean>;
  /** The index did not answer; empty when it did. */
  indexError: Accessor<string>;
  listing: Accessor<ListingCard | null>;
  /** The listing is up: listed, or can't be reached for now. */
  isListed: Accessor<boolean>;
  draft: Accessor<ListingText>;
  setDraftField: (field: keyof ListingText, value: string) => void;
  problem: Accessor<string>;
  publishing: Accessor<boolean>;
  withdrawing: Accessor<boolean>;
  refresh: () => Promise<void>;
  publish: () => Promise<boolean>;
  withdraw: () => Promise<boolean>;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

const EMPTY_DRAFT: ListingText = { name: '', description: '', location: '', url: '' };

export function createHostingStore({
  reactivity,
  sessionStore: session,
  deviceStore: devices,
  platformApiUrl,
}: {
  reactivity: ReactivityPort;
  sessionStore: HostingSession;
  deviceStore: Pick<DeviceStore, 'canAddCloudDevice' | 'addCloudDevice'>;
  /** The platform API the deployment names (`platformApiUrl` in the seed), if it names one. */
  platformApiUrl: string | undefined;
}): HostingStore {
  const { signal, memo, effect, untrack, onCleanup } = reactivity;
  const port = () => session.backendPorts()?.hosting ?? null;
  const indexUrl = hostIndexUrl(platformApiUrl);

  // ── The host list ──────────────────────────────────────────────────────────
  const [entries, setEntries] = signal<HostEntry[]>([]);
  const [hostListState, setHostListState] = signal<HostListState>(indexUrl ? 'idle' : 'unconfigured');
  const [hostListError, setHostListError] = signal('');
  const [address, setAddress] = signal('');
  const [chosen, setChosen] = signal<HostChoice | null>(null);

  // Each read takes a number; only the latest one may write, so an older read ending late changes nothing.
  let hostsRequest = 0;
  const [hostsAnswered, setHostsAnswered] = signal(false);

  async function loadHosts(): Promise<void> {
    if (!indexUrl) return;
    const mine = ++hostsRequest;
    setHostListState('loading');
    try {
      const read = await readHostIndex(indexUrl);
      if (mine !== hostsRequest) return;
      setEntries(read);
      setHostListError('');
      setHostsAnswered(true);
      setHostListState('ready');
    } catch (e) {
      if (mine !== hostsRequest) return;
      setEntries([]);
      setHostListError(`The hosting index does not answer. ${message(e)}`);
      setHostListState('down');
    }
  }

  // ── Earn with it ───────────────────────────────────────────────────────────
  const [status, setStatus] = signal<HostingStatusView | null>(null);
  const [loaded, setLoaded] = signal(false);
  const [unsupported, setUnsupported] = signal(false);
  const [error, setError] = signal('');
  // The last status read's failure, apart from the errors of publish and withdraw.
  const [readError, setReadError] = signal('');
  const [draft, setDraft] = signal<ListingText>(EMPTY_DRAFT);
  const [edited, setEdited] = signal(false);
  const [publishing, setPublishing] = signal(false);
  const [withdrawing, setWithdrawing] = signal(false);

  // A reply belongs to the port it was asked of and to the latest read.
  let generation = 0;
  // Bumped when the port changes: a publish or withdrawal started on another port reports nothing here.
  let epoch = 0;
  const available = () => !!port() && !unsupported();

  /** Starts the draft from the listing the device already has, until the operator types. */
  function seedDraft(from: OwnListingView | null): void {
    if (from && !edited())
      setDraft({ name: from.name, description: from.description, location: from.location, url: from.url });
  }

  /** Reads the device's state. True when this read answered and is still the latest. */
  async function read(): Promise<boolean> {
    const p = port();
    if (!p) return false;
    const asked = ++generation;
    try {
      const next = await p.status();
      if (asked !== generation || port() !== p) return false;
      setStatus(next);
      seedDraft(next.listing ?? next.remembered);
      setLoaded(true);
      setError('');
      setReadError('');
      return true;
    } catch (e) {
      if (asked !== generation || port() !== p) return false;
      // An executor that predates the index answers `Unknown type`; there is nothing to offer then.
      if (/unknown type/i.test(message(e))) setUnsupported(true);
      else {
        setError(message(e));
        setReadError(message(e));
      }
      return false;
    }
  }

  async function refresh(): Promise<void> {
    await read();
  }

  // Runs again only when the backend's port changes: what it does with the state is untracked.
  effect(() => {
    const p = port();
    untrack(() => {
      generation++;
      epoch++;
      setPublishing(false);
      setWithdrawing(false);
      setStatus(null);
      setLoaded(false);
      setUnsupported(false);
      setError('');
      setReadError('');
      setDraft(EMPTY_DRAFT);
      setEdited(false);
      if (!p) return;
      void refresh();
      // The listing's state moves without anyone asking: the index answers another state.
      const stop = p.onListingChanged((listing) => {
        // A status read already on its way predates this event: drop it, and ask again if there is
        // nothing shown yet for the event to update.
        generation++;
        const s = status();
        if (s) setStatus({ ...s, listing, indexError: null });
        else void refresh();
        seedDraft(listing);
      });
      onCleanup(stop);
    });
  });

  const card = memo<ListingCard | null>(() => {
    const s = status();
    const shown = s?.listing ?? s?.remembered ?? null;
    if (!shown) return null;
    return {
      name: shown.name,
      address: shown.url,
      label: listingLabel(shown.state),
      tone: listingTone(shown.state),
      line: listingLine(shown),
      models: shown.aiModels.map((m) => m.name).join(', '),
      rates: rateLines(shown.rates),
      confirmed: !!s?.listing,
    };
  });

  /** Makes sure the device calls the index this deployment names, then runs `then`. */
  async function onIndex<T>(p: NonNullable<ReturnType<typeof port>>, then: () => Promise<T>): Promise<T> {
    const config = status()?.config;
    if (indexUrl && (!config || !config.enabled || config.url !== indexUrl)) {
      await p.configure({ url: indexUrl, enabled: true });
    }
    return then();
  }

  const store: HostingStore = {
    hosts: memo(() => entries().map(hostRow)),
    hostListState,
    hostListError,
    hostsRead: () => {
      switch (hostListState()) {
        case 'ready':
          return READY;
        case 'down':
          return { state: 'error', why: hostListError() };
        case 'unconfigured':
          return { state: 'error', why: 'This deployment names no hosting index.' };
        default:
          // Asked again after an answer, the earlier answer stands; asked for the first time, none yet.
          return hostsAnswered() ? { state: 'stale' } : LOADING;
      }
    },
    listingRead: () => {
      if (!available()) return { state: 'error', why: 'This backend cannot list a device in the hosting index.' };
      if (readError()) return { state: 'error', why: readError() };
      return loaded() ? READY : LOADING;
    },
    loadHosts,
    address,
    setAddress: (value) => setAddress(String(value ?? '')),
    addressProblem: memo(() =>
      address().trim() && !normaliseHostAddress(address())
        ? 'Enter the address of the host, like riverbank.example.'
        : '',
    ),
    chosen,
    choose: async (id) => {
      const host = entries().find((h) => h.id === id);
      if (!host) return;
      setChosen({ kind: 'listed', host });
      // The host Coasys runs is "Coasys cloud", which the join names with no address.
      if (devices.canAddCloudDevice()) await devices.addCloudDevice(host.runByCoasys ? '' : host.url);
    },
    chooseAddress: async () => {
      const url = normaliseHostAddress(address());
      if (!url) return;
      setChosen({ kind: 'address', url });
      if (devices.canAddCloudDevice()) await devices.addCloudDevice(url);
    },
    clearChoice: () => setChosen(null),

    available,
    loaded,
    error,
    notAllowed: () => status()?.allowed === false,
    noOperator: () => !!status() && !status()!.hasOperator,
    canOffer: () => available() && !!status()?.hasOperator && status()?.allowed !== false,
    indexError: () => status()?.indexError ?? '',
    listing: card,
    isListed: () => {
      const state = (status()?.listing ?? status()?.remembered)?.state;
      return state === 'publishing' || state === 'listed' || state === 'unreachable' || state === 'withdrawing';
    },
    draft,
    setDraftField: (field, value) => {
      setEdited(true);
      setDraft({ ...draft(), [field]: String(value ?? '') });
    },
    problem: memo(() => listingProblem(draft())),
    publishing,
    withdrawing,
    refresh,
    publish: async () => {
      const p = port();
      // What passed validation is what is sent: typing while the device is pointed at the index changes the next listing.
      const snapshot = draft();
      if (!p || publishing() || withdrawing() || listingProblem(snapshot)) return false;
      const mine = epoch;
      setPublishing(true);
      try {
        const listing = await onIndex(p, () => p.publish(trimmedListing(snapshot)));
        if (mine !== epoch) return false;
        const s = status();
        if (s) setStatus({ ...s, listing, indexError: null, allowed: true });
        setError('');
        await refresh();
        return true;
      } catch (e) {
        if (mine !== epoch) return false;
        // The index may have been pointed at before the listing failed: read the device's state back, so
        // what shows is what the executor holds, then say what failed.
        await refresh();
        if (mine !== epoch) return false;
        setError(message(e));
        return false;
      } finally {
        if (mine === epoch) setPublishing(false);
      }
    },
    withdraw: async () => {
      const p = port();
      // A withdrawal that overtook a publish still on its way to the index would be undone by it.
      if (!p || withdrawing() || publishing()) return false;
      const mine = epoch;
      setWithdrawing(true);
      try {
        await p.withdraw();
        if (mine !== epoch) return false;
        setError('');
        const answered = await read();
        if (mine !== epoch || !answered) return false;
        // The request returning is not the removal: true only when the index, read just now, shows the
        // listing gone. What the device remembers is not the index's answer.
        const now = status();
        if (!now || !now.config.enabled || now.indexError !== null) return false;
        return !now.listing || now.listing.state === 'withdrawn' || now.listing.state === 'delisted';
      } catch (e) {
        if (mine !== epoch) return false;
        setError(message(e));
        return false;
      } finally {
        if (mine === epoch) setWithdrawing(false);
      }
    },
  };

  return store;
}
