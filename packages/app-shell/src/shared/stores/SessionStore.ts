/**
 * SessionStore — the connection to the backend and the authenticated identity.
 *
 * Owns: the backend's ports, connection details (port/token/url), boot state, login/logout, and
 * `me` (the agent's identity). Everything downstream — datasets, spaces, profiles — depends on
 * this store; it depends on nothing but the host-supplied backend connector.
 *
 * What it deliberately does NOT own: the user-data loading that follows a successful unlock
 * (system datasets, spaces, subscriptions). That spans several stores, so it is injected by the
 * boot controller via `onSessionUnlocked` — this store only knows *when* the session becomes
 * usable, not what the app loads into it. Nor the bridge that hands embedded apps their
 * credentials: that is the host's, started where the stores are composed, over this store's
 * connection details.
 */
import {
  type AgentIdentity,
  type AgentSessionPort,
  type BackendPorts,
  type DatasetLifecyclePort,
  type EphemeralPort,
  type IdentityCapabilities,
  type IdentityStatusView,
  isAgentExists,
  isBackendUnsupported,
  isCredentialsRefused,
  isSessionTimeout,
  NO_IDENTITY_CAPABILITIES,
  trace,
} from '@we/backend-shared';
import { DEV_FEATURES, devToolsEnabled, setDevToolsMuted, setTestPeopleOn, testPeopleEnabled } from '@we/module-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';
import { type ActionOutcome, done, refused } from '@we/schema-shared';

import type { BackendAccountInfo, BackendConnectionDetails, BackendConnector, BackendHostInfo } from '../backend/types';
import { createHostedAccount, type CreditGateView, type HostBilling } from '../connect/hostedAccount';
import type { Credential } from '../credential';
import { distinctSignal } from '../distinctSignal';
import type { FirstScreen } from '../firstScreen';
import type { PlatformAdapter } from '../platform/types';
import { selfAcrossDevices } from '../selfAcrossDevices';
import { describeSignIn, type SignInStepView } from '../signInFlow';
import { type SignInStep, signInStep as stepOf } from '../signInStep';
import type { AccountStore } from './AccountStore';
import { forgetConnection } from './BaseStore';
import type { HostPrompts } from './prompts';

/**
 * Where boot has got to.
 *
 * `createAgent` is the setup screen — name, picture, password, asked once. `finishing` is the
 * non-interactive tail of it: the profile can only be published once the session is loaded, so
 * the boot screen holds a spinner over a working app for the moment that takes. It is not a
 * second step to fill in; the user answered everything on the previous screen.
 */
export type BootState = 'initialising' | 'login' | 'createAgent' | 'finishing' | 'ready' | 'error';

/** What a session call that outlasted the backend's patience says, on either form. */
const SESSION_TIMEOUT_MESSAGE =
  'Your account is taking longer than usual to start. It may still be finishing — try again in a moment.';

/**
 * What a sign-in says when it failed for a reason that is not the password. It carries the backend's
 * own words: without them the person cannot report what happened, and nothing else on this screen
 * holds them.
 */
function signInFailedMessage(err: unknown): string {
  const reason = (err instanceof Error ? err.message : String(err)).trim();
  const said = 'Could not sign in. This does not mean your password is wrong.';
  return reason ? `${said} Reason: ${reason}` : said;
}

/** What signing up says where the backend already has an account: the person signs in instead. */
const AGENT_EXISTS_MESSAGE = 'This computer already has an account. Sign in instead.';

/**
 * The authenticated identity as the shell holds it — neutral `id` plus the backend's own fields
 * (`did` is template-facing vocabulary: `$me.did`).
 *
 * `did` is this device's key, the `author` of everything it writes. `person` and `dids` are the same
 * agent across all of its devices (see `shared/selfAcrossDevices.ts`): host fields, which a template
 * reads only as `identity.ownDids` — never on `me`.
 */
export type SessionIdentity = AgentIdentity & {
  did?: string;
  person?: string;
  dids?: string[];
};

