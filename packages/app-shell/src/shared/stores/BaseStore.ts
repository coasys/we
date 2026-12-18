/**
 * BaseStore — the app before a session: who this device is, whether its own backend is up, and where
 * to get a session from.
 *
 * The store the base app's template (a bundle's `base`, drawn by `BaseApp`) reads, over a
 * {@link BaseHost}. It runs with no backend connected, which is the whole point of it: WE's other
 * stores wait for a session, so a person whose executor will not start, whose phone is offline or who
 * has not made an identity yet used to see a spinner or an error box and nothing else.
 *
 * What it decides, in order:
 *
 * 1. **The device's own backend.** Where the host runs one (`executor`), nothing else is asked until
 *    it is up — the identity lives behind it on the desktop — and a failure to start is a screen with
 *    the reason and "Try again", not a dialog and a quit.
 * 2. **The first run.** A device whose custody speaks for nobody, keeps no master key, and where
 *    "Skip for now" was not chosen (a host that adds hosts, the phone, offers no skip and ignores a
 *    stored one) is asked how it comes in: make the identity here, link to one, or use
 *    the 12 words. Each door opens the host's own identity window, the only place a secret is shown or
 *    typed; this store learns how the step ended and reads the identity again. Where those steps need
 *    this device's backend signed in to first (`signInFirst`, the desktop), the doors stay closed and
 *    `signIn` goes to the sign-in.
 * 3. **The connection.** The places a session can be had from here (`connections`). A choice is
 *    remembered, and the next boot with nothing to ask goes straight to it.
 * 4. **The hand-off.** The chosen connection is given to the host (`onHandOff`), which mounts WE's
 *    `App` against it. A connection that cannot be reached comes back here as the offline state.
 *
 * Read at the groups before a session (`BASE_TIER` in `templateSurface.ts`, whose `keys` and
 * `devices` no space template is granted): a space template never learns what this device is, which
 * identity it keeps or where it connects.
 *
 * Written against the reactivity port, and reaches the device through the platform port: what it
 * remembers, its timers and the window coming back online. `BaseBoot` is the Solid host that composes
 * it.
 */
import type { IdentityChangeOutcome, IdentityCustodyView } from '@we/backend-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import type { DirectoryHost } from '../connect/hostDirectory';
import { problemWords, type SignInView } from '../connect/hostedSignIn';
import type { Credential } from '../credential';
import { custodyDevice, DEVICE_ICONS, THIS_COMPUTER, THIS_PHONE, UNNAMED_DEVICE } from '../identityRows';
import type {
  BaseConnection,
  BaseDoor,
  BaseExecutorState,
  BaseHandOff,
  BaseHost,
  BaseHostEntry,
  BaseIdentityStep,
  BaseSignIn,
} from '../platform/baseHost';
import type { PlatformPort } from '../platform/port';
import { START_NOW_HERE_KEY } from './IdentityStore';

