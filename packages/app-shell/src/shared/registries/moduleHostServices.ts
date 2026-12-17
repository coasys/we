/**
 * The host services a module store may borrow, bound late — and the kernels built over them.
 *
 * ## Why this exists at all
 *
 * Modules are registered in `PlatformProvider`, which sits *above* `BootController`: the launcher
 * template has to be in the registry before the stores are built, so registration cannot wait. But the
 * ports a module wants (transport, presence, the current dataset) all live in stores that do not
 * exist yet at that moment.
 *
 * Rather than reorder the tree, the deps handed to a module store are **stable objects whose methods
 * dereference at call time**. A module holds `deps.kernels.presence` forever; what it points at is
 * filled in when the presence store is built. Every accessor answers safely before then, which is
 * the same degrade-don't-throw contract the kernels already require for a personal space with no
 * neighbourhood.
 *
 * ## Kernels
 *
 * Each kernel in `ModuleKernels` is built here once, as a forwarding wrapper over the slice of
 * services a host store publishes. The registry then hands each module only the kernels its manifest
 * named — see `depsFor` in `moduleRegistry.ts`. What this file decides is what a host *implements*;
 * `HOST_KERNELS` is that list, and it is what registration compares a manifest against.
 */
import type {
  Activity,
  DatasetHandle,
  EphemeralPort,
  InterpretationPort,
  InterpretationProposal,
  InterpretationResult,
  LanguageModelPort,
  Peer,
  TranscriptionPort,
} from '@we/backend-shared';
import { getFileStore } from '@we/entities';
import type {
  AgentDataKernel,
  CallKernel,
  CopiedIn,
  CreateEntityOptions,
  DatasetTarget,
  DocumentAccess,
  InterpretationActivitySummary,
  KernelName,
  ModuleDatasetAccess,
  ModuleIdentityAccess,
  ModuleKernels,
  ModuleStoreDeps,
  NotifyOptions,
  NotifyTone,
  RecordQuery,
  ViewKernel,
} from '@we/module-shared';
import { coalesceByKey } from '@we/module-shared';
import type { ReactivityPort } from '@we/reactivity';

import { appClocks } from '../clocks';
import type { FirstScreen } from '../firstScreen';
import type { SettledPeople } from '../interpretation/agentRelations';
import { addLiveMarks, addLivePointerListener } from '../liveView';