export interface SessionStore {
  // State
  bootState: Accessor<BootState>;
  /**
   * Which step of signing in the screen is on — see `shared/signInStep.ts`. What a sign-in screen
   * asks rather than working it out from the boot state and the accounts itself.
   */
  signInStep: Accessor<SignInStep>;
  /**
   * The current step of signing in, described as data — what it asks for, what can be done, why the
   * last attempt failed — for a template drawing sign-in in its own style. See `shared/signInFlow.ts`
   * and `docs/spec/host-contracts/session.md`.
   */
  signIn: Accessor<SignInStepView>;
  /** Why the boot failed, when it did. Empty otherwise. */
  bootError: Accessor<string>;
  passwordError: Accessor<boolean>;
  /**
   * Why the last sign-in failed when the password was not the problem: the backend took too long, the
   * connection dropped, or the backend failed (with its reason). Empty otherwise. Never set together
   * with `passwordError`: none of these says anything about the password, and reporting them as
   * "Incorrect password" sent people to retype a correct one.
   */
  loginError: Accessor<string>;
  loginLoading: Accessor<boolean>;
  /** Set when `createAgent` failed; carries the backend's message for display. */
  createAgentError: Accessor<string>;
  createAgentLoading: Accessor<boolean>;
  /** The agent-session port. Null until connected. */
  agentSession: Accessor<AgentSessionPort | null>;
  /** The dataset-lifecycle port. Null until connected. */
  lifecycle: Accessor<DatasetLifecyclePort | null>;
  /** The full port bundle the connector supplied. Null until connected. */
  backendPorts: Accessor<BackendPorts | null>;
  /**
   * Calls `listener` when a sign-out starts, before the session is shown as ended, so what holds a
   * session of its own on another host (`HostStore`) can end it first. Returns how to stop listening.
   */
  onSignOutStart: (listener: () => void) => () => void;
  me: Accessor<SessionIdentity | undefined>;
  /**
   * Every DID that is the person signed in: this device's key first, their other devices' keys, then
   * the person's own DID. `[me.did]` without a key log, and empty with nobody signed in. Templates
   * read it as `identity.ownDids`, the one answer to "is this me".
   */
  ownDids: Accessor<string[]>;
  /**
   * What the backend said of this device's identity at the last `refreshMe` — the same read `me`'s
   * person came from, so the identity store and every "is this me" never answer from two reads. Null
   * before one, without a key log, and once nobody is signed in.
   */
  identityStatus: Accessor<IdentityStatusView | null>;
  /** Why the last read of it failed, or ''. `identityStatus` then holds the read before. */
  identityStatusError: Accessor<string>;
  port: Accessor<number | undefined>;
  token: Accessor<string | undefined>;
  serverUrl: Accessor<string | undefined>;
  /**
   * The node this session runs against, when it is somebody's hosting rather than this machine.
   *
   * Undefined on the desktop hosts and on a local executor — there is no "connected to" to report.
   * Its presence is therefore also the answer to "am I on someone else's node", which is what the
   * settings page gates the whole Host section on.
   */
  host: Accessor<BackendHostInfo | undefined>;
  /** This agent's account with that node — credits, email — when it keeps one. */
  hostAccount: Accessor<BackendAccountInfo | undefined>;
  /**
   * This identity was minted by the connector for somebody who arrived without one — a guest, in
   * the sense a guest invite link means.
   *
   * Not the same question as `host`: an ordinary member of a hosted deployment has a host and is
   * not a guest. This is "did this person choose this identity, or did a link create one for
   * them", and it changes what the app should say to them — starting with why it is asking for a
   * name, since the usual explanation ("your account was set up outside WE") is untrue here.
   */
  isGuest: Accessor<boolean>;
  /**
   * What the "Add credits to start" screen shows, or null while it is down: set when this session is
   * a customer's of a host that charges, the person has nothing left to spend, and the host does
   * not give them free access — or when a call was refused for credits. See `shared/connect/hostedAccount.ts`.
   */
  creditGate: Accessor<CreditGateView | null>;
  /**
   * Save the wallet address and ask the host for a payment of `amount` HoloFuel. Never rejects: how
   * it went is `creditGate`'s `status` and `message`.
   */
  topUp: (address: string, amount: string) => Promise<void>;
  /** Whether this session is a customer's of a host: signed in to one, by password or by a device key. */
  hosted: Accessor<boolean>;
  /**
   * The balance of a hosted session, live, for Settings: null on any other session, and until the host
   * has said. Unlike `creditGate` it is there while nothing is owed.
   */
  billing: Accessor<HostBilling | null>;
  /** Open the "Add credits" screen from Settings, before the host asks for it. See `HostedAccount.open`. */
  addCredits: () => void;
  /** Close the "Add credits" screen when the person opened it. One the host needs stays. */
  dismissCreditGate: () => void;
  /**
   * Leave this host and come back to the choice of hosts, to pick another or add one by address.
   * Ends the session the way `logout` does where the session is the connection, forgets the host
   * remembered for the next start, and reloads. Nothing else on this device is cleared.
   *
   * It is also "Start again" from a failed boot: with no session to end, or a sign-out that fails,
   * the remembered host and the pick are still forgotten and the page still reloads, to the first screen of sign-in.
   */
  changeHost: () => Promise<void>;
  /**
   * Resolves once the app may use this account: the host has said what it is owed and the credit
   * gate is down. The load after unlock waits on it, so a zero balance never starts a load that
   * every call of would be refused. False when the session was ended while it waited (Sign out on
   * the credit screen): the load stops there, and the boot stays where sign-out leaves it.
   */
  whenCreditsAllow: () => Promise<boolean>;
  /**
   * A store's catch for an error it would show: true when the error is the host refusing for lack of
   * credits, which the credit gate says already. The store then stays quiet, and `retry` runs once
   * when the gate comes down. `key` makes a second refusal of the same work replace its retry.
   */
  creditRefusal: (error: unknown, key: string, retry: () => void | Promise<void>) => boolean;
  /**
   * What the backend can do with this person's identity beyond the session — change a password, list
   * devices, run bots. Every flag off until the backend answers, and for good on a backend with no
   * identity port, so Settings draws those sections as "coming soon" rather than hiding them.
   */
  identityCapabilities: Accessor<IdentityCapabilities>;
  /**
   * Whether this build has developer features: a dev server, or a deploy of work in progress
   * (Netlify's `dev` and its previews). The ceiling for every developer affordance, and what shows
   * Settings → Developer. Not the platform's `isDevelopment`, which a preview is not. See `DEV_FEATURES`.
   */
  devFeatures: Accessor<boolean>;
  /**
   * Whether developer affordances should be *visible* — which is a different question.
   *
   * A dev build with the switch thrown looks like a shipped one, so a developer can check what a
   * user actually sees without building for production. Settings → Developer holds the switch.
   *
   * Gate developer-only UI on this rather than on the platform's `isDevelopment`, which stays honest about the
   * build and so cannot be overridden without lying.
   */
  devTools: Accessor<boolean>;
  /**
   * Throw the switch. Takes the value the control shows, so a `we-switch` can pass `$event.detail`
   * straight through rather than needing an operator around it.
   *
   * Cannot turn developer UI *on* in a production build: the build flag is the ceiling, and this
   * re-asks `devToolsEnabled` rather than storing what it was told.
   */
  setDevTools: (on: boolean) => void;
  /**
   * Whether the test people are offered: fake participants in a call, fake cursors, pretend people
   * on a canvas. Off until a developer turns them on in Settings → Developer, and never on while
   * `devTools` is off. See `testPeopleEnabled`.
   */
  testPeople: Accessor<boolean>;
  /** Turn the test people on or off. Takes the value a `we-switch` emits. */
  setTestPeople: (on: boolean) => void;
  /**
   * The ephemeral transport, as a single shared instance. One port for the whole app because it
   * refcounts scopes per dataset — two ports would mean two executor signal handlers on the same
   * space. Both `PresenceStore` and the renderer's ephemeral binding use this one.
   */
  ephemeralPort: EphemeralPort;