export interface BaseStore {
  /**
   * Which screen is due: `loading` while the identity is read, `starting` / `failed` while this
   * device's backend starts or after it failed to, `first-run`, `connect` (the connection choice),
   * `offline`, `handing-off` while the chosen connection is reached, `session` once WE's app has it.
   */
  stage: Accessor<BaseStage>;
  /**
   * A page open over the stage: `settings` (the menu), `hosts` (the list and adding one), `devices` or
   * `security` (read-only); empty for none.
   */
  page: Accessor<BasePage>;
  /** What this device is: `computer`, `phone` or `browser`. */
  hostKind: Accessor<BaseHost['kind']>;
  /** The deployment's name and mark, for the header. */
  brand: Accessor<BaseBrand>;
  /** Why it failed to start, in words a person reads; empty otherwise. */
  executorReason: Accessor<string>;
  /**
   * It was running and stopped (outside the app, from the tray, or it kept failing) rather than
   * failing to start: the failed screen says "stopped" and offers to start it again.
   */
  executorStopped: Accessor<boolean>;
  /** The source answered: what follows about the identity is known, not assumed. */
  identityKnown: Accessor<boolean>;
  /** The identity this device speaks for, or empty. */
  did: Accessor<string>;
  /**
   * An identity a step made on this device and could not publish yet, by its DID; empty when none.
   * Its master key is kept here, so a failed step that left one changed something. Nothing
   * publishes it on its own: `makeIdentity` does.
   */
  unpublished: Accessor<string>;
  /** "On this computer, protected by your device login", or what this device keeps instead. */
  keepsLine: Accessor<string>;
  /** Why no identity change can be made here, in words a person reads; empty when one can. */
  blocked: Accessor<string>;
  /** The devices the identity's private record names, worded for Devices. Read-only. */
  devices: Accessor<BaseDeviceRow[]>;
  /** The three ways in, as this host offers each: whether it opens, and why not where it does not. */
  doors: Accessor<BaseDoors>;
  /** What this device needs before any door opens (`create-account`, `sign-in`), or empty. */
  signInFirst: Accessor<BaseSignIn | ''>;
  /** The places a session can be had from here, for the connection choice. */
  connections: Accessor<BaseConnectionRow[]>;
  /** "This computer": the backend this device runs, as a row; empty where it runs none. */
  thisComputer: Accessor<BaseConnectionRow[]>;
  /** "My hosts": the hosts used before. */
  myHosts: Accessor<BaseConnectionRow[]>;
  /** This device reaches a host by its address and reads the hosting index. */
  canAddByAddress: Accessor<boolean>;
  /**
   * "Add a host by address": `value` as typed, why the address was not taken in words a person reads
   * (`error`, empty when it was or none was tried), and whether a check is under way (`busy`).
   */
  hostByAddress: Accessor<{ value: string; error: string; busy: boolean }>;
  setByAddress: (address: string) => void;
  /** Takes the address typed: signs in to the host there, or adds it where the device's key signs in. */
  useAddress: () => Promise<void>;
  /** "Find a host": the hosting index's list. `offline` when the index does not answer. */
  directory: Accessor<BaseDirectory>;
  /** Reads the index's list again ("Try again"). */
  findHosts: () => Promise<void>;
  /** Picks a host of the index's list, by its address. */
  pickListed: (address: string) => Promise<void>;
  /** The sign-in to a host by email and password, as it stands; null where this device has none. */
  hostedSignIn: Accessor<BaseHostSignIn | null>;
  setSignInEmail: (email: string) => void;
  /** Takes the email, to sign in with its password, or, with `create`, to make an account. */
  submitEmail: (create?: boolean) => void;
  /** Signs in, or creates the account, with the password typed. */
  submitPassword: () => Promise<void>;
  /** One step back in the sign-in; from its first step, back to the connection choice. */
  signInBack: () => void;
  /** This device keeps a list of hosts the person adds (the phone): Settings is offered before a session. */
  canAddHosts: Accessor<boolean>;
  /** The hosts added, each also one of `connections`. */
  hosts: Accessor<BaseHostEntry[]>;
  /** The address typed in the add-host input. */
  hostAddress: Accessor<string>;
  setHostAddress: (address: string) => void;
  /** Why the last host was not added, in words a person reads; empty when it was, or none was tried. */
  hostError: Accessor<string>;
  /** A host is being added. */
  hostBusy: Accessor<boolean>;
  /** Adds the host at `hostAddress`, and lists it as a place to connect. */
  addHost: () => Promise<void>;
  /** Forgets the host at `address`. */
  removeHost: (address: string) => Promise<void>;
  /** A step or a connection is under way. */
  busy: Accessor<boolean>;
  /** How the last identity step ended, or empty. */
  lastOutcome: Accessor<IdentityChangeOutcome | ''>;
  /** Why the last step, read or connection failed, in words a person reads; empty when none did. */
  error: Accessor<string>;
  /** Why the offline state is up: no network, or the place chosen could not be reached. */
  offlineReason: Accessor<string>;

  /** "Create new identity": opens the identity window on making one. */
  makeIdentity: () => Promise<IdentityChangeOutcome>;
  /** "Link to another device": opens the identity window on joining one another device keeps. */
  linkIdentity: () => Promise<IdentityChangeOutcome>;
  /** "Restore with recovery phrase": opens the identity window on bringing the identity back from it. */
  useWords: () => Promise<IdentityChangeOutcome>;
  /** "Create account" / "Sign in": connects to this device's own backend, whose sign-in screen asks. */
  signIn: () => Promise<void>;
  /** "Skip for now": no identity on this device for now; remembered here, and offered again in Settings. Not offered where hosts are added. */
  startNow: () => Promise<void>;
  /** Connects to one of `connections`, by its id, and hands the session to the app, as the person's choice. */
  choose: (id: string) => Promise<void>;
  /** "Try again": starts this device's backend again, or reaches the chosen place again. */
  retry: () => Promise<void>;
  /** Back to the connection choice, from the offline state or the first run's end. */
  showConnections: () => Promise<void>;
  /** Opens a page over the stage. */
  openPage: (page: BasePage) => void;
  /** Closes the page, back to the one it was opened from, or to the stage. */
  closePage: () => void;
  /**
   * The host's own: a session the app had came back unreachable, and the offline state is due
   * (`offline`, the default); or the place refused this device's sign-in, and the connection choice is
   * due, with the reason as its error (`connect`).
   */
  handBack: (reason: string, to?: BaseHandBack) => void;
}