/** What a store publishes here once it is live. All optional: a host need not provide any of it. */
export interface ModuleHostServices {
  dataset?: () => DatasetHandle | null;
  datasetUri?: () => string | null;
  /**
   * Resolve a dataset URI a module named, or `undefined` when this agent does not hold it.
   *
   * Distinguishes "not named" from "named and not found", because those must not have the same
   * outcome: the first means the space on screen, and the second must refuse rather than silently
   * write somewhere else.
   */
  datasetByUri?: (uri: string) => DatasetHandle | undefined;
  /**
   * The call record the address names, when the interface on screen is about one.
   *
   * A module store has no route access, deliberately, and the answer lives in the address because
   * the address is what survives a reload. So the one thing that reads routes publishes it, once.
   */
  callOnScreen?: () => string | null;
  /** The space on screen's collection, off its record (`Space.root`). Forwarded as `spaceRoot`; see there. */
  spaceRoot?: () => string;
  /**
   * Name a call record in the address — the write half of `callOnScreen`, bound by the same store.
   * Forwarded to a module as `showCallOnScreen`; see there for when it writes.
   */
  showCallOnScreen?: (recordId: string, datasetUri: string | null) => void;
  /** The call whose own page is on screen, if any. Forwarded as `callPageOnScreen`. */
  callPageOnScreen?: () => string | null;
  /** Go to a call's own page, switching space if need be. Forwarded as `showCallPage`. */
  showCallPage?: (recordId: string, datasetUri: string | null) => void;
  /**
   * Go to the page of the space on screen that draws a module's part, answering whether there was
   * one — bound by the store that holds the address. Forwarded as `showPart`; see there.
   */
  showPart?: (part: string) => boolean;
  /** This device's key — `sessionStore.me.did`. Forwarded as `selfId`. */
  selfId?: () => string | null;
  /** Every id that is this agent, this device first — `sessionStore.ownDids`. Forwarded as `selfIds`. */
  selfIds?: () => string[];
  ephemeral?: EphemeralPort;
  presence?: {
    peers: () => Peer[];
    setActivity: (activity: Activity, options?: { pins?: boolean }) => void;
    clearActivity: (type: string, id?: string) => void;
  };
  /**
   * The screen: where this agent's pointer is, what is in view, and what to draw on top.
   *
   * Bound by the component that can see all three — the router, the DOM and the shell's insets — and
   * forwarded to the `view` kernel below. See `shared/liveView.ts` for why none of it can be a
   * module's own.
   */
  view?: ViewKernel;
  transcription?: TranscriptionPort;
  /**
   * Calls run by the backend, built over its `CallPort` — see `shared/callKernel.ts`, which decides
   * which space a call is in. Forwarded as the `call` kernel.
   */
  call?: CallKernel;
  interpretation?: InterpretationPort;
  /**
   * Keep a staged suggestion that would put a record into a state asking for agreement, by asking for
   * the move — published by the task workflow. Answers `undefined` for a suggestion it does not concern,
   * which is then kept as it is. See `interpretation.accept` below.
   */
  keepWithAgreement?: (
    dataset: DatasetHandle,
    id: string,
    property: string | undefined,
    port: InterpretationPort,
  ) => Promise<boolean | undefined>;
  /**
   * Settle the agent relations of a staged suggestion before it is kept: the names the model staged
   * for a relation of members are dropped and the members they stand for written once the rest is
   * kept — published by the interpretation store. Answers `undefined` for a suggestion with none.
   * See `interpretation.accept` below and `shared/interpretation/agentRelations.ts`.
   */
  settleNamedPeople?: (
    dataset: DatasetHandle,
    id: string,
    property: string | undefined,
    port: InterpretationPort,
  ) => Promise<SettledPeople | undefined>;
  languageModel?: LanguageModelPort;
  /** Where a module's `notify` lands — a toast, in this host. */
  notify?: (tone: NotifyTone, message: string, options?: NotifyOptions) => void;
  /**
   * Gather a collection's children and interpret them, published by whichever store can read the
   * dataset's models. Separate from `interpretation` because the port takes turns and only the host
   * can produce them.
   */
  interpretCollection?: (collectionId: string) => Promise<InterpretationResult>;
  /** The suggestions staged on one collection's contents. Absent means a host that cannot narrow. */
  proposalsForCollection?: (dataset: DatasetHandle, collectionId: string) => Promise<InterpretationProposal[]>;
  /** What one call extracts and what else it could. Absent reads as an empty list. */
  interpretationTargets?: (collectionId: string) => { entity: string; selected: boolean }[];
  /** Whether `extractionTargets` is the whole answer yet. Absent reads as true. */
  interpretationTargetsLoaded?: () => boolean;
  setInterpretationTarget?: (collectionId: string, entity: string, on: boolean) => Promise<void>;
  /** `dataset` absent means the space on screen. */
  watchCollection?: (collectionId: string, dataset?: DatasetHandle) => Promise<void>;
  unwatchCollection?: (collectionId: string, dataset?: DatasetHandle) => Promise<void>;
  /**
   * What follows a pass, on the host's side: today, once a collection holds a task, give it a board
   * to be arranged on. A pass runs on exactly one node, so it is the right writer; creating the board
   * when somebody opens a route would race every member who opened the tab.
   */
  ensureBoardFor?: (collectionId: string, dataset?: string) => Promise<string>;
  /** Live extraction activity for the current space, published by the store that holds the feed. */
  interpretationActivity?: () => InterpretationActivitySummary[];
  /** Whether the backend can interpret, as the store learned it from the backend itself. Reactive. */
  interpretationAvailable?: () => boolean;
  /** Whether a call is interpreted as it happens — its participants' answer, else the space's. */
  autoInterpretEnabled?: (collectionId?: string) => boolean;
  setAutoInterpret?: (collectionId: string, on: boolean) => Promise<void>;
  interpretationProposalsRevision?: () => number;
  /** The profile cache, so a module can put a face to an agent id. */
  identities?: ModuleIdentityAccess;
  /** Hand the person a file — a module's `saveFile`. */
  saveFile?: ModuleStoreDeps['saveFile'];
  /** Naming and reaching spaces, for a module whose state can outlive the space on screen. */
  datasets?: ModuleDatasetAccess;
  /** Write a record — the host's `record.create`, in imperative form. Honours `options.dataset`. */
  createEntity?: (
    entity: string,
    fields: Record<string, unknown>,
    options?: CreateEntityOptions,
  ) => Promise<string | null>;
  linkEntity?: (entity: string, id: string, relation: string, value: string, options?: DatasetTarget) => Promise<void>;
  unlinkEntity?: (
    entity: string,
    id: string,
    relation: string,
    value: string,
    options?: DatasetTarget,
  ) => Promise<void>;
  updateEntity?: (
    entity: string,
    id: string,
    fields: Record<string, unknown>,
    options?: DatasetTarget,
  ) => Promise<void>;
  removeEntity?: (entity: string, id: string, options?: DatasetTarget) => Promise<void>;
  /** Read records once — the read half of the records kernel. */
  findEntities?: (entity: string, query?: RecordQuery, options?: DatasetTarget) => Promise<Record<string, unknown>[]>;
  /** Read records and keep reading. Returns the unsubscribe. */
  subscribeEntities?: (
    entity: string,
    query: RecordQuery,
    cb: (rows: Record<string, unknown>[]) => void,
    options?: DatasetTarget,
  ) => () => void;
  /** Composed documents in the space on screen — the records kernel's `documents`. */
  documents?: DocumentAccess;
  /** The subject of the thread a response to a record joins — the records kernel's `threadSubject`. */
  threadSubject?: (id: string, options?: DatasetTarget) => Promise<{ id: string; entity: string } | null>;
  /** This agent's own records, in their personal space. */
  agentData?: AgentDataKernel;
  /** How the current dataset is named in a record reference. */
  datasetRefKey?: () => string;
  /** Run a declared operation as the signed-in agent — the host's `ops.<ns>.<name>`, imperative. */
  runOperation?: (name: string, args?: Record<string, unknown>, target?: DatasetTarget) => Promise<unknown>;
}