  /**
   * Something has been typed into the host's password field. The password itself is never state —
   * see `credential.ts` — so this is what a Sign in button is gated on.
   */
  credentialEntered: Accessor<boolean>;
  /**
   * A new password of at least 8 characters has been typed twice and the same both times. What
   * Create account is gated on.
   */
  credentialConfirmed: Accessor<boolean>;

  // Actions
  /**
   * Sign in with what was typed into the host's password field. The template-facing way in: it takes
   * no password, so it cannot be handed one a template collected. Rejects as {@link login} does.
   */
  unlock: () => Promise<void>;
  /**
   * Ask a new-password field to say what is wrong with it — the `$touch: '$all'` for the fields a
   * template cannot reach. Changes nothing else.
   */
  touchCredential: () => void;
  /**
   * Unlock the agent and load the session.
   *
   * **Rejects** when either half fails, so a schema's `onSuccess` means what it says — it used to
   * swallow everything, and a sign-in form chaining a navigation off success navigated on failure
   * too. `passwordError` is set only when the backend refused the *password*; a load failure after a password
   * the executor accepted is a data failure and says so elsewhere.
   */
  login: (password: string) => Promise<void>;
  /**
   * Create the agent under `password` and load the session, exactly as login does. Ends on
   * `finishing` rather than `ready` — see {@link BootState} — so the caller can publish the
   * profile before the app appears. Orchestrated by `profileStore.completeAccountSetup`.
   */
  createAgent: (password: string) => Promise<void>;
  /**
   * Clear the failed-unlock flag. Wired to the password field's input event: the verdict was on
   * the password that was submitted, so it stops being true the moment that password is edited.
   * Leaving it up means a stale "Incorrect password" sits over a field the user is fixing.
   */
  clearPasswordError: () => void;
  /** Leave `finishing` for the running app, once the profile has been published (or failed to). */
  finishSetup: () => void;
  /**
   * Hold a first run on the AI step (`signInStep` is `setUpAi`) instead of leaving `finishing`.
   * Decided by the runtime store, which knows whether there is anything to ask; left by `finishSetup`.
   */
  holdForAiSetup: () => void;
  logout: () => Promise<void>;
  /**
   * Start the whole boot again, from the failure screen.
   *
   * A reload rather than a second `initialise()`: a failed boot can have got anywhere before it
   * threw — a host recorded but no ports, a connect UI already mounted — and re-entering over that
   * would produce a second attempt racing the remains of the first. Reloading is the one way to
   * retry that is the same on every host and leaves nothing behind.
   */
  retryBoot: () => void;