export type BaseStage =
  'loading' | 'starting' | 'failed' | 'first-run' | 'connect' | 'sign-in' | 'offline' | 'handing-off' | 'session';

/** A host of the index's list, as a row. */
export interface BaseListedRow {
  address: string;
  label: string;
  /** Where it is and what it costs, in a line; with "Private network only" where that is so. */
  detail: string;
  imageUrl: string;
}

export interface BaseDirectory {
  state: 'idle' | 'loading' | 'listed' | 'offline';
  hosts: BaseListedRow[];
}

/** The sign-in to a host, worded for its screens. */
export interface BaseHostSignIn {
  step: SignInView['step'];
  /** The host as a person reads it: its address's host. */
  host: string;
  /** The email as typed, or the one the sign-in is under once the address step is past. */
  email: string;
  /** What went wrong, in words a person reads; empty when nothing did. */
  problem: string;
  /** The password field has what the step needs: something typed, or, for a new account, a good pair. */
  passwordReady: boolean;
}

export type BasePage = '' | 'settings' | 'devices' | 'security';

/** Where a session handed back goes: the offline state, or the connection choice. */
export type BaseHandBack = 'offline' | 'connect';

export interface BaseBrand {
  name: string;
  /** An image URL: a `data:` SVG for the cartridges WE builds in. */
  mark: string;
}

export interface BaseDoorView {
  /** The door opens a step here. */
  open: boolean;
  /** Why it does not, where it does not; empty where it does. */
  note: string;
}

export interface BaseDoors {
  make: BaseDoorView;
  link: BaseDoorView;
  words: BaseDoorView;
}

export interface BaseDeviceRow {
  keyId: string;
  /** "This computer", the name the record gives it, or "Device d2". */
  label: string;
  /** "d2 · Phone" */
  subtitle: string;
  icon: string;
  thisDevice: boolean;
  /** "Has master key", "Master key pending", or empty. */
  master: string;
}

export interface BaseConnectionRow extends BaseConnection {
  icon: string;
  /** The one chosen last. */
  chosen: boolean;
}

/** What the store takes from its host, besides the {@link BaseHost} it reads. */
export interface BaseStoreDeps extends BaseStoreOptions {
  reactivity: ReactivityPort;
  /** Where the choice is remembered, the retry's timer, and the window coming back online. */
  platform: Pick<PlatformPort, 'storage' | 'timers' | 'listen'>;
  /** The host's password field state (`shared/credential.ts`), which a template cannot read. */
  credential?: Credential;
}

export interface BaseStoreOptions {
  brand: BaseBrand;
  /**
   * Mounts WE's app against the chosen connection. Resolves once it is handed over; rejects when the
   * host could not even make a connector for it, which comes back here as an error or, where the host
   * says the place is unreachable, the offline state.
   */
  onHandOff: (connection: BaseConnection, how: BaseHandOff) => Promise<void>;
  /**
   * Go straight to a remembered connection when nothing else is due. On by default; the base app
   * turns it off while a person is looking at the choice on purpose.
   */
  autoHandOff?: boolean;
  /**
   * With nothing remembered, take the first connection offered rather than asking. For a deployment
   * that draws no connection choice of its own.
   */
  takeFirst?: boolean;
  /** How often, and how far apart, to ask an identity source that is still starting. */
  identityAttempts?: number;
  identityRetryMs?: number;
}

/** Where the connection chosen last is remembered, by its id. */
export const BASE_CONNECTION_KEY = 'we.base.connection';
/** The id the person picked that no hand-off has carried yet (`BaseHandOff.chosen`). */
const BASE_PICK_KEY = 'we.base.connection.pick';

const CONNECTION_ICONS: Record<BaseConnection['kind'], string> = {
  'this-device': 'laptop',
  server: 'hard-drives',
  'key-host': 'hard-drives',
  connect: 'plugs-connected',
  hosted: 'globe',
};

/** What a device is, as the private record's kinds go, in a word for its row. */
const KIND_WORDS: Record<string, string> = {
  'phone-app': 'Phone',
  'desktop-app': 'Computer',
  server: 'Server',
  'community-host': 'Server',
  browser: 'Browser',
};