/*
  What modules read: every slice still bound, merged, a later binding's entry over an earlier one's.

  Held as the list of bindings as well as the merge, because more than one composition can be alive
  in a process — a test harness, a host composing again — and they do not end in the order they
  began. Withdrawing a slice takes out that binding alone and merges the rest again, so an older
  composition ending leaves a newer one's services where they are, and a newer one ending hands its
  keys back to the older one still bound, as `bindPredictions` does for predictions.
*/
const services: ModuleHostServices = {};
const bindings: ModuleHostServices[] = [];

function mergeBindings(): void {
  for (const key of Object.keys(services)) delete services[key as keyof ModuleHostServices];
  for (const slice of bindings) Object.assign(services, slice);
}

/**
 * A signal every late-bound accessor reads, so an effect over one is never born dead.
 *
 * ## The failure this exists for
 *
 * A module store is built before the host stores publish their slices, so at construction
 * `services.dataset` is `undefined` and `() => services.dataset?.() ?? null` reads **nothing
 * reactive**. A module doing the obvious thing —
 *
 * ```ts
 * effect(() => attach(deps.dataset?.() ?? null));
 * ```
 *
 * gets an effect whose first run tracks zero dependencies, which Solid therefore never runs again.
 * The module is handed `null` once, for ever. Nothing throws, nothing warns, and the feature simply
 * does not exist — which is how the live module shipped with no controls on the rail at all: its
 * availability was derived from a transport that had never been opened, because the effect that would
 * have opened it ran before there was a dataset to open one for.
 *
 * Reading the revision inside every forwarding closure means the closure always touches *a* signal,
 * so the effect has at least one dependency however early it runs. Bumping it after every
 * `provideModuleHostServices` re-runs those effects against the slice that has just arrived.
 *
 * The alternative — telling module authors not to use `effect` over a service — is a rule nobody can
 * see they have broken.
 */
let readServicesRevision: (() => void) | null = null;
let bumpServicesRevision: (() => void) | null = null;

/**
 * Read the revision, then the service — see {@link readServicesRevision}.
 *
 * At module scope rather than inside `createModuleStoreDeps`, because the kernels are built above it and
 * need it just as much: `presence.peers` is a reactive read, and an effect over it before presence is
 * bound is the same dead effect as one over `dataset`.
 */
function tracked<T>(read: () => T): () => T {
  return () => {
    readServicesRevision?.();
    return read();
  };
}

/**
 * Publish a slice of host services to registered modules.
 *
 * Merges rather than replaces, because the slices arrive from different stores at different times.
 * Returns the withdrawal, which takes back this slice and no other: a provider that unmounts must not
 * blank its replacement's entries, and where a newer slice shadowed this one's, the newer one stays.
 */
export function provideModuleHostServices(slice: ModuleHostServices): () => void {
  bindings.push(slice);
  mergeBindings();
  // After the merge, so an effect re-running here sees the slice rather than the frame before it.
  bumpServicesRevision?.();
  let bound = true;
  return () => {
    // Once: a second call must not take away another binding of the same slice.
    if (!bound) return;
    bound = false;
    const at = bindings.lastIndexOf(slice);
    if (at >= 0) bindings.splice(at, 1);
    mergeBindings();
  };
}