  // Boot wiring (used by the boot controller, not by schemas)
  /** Re-fetch `me` from the backend. */
  refreshMe: () => Promise<void>;
  /**
   * The post-unlock load is done. Resolves to 'ready' normally, or to 'finishing' when this boot
   * created the agent — the boot controller reports completion, this store decides what completion
   * means, so the first-run branch needs no special case there.
   */
  markReady: () => void;
  /** Register the post-unlock loader. Runs on boot when already unlocked, and after login(). */
  onSessionUnlocked: (handler: () => Promise<void>) => void;
  /**
   * Answer the current sign-in step with one of its actions and the values of its fields, by name. Ends
   * as every action does: done, or refused with a `why` (`no-step` when the step has moved on,
   * `invalid` for a value it refuses, `failed`). The password is read from the host's own field,
   * never from `values`.
   */
  submitSignIn: (action: string, values?: Record<string, unknown>) => Promise<ActionOutcome>;
  /**
   * What answering a step needs from the stores built after this one: the profile's account setup,
   * the picture a person chose, the AI step. Lent once, by the composition.
   */
  provideSignInSteps: (steps: SignInStepHandlers) => void;
}

/** What answering a sign-in step needs from the stores built after the session. */
export interface SignInStepHandlers {
  /** Make the account with the host field's password, and publish its name and pending picture. */
  completeAccountSetup: (name: string) => Promise<void>;
  /** Hold the picture a person chose, as their upload answered it (a file token), for the setup to publish. */
  choosePicture: (picked: unknown) => Promise<void>;
  /** Leave the AI choice for later. */
  skipAiSetup: () => void;
}

export interface SessionStoreDeps {
  reactivity: ReactivityPort;
  platform: PlatformAdapter;
  backend: BackendConnector;
  /** The host's password field state, which `unlock` submits — see `shared/credential.ts`. */
  credential: Credential;
  /** The host's first-screen gate, held from the moment the backend starts coming up. */
  firstScreen: Pick<FirstScreen, 'hold' | 'whenOpen'>;
  accountStore: Pick<AccountStore, 'switchingTo' | 'creating'>;
  /** Where the credit gate's state is kept, with the host's other safety prompts. Its own when absent. */
  prompts?: Pick<HostPrompts, 'cell'>;
}