const PAGES: readonly BasePage[] = ['settings', 'devices', 'security'];

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function safely<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

const doorView = (door: BaseDoor | undefined, absent: string): BaseDoorView =>
  !door ? { open: false, note: absent } : door.step ? { open: true, note: '' } : { open: false, note: door.note };

/**
 * What the offline state says of a place that could not be reached, in words for the person: the host
 * an error names (`url`, as the connectors' unreachable errors carry it), else the place's own name.
 * This device's own backend is the app itself, so it is named by the app's name. The error's message
 * is left out: it is the network's ("Failed to fetch"), not something a person can act on.
 */
export function unreachableWords(connection: BaseConnection, error: unknown, appName: string): string {
  const url = (error as { url?: unknown } | null)?.url;
  if (typeof url === 'string' && url) {
    let host = url;
    try {
      host = new URL(url).host || url;
    } catch {
      // Not a URL: the whole of it is still a fair name.
    }
    return `Can't reach ${host}.`;
  }
  if (connection.kind === 'this-device') return `${appName} isn't responding.`;
  // Connect's row names a kind of place, not one: there is no host to name without a URL.
  if (connection.kind === 'connect') return "Can't reach the host.";
  return `Can't reach ${connection.label}.`;
}

const SIGN_IN_NOTES: Record<BaseSignIn, string> = {
  'create-account': 'Create an account first.',
  'sign-in': 'Sign in first.',
};

/**
 * Builds the store. Call it under an owner of the reactivity port (`reactivity.root`, or a component):
 * the subscriptions it makes to the host and the platform end with that owner.
 */