/** Test seam: drop everything between cases so one test's bindings cannot leak into the next. */
export function resetModuleHostServices(): void {
  bindings.length = 0;
  mergeBindings();
  readServicesRevision = null;
  bumpServicesRevision = null;
  publishedMedia = null;
  mediaListeners.clear();
  copiedInListeners.clear();
}

/**
 * The dataset a module's call means: the one it named, or the space on screen.
 *
 * Three answers, not two: unnamed means here, named-and-found means there, and named-and-missing
 * means nowhere. Falling back is the bug this exists to fix — a transcript written into whichever
 * space the reader had wandered to.
 */
function targeted(target?: DatasetTarget): DatasetHandle | null {
  if (!target?.dataset) return services.dataset?.() ?? null;
  const found = services.datasetByUri?.(target.dataset);
  if (!found) {
    console.warn(`module host: no dataset for "${target.dataset}" — refusing rather than writing elsewhere`);
    return null;
  }
  return found;
}

/*
  What a module is capturing, for another to hear.

  Held here rather than read off a module's store by a declared key, so the two never reference each
  other and the host never scans stores for a magic member. One publisher: a second replaces the
  first and says so, since a transcriber hearing two streams at once would be worse than hearing the
  newer one.
*/
let publishedMedia: MediaStream | null = null;
let publishedBy: string | null = null;
const mediaListeners = new Set<(stream: MediaStream | null) => void>();

/*
  Posts written into a space from elsewhere, for the modules that asked to hear. Held here, beside
  the kernels that hand the subscription out, so the store that writes the post and the module that
  listens never name each other.
*/
const copiedInListeners = new Set<(event: CopiedIn) => void>();

/** Tell listening modules that a post arrived from elsewhere. Each listener in its own `try`. */
export function notifyCopiedIn(event: CopiedIn): void {
  for (const listener of copiedInListeners) {
    try {
      listener(event);
    } catch (error) {
      console.error('module host: a copied-in listener failed', error);
    }
  }
}

/**
 * A document surface that reads the live one on every call — the same late binding every kernel
 * here has, because the providers mount after the module stores are built.
 */
function forwardDocuments(live: () => DocumentAccess | undefined): DocumentAccess {
  return {
    create: async (document, options) => (await live()?.create(document, options)) ?? null,
    update: async (id, document) => {
      await live()?.update(id, document);
    },
    remove: async (id) => {
      await live()?.remove(id);
    },
    read: async (id) => (await live()?.read(id)) ?? null,
  };
}

/**
 * The kernels this host implements — what a manifest's `requires.kernels` is checked against.
 *
 * **Adding a kernel means adding it here too**, and forgetting is silent in the worst way: a module
 * naming one this list omits is *refused at registration*, so it has no store, no launcher, no slot and
 * no panel. The feature is simply absent, and because a refusal reads as a console line in an app that
 * then works fine, the obvious conclusion is that the module is switched off somewhere. That is exactly
 * how the live module's controls went missing from the rail — `view` was implemented in the bag below
 * and never declared up here.
 *
 * A test asserts this list against the keys the bag actually builds, in both directions, because two
 * hand-maintained copies of one fact is what caused it.
 */
export const HOST_KERNELS: readonly KernelName[] = [
  'records',
  'agentData',
  'presence',
  'view',
  'ephemeral',
  'media',
  'peerConnection',
  'call',
  'transcription',
  'languageModel',
  'interpretation',
  'secrets',
  'clocks',
  'files',
];

/**
 * Build the deps bag handed to every module store.
 *
 * `signal` and `effect` come from the host's reactivity port, because only the host knows which
 * framework it is running.
 * Everything else reads through the late-bound registry above. The registry narrows `kernels` per
 * module and injects `state`, `action`, `onDispose` and `settings`; the placeholders here are what a
 * store built with the bag directly — a test — gets.
 */