export function createSessionStore(deps: SessionStoreDeps): SessionStore {
  const { reactivity, platform, backend, credential, firstScreen } = deps;
  const { memo, effect, untrack, batch } = reactivity;
  // Every flag and message here is written again with what it holds — a password field clears its
  // error on each keystroke — and nothing reading one should wake for that.
  const flag = <T>(initial: T) => distinctSignal(reactivity, initial);

  const [bootState, setBootState] = flag<BootState>('initialising');
  const [bootError, setBootError] = flag('');
  /** The window the connector waits on the person in, or '' — see `BackendPortsContext.waitingOnPerson`. */
  const [waitingOn, setWaitingOn] = flag('');
  const [passwordError, setPasswordError] = flag(false);
  const [loginError, setLoginError] = flag('');
  const [loginLoading, setLoginLoading] = flag(false);
  const [createAgentError, setCreateAgentError] = flag('');
  const [createAgentLoading, setCreateAgentLoading] = flag(false);
  /** A first run is holding the app back for the AI step — see `holdForAiSetup`. */
  const [aiStepHeld, setAiStepHeld] = flag(false);
  const accounts = deps.accountStore;
  const signInStep = memo(() =>
    stepOf({
      bootState: bootState(),
      createAgentLoading: createAgentLoading(),
      switching: !!accounts.switchingTo(),
      creatingAccount: accounts.creating(),
      settingUpAi: aiStepHeld(),
      waitingOnPerson: waitingOn() !== '',
    }),
  );

  const signIn = memo(() =>
    describeSignIn({
      step: signInStep(),
      passwordError: passwordError(),
      loginError: loginError(),
      bootError: bootError(),
      createAgentError: createAgentError(),
      loginLoading: loginLoading(),
      createAgentLoading: createAgentLoading(),
      waitingOn: waitingOn(),
    }),
  );
  let signInSteps: SignInStepHandlers | null = null;

  // Set for the duration of a first run, so markReady() lands on 'finishing' instead of 'ready'.
  let settingUp = false;
  // Counts the sessions that were ended by a sign-out, so a wait that began before one can tell.
  let endedSessions = 0;
  const [agentSession, setAgentSession] = flag<AgentSessionPort | null>(null);
  const [lifecycle, setLifecycle] = flag<DatasetLifecyclePort | null>(null);
  const [me, setMe] = flag<SessionIdentity | undefined>(undefined);
  const [identityStatus, setIdentityStatus] = flag<IdentityStatusView | null>(null);
  const [identityStatusError, setIdentityStatusError] = flag('');
  // Held as one string, so a `me` replaced with the same DIDs hands back the same list.
  const ownDidsKey = memo(() => {
    const self = me();
    const did = self?.did ?? self?.id;
    return (self?.dids?.length ? self.dids : did ? [did] : []).join('\n');
  });
  const ownDids = memo(() => {
    const key = ownDidsKey();
    return key ? key.split('\n') : [];
  });
  const [port, setPort] = flag<number | undefined>(undefined);
  // The connection details as the connector handed them over, kept whole rather than copied out:
  // a connector whose token renews defines `token` as a getter (see BackendConnectionDetails), so
  // `token()` reads it each time it is asked and an embedded app never gets a token that has expired.
  const [connectionDetails, setConnectionDetails] = flag<BackendConnectionDetails | undefined>(undefined);
  const token = (): string | undefined => connectionDetails()?.token;
  const [serverUrl, setServerUrl] = flag<string | undefined>(undefined);
  const [isGuest, setIsGuest] = flag(false);
  const [identityCapabilities, setIdentityCapabilities] = flag<IdentityCapabilities>(NO_IDENTITY_CAPABILITIES);
  const [host, setHost] = flag<BackendHostInfo | undefined>(undefined);
  const [hostAccount, setHostAccount] = flag<BackendAccountInfo | undefined>(undefined);
  const [hosted, setHosted] = flag(false);
  const hostedAccount = createHostedAccount({
    reactivity,
    timers: platform.timers,
    gate: deps.prompts?.cell('core:creditsGate'),
  });

  const [backendPorts, setBackendPorts] = flag<BackendPorts | null>(null);
  // Supplied by connectors whose session is the connection rather than an unlocked keystore.
  let disconnectBackend: (() => Promise<void>) | null = null;

  /*
    Whether developer affordances are visible — seeded from the build and the stored preference,
    then live.

    A signal rather than a value read once, because the whole point of the switch is comparing:
    throw it, look at what a user would see, throw it back. That loop is worth nothing if each
    press costs a reload, and every affordance gated on it is chrome rendered from a schema, which
    is reactive already. `DEV_FEATURES` is still the ceiling — `setDevTools` cannot raise it, since
    `devToolsEnabled` ands with the build flag on the way back in.
  */
  const [devTools, setDevToolsSignal] = flag(devToolsEnabled(DEV_FEATURES));
  // The test people need the developer tools on, so either switch re-asks the reader.
  const [testPeople, setTestPeopleSignal] = flag(testPeopleEnabled(DEV_FEATURES));
  const setDevTools = (on: boolean) => {
    setDevToolsMuted(!on);
    setDevToolsSignal(devToolsEnabled(DEV_FEATURES));
    setTestPeopleSignal(testPeopleEnabled(DEV_FEATURES));
  };
  const setTestPeople = (on: boolean) => {
    setTestPeopleOn(on);
    setTestPeopleSignal(testPeopleEnabled(DEV_FEATURES));
  };

  // EphemeralPort is a function (dataset → scope | null), so this stable delegate can exist
  // before the connector's ports do — pre-connect it reports the capability as absent, which is
  // the contract's own degradation mode. Consumers hold one reference for the app's lifetime.
  const ephemeralPort: EphemeralPort = (dataset) => backendPorts()?.ephemeral(dataset) ?? null;

  // The post-unlock loader is registered by the boot controller (a child), which mounts during
  // the same synchronous render pass — before initialise()'s first await can resolve. The
  // pending flag covers the theoretical gap anyway: if the session becomes usable before a
  // handler exists, the load runs on registration instead of being dropped.
  let loadUserData: (() => Promise<void>) | null = null;
  let pendingLoad = false;

  function onSessionUnlocked(handler: () => Promise<void>): void {
    loadUserData = handler;
    if (pendingLoad) {
      pendingLoad = false;
      void handler();
    }
  }

  async function runPostUnlockLoad(): Promise<void> {
    if (!loadUserData) {
      pendingLoad = true;
      return;
    }
    try {
      await loadUserData();
    } catch (error) {
      // However the session was reached, so the sign-in form does not stay up with nothing said.
      if (isBackendUnsupported(error)) {
        setBootError(error.message);
        setBootState('error');
      }
      throw error;
    }
  }

  /**
   * Asked once the session is usable — what a backend can do for an account may depend on whose it
   * is. A backend that cannot answer leaves every flag off, which Settings already draws as "coming
   * soon"; nothing about the session depends on it.
   */
  async function loadIdentityCapabilities(): Promise<void> {
    const identity = backendPorts()?.identity;
    if (!identity) return;
    try {
      setIdentityCapabilities({ ...NO_IDENTITY_CAPABILITIES, ...(await identity.capabilities()) });
    } catch (error) {
      console.error('SessionStore: could not read identity capabilities', error);
    }
  }

  async function refreshMe(): Promise<void> {
    const session = agentSession();
    if (!session) return;
    try {
      const identity = (await session.me()) as SessionIdentity;
      const did = identity.did ?? identity.id;
      // Drawn first with what was known (this device alone, on a first read), so nothing waits on
      // the key log to know who is signed in, and a re-read does not flicker back to one device.
      const before = me();
      const known =
        before && (before.did ?? before.id) === did && before.person && before.dids
          ? { person: before.person, dids: before.dids }
          : { person: did, dids: did ? [did] : [] };
      setMe({ ...identity, ...known });
      // A key log that cannot be read now keeps what was known, rather than dropping my other devices.
      const { status, error, ...self } = await selfAcrossDevices(did, backendPorts()?.identity, known);
      if (agentSession() !== session) return;
      // Set again only when the key log changed the answer: everything keyed on `me` re-reads on a
      // new value, and without a key log there is nothing new to read. The status comes from the same
      // read, so it is set in the same change; a failed read keeps the status read before.
      const changed = self.person !== known.person || self.dids.join() !== known.dids.join();
      batch(() => {
        if (changed) setMe({ ...identity, ...self });
        if (!error) setIdentityStatus(status);
        setIdentityStatusError(error);
      });
    } catch (error) {
      console.error('SessionStore: refreshMe error', error);
    }
  }

  async function initialise(): Promise<void> {
    const started = platform.elapsed();
    /*
      From here until the first screen is drawn, the reads it does not need wait — see
      `shared/firstScreen.ts`. Before the backend comes up, because the backend's own setup is among
      them. Once per app: initialising again finds it already open.
    */
    firstScreen.hold();
    try {
      // The connector owns the entire connection choreography (spawn/attach, auth, credential
      // acquisition, settling delays) — the shell receives a ready backend and runs the session
      // state machine over it.
      const {
        ports,
        connection,
        disconnect,
        host: hostInfo,
        account,
        hosted: isHosted,
        guest,
      } = await backend
        .initialize({
          selfId: () => me()?.did,
          afterFirstScreen: () => firstScreen.whenOpen(),
          timers: platform.timers,
          waitingOnPerson: (window) => setWaitingOn(window ?? ''),
        })
        .finally(() => setWaitingOn(''));
      disconnectBackend = disconnect ?? null;
      setHost(hostInfo);
      setHostAccount(account);
      setIsGuest(guest === true);
      setHosted(isHosted === true);
      hostedAccount.attach(ports.credits, isHosted === true);
      setBackendPorts(ports);
      const session = ports.agentSession;
      // Another backend is another person, or the same one reached afresh: nothing read of who this
      // device speaks for carries over.
      batch(() => {
        setIdentityStatus(null);
        setIdentityStatusError('');
      });
      setAgentSession(session);
      setLifecycle(ports.lifecycle);

      if (connection) {
        // Set url BEFORE port/token — signal writes fire effects synchronously (the appBridge
        // flush effect reads all three), so url must be in place before port/token trigger it.
        if (connection.url) setServerUrl(connection.url);
        setPort(connection.port);
        setConnectionDetails(connection);
      }

      trace('boot', 'connected', {
        ms: Math.round(platform.elapsed() - started),
        sincePageStartMs: Math.round(platform.elapsed()),
      });
      const status = await session.status();
      trace('boot', 'status', { unlocked: status.unlocked, sincePageStartMs: Math.round(platform.elapsed()) });

      // If no agent exists, go to create agent screen
      if (!status.hasAgent) {
        setBootState('createAgent');
        return;
      }

      // If agent is locked, go to login screen
      if (!status.unlocked) {
        setBootState('login');
        return;
      }

      // Agent is ready — the boot controller loads user data (and flips bootState to 'ready').
      await runPostUnlockLoad();
    } catch (error) {
      console.error('SessionStore: initialise error', error);
      // Kept, not just logged. This is the one failure with no screen behind it: every other boot
      // state has a form or a spinner, and 'error' had neither — so a backend that could not be
      // reached left the boot screen's background and nothing else, indefinitely.
      setBootError(error instanceof Error ? error.message : String(error));
      setBootState('error');
    }
  }

  async function login(password: string) {
    const session = agentSession();
    if (!session) {
      console.error('SessionStore: no session available for login');
      return;
    }

    setLoginLoading(true);
    setPasswordError(false);
    setLoginError('');

    try {
      // Only this can be wrong about the password. Everything after it has already been let in.
      try {
        await session.signIn({ kind: 'password', password });
      } catch (err) {
        console.error('SessionStore: agent unlock failed', err);
        // Only a typed refusal is about the password. Anything else says what went wrong instead.
        if (isCredentialsRefused(err)) setPasswordError(true);
        else setLoginError(isSessionTimeout(err) ? SESSION_TIMEOUT_MESSAGE : signInFailedMessage(err));
        // Rethrown so the caller's `onSuccess` does not run. `login` used to swallow every failure,
        // so a schema chaining a navigation off a successful sign-in navigated on a failed one.
        throw err;
      }

      // Same post-unlock load as the already-unlocked boot path. A failure here is a data failure —
      // a dataset that would not load, a space that would not resolve — and reporting it as
      // "Incorrect password" about a password that was just accepted sends the user to change
      // something that was never wrong.
      await runPostUnlockLoad();
    } finally {
      setLoginLoading(false);
    }
  }

  function clearPasswordError() {
    setPasswordError(false);
  }

  /**
   * `login`, with the host field's password. Forgotten once it has let somebody in, rather than when
   * the field unmounts: the post-unlock load can take seconds, and the screen is still up for them.
   */
  async function unlock(): Promise<void> {
    const password = credential.read();
    if (!password) return;
    await login(password);
    credential.clear();
  }

  async function submitSignIn(action: string, values: Record<string, unknown> = {}): Promise<ActionOutcome> {
    const step = untrack(signIn);
    if (!step.actions.some((offered) => offered.id === action))
      return refused('no-step', 'That is not something this step offers any more.');
    try {
      switch (action) {
        case 'unlock': {
          if (!credential.entered()) return refused('invalid', 'Enter your password.');
          // A refused sign-in throws and also sets the store's own error: report it from there, so a
          // wrong password is `invalid` and a slow backend is `failed`, with the words the screen shows.
          const thrown = await unlock().then(
            () => null,
            (error: unknown) => (error instanceof Error ? error : new Error(String(error))),
          );
          if (untrack(passwordError)) return refused('invalid', 'Incorrect password.');
          const failed = untrack(loginError);
          if (failed) return refused('failed', failed);
          if (thrown) throw thrown;
          return done();
        }
        case 'create': {
          const name = typeof values.name === 'string' ? values.name.trim() : '';
          if (!name) return refused('invalid', 'A name is needed.');
          if (!signInSteps) return refused('failed', 'This host cannot make an account from here.');
          if (values.picture) await signInSteps.choosePicture(values.picture);
          await signInSteps.completeAccountSetup(name);
          const failed = untrack(createAgentError);
          return failed ? refused('failed', failed) : done();
        }
        case 'skip':
          signInSteps?.skipAiSetup();
          return done();
        case 'retry':
          platform.reload();
          return done();
        case 'startAgain':
          await changeHost();
          return done();
      }
    } catch (error) {
      return refused('failed', error instanceof Error ? error.message : String(error));
    }
    return refused('no-step');
  }

  /** Create the agent, then run the same post-sign-in load login does. */
  async function createAgent(password: string): Promise<void> {
    const session = agentSession();
    if (!session) {
      console.error('SessionStore: no session available for agent creation');
      return;
    }

    setCreateAgentLoading(true);
    setCreateAgentError('');

    try {
      try {
        await session.signUp({ kind: 'password', password });
      } catch (err) {
        console.error('SessionStore: agent creation failed', err);
        settingUp = false;
        // An account was made since the boot read said there was none, and the backend will not make
        // another over it: send the person to sign in, and say why on that screen too.
        if (isAgentExists(err)) {
          setCreateAgentError(AGENT_EXISTS_MESSAGE);
          setPasswordError(false);
          setLoginError(AGENT_EXISTS_MESSAGE);
          setBootState('login');
          throw err;
        }
        // Leave bootState on 'createAgent' so the user can retry against the same screen.
        setCreateAgentError(
          isSessionTimeout(err)
            ? SESSION_TIMEOUT_MESSAGE
            : err instanceof Error
              ? err.message
              : 'Could not create your agent',
        );
        throw err;
      }

      settingUp = true;

      /*
        The load is a separate failure with a separate answer. Sharing the catch above meant a
        dataset that would not load reported "Could not create your agent" — about an agent that
        had just been created — and left the user on the create screen, where retrying calls
        `generate` again and the executor refuses, because an agent already exists. The only way out
        was to give up.

        The identity exists from here on, so a failure is a boot failure: `error` has a screen and a
        retry, which is exactly the shape this needs.
      */
      try {
        await runPostUnlockLoad();
      } catch (err) {
        console.error('SessionStore: post-creation load failed', err);
        settingUp = false;
        setBootError(err instanceof Error ? err.message : String(err));
        setBootState('error');
        throw err;
      }
    } finally {
      setCreateAgentLoading(false);
    }
  }

  function finishSetup(): void {
    settingUp = false;
    batch(() => {
      setAiStepHeld(false);
      setBootState('ready');
    });
  }

  /**
   * Keep the sign-in screen up on the AI step rather than leaving for the app. Only on a first run's
   * `finishing`, where the session already answers and the app waits behind the screen; the step
   * leaves through `finishSetup`, like the rest of setting up.
   */
  function holdForAiSetup(): void {
    if (bootState() === 'finishing') setAiStepHeld(true);
  }

  /**
   * End the session, through the session port when it can and by ending the connection or
   * restarting the backend when it cannot.
   *
   * The session port ends only a session it began: one already open when the app arrived — after a
   * reload, say — was begun by nobody here, and nothing this renderer holds can close it.
   *
   * So when the port has nothing to end, the session ends whichever other way this backend offers:
   * the connector can end the connection (web, where the agent may be on someone else's node and
   * the session *is* the connection), or the host can restart the backend it started, which locks
   * it by construction. With neither, this returns to the sign-in screen with the backend still
   * unlocked — now at least visible in the log rather than silent.
   */
  const signOutListeners = new Set<() => void>();
  function onSignOutStart(listener: () => void): () => void {
    signOutListeners.add(listener);
    return () => void signOutListeners.delete(listener);
  }

  async function logout(): Promise<void> {
    const session = agentSession();
    if (!session) {
      console.error('SessionStore: no session available for logout');
      return;
    }

    /*
      Every live read is ended first, whoever holds one, however the session ends: nothing is left
      subscribed on a session that is going, and nothing asked after the next sign-in in this page
      joins one of this session's reads, or is answered with what it last said.
    */
    backendPorts()?.livePool.dispose();
    for (const listener of [...signOutListeners]) {
      try {
        listener();
      } catch (err) {
        console.error('SessionStore: a sign-out listener failed', err);
      }
    }
    // Before `detach` wakes a boot waiting on the credit gate, so that boot sees the session ended.
    endedSessions++;
    hostedAccount.detach();
    try {
      if (await session.signOut()) {
        // Ended by the port.
      } else if (disconnectBackend) {
        // The session is the connection: no lock to close, so end the connection and start over.
        // Returning to the sign-in form instead asks for a password against a keystore that is not
        // there — it is refused, and reloading walks straight back in, because nothing about the
        // session actually ended.
        await disconnectBackend();
        platform.reload();
        return;
      } else if (platform.executor) {
        await platform.executor.restart();
      } else {
        console.warn('SessionStore: logging out with no way to end the session — the agent stays signed in');
      }
    } catch (err) {
      console.error('SessionStore: could not end the session cleanly', err);
    } finally {
      batch(() => {
        setMe(undefined);
        setIdentityStatus(null);
        setIdentityStatusError('');
      });
      setIdentityCapabilities(NO_IDENTITY_CAPABILITIES);
      settingUp = false;
      setBootState('login');
    }
  }

  async function changeHost(): Promise<void> {
    // The host remembered for the next start would take the person straight back in.
    forgetConnection(platform.storage);
    // Where the session is the connection (a browser, a phone), it ends first: a browser's token is
    // told to the host and forgotten, or the reload would resume it. `logout` returns at once with no
    // session (a failed boot) and catches its own sign-out errors, so the reload always follows.
    if (disconnectBackend) await logout();
    platform.reload();
  }

  // Once, as soon as the store's owner runs its effects. Untracked: nothing initialise reads on its
  // way to its first await is a reason to connect again.
  effect(() => void untrack(initialise));

  const store: SessionStore = {
    bootState,
    signInStep,
    signIn,
    bootError,
    passwordError,
    loginError,
    loginLoading,
    createAgentError,
    createAgentLoading,
    agentSession,
    lifecycle,
    backendPorts,
    onSignOutStart,
    me,
    ownDids,
    identityStatus,
    identityStatusError,
    port,
    token,
    serverUrl,
    host,
    hostAccount,
    isGuest,
    creditGate: hostedAccount.view,
    topUp: hostedAccount.topUp,
    hosted,
    billing: hostedAccount.billing,
    addCredits: hostedAccount.open,
    dismissCreditGate: hostedAccount.dismiss,
    changeHost,
    whenCreditsAllow: async () => {
      const began = endedSessions;
      await hostedAccount.whenAllowed();
      return endedSessions === began;
    },
    creditRefusal: hostedAccount.refused,
    identityCapabilities,
    devFeatures: () => DEV_FEATURES,
    devTools,
    setDevTools,
    testPeople,
    setTestPeople,
    ephemeralPort,

    credentialEntered: credential.entered,
    credentialConfirmed: credential.confirmed,

    unlock,
    touchCredential: credential.touch,
    login,
    createAgent,
    clearPasswordError,
    finishSetup,
    holdForAiSetup,
    retryBoot: () => platform.reload(),
    logout,

    refreshMe,
    markReady: () => {
      setBootState(settingUp ? 'finishing' : 'ready');
      void loadIdentityCapabilities();
    },
    onSessionUnlocked,
    submitSignIn,
    provideSignInSteps: (steps) => {
      signInSteps = steps;
    },
  };

  return store;
}