export function createBaseStore(host: BaseHost, options: BaseStoreDeps): BaseStore {
  const { reactivity, platform } = options;
  const { signal, memo, batch } = reactivity;
  const { storage } = platform;
  const wait = (ms: number) => new Promise<void>((resolve) => void platform.timers.setTimeout(resolve, ms));
  const attempts = Math.max(1, options.identityAttempts ?? 10);
  const retryMs = options.identityRetryMs ?? 500;
  const autoHandOff = options.autoHandOff ?? true;

  const [stage, setStage] = signal<BaseStage>('loading');
  const [page, setPage] = signal<BasePage>('');
  // The pages a page was opened from, so Back from Hosts is Settings and Back from Settings the stage.
  let pageTrail: BasePage[] = [];
  const [hosts, setHosts] = signal<BaseHostEntry[]>([]);
  const [hostAddress, setHostAddress] = signal('');
  const [hostError, setHostError] = signal('');
  const [hostBusy, setHostBusy] = signal(false);
  const hosted = host.hosted;
  const flow = hosted?.signIn;
  const [byAddress, setByAddress] = signal('');
  const [byAddressError, setByAddressError] = signal('');
  const [byAddressBusy, setByAddressBusy] = signal(false);
  const [directory, setDirectory] = signal<BaseDirectory>({ state: 'idle', hosts: [] });
  const [signInView, setSignInView] = signal<SignInView | null>(flow ? { ...flow.view() } : null);
  const [signInEmail, setSignInEmail] = signal('');
  const { credential } = options;
  const [executor, setExecutor] = signal<BaseExecutorState | null>(host.executor?.state() ?? null);
  const [custody, setCustody] = signal<IdentityCustodyView | null>(null);
  // Read with `custody`, and as old as it.
  const [signInFirst, setSignInFirst] = signal<BaseSignIn | ''>('');
  const [connections, setConnections] = signal<BaseConnection[]>([]);
  const [chosen, setChosen] = signal(safely(() => storage.getItem(BASE_CONNECTION_KEY) ?? '', ''));
  const [busy, setBusy] = signal(false);
  const [lastOutcome, setLastOutcome] = signal<IdentityChangeOutcome | ''>('');
  const [error, setError] = signal('');
  const [offlineReason, setOfflineReason] = signal('');
  const [startNowChosen, setStartNowChosen] = signal(safely(() => storage.getItem(START_NOW_HERE_KEY) === '1', false));

  // The connection a sign-in is for; the hand-off follows once it ends.
  let signInTarget: BaseConnection | null = null;

  const listedRow = (h: DirectoryHost): BaseListedRow => ({
    address: h.address,
    label: h.label,
    detail: [h.location, h.price, h.privateNetwork ? 'Private network only' : '']
      .filter((part) => part !== '')
      .join(' · '),
    imageUrl: h.imageUrl ?? '',
  });

  async function findHosts(): Promise<void> {
    if (!hosted || directory().state === 'loading') return;
    setDirectory({ state: 'loading', hosts: [] });
    const read = await hosted.directory();
    setDirectory(
      read.state === 'listed' ? { state: 'listed', hosts: read.hosts.map(listedRow) } : { state: 'offline', hosts: [] },
    );
  }

  /** The connection choice is up: the index's list is read the first time, and again after it failed. */
  function showChoice(): void {
    setStage('connect');
    const state = directory().state;
    if (state === 'idle' || state === 'offline') void findHosts();
  }

  async function startSignIn(connection: BaseConnection): Promise<void> {
    if (!flow) return;
    signInTarget = connection;
    batch(() => {
      setSignInEmail('');
      credential?.clear();
      setError('');
      clearPages();
      setStage('sign-in');
    });
    flow.reset();
    await flow.start(connection.address ?? connection.id);
  }

  /** A connection picked, or made by an address: signed in to first where a host needs it, else handed off. */
  async function enter(connection: BaseConnection): Promise<void> {
    if (flow && hosted?.needsSignIn?.(connection)) await startSignIn(connection);
    else await choose(connection.id, { chosen: true });
  }

  async function openAddress(address: string): Promise<boolean> {
    if (!hosted) return false;
    try {
      const connection = await hosted.addByAddress(address);
      await loadConnections(() => stage() !== 'session');
      await enter(connection);
      return true;
    } catch (e) {
      setByAddressError(message(e));
      return false;
    }
  }

  const deviceNoun = () => (host.kind === 'phone' ? 'phone' : host.kind === 'browser' ? 'browser' : 'computer');

  /*
    Every pass of `evaluate` belongs to its generation: one overtaken by a later (a retry pressed
    while the first read still waits on a starting custody service) sets nothing.
  */
  let generation = 0;
  // Once the person has asked to see the choice, a remembered one no longer jumps past it.
  let auto = autoHandOff;
  /*
    The person's pick, until a hand-off carries it: one made offline, or whose hand-off failed, is
    still their choice when it is handed off later. Kept with the remembered id, so a reload in
    between does not turn it into a resume.
  */
  let pick = safely(() => storage.getItem(BASE_PICK_KEY) ?? '', '');
  const keepPick = (id: string) => {
    pick = id;
    safely(() => (id ? storage.setItem(BASE_PICK_KEY, id) : storage.removeItem(BASE_PICK_KEY)), undefined);
  };

  async function readIdentity(current: () => boolean): Promise<void> {
    const source = host.identity;
    if (!source) return;
    let lastError: unknown = null;
    for (let attempt = 0; attempt < attempts; attempt++) {
      try {
        const state = await source.state();
        if (!current()) return;
        let needs: BaseSignIn | null;
        try {
          needs = (await source.signInFirst?.()) ?? null;
        } catch (e) {
          // Not asked again: it has already waited for the backend.
          lastError = e;
          break;
        }
        if (!current()) return;
        batch(() => {
          setSignInFirst(needs ?? '');
          setCustody(state);
        });
        return;
      } catch (e) {
        lastError = e;
        if (attempt + 1 < attempts) await wait(retryMs);
        if (!current()) return;
      }
    }
    if (!current()) return;
    setCustody(null);
    setError(`Couldn't read your identity: ${message(lastError)}`);
  }

  function firstRunDue(): boolean {
    const source = host.identity;
    const state = custody();
    if (!source || !state) return false;
    if (state.did || state.holdsMaster) return false;
    // Where hosts are added (the phone) a skip is not offered and one stored is ignored: with no
    // identity the phone signs in to no host, so it always lands on the first run.
    if (!host.hosts) {
      if (startNowChosen()) return false;
      if (safely(() => source.skipped?.() ?? false, false)) return false;
    }
    return true;
  }

  const clearPages = () => {
    pageTrail = [];
    setPage('');
  };

  /** The hosts added, and the places they are, read again. */
  async function refreshHosts(): Promise<void> {
    const list = host.hosts;
    if (!list) return;
    try {
      setHosts(await list.list());
    } catch (e) {
      setHostError(`Couldn't load your hosts: ${message(e)}`);
    }
    // Each host is a place to connect: the choice is read again with the list. Not a new generation:
    // a pass already under way is not overtaken by a host being added.
    await loadConnections(() => stage() !== 'session');
  }

  async function loadConnections(current: () => boolean): Promise<BaseConnection[] | null> {
    try {
      const list = await host.connections();
      if (!current()) return null;
      setConnections(list);
      return list;
    } catch (e) {
      if (!current()) return null;
      setConnections([]);
      setError(`Couldn't load the list: ${message(e)}`);
      return [];
    }
  }

  async function evaluate(): Promise<void> {
    const asked = ++generation;
    const current = () => asked === generation && stage() !== 'session';
    const own = host.executor ? executor() : null;
    if (own && own.phase !== 'ready') {
      setStage(own.phase === 'failed' ? 'failed' : 'starting');
      return;
    }
    if (host.identity && !custody()) {
      setStage('loading');
      await readIdentity(current);
      if (!current()) return;
    }
    if (firstRunDue()) {
      setStage('first-run');
      return;
    }
    const list = await loadConnections(current);
    if (!list) return;
    // A place chosen here before; else one the device is already signed in to; else, for a deployment
    // that asks nothing, the first.
    const remembered =
      list.find((c) => c.id === chosen()) ??
      list.find((c) => c.id === safely(() => host.signedInTo?.() ?? null, null)) ??
      (options.takeFirst ? list[0] : undefined);
    if (auto && remembered) {
      await choose(remembered.id);
      return;
    }
    showChoice();
  }

  async function open(step: BaseIdentityStep | null, note: string): Promise<IdentityChangeOutcome> {
    const source = host.identity;
    if (!source || !step) {
      setLastOutcome('failed');
      setError(note || `Not available on this ${deviceNoun()}.`);
      return 'failed';
    }
    if (busy()) return 'failed';
    setBusy(true);
    setError('');
    let outcome: IdentityChangeOutcome;
    let reason = '';
    try {
      outcome = await source.open(step);
    } catch (e) {
      outcome = 'failed';
      reason = message(e);
    }
    batch(() => {
      setBusy(false);
      setLastOutcome(outcome);
    });
    // Read again whatever the outcome: a step can end "cancelled" after it changed something.
    setCustody(null);
    await evaluate();
    if (reason) setError(reason);
    return outcome;
  }

  /** A door as it stands now: the host's, closed while this device must be signed in to first. */
  const doorNow = (name: keyof BaseDoors): BaseDoor | undefined => {
    const needs = signInFirst();
    return needs ? { step: null, note: SIGN_IN_NOTES[needs] } : host.identity?.doors[name];
  };
  const openDoor = (name: keyof BaseDoors) => {
    const door = doorNow(name);
    return open(door?.step ?? null, door && !door.step ? door.note : '');
  };

  async function choose(id: string, how: BaseHandOff = {}): Promise<void> {
    const connection = connections().find((c) => c.id === id);
    if (!connection) {
      setError("That option isn't available anymore.");
      showChoice();
      return;
    }
    if (busy() && stage() === 'handing-off') return;
    batch(() => {
      setChosen(id);
      setError('');
      setOfflineReason('');
      clearPages();
    });
    safely(() => storage.setItem(BASE_CONNECTION_KEY, id), undefined);
    const picked = how.chosen === true || pick === id;
    // A hand-off of another place supersedes an earlier pick.
    keepPick(picked ? id : '');
    if (connection.kind !== 'this-device' && host.online && !host.online()) {
      setOfflineReason(`This ${deviceNoun()} is offline.`);
      setStage('offline');
      return;
    }
    setStage('handing-off');
    setBusy(true);
    try {
      await options.onHandOff(connection, picked ? { chosen: true } : {});
      keepPick('');
      setStage('session');
    } catch (e) {
      if (host.isUnreachable?.(e)) {
        setOfflineReason(unreachableWords(connection, e, options.brand.name));
        setStage('offline');
      } else {
        setError(message(e));
        showChoice();
      }
    } finally {
      setBusy(false);
    }
  }

  if (host.executor) {
    const off = host.executor.subscribe((next) => {
      const before = executor();
      setExecutor(next);
      // A backend that goes comes back locked, and perhaps changed: the identity is read again.
      if (next.phase !== 'ready') setCustody(null);
      // A session has its own way to follow its backend; and ready twice is nothing new.
      const sameReady = next.phase === 'ready' && before?.phase === 'ready';
      /*
        Except one that has gone: the executor stopped under it (outside the app, from the tray, or
        it kept failing). The session has nothing left to follow, so the base takes the window back
        to say so, with the button that starts it again.
      */
      if (stage() === 'session' && next.phase === 'failed') {
        setStage('failed');
        return;
      }
      if (stage() === 'session' || sameReady) return;
      void evaluate();
    });
    reactivity.onCleanup(off);
  }

  // Back online with the offline state up: try the place chosen again, as "Try again" would.
  if (host.online) {
    reactivity.onCleanup(
      platform.listen('online', () => {
        if (stage() === 'offline' && chosen()) void choose(chosen());
      }),
    );
  }

  const devices = memo<BaseDeviceRow[]>(() => {
    const state = custody();
    if (!state) return [];
    const here = custodyDevice(state);
    return state.devices.map((d) => {
      const thisDevice = here?.keyId === d.keyId;
      const kind = KIND_WORDS[d.kind] ?? '';
      return {
        keyId: d.keyId,
        label: thisDevice
          ? (here?.label ?? (host.kind === 'phone' ? THIS_PHONE : THIS_COMPUTER))
          : d.name || UNNAMED_DEVICE,
        // What it is, never its key id: that is for the key log and the identity window's checks.
        subtitle: kind,
        icon: DEVICE_ICONS[d.kind] ?? 'key',
        thisDevice,
        master: d.holdsMaster === 'yes' ? 'Has master key' : d.holdsMaster === 'offered' ? 'Master key pending' : '',
      };
    });
  });

  const store: BaseStore = {
    stage,
    page,
    hostKind: () => host.kind,
    brand: () => options.brand,
    executorReason: () => {
      const state = executor();
      return state?.phase === 'failed' ? state.reason : '';
    },
    executorStopped: () => {
      const state = executor();
      return state?.phase === 'failed' && state.stopped === true;
    },
    identityKnown: () => custody() !== null,
    did: () => custody()?.did ?? '',
    unpublished: () => custody()?.pending ?? '',
    keepsLine: () => {
      const state = custody();
      const noun = deviceNoun();
      if (!state?.holdsMaster) return `Not on this ${noun}`;
      return state.unlock === 'os'
        ? `On this ${noun}, protected by your device login`
        : `On this ${noun}, protected by your passphrase`;
    },
    blocked: () => custody()?.blocked ?? '',
    devices,
    doors: memo<BaseDoors>(() => {
      const none = `Not available on this ${deviceNoun()}.`;
      const blocked = custody()?.blocked ?? '';
      const make = doorView(doorNow('make'), none);
      return {
        // What blocks every change blocks making one; linking and the words go elsewhere first.
        make: blocked && make.open ? { open: false, note: blocked } : make,
        link: doorView(doorNow('link'), none),
        words: doorView(doorNow('words'), none),
      };
    }),
    connections: memo(() =>
      connections().map((c) => ({ ...c, icon: CONNECTION_ICONS[c.kind], chosen: c.id === chosen() })),
    ),
    thisComputer: memo(() =>
      connections()
        .filter((c) => c.kind === 'this-device')
        .map((c) => ({ ...c, icon: CONNECTION_ICONS[c.kind], chosen: c.id === chosen() })),
    ),
    myHosts: memo(() =>
      connections()
        .filter((c) => c.kind !== 'this-device')
        .map((c) => ({ ...c, icon: CONNECTION_ICONS[c.kind], chosen: c.id === chosen() })),
    ),
    canAddByAddress: () => !!hosted,
    hostByAddress: memo(() => ({ value: byAddress(), error: byAddressError(), busy: byAddressBusy() })),
    setByAddress: (address) => {
      setByAddress(address);
      if (byAddressError()) setByAddressError('');
    },
    useAddress: async () => {
      const address = byAddress().trim();
      if (!hosted || byAddressBusy()) return;
      if (!address) {
        setByAddressError(problemWords('empty', ''));
        return;
      }
      batch(() => {
        setByAddressBusy(true);
        setByAddressError('');
      });
      try {
        if (await openAddress(address)) setByAddress('');
      } finally {
        setByAddressBusy(false);
      }
    },
    directory,
    findHosts,
    pickListed: async (address) => {
      if (byAddressBusy()) return;
      setByAddressBusy(true);
      try {
        await openAddress(address);
      } finally {
        setByAddressBusy(false);
      }
    },
    hostedSignIn: () => {
      const view = signInView();
      if (!view) return null;
      let hostName = view.address;
      try {
        hostName = new URL(view.address).host;
      } catch {
        // Nothing typed yet: no host to name.
      }
      return {
        step: view.step,
        host: hostName,
        // The field is the truth while the email is being typed, even when cleared; the flow's
        // after that.
        email: view.step === 'email' ? signInEmail() : signInEmail() || view.email,
        problem: view.problem ? problemWords(view.problem, hostName, view.detail) : '',
        passwordReady: credential ? (view.step === 'create' ? credential.confirmed() : credential.entered()) : false,
      };
    },
    setSignInEmail,
    submitEmail: (create = false) => {
      const email = signInEmail().trim();
      // The field keeps what the flow got, so the shown address and the sent one never differ.
      if (email !== signInEmail()) setSignInEmail(email);
      flow?.submitEmail(email, create);
    },
    submitPassword: async () => {
      if (!flow) return;
      if (!credential) return;
      const password = credential.read();
      const create = flow.view().step === 'create';
      const session = await (create ? flow.createAccount(password) : flow.signIn(password));
      // Used once: a wrong password is typed again, a right one is not kept.
      credential.clear();
      const target = signInTarget;
      if (session && target) {
        signInTarget = null;
        await loadConnections(() => stage() !== 'session');
        await choose(target.id, { chosen: true });
      }
    },
    signInBack: () => {
      if (!flow) return;
      const step = flow.view().step;
      credential?.clear();
      if (step === 'email' || step === 'address' || step === 'checking') {
        signInTarget = null;
        flow.reset();
        void store.showConnections();
        return;
      }
      flow.back();
    },
    busy,
    lastOutcome,
    error,
    offlineReason,
    signInFirst,
    makeIdentity: () => openDoor('make'),
    linkIdentity: () => openDoor('link'),
    useWords: () => openDoor('words'),
    signIn: async () => {
      const asked = ++generation;
      const list = await loadConnections(() => asked === generation);
      const here = list?.find((c) => c.kind === 'this-device');
      if (here) await choose(here.id, { chosen: true });
    },
    startNow: async () => {
      safely(() => storage.setItem(START_NOW_HERE_KEY, '1'), undefined);
      setStartNowChosen(true);
      await evaluate();
    },
    // The list's rows: the person choosing, which the host is told (`BaseHandOff.chosen`).
    choose: (id) => choose(id, { chosen: true }),
    retry: async () => {
      setError('');
      const own = host.executor;
      if (own && executor()?.phase === 'failed') {
        setStage('starting');
        try {
          await own.start();
        } catch (e) {
          setExecutor({ phase: 'failed', reason: message(e) });
          setStage('failed');
        }
        return;
      }
      if (stage() === 'offline' && chosen()) {
        await choose(chosen());
        return;
      }
      await evaluate();
    },
    showConnections: async () => {
      auto = false;
      clearPages();
      // The same guard as a start: a device that must set up its identity first goes there, not to a
      // choice whose every place would refuse it.
      if (firstRunDue()) {
        generation++;
        setStage('first-run');
        return;
      }
      const asked = ++generation;
      const list = await loadConnections(() => asked === generation);
      if (list) showChoice();
    },
    openPage: (next) => {
      if (!PAGES.includes(next)) return clearPages();
      if (next === page()) return;
      // The menu is only offered where hosts can be added.
      if (next === 'settings' && !host.hosts) return;
      if (page()) pageTrail.push(page());
      setPage(next);
    },
    closePage: () => setPage(pageTrail.pop() ?? ''),
    canAddHosts: () => !!host.hosts,
    hosts,
    hostAddress,
    setHostAddress,
    hostError,
    hostBusy,
    addHost: async () => {
      const list = host.hosts;
      const address = hostAddress().trim();
      if (!list || !address || hostBusy()) return;
      batch(() => {
        setHostBusy(true);
        setHostError('');
      });
      try {
        await list.add(address);
        batch(() => {
          setHostAddress('');
          setError('');
        });
        await refreshHosts();
      } catch (e) {
        setHostError(message(e));
      } finally {
        setHostBusy(false);
      }
    },
    removeHost: async (address) => {
      const list = host.hosts;
      if (!list) return;
      try {
        await list.remove(address);
        setHostError('');
      } catch (e) {
        setHostError(message(e));
      }
      await refreshHosts();
    },
    handBack: (reason, to = 'offline') => {
      generation++;
      if (to === 'connect') {
        // The choice is shown, not jumped past again to the place that refused.
        auto = false;
        batch(() => {
          setBusy(false);
          setError(reason);
          showChoice();
        });
        return;
      }
      batch(() => {
        setBusy(false);
        setOfflineReason(reason);
        setStage('offline');
      });
    },
  };

  if (flow) {
    reactivity.onCleanup(flow.subscribe(() => setSignInView({ ...flow.view() })));
  }

  // The hosts already added, for Settings; the connection choice reads its own list.
  void host.hosts?.list().then(setHosts, (e: unknown) => setHostError(`Couldn't load your hosts: ${message(e)}`));
  void evaluate();
  return store;
}