export function createModuleStoreDeps(
  framework: Pick<ReactivityPort, 'signal' | 'effect'> & {
    /** The host's first-screen gate — see `shared/firstScreen.ts`. Absent: nothing is held. */
    firstScreen?: FirstScreen;
  },
): ModuleStoreDeps {
  // A signal for the published stream, so a consumer reading `input()` inside a derived value re-runs
  // when the publisher changes it.
  const [mediaInput, setMediaInput] = framework.signal<MediaStream | null>(null);
  mediaListeners.add(setMediaInput);
  // One settled pass per collection at a time, and one more for everything asked meanwhile. See
  // `passSettled` below.
  const settling = coalesceByKey();

  const kernels: Partial<ModuleKernels> = {
    records: {
      create: async (entity, fields, options) => (await services.createEntity?.(entity, fields, options)) ?? null,
      link: async (entity, id, relation, value, target) => {
        await services.linkEntity?.(entity, id, relation, value, target);
      },
      unlink: async (entity, id, relation, value, target) => {
        await services.unlinkEntity?.(entity, id, relation, value, target);
      },
      update: async (entity, id, fields, target) => {
        await services.updateEntity?.(entity, id, fields, target);
      },
      remove: async (entity, id, target) => {
        await services.removeEntity?.(entity, id, target);
      },
      find: async (entity, query, target) => (await services.findEntities?.(entity, query, target)) ?? [],
      subscribe: (entity, query, cb, target) => services.subscribeEntities?.(entity, query, cb, target) ?? (() => {}),
      documents: forwardDocuments(() => services.documents),
      threadSubject: async (id, target) => (await services.threadSubject?.(id, target)) ?? null,
      onCopiedIn: (cb) => {
        copiedInListeners.add(cb);
        return () => copiedInListeners.delete(cb);
      },
    },

    // Forwarded rather than captured: a module store is built before the personal space has been found.
    agentData: {
      // Reactive reads, so they are tracked for the reason `dataset` is — see `readServicesRevision`.
      ready: tracked(() => services.agentData?.ready() ?? false),
      refKey: tracked(() => services.agentData?.refKey() ?? ''),
      create: async (entity, fields, options) => (await services.agentData?.create(entity, fields, options)) ?? null,
      find: async (entity, query) => (await services.agentData?.find(entity, query)) ?? [],
      update: async (entity, id, fields) => {
        await services.agentData?.update(entity, id, fields);
      },
      remove: async (entity, id) => {
        await services.agentData?.remove(entity, id);
      },
      run: async (name, args) => {
        if (!services.agentData) throw new Error(`Cannot run ${name} yet: the host is still starting`);
        return services.agentData.run(name, args);
      },
      documents: forwardDocuments(() => services.agentData?.documents),
    },

    presence: {
      /*
        Tracked, and this is the one that cost a debugging session.

        `peers` is a reactive read — every module that cares who is here puts it in an effect or a memo
        — and an effect reading it before `services.presence` is bound tracks nothing, so it never runs
        again. The live module's publish rate was derived that way and stayed at "nobody is watching"
        for the life of the session, so it never sent a cursor at all.
      */
      peers: tracked(() => services.presence?.peers() ?? []),
      setActivity: (activity, options) => services.presence?.setActivity(activity, options),
      clearActivity: (type, id) => services.presence?.clearActivity(type, id),
    },

    /*
      Forwarded, like every other kernel here, and the degraded answers are the interesting part: a
      host with no view binding reports a pointer that never moves, a frame with an empty path, and
      accepts decorations nobody draws. A module must survive all three — which is the ordinary case
      on a host that has not finished booting, and the permanent case on one with no screen at all.
    */
    /*
      Half of this is a registry and half of it needs a component, and they are wired differently.

      `decorate` and `onPointer` are **registrations**, and a module makes them when its store is built
      — which `PlatformProvider` does before `App` renders. Forwarded through `services.view` they were
      `undefined?.decorate(…)`, answering with a no-op unsubscribe for ever: nothing a module asked to
      draw was drawn, and this agent's pointer was never reported. So they land in the shared registry,
      where there is nothing to be early for.

      `frame` and `apply` genuinely need the component — the router, the DOM, the shell's insets — so
      they forward, and degrade honestly: a frame with an empty path, and an `apply` that does nothing.
      A module calls those later, in response to something, rather than at construction.
    */
    view: {
      onPointer: addLivePointerListener,
      decorate: addLiveMarks,
      frame: () => services.view?.frame() ?? { path: '' },
      apply: (frame) => services.view?.apply(frame),
    },

    // A stable function that forwards, so a module capturing the port at construction still reaches
    // the real one once it exists.
    ephemeral: (handle) => services.ephemeral?.(handle) ?? null,

    media: {
      getUserMedia: (constraints) => {
        const devices = globalThis.navigator?.mediaDevices;
        if (!devices) return Promise.reject(new Error('media: this host has no media devices'));
        return devices.getUserMedia(constraints);
      },
      getDisplayMedia: (constraints) => {
        const devices = globalThis.navigator?.mediaDevices;
        if (!devices?.getDisplayMedia) return Promise.reject(new Error('media: this host cannot share a screen'));
        return devices.getDisplayMedia(constraints);
      },
      /*
        `[]` rather than a rejection, on every path that cannot answer.

        A machine with no media devices, a browser that has not been given permission, and a host
        with no `navigator` are all states a chooser has to draw something sensible for — "no
        microphones found" — and an error would turn each of them into a fault report. The two calls
        above reject because *asking for a device and not getting one* is a failure; asking what
        there is and being told nothing is not.

        Narrowed to inputs, and to the four fields a chooser reads. `MediaDeviceInfo` also carries
        `toJSON` and, on outputs, a routing id that nothing here uses — passing the browser's object
        through would put a wider surface in front of every module than the kernel means to offer.
      */
      enumerateDevices: async () => {
        const devices = globalThis.navigator?.mediaDevices;
        if (!devices?.enumerateDevices) return [];
        try {
          const found = await devices.enumerateDevices();
          return found
            .filter((device) => device.kind === 'audioinput' || device.kind === 'videoinput')
            .map((device) => ({
              deviceId: device.deviceId,
              kind: device.kind as 'audioinput' | 'videoinput',
              label: device.label,
              groupId: device.groupId,
            }));
        } catch {
          return [];
        }
      },
      /*
        A no-op unsubscribe where the host cannot report changes, so a caller's teardown is the same
        shape either way and nothing has to test whether it got a real subscription.
      */
      onDevicesChanged: (listener) => {
        const devices = globalThis.navigator?.mediaDevices;
        if (!devices?.addEventListener) return () => {};
        devices.addEventListener('devicechange', listener);
        return () => devices.removeEventListener('devicechange', listener);
      },
      publish: (stream) => {
        publishedMedia = stream;
        for (const listener of mediaListeners) listener(stream);
      },
      input: mediaInput,
    },

    peerConnection: {
      create: (configuration) => {
        if (typeof RTCPeerConnection === 'undefined') throw new Error('peerConnection: this host has no WebRTC');
        return new RTCPeerConnection(configuration);
      },
    },

    // Present whatever backend is connected, like transcription below: `available` is how the call
    // module asks whether to use the backend's session or run its own mesh.
    call: {
      available: () => services.call?.available() ?? false,
      session: (callId, request) => {
        const call = services.call;
        if (!call) return Promise.reject(new Error('call: this host cannot run a call'));
        return call.session(callId, request);
      },
      // A call's policy is read when a call starts, or a settings page opens — never for the first
      // screen, so at cold boot it waits until that screen is up. See `shared/firstScreen.ts`.
      config: async () => {
        await framework.firstScreen?.whenOpen();
        const call = services.call;
        if (!call) throw new Error('call: this host cannot read a call policy');
        return call.config();
      },
      setConfig: (config) => {
        const call = services.call;
        if (!call) return Promise.reject(new Error('call: this host cannot store a call policy'));
        return call.setConfig(config);
      },
      configurable: () => services.call?.configurable() ?? false,
    },

    // The wrapper is always present so late binding works; `available` is how a module asks whether
    // there is anything behind it.
    transcription: {
      available: () => services.transcription !== undefined && (services.transcription.available?.() ?? true),
      models: async () => (await services.transcription?.models()) ?? [],
      open: async (modelId, onText) => {
        const port = services.transcription;
        if (!port) throw new Error('transcription: this backend cannot transcribe');
        return port.open(modelId, onText);
      },
      setup: async () => (await services.transcription?.setup?.()) ?? null,
      connectFound: async () => {
        const port = services.transcription;
        if (!port?.connectFound) throw new Error('transcription: this backend cannot set transcription up');
        return port.connectFound();
      },
    },

    languageModel: {
      available: async () => (await services.languageModel?.available()) ?? false,
      prompt: async (system, input) => {
        const port = services.languageModel;
        if (!port) throw new Error('languageModel: this backend has no language model');
        return port.prompt(system, input);
      },
    },

    // Binds the dataset as well as forwarding, so a module never handles a dataset handle. Resolved
    // per call rather than captured: a module store outlives a space switch.
    interpretation: {
      // The store's answer first, the port's second, and "a port exists" last — the last of the three
      // is what used to run, and it is true on every node including one that has never heard of the
      // feature.
      available: () =>
        services.interpretationAvailable?.() ??
        services.interpretation?.available?.() ??
        services.interpretation !== undefined,
      autoEnabled: (collectionId) => services.autoInterpretEnabled?.(collectionId) ?? false,
      setAuto: async (collectionId, on) => {
        const set = services.setAutoInterpret;
        if (!set) throw new Error('interpretation: this host cannot record a call’s interpretation settings');
        await set(collectionId, on);
      },
      targets: (collectionId) => services.interpretationTargets?.(collectionId) ?? [],
      targetsLoaded: () => services.interpretationTargetsLoaded?.() ?? true,
      setTarget: async (collectionId, entity, on) => {
        const set = services.setInterpretationTarget;
        if (!set) throw new Error('interpretation: this host cannot record a call’s interpretation targets');
        await set(collectionId, entity, on);
      },
      runOnCollection: async (collectionId) => {
        const run = services.interpretCollection;
        if (!run) throw new Error('interpretation: this backend cannot interpret');
        return run(collectionId);
      },
      // A named dataset that cannot be resolved refuses, as every targeted write does: registering the
      // watch in whichever space is on screen would interpret a call into a dataset that does not
      // hold it.
      watchCollection: async (collectionId, target) => {
        const start = services.watchCollection;
        if (!start) throw new Error('interpretation: this backend cannot run a standing watch');
        const dataset = targeted(target);
        if (!dataset) throw new Error('interpretation: the call’s space is not open on this node');
        return start(collectionId, dataset);
      },
      unwatchCollection: async (collectionId, target) => {
        const dataset = targeted(target);
        if (!dataset) return;
        await services.unwatchCollection?.(collectionId, dataset);
      },
      // What follows a pass: whatever host policy follows from the collection's new contents.
      // Best-effort — a board that could not be made is not a failed extraction.
      //
      // Coalesced per collection: a pass settling, a collection being adopted and an extraction
      // finishing all ask at once when a call opens, and each run reads the collection to see
      // whether it holds a task. A call made while one runs is answered by one more run after it,
      // never by the run already going, which may have read the collection from before the change
      // the caller is reporting.
      passSettled: (collectionId) =>
        settling(collectionId, async () => {
          try {
            await services.ensureBoardFor?.(collectionId);
          } catch (error) {
            console.warn('moduleHostServices: could not act on a settled pass', error);
          }
        }),
      activity: () => services.interpretationActivity?.() ?? [],
      proposalsRevision: () => services.interpretationProposalsRevision?.() ?? 0,
      proposals: async (target, collection) => {
        const dataset = targeted(target);
        if (!dataset || !services.interpretation) return [];
        if (collection && services.proposalsForCollection) return services.proposalsForCollection(dataset, collection);
        return services.interpretation.proposals(dataset);
      },
      /*
        The one way a module keeps a suggestion. A staged state that asks for agreement is not kept: the
        move is asked for, as the person pressing Keep, and the staged value dropped once the ask has
        answered (`keepWithAgreement`). This is the only guard there is on a backend whose accept
        commits the staged values itself, without asking the write check every other write goes
        through — and it covers only this app's Keep, which is as far as a rule kept by members'
        software reaches.
      */
      accept: async (id, property, target) => {
        const dataset = targeted(target);
        if (!dataset || !services.interpretation) return false;
        /*
          Names the model staged for a relation of members are settled first: dropped from what is
          kept, and the members they stand for written after it. A suggestion about nothing else has
          nothing left to keep.
        */
        const settled = await services.settleNamedPeople?.(dataset, id, property, services.interpretation);
        if (settled?.only) {
          await settled.after();
          return true;
        }
        const kept = await services.keepWithAgreement?.(dataset, id, property, services.interpretation);
        const done = kept ?? (await services.interpretation.accept(dataset, id, property));
        if (done) await settled?.after();
        return done;
      },
      reject: async (id, property, target) => {
        const dataset = targeted(target);
        if (!dataset || !services.interpretation) return false;
        return services.interpretation.reject(dataset, id, property);
      },
      connections: async (id, target) => {
        const dataset = targeted(target);
        if (!dataset || !services.interpretation?.connections) return null;
        return services.interpretation.connections(dataset, id);
      },
    },
    // `secrets` is built per module by the registry, which knows the module's group.

    // The app's own registry, the one `clockStore` and the globe read, so a name is one clock to all
    // of them. Nothing to bind late: a clock needs no store and no backend.
    clocks: {
      clock: (id) => appClocks().get(id),
    },

    // The store block saves upload file-format fields to, so a file a module stores reads back the
    // way an uploaded image does. With no store registered the bytes stay inline as a data URI, which
    // is what the block save path does in the same case.
    files: {
      store: async (file, target) => {
        const store = getFileStore();
        if (!store) return `data:${file.mimeType};base64,${file.dataBase64}`;
        const dataset = targeted(target);
        if (!dataset) throw new Error('files: no dataset to store the file in');
        return store.store(dataset, { data_base64: file.dataBase64, file_type: file.mimeType, name: file.name });
      },
      fetch: async (address, target) => {
        const inline = /^data:([^;,]+)?(?:;[^,]*)?;base64,(.*)$/s.exec(address);
        if (inline) return { mimeType: inline[1] ?? 'application/octet-stream', dataBase64: inline[2] };
        const store = getFileStore();
        const dataset = targeted(target);
        if (!store || !dataset) return null;
        const found = await store.fetch(dataset, address).catch(() => null);
        return found ? { dataBase64: found.data_base64, mimeType: found.file_type, name: found.name } : null;
      },
    },
  };

  /*
    Created on the first call, with the host's own signal, so it lives in the same reactive graph as
    the effects that will read it through the closures below.
  */
  if (!readServicesRevision) {
    const [revision, setRevision] = framework.signal(0);
    let count = 0;
    readServicesRevision = () => void revision();
    bumpServicesRevision = () => setRevision(++count);
  }

  return {
    signal: framework.signal,
    effect: framework.effect,
    // Placeholders the registry replaces per module; present so a store built straight from this bag
    // — a test — has the markers to hand.
    state: ((accessor: unknown, _doc: string) => (typeof accessor === 'function' ? accessor : () => accessor)) as never,
    action: ((fn: unknown) => fn) as never,

    dataset: tracked(() => services.dataset?.() ?? null),
    datasetUri: tracked(() => services.datasetUri?.() ?? null),
    spaceRoot: tracked(() => services.spaceRoot?.() ?? ''),
    callOnScreen: tracked(() => services.callOnScreen?.() ?? null),
    showCallOnScreen: (recordId, datasetUri) => services.showCallOnScreen?.(recordId, datasetUri),
    callPageOnScreen: tracked(() => services.callPageOnScreen?.() ?? null),
    showCallPage: (recordId, datasetUri) => services.showCallPage?.(recordId, datasetUri),
    showPart: (part) => services.showPart?.(part) ?? false,
    datasetRefKey: tracked(() => services.datasetRefKey?.() ?? ''),
    selfId: tracked(() => services.selfId?.() ?? null),
    // A host that knows only this device still answers: the list starts with `selfId`.
    selfIds: tracked(() => services.selfIds?.() ?? [services.selfId?.()].filter((id): id is string => !!id)),
    notify: (tone, message, options) => services.notify?.(tone, message, options),
    datasets: {
      get: (uri) => services.datasets?.get(uri),
      open: (uri) => services.datasets?.open(uri),
      openRef: (ref) => services.datasets?.openRef(ref),
      onRemoved: (cb) => services.datasets?.onRemoved?.(cb) ?? (() => {}),
    },
    firstScreen: framework.firstScreen
      ? {
          waiting: () => framework.firstScreen?.waiting(),
          answered: () => framework.firstScreen?.answered(),
          held: () => framework.firstScreen?.open() === false,
        }
      : undefined,
    identities: {
      get: (agentId) => services.identities?.get(agentId),
      fetch: (agentId) => services.identities?.fetch(agentId),
    },
    saveFile: async (file) => (services.saveFile ? services.saveFile(file) : 'cancelled'),
    // Forwarded like the rest: the runner needs the session and the datasets, bound after stores mount.
    operations: {
      run: async (name, args, target) => {
        if (!services.runOperation) throw new Error(`Cannot run ${name} yet: the host is still starting`);
        return services.runOperation(name, args, target);
      },
    },

    kernels,
  };
}

/** Who published the media stream other modules hear, or null. For the settings screen and tests. */
export function mediaPublisher(): string | null {
  return publishedBy;
}

/** The stream some module is capturing, or null — the non-reactive read, for host code. */
export function publishedMediaInput(): MediaStream | null {
  return publishedMedia;
}

/** Record who is publishing, so a second publisher can be reported. Called by the registry's media wrapper. */
export function notePublisher(moduleId: string, stream: MediaStream | null): void {
  if (stream && publishedBy && publishedBy !== moduleId) {
    console.warn(`media: "${moduleId}" is publishing audio while "${publishedBy}" already was; the newer stream wins`);
  }
  publishedBy = stream ? moduleId : publishedBy === moduleId ? null : publishedBy;
}
