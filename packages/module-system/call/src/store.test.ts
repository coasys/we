/**
 * The stage — what the call asks the host for, and how the tiles pack once it gets it.
 *
 * Tested against `signal` alone, with no transport and no presence, because that is the degradation
 * mode the contract promises and it is also the only part of this file that needs a browser. What is
 * checked here is the arithmetic: how a placement resolves, the three keys the host reads off it, and
 * the packing rule that makes "one participant never scrolls" true by construction rather than by
 * inspection.
 */
import {
  createHeartbeatPresence,
  createInMemoryEphemeralPort,
  InMemoryBus,
  type PresenceSource,
} from '@we/backend-shared';
import { markAction, markState, storeSurface } from '@we/module-shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { callModule } from './index';
import { parseCallMessage } from './protocol';
import { createCallStore, ROOM_UNREACHABLE, STAGE_CONTROLS_PX, STAGE_GAP_PX, STAGE_PADDING_PX } from './store';

/**
 * The reactivity a host lends a module, reduced to the smallest thing that satisfies it.
 *
 * `state` and `action` are the real markers rather than identity functions, so the surface a
 * template sees can be asserted on the same store the arithmetic is. No kernels: the contract's
 * degradation mode is a host that lends none, and this store must still answer every geometry
 * question below.
 */
function makeStore() {
  const signal = <T>(initial: T): [() => T, (next: T) => void] => {
    let value = initial;
    return [() => value, (next: T) => (value = next)];
  };
  return createCallStore({
    signal,
    state: markState,
    action: markAction,
    selfIds: () => [],
    kernels: {},
  }) as ReturnType<typeof createCallStore> & Record<string, () => unknown>;
}

/**
 * Signals and effects with dependency tracking — the part of Solid's `createSignal`/`createEffect`
 * a store's correctness depends on, and nothing more.
 *
 * An effect subscribes to exactly the signals it read on its last run, so a read skipped by an early
 * return is not a dependency; a write re-runs only the effects that read the signal, and only when
 * the value changed (`===`, Solid's default). Writes made while effects are running are queued and
 * flushed after them, as Solid batches.
 */
function trackingReactivity() {
  type Runner = { run: () => void; deps: Set<Set<Runner>> };
  let running: Runner | null = null;
  const queue = new Set<Runner>();
  let flushing = false;
  const flush = () => {
    if (flushing) return;
    flushing = true;
    try {
      while (queue.size) {
        const [next] = queue;
        queue.delete(next!);
        next!.run();
      }
    } finally {
      flushing = false;
    }
  };
  const signal = <T>(initial: T): [() => T, (next: T) => void] => {
    let value = initial;
    const subscribers = new Set<Runner>();
    return [
      () => {
        if (running) {
          subscribers.add(running);
          running.deps.add(subscribers);
        }
        return value;
      },
      (next: T) => {
        if (next === value) return;
        value = next;
        for (const runner of subscribers) queue.add(runner);
        flush();
      },
    ];
  };
  const effect = (fn: () => void) => {
    const runner: Runner = {
      deps: new Set(),
      run: () => {
        for (const subscribers of runner.deps) subscribers.delete(runner);
        runner.deps.clear();
        const outer = running;
        running = runner;
        try {
          fn();
        } finally {
          running = outer;
        }
      },
    };
    runner.run();
  };
  return { signal, effect };
}

/**
 * A `MediaStream` a media controller can drive, for a harness whose `media` kernel answers.
 *
 * The test-setup stub covers what the *mesh* constructs; the controller also reads tracks by kind,
 * flips `enabled` and stops them, and the tile logic asks a video track whether it is live.
 */
function fakeMicStream() {
  // `addEventListener` because a real track has one and the controller now watches for a device
  // being unplugged mid-call — see `watchForLoss` in media.ts. A fake without it threw on join.
  const tracks = [{ kind: 'audio', enabled: true, readyState: 'live', stop() {}, addEventListener() {} }];
  return {
    getTracks: () => [...tracks],
    getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'),
    getVideoTracks: () => tracks.filter((t) => t.kind === 'video'),
    addTrack: () => {},
    removeTrack: () => {},
  } as unknown as MediaStream;
}

describe('what the call still decides about its own video', () => {
  it('hides only the tiles, and never the panel that holds the controls', () => {
    // The "Video" line used to toggle the whole stage — which took mute and Leave with it while the
    // call kept running. The pictures are what is put away; the panel and its controls stay.
    const store = makeStore();
    store.openStage();
    expect(store.stageOpen()).toBe(true);
    expect(store.tilesHidden()).toBe(false);

    store.toggleStage();
    expect(store.tilesHidden()).toBe(true);
    // The stage, and so the bar inside it, never went anywhere.
    expect(store.stageOpen()).toBe(true);

    store.toggleStage();
    expect(store.tilesHidden()).toBe(false);
    expect(store.stageOpen()).toBe(true);
  });

  it('asks for no room until it is opened', () => {
    // A call you have just joined must not shrink the app on its own. Openness is the panel's own
    // `open` key — the module owns it, because whether the stage is up is a fact about the call —
    // and the bid it makes when it does open is a floating card, which takes nothing from the content.
    const store = makeStore();
    expect(store.stageOpen()).toBe(false);
    expect(store.stageBid().float).toBe(true);
  });

  it('opens on the panel declaration’s show, and stays open on a second press', () => {
    // `show` is how a template's `meta.panels` entry opens a module-owned panel — the host cannot
    // set a flag it does not hold. Idempotent, like `goToCall`'s use of the same setter.
    const store = makeStore();
    store.openStage();
    expect(store.stageOpen()).toBe(true);
    store.openStage();
    expect(store.stageOpen()).toBe(true);
    store.closeStage();
    expect(store.stageOpen()).toBe(false);
  });

  it('steps the floating stage aside only while a page is drawing the stage part', () => {
    /*
      The host calls `stageDrawn` as the `stage` part is placed on a page and `stageUndrawn` as it is taken
      down (the part's `whileShown`). A call page in its canvas view does not place the part, so the floating
      stage is up there: one copy of the video, in whichever place is drawing it.
    */
    const store = makeStore();
    store.openStage();
    expect(store.stageOpen()).toBe(true);
    expect(store.stageOnPage()).toBe(false);

    store.stageDrawn();
    expect(store.stageOnPage()).toBe(true);
    expect(store.stageOpen()).toBe(false);

    // Counted: a second drawing keeps it closed until both are gone.
    store.stageDrawn();
    store.stageUndrawn();
    expect(store.stageOpen()).toBe(false);
    store.stageUndrawn();
    expect(store.stageOpen()).toBe(true);

    // A stray hide never takes the count below nothing.
    store.stageUndrawn();
    store.stageDrawn();
    expect(store.stageOpen()).toBe(false);
  });

  it('re-asks the host for the stage on every way back to it, even while already open', () => {
    /*
      `stageReveal` is the panel declaration's `reveal` key: a counter the host watches, because
      "still open" is no change at all and cannot carry "bring it forward". Closing the panel's own
      flag is the one way that does not ask — it is how you leave the stage, not how you reach it.
    */
    const store = makeStore();
    const before = store.stageReveal() as number;

    store.openStage();
    expect(store.stageReveal()).toBeGreaterThan(before);

    // Asked for again while open — a folded or out-of-sight stage is the case this exists for.
    const opened = store.stageReveal() as number;
    store.openStage();
    expect(store.stageReveal()).toBeGreaterThan(opened);

    store.closeStage();
    expect(store.stageReveal() as number).toBe(store.stageReveal() as number);
  });

  it('always overlays, and leaves everything else about the panel to the host', () => {
    // The module's whole statement about layout, and it is now one sentence: a card, floating, on
    // the right edge, when it opens — not the bottom, where a floating card covers the Feed's
    // message box. Position, size, whether it displaces content and whether it covers the screen
    // are all the host's, on the panel's own titlebar.
    const store = makeStore();
    store.toggleStage();

    expect(store.stageBid()).toMatchObject({ edge: 'right', size: 'sm', float: true });
  });

  it('no longer offers a placement, a size, or a full screen', () => {
    // The four edges became eight snap targets any panel can use, the three size presets became a
    // drag, and full screen became a button on the panel's own titlebar. Asserted so that
    // reintroducing any of them here is a deliberate decision rather than a reflex.
    const store = makeStore() as unknown as Record<string, unknown>;
    expect(store.placementOptions).toBeUndefined();
    expect(store.setPlacement).toBeUndefined();
    expect(store.setDockSize).toBeUndefined();
    expect(store.dockSizeOptions).toBeUndefined();
    expect(store.cycleStage).toBeUndefined();
    expect(store.toggleFullscreen).toBeUndefined();
    expect(store.stageFull).toBeUndefined();
    // The bar used to swap ends to dodge a top-docked stage. It cannot know where the stage is now.
    expect(store.barAtBottom).toBeUndefined();
    // And the four dock keys folded into one bid — the edge doubling as "is it placed" was the
    // shape that hid the stage from a freshly started call.
    expect(store.dockEdge).toBeUndefined();
    expect(store.dockSize).toBeUndefined();
    expect(store.dockFloat).toBeUndefined();
    expect(store.dockAspect).toBeUndefined();
  });
});

/**
 * What a space template may read and call — the marked members — against what stays the module's.
 *
 * The default is private, so a member left unmarked is invisible to a template rather than exposed
 * to it. What is asserted here is the *boundary*: the call's domain is public, every key an
 * existing template already spells as `modules.call.<key>` is public, and the stage's plumbing is
 * not — a template opens the stage by declaring the panel, never by calling into its geometry.
 */
describe('what a template may reach', () => {
  const surface = storeSurface(makeStore());

  it('publishes the call’s state and actions, each with a sentence', () => {
    const states = [
      'callId',
      'callRecordId',
      'liveCalls',
      'tiles',
      'tileStates',
      'media',
      'problem',
      'active',
      'elsewhere',
      'callSpace',
      'canCall',
      'ongoing',
      'focusedId',
      'solo',
      'arrangement',
    ];
    const actions = [
      'returnToCall',
      'goToCall',
      'startCall',
      'continueCall',
      'joinCall',
      'attachAnchor',
      'joinAnchoredCall',
      'leave',
      'toggleAudio',
      'toggleVideo',
      'toggleScreenShare',
      'focusTile',
      'toggleSolo',
      'setArrangement',
      'dismissProblem',
      'reconnectPeer',
    ];
    for (const name of states) expect(surface[name]?.kind, name).toBe('state');
    for (const name of actions) expect(surface[name]?.kind, name).toBe('action');
    for (const [name, member] of Object.entries(surface)) expect(member.doc.length, name).toBeGreaterThan(0);
  });

  it('keeps the panel’s plumbing to itself', () => {
    // Read by the panel declaration and this module's own chrome, which sees everything. What the
    // `stage` and `tile` parts read is public instead (see the next test): a template places them.
    for (const name of [
      'stageBid',
      'stageOpen',
      'stageReveal',
      'openStage',
      'closeStage',
      'localAudio',
      'settingsOpen',
      'toggleCallSettings',
      'closeCallSettings',
    ]) {
      expect(surface[name], name).toBeUndefined();
    }
  });

  it('publishes every member its published parts read, so a part placed on a page draws whole', () => {
    // A part a template places renders with the template's reach. An unmarked member reads as
    // missing there: the call's own page drew an empty stage while the dock drew the same node whole.
    // The test people are the one exception: dev builds only, and never a template's.
    const devOnly = new Set(['fakePeerCount', 'addFakePeer', 'removeFakePeer']);
    for (const [id, part] of Object.entries(callModule.contributes?.parts ?? {})) {
      const reads = new Set([...JSON.stringify(part).matchAll(/modules\.call\.([A-Za-z]+)/g)].map((m) => m[1]!));
      for (const name of reads) if (!devOnly.has(name)) expect(surface[name], `${id} reads ${name}`).toBeDefined();
    }
  });
});

describe('tile packing', () => {
  it('no longer decides its own columns', () => {
    // The columns used to come from the head count alone, with the panel's shape — the one thing the
    // user controls directly — not an input at all. `Grid`'s `childAspect` solves it against the
    // measured box and reports back; this module reads the answer rather than guessing it.
    const store = makeStore();

    expect(store.stageStyle).toBeUndefined();
    expect(store.arrangement()).toEqual({ columns: 1, rows: 1 });
  });

  it('takes the arrangement the stage settled on', () => {
    const store = makeStore();
    store.setArrangement({ columns: 3, rows: 2 });
    expect(store.arrangement()).toEqual({ columns: 3, rows: 2 });
  });

  it('fits each picture to its cell by measuring the cell', () => {
    // `container-type: size` on the cell is what `100cqh` measures, and it is unconditional now: the
    // one shape it would have collapsed — a row sized from the column width — is no longer reachable.
    expect(makeStore().pictureStyle().width).toContain('cqh');
  });

  it('places nobody when nobody is in the call', () => {
    expect(makeStore().tileCells()).toEqual([]);
  });

  it('publishes its own padding and gaps with the shape it wants', () => {
    // The host solves `(width - insetX) / ratio + insetY` for "fit to content", so the insets are
    // what stop the answer coming out short — which the tiles then answered by shrinking to the
    // height and leaving a gap down each side, a fit that looked wrong in the other axis.
    const aspect = makeStore().stageBid().aspect!;

    expect(aspect.ratio).toBeCloseTo(16 / 9);
    expect(aspect.insetX).toBe(STAGE_PADDING_PX * 2);
    // The controls ride inside the panel now, under the tiles — "fit to content" has to cover them
    // too, or the answer the host lands on squeezes the pictures by the bar's height.
    expect(aspect.insetY).toBe(STAGE_PADDING_PX * 2 + STAGE_CONTROLS_PX);
  });

  it('reserves the status line and its gap in the height it asks for', () => {
    /*
      The controls column is two things, not one: the bar's 56px, and the `call-status` slot above
      it, which opens a *second* `gap: '300'` the moment anything is contributed — the wheel
      indicator, a problem line. A reserve that counted only the bar came out ~50px short exactly
      then, and "fit to content" clipped the controls it was sizing for. The ~2px is the honest
      remainder: text metrics the layout rounds up.
    */
    expect(STAGE_CONTROLS_PX).toBe(STAGE_GAP_PX + 56 + STAGE_GAP_PX + 36 + 2);
  });

  it('fits to the arrangement it is in, rather than solving a new one', () => {
    // With the width fixed, any column count can be made to fit perfectly — so a "fit" that
    // re-solved could rearrange the call under a click that only asked to remove the empty band.
    const store = makeStore();
    store.setArrangement({ columns: 3, rows: 2 });
    const aspect = store.stageBid().aspect!;

    expect(aspect.ratio).toBeCloseTo((3 * 16) / (2 * 9));
    expect(aspect.insetX).toBe(STAGE_PADDING_PX * 2 + 2 * STAGE_GAP_PX);
    expect(aspect.insetY).toBe(STAGE_PADDING_PX * 2 + 1 * STAGE_GAP_PX + STAGE_CONTROLS_PX);
  });
});

describe('focus', () => {
  it('starts unfocused, which is what an even grid means', () => {
    expect(makeStore().focusedId()).toBeNull();
  });

  it('is a no-op for a participant who is not there', () => {
    // Reachable only through a stale click, and the honest result is nothing rather than a stage
    // spotlighting an id no tile matches.
    const store = makeStore();
    store.focusTile('nobody');
    expect(store.tileCells()).toEqual([]);
  });
});

describe('transport and device lifetime', () => {
  /**
   * Two leaks with the same shape: something acquired on join that nothing gave back.
   *
   * `EphemeralScope` is refcounted, so ten joins left ten refs outstanding and the backend's signal
   * handler for that dataset was never removed. And with no teardown in the module contract,
   * unregistering during a call — which a hot reload does — dropped the only reference to the live
   * peer connections and the media stream, leaving the camera on with nothing able to close it.
   */
  function callable(
    options: {
      unicast?: string;
      personal?: boolean;
      /** What the machine has to capture with, for a test about choosing between them. */
      devices?: { deviceId: string; kind: 'audioinput' | 'videoinput'; label: string; groupId: string }[];
      /** Makes the session the host hands over for each call, as the AD4M host does; its arguments land in `backendArgs`. */
      backend?: () => unknown;
      /**
       * Signals and effects that track what they read, as the host's Solid ones do, with presence a
       * signal too — instead of effects re-run by hand on every roster change. For a test about which
       * effect re-runs *when*: re-running everything by hand cannot tell an effect that subscribed to
       * presence from one that did not.
       */
      reactive?: boolean;
      /** What the machine answers when asked for devices; by default, a microphone every time. */
      getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
      /** What the machine answers when asked for a screen; by default, a refusal. */
      getDisplayMedia?: () => Promise<MediaStream>;
      /** A real presence source in place of the roster set by hand; `refresh` says it changed. */
      presence?: PresenceSource;
    } = {},
  ) {
    const tracked = options.reactive ? trackingReactivity() : null;
    const signal =
      tracked?.signal ??
      (<T>(initial: T): [() => T, (next: T) => void] => {
        let value = initial;
        return [() => value, (next: T) => (value = next)];
      });
    const [rosterVersion, setRosterVersion] = tracked ? tracked.signal(0) : [() => 0, () => {}];

    let disposed = 0;
    /** Everything the store put on the signalling channel, so the warm-up send can be asserted on. */
    const published: unknown[] = [];
    const scope = {
      capabilities: {
        unicast: options.unicast ?? 'emulated',
        broadcast: true,
        coalesce: true,
        confidential: false,
      },
      channel: () => ({ publish: (payload: unknown) => void published.push(payload), onMessage: () => () => {} }),
      dispose: () => (disposed += 1),
    };

    /** Every fake connection the mesh built, so a test can drive one's state. */
    const connections: {
      connectionState: RTCPeerConnectionState;
      onconnectionstatechange: (() => void) | null;
    }[] = [];

    /**
     * Who presence says is in the call.
     *
     * A connection exists per *peer*, so nothing about a peer connection can be asserted on until
     * somebody else is in the room: with an empty roster the mesh is built and then has nothing to
     * build a connection for. `joinedBy` below fills this in and re-runs the reconcile effect, which
     * is what a heartbeat would have done.
     */
    let roster: {
      agentId: string;
      liveness?: string;
      activities: ({ type: string; id: string } & Record<string, unknown>)[];
    }[] = [];
    /** Every call activity this store published, in order. */
    const activities: Record<string, unknown>[] = [];
    /** Every call activity this store took out of presence, as `[type, id]`. */
    const cleared: unknown[][] = [];

    const disposers: Array<() => void> = [];
    let created = 0;
    /** What each record write was asked for — the entity, the fields, and where it hangs. */
    const createdWith: unknown[][] = [];
    // The host's removal channel — see `ModuleDatasetAccess.onRemoved`. Held so a test can fire it.
    let notifyRemoved: ((uri: string) => void) | null = null;
    /*
      `signal` here is a plain closure with no subscribers, so nothing re-runs on its own. The
      effects are kept and re-run by hand instead, which is enough for what is being asserted: an
      effect that reads a value and acts on it does the same thing whether a framework or a test
      decided it was time to look again.
    */
    const effects: Array<() => void> = [];
    /** Presence changed: re-run every effect by hand, or, when tracked, tell whoever subscribed. */
    const refresh = () => {
      if (tracked) setRosterVersion(rosterVersion() + 1);
      else for (const run of effects) run();
    };
    let me: string | null = 'did:test:me';
    /*
      What the store told the `media` kernel it is capturing, in order. The microphone the controller
      acquires is the one stream a listening module ever hears, so a join must publish it and a leave
      must publish `null` — the contract `audioSource` used to meet by string key.
    */
    const publishedMedia: (MediaStream | null)[] = [];
    const mic = fakeMicStream();
    const backendArgs: unknown[][] = [];
    /** What the store asked the host to name in the address, as `[record, space]`. */
    const shown: unknown[][] = [];
    const store = createCallStore({
      signal,
      state: markState,
      action: markAction,
      effect: (fn: () => void) => {
        if (tracked) return tracked.effect(fn);
        effects.push(fn);
        fn();
      },
      dataset: () => ({ id: 'ds' }),
      datasetUri: () => 'inmemory://ds',
      showCallOnScreen: (...args: unknown[]) => void shown.push(args),
      datasets: {
        get: () => undefined,
        open: () => {},
        openRef: () => {},
        onRemoved: (cb: (uri: string) => void) => {
          notifyRemoved = cb;
          return () => {
            notifyRemoved = null;
          };
        },
      },
      selfId: () => me,
      onDispose: (fn: () => void) => disposers.push(fn),
      // Exactly the kernels the manifest names, as the host would hand them over.
      kernels: {
        ephemeral: () => (options.personal ? null : scope),
        presence: {
          peers: () => (rosterVersion(), options.presence?.peers() ?? roster),
          setActivity: (activity: Record<string, unknown>) => {
            activities.push(activity);
            options.presence?.setActivity(activity as never);
          },
          clearActivity: (type: string, id?: string) => {
            cleared.push([type, id]);
            options.presence?.clearActivity(type, id);
          },
        },
        records: {
          create: async (...args: unknown[]) => {
            createdWith.push(args);
            return `rec-${++created}`;
          },
        },
        peerConnection: {
          create: () => {
            /*
              Enough of a connection for the mesh to set one up without complaining.

              It used to be `{}`, which was fine only because no test here ever put a second person
              in the call — so nothing was ever built. The mesh reports a failed `addTransceiver`
              rather than throwing, so an empty object does not fail a test; it just fills the run
              with errors about a connection the test never meant to exercise. Negotiation itself is
              `mesh.test.ts`'s subject, against a fake that models the state machine.
            */
            /*
              Held, and its state settable, so a test can say "this pair dropped".

              The mesh assigns `onconnectionstatechange` and reads `connectionState` off the object,
              exactly as a browser would drive it — so firing the handler by hand is the whole of
              modelling a connection that came up and went away, without this file growing a second
              copy of `mesh.test.ts`'s state machine.
            */
            const pc = {
              addTransceiver: () => ({ sender: { replaceTrack: async () => {} } }),
              close: () => {},
              connectionState: 'new' as RTCPeerConnectionState,
              onconnectionstatechange: null as (() => void) | null,
            };
            connections.push(pc);
            return pc as unknown as RTCPeerConnection;
          },
        },
        media: {
          getUserMedia: options.getUserMedia ?? (async () => mic),
          getDisplayMedia:
            options.getDisplayMedia ??
            (async () => {
              throw new Error('no screen here');
            }),
          publish: (stream: MediaStream | null) => void publishedMedia.push(stream),
          input: () => publishedMedia.at(-1) ?? null,
          // A machine with nothing to choose between, which is one of the ordinary states the
          // kernel promises to answer rather than fail for. Tests that care supply their own.
          enumerateDevices: async () => options.devices ?? [],
          onDevicesChanged: () => () => {},
        },
        // Always present, as the host's is: it says whether the backend can run a session, and a test
        // that supplies none gets a backend that cannot — so the call runs on the module's own mesh.
        call: {
          available: () => Boolean(options.backend),
          session: async (...args: unknown[]) => {
            if (!options.backend) throw new Error('this backend cannot run a call');
            backendArgs.push(args);
            return options.backend() as never;
          },
          // A refused room carries its code as `refusal`, where the AD4M port reads it off the RPC error.
          roomRefusal: (error: unknown) => (error as { refusal?: string } | null)?.refusal ?? null,
          config: async () => ({}),
          setConfig: async () => true,
          configurable: () => false,
        },
      },
    } as never) as ReturnType<typeof createCallStore> & Record<string, (...args: unknown[]) => unknown>;

    return {
      store,
      mic,
      backendArgs,
      shown,
      signalling: published,
      published: publishedMedia,
      scopeDisposals: () => disposed,
      recordsCreated: () => created,
      createdWith,
      disposers,
      removeDataset: (uri: string) => notifyRemoved?.(uri),
      activities,
      cleared,
      refresh,
      /** Somebody else joins the call this store is in, and the roster catches up. */
      joinedBy: (agentId: string) => {
        roster = [...roster, { agentId, activities: [{ type: 'call', id: store.callId() ?? '' }] }];
        refresh();
      },
      /** Somebody publishes a call activity for `callId` carrying `fields`, replacing their last one. */
      publishesCall: (agentId: string, callId: string, fields: Record<string, unknown> = {}) => {
        roster = [
          ...roster.filter((peer) => peer.agentId !== agentId),
          { agentId, activities: [{ type: 'call', id: callId, ...fields }] },
        ];
        refresh();
      },
      /** Somebody presses leave: their call activity is cleared, and they go on heartbeating. */
      leaves: (agentId: string) => {
        roster = roster.map((peer) =>
          peer.agentId === agentId ? { ...peer, activities: peer.activities.filter((a) => a.type !== 'call') } : peer,
        );
        refresh();
      },
      /**
       * Somebody stops heartbeating, without ever saying they left.
       *
       * The shape a closed tab, a crash or a tunnel takes: the presence driver keeps their last
       * state — activities and all — and only decays its `liveness`, so their entry goes on
       * asserting "I am in this call" long after they stopped saying so. A clean Leave is the other
       * path and clears the activity outright.
       */
      fadedTo: (agentId: string, liveness: string) => {
        roster = roster.map((peer) => (peer.agentId === agentId ? { ...peer, liveness } : peer));
        refresh();
      },
      /** The pair that was built last reaches a connection state, as the browser would report it. */
      connectionBecomes: (state: RTCPeerConnectionState) => {
        const pc = connections[connections.length - 1];
        if (!pc) throw new Error('no connection was built — put somebody else in the call first');
        pc.connectionState = state;
        pc.onconnectionstatechange?.();
      },
      signOut: () => {
        me = null;
        for (const run of effects) run();
      },
    };
  }

  /*
    A button wired the obvious way — `{ $invoke: 'modules.call.startCall' }`, no args — hands the store
    the click, and the optional first parameter took it for the record the call is about. The write
    then failed at the backend ("invalid type: map, expected a string") and the call never started.
    Placing the start button as a part made it easy to hit, so it is refused where every caller lands.
  */
  it('starts a call about the space when it is handed a click rather than an id', async () => {
    const { store, createdWith } = callable();

    await store.startCall({ type: 'click', detail: 1 });

    expect(createdWith).toHaveLength(1);
    // The space's own call, hanging off nothing — not a call about a record the click stood in for.
    expect(createdWith[0][2]).toEqual({ topLevel: true });
    expect(store.problem()).toBeNull();
  });

  it('shows the video when the call starts', async () => {
    // Nothing did this, so pressing the call button produced a control bar and no picture: the panel
    // is placed only while `stageOpen` is true and nothing set it, so the only routes to a visible
    // stage were controls that read as ways to change something already there.
    const { store } = callable();

    await store.startCall();
    await Promise.resolve();

    expect(store.stageOpen()).toBe(true);
    // Floating, so showing it costs the space behind it nothing — the two questions stay separate.
    expect(store.stageBid().float).toBe(true);
  });

  it('stops showing it when the call ends', async () => {
    // "This call is showing", not a preference that outlives the call it was made in.
    const { store } = callable();

    await store.startCall();
    await Promise.resolve();
    store.leave();

    expect(store.stageOpen()).toBe(false);
  });

  /*
    coasys/we#304. Only picking a call from a list put it in the address, so a call started from a
    button, the rail or the bar left a copied link naming no call. The host owns the address; the
    store says which record, from the one place every way into a call arrives.
  */
  it('asks the host to name the call it started in the address', async () => {
    const { store, shown } = callable();

    await store.startCall();
    await Promise.resolve();

    expect(store.callRecordId()).toBeTruthy();
    expect(shown).toEqual([[store.callRecordId(), 'inmemory://ds']]);
  });

  it('asks the same when joining a call somebody else started', async () => {
    const { store, shown, publishesCall } = callable();
    publishesCall('did:peer', 'call-live', { record: 'rec-live', anchor: { datasetUri: 'inmemory://ds' } });

    await store.joinCall('call-live');
    await Promise.resolve();

    expect(shown).toEqual([['rec-live', 'inmemory://ds']]);
  });

  it('publishes the microphone it opens, and withdraws it when the call ends', async () => {
    /*
      What replaced `audioSource: 'localAudio'`. The transcriber reads `media.input()` and never
      names this module, so the whole handshake is that this store says what it is capturing — once
      when the device arrives, once more with `null` when it is released. Not on every mute: the
      stream object is the same one and a listener that was torn down and rebuilt per mute is the
      churn the `===` dedupe exists to prevent.
    */
    const { store, mic, published } = callable();

    await store.startCall();
    await Promise.resolve();
    // Joined with the microphone off: nothing to hear, so nothing is published — a listener handed
    // the empty stream would build an audio graph from nothing.
    expect(published).toEqual([]);

    // The camera alone still gives a listener nothing to hear.
    await store.toggleVideo();
    expect(published).toEqual([]);

    await store.toggleAudio();
    const opened = published.at(-1) as MediaStream;
    expect(opened.getAudioTracks()).toEqual(mic.getAudioTracks());

    // Muting again keeps the same capture, so nothing new is published.
    await store.toggleAudio();
    expect(published.at(-1)).toBe(opened);

    store.leave();
    expect(published.at(-1)).toBeNull();
  });

  /*
    A phone whose app had no microphone permission joined with neither camera nor microphone, and
    unmuting never brought audio back. The controller now keeps whichever device is granted and asks
    again on unmute; what the store owes on top is saying so, because a missing microphone — unlike
    a missing camera — is invisible to the person it belongs to.
  */
  describe('a microphone that is refused while the camera is granted', () => {
    const cameraOnly = () => {
      let allowAudio = false;
      const camera = { kind: 'video', enabled: true, readyState: 'live', stop() {}, addEventListener() {} };
      const microphone = { kind: 'audio', enabled: true, readyState: 'live', stop() {}, addEventListener() {} };
      const harness = callable({
        getUserMedia: async (constraints) => {
          if (constraints.audio && !allowAudio) throw new Error('NotAllowedError');
          return new MediaStream([(constraints.audio ? microphone : camera) as unknown as MediaStreamTrack]);
        },
      });
      return { ...harness, grant: () => (allowAudio = true) };
    };

    it('joins with both off, asking for neither, so nothing is refused yet', async () => {
      const { store } = cameraOnly();

      await store.startCall();
      await Promise.resolve();

      expect(store.media()).toMatchObject({ audioEnabled: false, videoEnabled: false });
      expect(store.problem()).toBeNull();
    });

    it('says so again when unmuting is refused', async () => {
      const { store } = cameraOnly();
      await store.startCall();
      await Promise.resolve();
      store.dismissProblem();

      await store.toggleAudio();

      expect(store.media().audioEnabled).toBe(false);
      expect(store.problem()).toMatch(/microphone/);
    });

    it('unmutes, and clears the message, once the permission has been granted', async () => {
      const { store, grant, published } = cameraOnly();
      await store.startCall();
      await Promise.resolve();

      grant();
      await store.toggleAudio();

      expect(store.media().audioEnabled).toBe(true);
      expect(store.problem()).toBeNull();
      // The stream with the microphone in it is what the transcriber is handed.
      expect((published.at(-1) as MediaStream | null)?.getAudioTracks()).toHaveLength(1);
    });

    it('says when an unmute used the default for a missing microphone, and clears it once one is chosen', async () => {
      const microphone = { kind: 'audio', enabled: true, readyState: 'live', stop() {}, addEventListener() {} };
      const { store } = callable({
        getUserMedia: async (constraints) => {
          const id = (constraints.audio as MediaTrackConstraints | undefined)?.deviceId as
            { exact?: string } | undefined;
          if (id?.exact === 'mic-gone') throw Object.assign(new Error('gone'), { name: 'OverconstrainedError' });
          return new MediaStream([microphone as unknown as MediaStreamTrack]);
        },
      });
      await store.setDevice('audio', 'mic-gone');
      await store.startCall();
      await Promise.resolve();

      await store.toggleAudio();
      expect(store.media().audioEnabled).toBe(true);
      expect(store.problem()).toMatch(/not connected/);

      await store.setDevice('audio', 'mic-1');
      expect(store.problem()).toBeNull();
    });

    it('does not report an unmute of a call already left against the next call', async () => {
      // The unmute in the first call waits on its permission prompt; the person leaves, joins a
      // second call with a working microphone and mutes it. The first prompt then refuses.
      let refuseFirstUnmute: (() => void) | undefined;
      let microphoneIs: 'refused' | 'prompting' | 'granted' = 'refused';
      const microphone = { kind: 'audio', enabled: true, readyState: 'live', stop() {}, addEventListener() {} };
      const camera = { kind: 'video', enabled: true, readyState: 'live', stop() {}, addEventListener() {} };
      const { store } = callable({
        getUserMedia: async (constraints) => {
          if (constraints.audio && microphoneIs === 'refused') throw new Error('NotAllowedError');
          if (constraints.audio && microphoneIs === 'prompting') {
            await new Promise<void>((resolve) => (refuseFirstUnmute = resolve));
            throw new Error('NotAllowedError');
          }
          return new MediaStream([(constraints.audio ? microphone : camera) as unknown as MediaStreamTrack]);
        },
      });
      await store.startCall();
      await Promise.resolve();
      microphoneIs = 'prompting';
      const firstUnmute = store.toggleAudio();
      await vi.waitFor(() => expect(refuseFirstUnmute).toBeDefined());

      microphoneIs = 'granted';
      store.leave();
      await store.startCall();
      await Promise.resolve();
      // On, then muted again.
      await store.toggleAudio();
      await store.toggleAudio();
      expect(store.media().audioEnabled).toBe(false);
      expect(store.problem()).toBeNull();

      refuseFirstUnmute?.();
      await firstUnmute;

      expect(store.problem()).toBeNull();
    });

    it('does not report a camera refused after its call was left', async () => {
      // The camera-on waits on its permission prompt; the person leaves; the prompt then refuses.
      let refuseCamera: (() => void) | undefined;
      let cameraIs: 'refused' | 'prompting' = 'refused';
      const microphone = { kind: 'audio', enabled: true, readyState: 'live', stop() {}, addEventListener() {} };
      const { store } = callable({
        getUserMedia: async (constraints) => {
          if (constraints.video && cameraIs === 'refused') throw new Error('NotAllowedError');
          if (constraints.video) {
            await new Promise<void>((resolve) => (refuseCamera = resolve));
            throw new Error('NotAllowedError');
          }
          return new MediaStream([microphone as unknown as MediaStreamTrack]);
        },
      });
      await store.startCall();
      await Promise.resolve();
      cameraIs = 'prompting';
      const cameraOn = store.toggleVideo();
      await vi.waitFor(() => expect(refuseCamera).toBeDefined());

      store.leave();
      expect(store.problem()).toBeNull();
      refuseCamera?.();
      await cameraOn;

      expect(store.problem()).toBeNull();
    });
  });

  it('refuses to join on a host that lends no peer connections, and writes nothing', async () => {
    // The manifest requires the kernel, so registration should refuse first; this is the degradation
    // the contract asks for regardless, and it has to land before the record is written.
    const signal = <T>(initial: T): [() => T, (next: T) => void] => {
      let value = initial;
      return [() => value, (next: T) => (value = next)];
    };
    let created = 0;
    const store = createCallStore({
      signal,
      state: markState,
      action: markAction,
      dataset: () => ({ id: 'ds' }),
      datasetUri: () => 'inmemory://ds',
      selfId: () => 'did:test:me',
      kernels: {
        ephemeral: () => ({
          capabilities: { unicast: 'emulated', broadcast: true, coalesce: true, confidential: false },
          channel: () => ({ publish: () => {}, onMessage: () => () => {} }),
          dispose: () => {},
        }),
        presence: { peers: () => [], setActivity: () => {}, clearActivity: () => {} },
        records: { create: async () => `rec-${++created}` },
      },
    } as never) as ReturnType<typeof createCallStore>;

    await store.startCall();
    await Promise.resolve();

    expect(store.active()).toBe(false);
    expect(created).toBe(0);
    expect(store.problem()).toMatch(/connect/i);
  });

  it('writes no call record when the call cannot run', async () => {
    /*
      The record used to be created first and `join` called afterwards, so every refused start left
      a `CollectionBlock` behind for a call that never happened — one per press, all `kind: 'call'`,
      all of them appearing wherever calls are listed with no participants, no transcript and
      nothing to tell them apart from a real call nobody spoke in.

      A personal space is the case that made it constant rather than occasional: a call there can
      never work, so pressing the button was purely a way to litter the space.
    */
    const personal = callable({ personal: true });
    await personal.store.startCall();
    await Promise.resolve();

    expect(personal.recordsCreated()).toBe(0);
    expect(personal.store.callId()).toBeNull();
    expect(personal.store.problem()).toMatch(/personal/i);

    // And the other refusal, which is a property of the transport rather than of the space: with no
    // unicast at all every offer reaches everybody, so the call is refused before it is recorded.
    const broadcastOnly = callable({ unicast: 'none' });
    await broadcastOnly.store.startCall();
    await Promise.resolve();

    expect(broadcastOnly.recordsCreated()).toBe(0);
    expect(broadcastOnly.store.callId()).toBeNull();
    // And the scope opened to reach that verdict was given back, rather than leaked once per press.
    expect(broadcastOnly.scopeDisposals()).toBe(1);
  });

  it('gives the transport scope back when the call ends', async () => {
    const { store, scopeDisposals } = callable();

    await store.startCall();
    await Promise.resolve();
    expect(scopeDisposals()).toBe(0);

    store.leave();
    expect(scopeDisposals()).toBe(1);
  });

  it('does not accumulate scopes across repeated joins', async () => {
    const { store, scopeDisposals } = callable();

    await store.startCall();
    store.joinAnchoredCall('node-a');
    store.joinAnchoredCall('node-b');
    await Promise.resolve();
    store.leave();

    // Each join released the previous one's scope; without that, ten joins leak ten refs and the
    // backend's handler for the dataset outlives every one of them.
    expect(scopeDisposals()).toBe(3);
  });

  it('tears the call down when the module is disposed', async () => {
    const { store, scopeDisposals, disposers } = callable();

    await store.startCall();
    await Promise.resolve();
    expect(store.callId()).not.toBeNull();

    for (const dispose of disposers) dispose();

    // The camera-stays-on case: unregistering during a call must close what the call holds.
    expect(scopeDisposals()).toBe(1);
    expect(store.callId()).toBeNull();
  });

  it('tears the call down when the space it is in is deleted', async () => {
    /*
      Nothing did. `removeDataset` tore the dataset down and left this store holding the media
      tracks, the peer connections and a presence lease heartbeating into a dataset that no
      longer existed.
    */
    const { store, scopeDisposals, removeDataset } = callable();

    await store.startCall();
    await Promise.resolve();

    removeDataset('inmemory://ds');

    expect(store.callId()).toBeNull();
    expect(scopeDisposals()).toBe(1);
  });

  it('ignores the removal of a space the call is not in', async () => {
    const { store, scopeDisposals, removeDataset } = callable();

    await store.startCall();
    await Promise.resolve();

    removeDataset('inmemory://somewhere-else');

    expect(store.callId()).not.toBeNull();
    expect(scopeDisposals()).toBe(0);
  });

  it('ends the call when the agent signs out', async () => {
    // `logout` locks the agent and returns to the sign-in screen without unregistering anything, so
    // on desktop — which does not reload — the camera light stayed on through the login screen.
    const { store, scopeDisposals, signOut } = callable();

    await store.startCall();
    await Promise.resolve();

    signOut();

    expect(store.callId()).toBeNull();
    expect(scopeDisposals()).toBe(1);
  });

  it('starts the next call without the last call’s synthetic participants', async () => {
    /*
      The count used to persist — storage first, then a signal that outlived its call — so peers
      summoned to look at one stage walked into the next call, in whatever space that call was in.
      A fake participant is off unless asked, in an existing space and in a new one, which means the
      count belongs to the call it was asked in and dies with it.
    */
    const { store } = callable();

    await store.startCall();
    await Promise.resolve();
    // `addFakePeer` is absent rather than inert in a production build — see the conditional spread
    // in the store — so the type is right to doubt it, and a test build has developer features.
    store.addFakePeer!();
    store.addFakePeer!();
    expect(store.fakePeerCount!()).toBe(2);

    store.leave();
    await Promise.resolve();
    expect(store.fakePeerCount!(), 'the count outlived its call').toBe(0);
  });
  it('warms the signalling channel before the handshake needs it', async () => {
    /*
      The AD4M adapter measures the *first* broadcast on a freshly joined neighbourhood at eighteen
      seconds, and every send after it at tens of milliseconds. Until now the message that paid that
      was the opening SDP offer, so a call's handshake could sit unsent for most of twenty seconds
      while both peers waited on each other — which is why the *start* of a call is the part that
      misbehaves, and why several rounds of leaving and rejoining make it settle down.
    */
    const { store, signalling } = callable();

    await store.startCall();
    await Promise.resolve();

    // Something went first, and it is not signalling: `parseCallMessage` rejects a payload with no
    // `kind`, so every peer drops it. It has to be a real publish to be worth anything, and it has
    // to mean nothing to anybody who receives it.
    expect(signalling.length).toBeGreaterThan(0);
    expect(parseCallMessage(signalling[0])).toBeNull();
  });

  it('reconnects one peer without touching the rest of the call', async () => {
    // The alternative people were left with is leaving and rejoining, which takes everyone's picture
    // down to fix one pair — and, because a roster is presence, briefly tells the room you left.
    const { store } = callable();

    await store.startCall();
    await Promise.resolve();
    const id = store.callId();

    store.reconnectPeer('did:someone');

    expect(store.callId()).toBe(id);
    expect(store.active()).toBe(true);
  });

  it('refuses to reconnect your own tile, which is not a connection', async () => {
    // A no-op in the mesh either way; refused here so `retrying` cannot light up on a tile that
    // nothing is going to repair.
    const { store } = callable();
    await store.startCall();
    await Promise.resolve();

    expect(() => store.reconnectPeer('did:test:me')).not.toThrow();
    expect(store.tileStates().every((tile: { retrying: boolean }) => !tile.retrying)).toBe(true);
  });

  /*
    A peer who stopped heartbeating is not in the call, and used to be for five minutes.

    The presence kernel lends the RAW peer list — everyone seen within `evictAfter` — and carries
    each one's last-published activities unchanged while only their `liveness` decays. The roster
    asked which call an activity named and never how long ago it was said, so a closed tab left a
    tile behind: a frozen last frame under a `disconnected` badge, until eviction five minutes on.
  */
  it('drops a peer whose presence has gone offline', async () => {
    const { store, joinedBy, fadedTo } = callable();
    await store.startCall();
    await Promise.resolve();

    joinedBy('did:someone');
    expect(store.tiles().map((tile: { id: string }) => tile.id)).toContain('did:someone');

    fadedTo('did:someone', 'offline');
    expect(
      store.tiles().map((tile: { id: string }) => tile.id),
      'a peer who stopped heartbeating an hour ago is not on the stage',
    ).not.toContain('did:someone');
  });

  /*
    But not sooner than that, because this roster also drives `mesh.setRoster`.

    Dropping somebody here closes their peer connection, so cutting at `stale` would tear down a pair
    after thirty seconds of missed heartbeats that the mesh's own repair ladder is still working on —
    and a flaky network would be evicted and renegotiated rather than repaired. `offline` is also the
    cut the host already makes for `presenceStore.calls`, so the stage and the calls panel agree.
  */

  /**
   * The device list is populated without anybody joining a call.
   *
   * It was filled only by `join` and by the call bar's sheet, so the settings page — which draws the
   * same chooser inline and calls neither — rendered against an empty list and reported that the
   * machine had no microphone, on a machine with several. The two surfaces disagreed about the
   * hardware, which is a thing neither of them decides.
   */
  describe('what the module knows about devices before a call', () => {
    it('asks the host at construction, so a chooser opened cold has something in it', async () => {
      const { store } = callable({
        devices: [
          { deviceId: 'mic-1', kind: 'audioinput', label: 'Headset', groupId: 'g1' },
          { deviceId: 'cam-1', kind: 'videoinput', label: 'Webcam', groupId: 'g2' },
        ],
      });
      // The enumeration is a promise the constructor does not await — a store cannot be async — so the
      // first answer lands a microtask later, which is exactly what a reader waits for too.
      await Promise.resolve();
      await Promise.resolve();

      expect(store.microphones().map((device: { deviceId: string }) => device.deviceId)).toEqual(['mic-1']);
      expect(store.cameras().map((device: { deviceId: string }) => device.deviceId)).toEqual(['cam-1']);
    });

    it('lists a chosen device that is not connected, so a picker never shows an empty selection', async () => {
      const { store } = callable({
        devices: [{ deviceId: 'mic-1', kind: 'audioinput', label: 'Headset', groupId: 'g1' }],
      });
      await Promise.resolve();
      await Promise.resolve();
      await store.setDevice('audio', 'mic-gone');
      await store.setDevice('video', 'cam-gone');

      const mics = store.microphoneOptions() as { label: string; value: string }[];
      expect(mics.map((option) => option.value)).toEqual(['', 'mic-1', 'mic-gone']);
      expect(mics.at(-1)?.label).toBe('Microphone (not connected)');
      const cameras = store.cameraOptions() as { label: string; value: string }[];
      expect(cameras.at(-1)).toEqual({ label: 'Camera (not connected)', value: 'cam-gone' });

      // Choosing a listed one drops the extra entry; the stored choice is cleared for other tests.
      await store.setDevice('audio', 'mic-1');
      expect((store.microphoneOptions() as { value: string }[]).map((option) => option.value)).toEqual(['', 'mic-1']);
      await store.setDevice('audio', '');
      await store.setDevice('video', '');
    });

    it('has not probed until something asks, so an empty list is not read as an empty machine', async () => {
      const { store } = callable();
      await Promise.resolve();

      expect(store.devicesProbed(), 'enumerating is not the same as being allowed to').toBe(false);
    });

    it('counts joining a call as having asked', async () => {
      // A call acquires devices, so whatever the list says afterwards is a fact about the machine
      // rather than about permission.
      const { store } = callable();
      await store.startCall();
      await Promise.resolve();

      expect(store.devicesProbed()).toBe(true);
    });
  });

  it('keeps a peer who is merely stale, whose connection the mesh is still repairing', async () => {
    const { store, joinedBy, fadedTo } = callable();
    await store.startCall();
    await Promise.resolve();

    joinedBy('did:someone');
    fadedTo('did:someone', 'stale');

    expect(store.tiles().map((tile: { id: string }) => tile.id)).toContain('did:someone');
  });

  /*
    A connection that dropped is not a connection still arriving.

    `connecting` covers the window between somebody joining and their picture landing, and it used to
    exclude only `failed`. That was survivable while a picture that stopped arriving went on counting
    as a picture — a departed peer sat there frozen rather than claiming to be on their way. Now that
    a muted track reads as no picture, the same expression would put "Connecting…" under somebody who
    has just left, which is a worse answer than the frozen frame was.
  */
  it('stops calling a peer "connecting" once their connection has dropped', async () => {
    const { store, joinedBy, connectionBecomes } = callable();
    await store.startCall();
    await Promise.resolve();

    joinedBy('did:someone');
    const stateOf = () =>
      store.tileStates().find((tile: { id: string }) => tile.id === 'did:someone') as
        { connecting: boolean } | undefined;

    // Nothing has negotiated yet, and their roster entry says they want to be seen: this is exactly
    // the window the flag exists for.
    expect(stateOf()?.connecting, 'a peer with no connection yet is still arriving').toBe(true);

    connectionBecomes('disconnected');
    expect(stateOf()?.connecting, 'a pair that dropped is not a pair on its way').toBe(false);
  });

  /*
    A call the host runs through a session — the AD4M SDK's — rather than the module's own mesh.

    The session's mesh reports per-pair connection state and repairs as events instead of callbacks.
    A tile has to read them exactly as it reads the module's own mesh, or a call on the AD4M host
    loses "Reconnecting…", the transport badge and the reconnect button that the mesh path has.
  */
  describe('through a session backend', () => {
    function fakeSession() {
      const handlers = new Map<string, ((...args: unknown[]) => void)[]>();
      const reconnected: string[] = [];
      const session = {
        participants: [] as { participantId: string; agentDid: string; stream: MediaStream; hasVideo?: boolean }[],
        joinedWith: null as MediaStream | null,
        destroyed: false,
        join: async (stream: MediaStream): Promise<void> => void (session.joinedWith = stream),
        leave: async () => {},
        destroy: async () => void (session.destroyed = true),
        /** Every track handed over after the join, as `[kind, track]`. */
        sent: [] as [string, MediaStreamTrack | null][],
        replaceTrack: async (kind: string, track: MediaStreamTrack | null) => void session.sent.push([kind, track]),
        setQualityPreference: async () => {},
        getState: () => 'active',
        on: (event: string, cb: (...args: unknown[]) => void) => {
          handlers.set(event, [...(handlers.get(event) ?? []), cb]);
        },
        off: () => {},
        sendData: async () => {},
        onData: () => () => {},
        reconnect: (peerId: string) => void reconnected.push(peerId),
        transportOf: async () => 'relay',
      };
      const fire = (event: string, ...args: unknown[]) => {
        for (const cb of handlers.get(event) ?? []) cb(...args);
      };
      return { session, reconnected, fire };
    }

    async function inCallWith(peerId: string) {
      // One session per call, as the host builds them; `fire` reaches the first.
      const sessions: ReturnType<typeof fakeSession>[] = [];
      const harness = callable({
        backend: () => sessions[sessions.push(fakeSession()) - 1]!.session,
      });
      await harness.store.startCall();
      await Promise.resolve();
      harness.joinedBy(peerId);
      const stateOf = () =>
        harness.store.tileStates().find((tile: { id: string }) => tile.id === peerId) as
          { connection?: string; retrying: boolean; transport: string } | undefined;
      return { ...harness, ...sessions[0]!, sessions, stateOf };
    }

    it('asks the session for the call’s space, leaving NAT traversal to the backend', async () => {
      const { backendArgs } = await inCallWith('did:someone');

      expect(backendArgs[0]?.[1]).toEqual({ datasetUri: 'inmemory://ds' });
    });

    it('shows a repair the session attempts, and clears it once the pair connects', async () => {
      const { fire, stateOf } = await inCallWith('did:someone');

      fire('peer-state', 'did:someone', 'disconnected');
      fire('peer-recovery', 'did:someone', { rung: 'ice-restart', attempts: 1 });
      expect(stateOf()?.connection).toBe('disconnected');
      expect(stateOf()?.retrying, 'a pair the session is repairing says so').toBe(true);

      fire('peer-state', 'did:someone', 'connected');
      await Promise.resolve();
      await Promise.resolve();
      expect(stateOf()?.retrying).toBe(false);
      expect(stateOf()?.transport, 'read from the session once the pair connects').toBe('relay');
    });

    /*
      Calls start with both devices off, so the session joins with an empty stream. A device turned
      on before the join finished changed nothing the session could see: track changes wait for the
      join, and the join had taken the stream as it stood. The other side saw no video.
    */
    describe('a device turned on while the session joins', () => {
      const track = (kind: string) =>
        ({ kind, enabled: true, readyState: 'live', stop() {}, addEventListener() {} }) as unknown as MediaStreamTrack;
      const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

      /** A session built once `built` resolves, whose join waits for `finishJoin`. */
      function joining(
        options: {
          built?: Promise<void>;
          getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
          getDisplayMedia?: () => Promise<MediaStream>;
        } = {},
      ) {
        const fake = fakeSession();
        let finish = () => {};
        fake.session.join = (stream: MediaStream) => {
          fake.session.joinedWith = stream;
          return new Promise<void>((resolve) => (finish = resolve));
        };
        const camera = track('video');
        const microphone = track('audio');
        const harness = callable({
          backend: async () => {
            await options.built;
            return fake.session;
          },
          getUserMedia: options.getUserMedia ?? (async (asked) => new MediaStream([asked.audio ? microphone : camera])),
          ...(options.getDisplayMedia ? { getDisplayMedia: options.getDisplayMedia } : {}),
        });
        return { ...harness, fake, camera, microphone, finishJoin: () => finish() };
      }

      it('sends a camera turned on during the join', async () => {
        const { store, fake, camera, finishJoin } = joining();

        const starting = store.startCall();
        await settle();
        expect(fake.session.joinedWith?.getTracks(), 'joined with nothing on').toEqual([]);
        await store.toggleVideo();
        finishJoin();
        await starting;
        await settle();

        expect(fake.session.sent).toEqual([['video', camera]]);
      });

      it('sends a microphone that lands as the join ends', async () => {
        // Read when the session counts as joined, not when `join` returns: between the two, a
        // microphone that lands is dropped by `onTrackChanged` and missed by an earlier reading.
        let grant = () => {};
        const { store, fake, microphone, finishJoin } = joining({
          getUserMedia: () => new Promise((resolve) => (grant = () => resolve(new MediaStream([microphone])))),
        });

        const starting = store.startCall();
        await settle();
        const unmuting = store.toggleAudio();
        await settle();
        finishJoin();
        grant();
        await Promise.all([starting, unmuting]);
        await settle();

        expect(fake.session.sent).toEqual([['audio', microphone]]);
      });

      it('sends the microphone, not the screen, when unmuted while sharing during the join', async () => {
        // While sharing, the display stream is the screen: it holds no microphone.
        const screen = track('video');
        const { store, fake, microphone, finishJoin } = joining({
          getDisplayMedia: async () => new MediaStream([screen]),
        });

        const starting = store.startCall();
        await settle();
        await store.toggleScreenShare();
        await store.toggleAudio();
        finishJoin();
        await starting;
        await settle();

        expect(fake.session.sent).toEqual(
          expect.arrayContaining([
            ['audio', microphone],
            ['video', screen],
          ]),
        );
      });

      it('keeps a camera pressed while the session was still being built', async () => {
        let build = () => {};
        const { store, fake, camera, finishJoin } = joining({
          built: new Promise<void>((resolve) => (build = resolve)),
        });

        const starting = store.startCall();
        await settle();
        await store.toggleVideo();
        build();
        await settle();
        finishJoin();
        await starting;
        await settle();

        expect(store.media().videoEnabled, 'the press is not turned off again').toBe(true);
        expect(fake.session.joinedWith?.getVideoTracks()).toEqual([camera]);
      });
    });

    it('reconnects a peer through the session', async () => {
      const { store, reconnected, stateOf } = await inCallWith('did:someone');

      store.reconnectPeer('did:someone');

      expect(reconnected).toEqual(['did:someone']);
      expect(stateOf()?.retrying).toBe(true);
    });

    it('drops the tile of a peer who left as soon as presence says so, with no session event', async () => {
      /*
        Seen on two machines on AD4M: the peer who pressed leave stayed on "Connecting…" for about
        30 s. Presence carried the leave in a third of a second, but the tiles were only rebuilt on
        the session's own events, and its "participant-left" came when it noticed by itself.
      */
      const { store, fire, leaves } = await inCallWith('did:someone');
      const tileIds = () => store.tiles().map((tile: { id: string }) => tile.id);
      expect(tileIds()).toContain('did:someone');

      // The pair drops first, as it does when the other side closes its connection.
      fire('peer-state', 'did:someone', 'disconnected');
      leaves('did:someone');

      expect(tileIds()).not.toContain('did:someone');
    });

    it('follows a participant whose stream the session replaced', async () => {
      // A rebuilt pair has a new stream object. Holding the old one renders a dead stream.
      const { store, session, fire } = await inCallWith('did:someone');
      const streamOf = () =>
        store.tiles().find((tile: { id: string }) => tile.id === 'did:someone')?.stream as MediaStream | null;

      const rebuilt = new MediaStream();
      session.participants = [{ participantId: 'did:someone', agentDid: 'did:someone', stream: rebuilt }];
      fire('participant-updated', { did: 'did:someone', stream: rebuilt });

      expect(streamOf()).toBe(rebuilt);
    });

    /*
      An SFU call holds one session per device, so one agent can be in it from a laptop and a phone.
      The session lists each as a participant of its own, with the same DID and different participant
      ids. Keyed by DID, the second stream overwrote the first and one device was never shown.
    */
    describe('an agent in the call from more than one device', () => {
      const remoteTiles = (store: { tiles: () => unknown }) =>
        (store.tiles() as { id: string; did: string; stream: MediaStream | null; isSelf: boolean }[]).filter(
          (tile) => !tile.isSelf,
        );

      it('shows each device as a tile of its own, under the same agent', async () => {
        const { store, session, fire } = await inCallWith('did:someone');
        const laptop = new MediaStream();
        const phone = new MediaStream();
        session.participants = [
          { participantId: 'session-laptop', agentDid: 'did:someone', stream: laptop },
          { participantId: 'session-phone', agentDid: 'did:someone', stream: phone },
        ];
        fire('participant-joined', { participantId: 'session-phone', did: 'did:someone' });

        expect(remoteTiles(store).map((tile) => [tile.id, tile.did, tile.stream])).toEqual([
          ['session-laptop', 'did:someone', laptop],
          ['session-phone', 'did:someone', phone],
        ]);
      });

      it('keeps the other device’s tile, unchanged, when one device leaves', async () => {
        const { store, session, fire } = await inCallWith('did:someone');
        const laptop = { participantId: 'session-laptop', agentDid: 'did:someone', stream: new MediaStream() };
        const phone = { participantId: 'session-phone', agentDid: 'did:someone', stream: new MediaStream() };
        session.participants = [laptop, phone];
        fire('participant-joined', { participantId: 'session-phone', did: 'did:someone' });
        const before = remoteTiles(store).find((tile) => tile.id === 'session-phone');

        session.participants = [phone];
        fire('participant-left', { participantId: 'session-laptop', did: 'did:someone' });

        expect(remoteTiles(store).map((tile) => tile.id)).toEqual(['session-phone']);
        expect(remoteTiles(store)[0], 'the same tile, so its video is not remounted').toBe(before);
      });

      it('shows this agent’s own other device, which presence never lists', async () => {
        const { store, session, fire } = await inCallWith('did:someone');
        const phone = new MediaStream();
        session.participants = [
          { participantId: 'session-own-phone', agentDid: 'did:test:me', stream: phone, hasVideo: false },
        ];
        fire('participant-joined', { participantId: 'session-own-phone', did: 'did:test:me' });

        const own = remoteTiles(store).find((tile) => tile.id === 'session-own-phone');
        expect(own).toMatchObject({ did: 'did:test:me', stream: phone, isSelf: false });
        expect(
          store.tiles().filter((tile: { isSelf: boolean }) => tile.isSelf),
          'this tab is still the one tile marked as you',
        ).toHaveLength(1);
        const state = store.tileStates().find((tile: { id: string }) => tile.id === 'session-own-phone') as {
          videoEnabled: boolean;
        };
        expect(state.videoEnabled, 'read off the session, since that device publishes no presence').toBe(false);
      });
    });

    /*
      The SFU holds one session per device, so joining the call from a second tab takes it over, and
      the first tab's session says `replaced`. The call has ended in that tab: it has to let go of the
      camera and the microphone, say why, and stay out — joining again is what takes the call back.
    */
    describe('when another tab of this device joins the call', () => {
      const settle = async () => {
        for (let i = 0; i < 6; i++) await Promise.resolve();
      };

      it('ends the call in this tab and says why', async () => {
        const { store, session, fire, published, cleared } = await inCallWith('did:someone');
        const id = store.callId();
        expect(id).toBeTruthy();
        // A microphone on, so there is something to release.
        await store.toggleAudio();
        expect(published.at(-1)).not.toBeNull();

        fire('ended', { reason: 'replaced', session: { participantId: 'session-this-tab' } });
        await settle();

        expect(store.callId()).toBeNull();
        expect(store.tiles()).toEqual([]);
        expect(store.problem()).toMatch(/another tab/);
        expect(session.destroyed, 'the session is let go like on a leave').toBe(true);
        expect(published.at(-1), 'the camera and the microphone are released').toBeNull();
        // This tab's own call activity. The other tab publishes its own, and the tab coordinator
        // hands publishing to it — see `tabCoordinator.test.ts`.
        expect(cleared).toEqual([['call', id]]);
      });

      it('does not join again, by itself or when the call goes on around it', async () => {
        const { store, fire, sessions, backendArgs, publishesCall } = await inCallWith('did:someone');
        const id = store.callId() as string;

        fire('ended', { reason: 'replaced', session: { participantId: 'session-this-tab' } });
        await settle();
        // The call goes on: presence keeps saying who is in it, a switch included.
        publishesCall('did:someone', id, { topology: { mode: 'mesh', at: Date.now() + 1, by: 'did:someone' } });
        await settle();

        expect(store.callId()).toBeNull();
        expect(sessions, 'no session is built to rejoin').toHaveLength(1);
        expect(backendArgs).toHaveLength(1);
      });

      it('joins again when the person asks', async () => {
        const { store, fire, sessions } = await inCallWith('did:someone');
        const id = store.callId() as string;
        fire('ended', { reason: 'replaced', session: { participantId: 'session-this-tab' } });
        await settle();

        await store.joinCall(id);
        await settle();

        expect(store.callId()).toBe(id);
        expect(sessions).toHaveLength(2);
        expect(store.problem(), 'joining again clears the notice').toBeNull();
      });
    });

    /*
      The session ends an SFU call itself when the backend's rebuilds give up (`gave-up`), or the
      call server refuses the session as another agent's (`refused`). Without a listener the call
      stayed "joined" over a session the SDK had already stopped — a dead call. It is let go like a
      leave: devices released, the reason said, and joining again the person's choice.
    */
    describe('when the session ends the call itself', () => {
      const settle = async () => {
        for (let i = 0; i < 6; i++) await Promise.resolve();
      };

      it('lets go of the call and says the connection gave up', async () => {
        const { store, session, fire, published, cleared } = await inCallWith('did:someone');
        const id = store.callId();
        expect(id).toBeTruthy();
        await store.toggleAudio();
        expect(published.at(-1)).not.toBeNull();

        // A give-up tells each participant it left first, then ends the call.
        fire('participant-left', { participantId: 'did:someone', did: 'did:someone' });
        fire('error', new Error('rebuild attempts exhausted'));
        fire('ended', { reason: 'gave-up', error: new Error('rebuild attempts exhausted') });
        await settle();

        expect(store.callId()).toBeNull();
        expect(store.tiles()).toEqual([]);
        expect(store.problem()).toMatch(/lost its connection/);
        expect(session.destroyed, 'the session is let go like on a leave').toBe(true);
        expect(published.at(-1), 'the camera and the microphone are released').toBeNull();
        expect(cleared).toEqual([['call', id]]);
      });

      it('says the call server refused this session, as a terminal end', async () => {
        const { store, session, fire } = await inCallWith('did:someone');

        fire('ended', { reason: 'refused', error: new Error('session belongs to another agent') });
        await settle();

        expect(store.callId()).toBeNull();
        expect(store.tiles()).toEqual([]);
        expect(store.problem()).toMatch(/refused this session/);
        expect(session.destroyed).toBe(true);
      });

      it('does not rejoin by itself, and joins again when the person asks', async () => {
        const { store, fire, sessions } = await inCallWith('did:someone');
        const id = store.callId() as string;

        fire('ended', { reason: 'gave-up', error: new Error('rebuild attempts exhausted') });
        await settle();

        expect(store.callId()).toBeNull();
        expect(sessions, 'no session is built to rejoin').toHaveLength(1);

        await store.joinCall(id);
        await settle();

        expect(store.callId()).toBe(id);
        expect(sessions).toHaveLength(2);
        expect(store.problem(), 'joining again clears the notice').toBeNull();
      });
    });

    /*
      A remote track and the stream holding it, as a browser hands them over: both are event targets,
      and a track's `muted` flips on its own as RTP stops and starts — with nothing told about it but
      the track's own listeners.

      What the SDK's SFU path does on a reconnect is exactly this: the participant keeps the one
      `MediaStream` it has had all call, a fresh track is `addTrack`ed onto it (which fires no
      `addtrack` — only the engine's own additions do), `stream-added` is emitted while that track is
      still muted, and the track unmutes a moment later when packets arrive, emitting nothing.
    */
    function remoteTrack(kind: 'audio' | 'video', muted = false) {
      const track = new EventTarget() as EventTarget & { kind: string; readyState: string; muted: boolean };
      Object.assign(track, { kind, readyState: 'live', muted });
      return {
        track,
        mute: () => {
          track.muted = true;
          track.dispatchEvent(new Event('mute'));
        },
        unmute: () => {
          track.muted = false;
          track.dispatchEvent(new Event('unmute'));
        },
        end: () => {
          track.readyState = 'ended';
          track.dispatchEvent(new Event('ended'));
        },
      };
    }
    function remoteStream(...tracks: object[]) {
      const held = [...tracks];
      const stream = new EventTarget() as EventTarget & Record<string, unknown>;
      Object.assign(stream, {
        getTracks: () => [...held],
        getVideoTracks: () => held.filter((t) => (t as { kind: string }).kind === 'video'),
        getAudioTracks: () => held.filter((t) => (t as { kind: string }).kind === 'audio'),
        addTrack: (t: object) => void (held.includes(t) || held.push(t)),
        removeTrack: (t: object) => void held.splice(held.indexOf(t), held.includes(t) ? 1 : 0),
      });
      return stream as unknown as MediaStream;
    }

    describe('a picture that stops and starts without the session saying so', () => {
      async function withStream(stream: MediaStream) {
        const harness = await inCallWith('did:someone');
        harness.publishesCall('did:someone', harness.store.callId() as string, {
          media: { audioEnabled: true, videoEnabled: true, screenShareEnabled: false },
        });
        harness.session.participants = [{ participantId: 'did:someone', agentDid: 'did:someone', stream }];
        harness.fire('stream-added', stream);
        const tile = () => harness.store.tiles().find((t: { id: string }) => t.id === 'did:someone');
        const picture = () =>
          (harness.store.tileStates().find((t: { id: string }) => t.id === 'did:someone') as { hasPicture: boolean })
            .hasPicture;
        return { ...harness, tile, picture };
      }

      it('shows the picture again when a muted track unmutes', async () => {
        const video = remoteTrack('video');
        const { picture, tile } = await withStream(remoteStream(video.track));
        const before = tile();
        expect(picture()).toBe(true);

        video.mute();
        expect(picture(), 'no packets: no picture').toBe(false);
        video.unmute();
        expect(picture(), 'packets again, with nobody having clicked anything').toBe(true);
        expect(tile(), 'the same stream, so the same tile — the video is not remounted').toBe(before);
      });

      it('follows a track added to a stream the tile already holds, through the SFU’s reconnect', async () => {
        const stale = remoteTrack('video');
        const stream = remoteStream(stale.track);
        const { session, fire, picture, tile } = await withStream(stream);
        const before = tile();

        // The SFU dropped the peer: the old track stops arriving and is replaced.
        stale.mute();
        stale.end();
        stream.removeTrack(stale.track as unknown as MediaStreamTrack);
        const fresh = remoteTrack('video', true);
        stream.addTrack(fresh.track as unknown as MediaStreamTrack);
        session.participants = [{ participantId: 'did:someone', agentDid: 'did:someone', stream }];
        fire('stream-added', stream, fresh.track);
        expect(picture(), 'the fresh track has not received anything yet').toBe(false);

        fresh.unmute();
        expect(picture()).toBe(true);
        expect(tile()).toBe(before);
      });

      it('follows a track the browser adds to the stream itself', async () => {
        const stream = remoteStream();
        const { picture } = await withStream(stream);
        expect(picture()).toBe(false);

        const video = remoteTrack('video');
        stream.addTrack(video.track as unknown as MediaStreamTrack);
        stream.dispatchEvent(Object.assign(new Event('addtrack'), { track: video.track }));
        expect(picture()).toBe(true);
      });

      it('redraws on the session’s own event when the stream object is the same', async () => {
        const stream = remoteStream();
        const { session, fire, picture, tile } = await withStream(stream);
        const before = tile();

        stream.addTrack(remoteTrack('video').track as unknown as MediaStreamTrack);
        session.participants = [{ participantId: 'did:someone', agentDid: 'did:someone', stream }];
        fire('participant-updated', { did: 'did:someone', stream });

        expect(picture()).toBe(true);
        expect(tile()).toBe(before);
      });

      it('stops listening to a stream once its participant has left', async () => {
        const video = remoteTrack('video');
        const stream = remoteStream(video.track);
        const { store, session, fire } = await withStream(stream);
        session.participants = [];
        fire('participant-left', { did: 'did:someone' });

        // Every rebuild publishes a fresh list, so a listener left behind shows as a new one.
        const seen = store.tileStates();
        video.mute();
        expect(store.tileStates(), 'nothing rebuilt for a stream nobody holds').toBe(seen);
      });
    });

    it('ignores a session still emitting after the call is left', async () => {
      // Destroying a session closes its pairs, which it reports — into state the next call inherits.
      const { store, fire, sessions, joinedBy, stateOf } = await inCallWith('did:someone');
      await store.leave();
      fire('peer-state', 'did:someone', 'failed');
      fire('peer-recovery', 'did:someone', { rung: 'rebuild', attempts: 3 });

      // The next call is a different session, so the old one's handlers no longer answer.
      await store.startCall();
      await Promise.resolve();
      joinedBy('did:someone');
      sessions[1]!.fire('peer-state', 'did:someone', 'connecting');

      expect(stateOf()?.connection).toBe('connecting');
      expect(stateOf()?.retrying, 'a repair the old session reported is not this call’s').toBe(false);
    });

    /*
      A call runs on one topology until somebody in it switches it. The space's setting only starts a
      call; after that the call's own topology travels in every participant's call activity.
    */
    describe('the topology a call runs on', () => {
      const settle = async () => {
        for (let i = 0; i < 10; i++) await Promise.resolve();
      };
      const lastTopology = (activities: Record<string, unknown>[]) => activities.at(-1)?.topology;
      const room = { url: 'wss://sfu.example.org', executor: 'did:key:zExecutorA', roomKey: 'room-a' };
      const otherRoom = { executor: 'did:key:zExecutorB', roomKey: 'room-b' };

      it('starts on the space’s topology and tells the call which one it is', async () => {
        const { backendArgs, fire, activities } = await inCallWith('did:someone');

        expect(backendArgs[0]?.[1], 'a new call asks for nothing: the space decides').not.toHaveProperty('topology');
        fire('topology-changed', 'mesh');
        expect(lastTopology(activities)).toMatchObject({ mode: 'mesh' });
        expect(lastTopology(activities), 'nobody switched it').not.toHaveProperty('by');
      });

      it('joins a running call on the topology its participants publish, not the space’s', async () => {
        const sessions: ReturnType<typeof fakeSession>[] = [];
        const harness = callable({ backend: () => sessions[sessions.push(fakeSession()) - 1]!.session });
        harness.publishesCall('did:old', 'call-1', { topology: { mode: 'sfu', at: 1 } });
        harness.publishesCall('did:new', 'call-1', { topology: { mode: 'mesh', at: 2, by: 'did:new' } });

        harness.store.joinCall('call-1');
        await settle();

        expect(harness.backendArgs[0]?.[1], 'the newest wins').toMatchObject({ topology: 'mesh' });
      });

      it('switches everyone: a new session on the other topology, on the same devices', async () => {
        const { store, backendArgs, sessions, fire, activities } = await inCallWith('did:someone');
        fire('topology-changed', 'mesh');
        await settle();
        const joinedWith = sessions[0]!.session.joinedWith;

        await store.switchTopology('sfu');

        expect(sessions[0]!.session.destroyed, 'the old session is left').toBe(true);
        expect(backendArgs[1]?.[1]).toMatchObject({ topology: 'sfu' });
        expect(sessions[1]!.session.joinedWith, 'the same local stream, no new device prompt').toBe(joinedWith);
        expect(lastTopology(activities), 'the switch is published for the others to follow').toMatchObject({
          mode: 'sfu',
          by: 'did:test:me',
        });
        expect(store.switchingTopology()).toBe(false);
      });

      it('follows a switch another participant made, once', async () => {
        const { store, backendArgs, fire, publishesCall } = await inCallWith('did:someone');
        fire('topology-changed', 'mesh');
        const id = store.callId() as string;

        // The same switch, republished: it keeps the time it was made.
        const switched = { mode: 'sfu', sfu: room, at: Date.now() + 1000, by: 'did:someone' };
        publishesCall('did:someone', id, { topology: switched });
        await settle();
        publishesCall('did:someone', id, { topology: switched });
        await settle();

        expect(backendArgs.map((args) => (args[1] as { topology?: string }).topology)).toEqual([undefined, 'sfu']);
        expect(backendArgs[1]?.[1], 'into the room the switcher opened').toMatchObject({ sfu: room });
      });

      it('publishes the SFU room its session joined', async () => {
        const { fire, activities } = await inCallWith('did:someone');

        fire('topology-changed', 'sfu', { ...room, extra: 'dropped' });

        expect(lastTopology(activities)).toEqual({ mode: 'sfu', sfu: room, at: expect.any(Number) });
      });

      /*
        One agent on two devices, and nobody else: the same DID twice, so the only way the second
        can learn the call's room is from the first, through the presence of the agent's own clients.
        Two real presence drivers on one bus, as the host runs them.
      */
      describe('on two devices of one agent', () => {
        const delivered = () => new Promise((resolve) => setTimeout(resolve, 0));
        const stops: (() => void)[] = [];
        afterEach(() => stops.splice(0).forEach((stop) => stop()));

        function device(bus: InMemoryBus, dataset: object, client: string) {
          const channel = createInMemoryEphemeralPort(
            bus,
            'did:test:me',
          )(dataset)!.channel('presence', {
            ownClients: true,
          });
          let changed = () => {};
          const presence = createHeartbeatPresence(channel, { client, onPeersChanged: () => changed() });
          presence.start({ agentId: 'did:test:me', availability: 'available', updatedAt: 0 });
          stops.push(() => presence.stop());
          const sessions: ReturnType<typeof fakeSession>[] = [];
          const harness = callable({
            backend: () => sessions[sessions.push(fakeSession()) - 1]!.session,
            reactive: true,
            presence,
          });
          // Delivered a task later, as a network would, rather than inside the sender's publish.
          changed = () => void setTimeout(harness.refresh, 0);
          const rooms = () => harness.backendArgs.map((args) => (args[1] as { sfu?: unknown }).sfu);
          return { ...harness, sessions, rooms };
        }

        it('joins the second device into the room the first one opened', async () => {
          const bus = new InMemoryBus();
          const dataset = {};
          const laptop = device(bus, dataset, 'laptop');
          laptop.store.joinCall('call-1');
          await delivered();
          laptop.sessions[0]!.fire('topology-changed', 'sfu', room);

          const phone = device(bus, dataset, 'phone');
          await delivered();
          phone.store.joinCall('call-1');
          await delivered();

          expect(phone.rooms()).toEqual([room]);
        });

        it('moves both into one room when they open the call at the same moment', async () => {
          const bus = new InMemoryBus();
          const dataset = {};
          const laptop = device(bus, dataset, 'laptop');
          const phone = device(bus, dataset, 'phone');
          laptop.store.joinCall('call-1');
          phone.store.joinCall('call-1');
          await delivered();

          // Neither heard of a room before joining, so each session opened its own.
          laptop.sessions[0]!.fire('topology-changed', 'sfu', room);
          phone.sessions[0]!.fire('topology-changed', 'sfu', otherRoom);
          await delivered();
          await delivered();

          // The newer room wins, and of two opened in one millisecond the greater key: the phone's.
          expect(laptop.rooms()).toEqual([undefined, otherRoom]);
          expect(phone.rooms(), 'the phone stays where it is').toEqual([undefined]);
          expect(lastTopology(laptop.activities)).toMatchObject({ mode: 'sfu', sfu: otherRoom });
        });
      });

      it('joins a running call in the SFU room its participants publish', async () => {
        // A late joiner: the room is on the first participant's service, maybe on another executor.
        const sessions: ReturnType<typeof fakeSession>[] = [];
        const harness = callable({ backend: () => sessions[sessions.push(fakeSession()) - 1]!.session });
        harness.publishesCall('did:old', 'call-1', { topology: { mode: 'sfu', sfu: room, at: 1 } });

        harness.store.joinCall('call-1');
        await settle();

        expect(harness.backendArgs[0]?.[1]).toEqual({ topology: 'sfu', sfu: room, datasetUri: 'inmemory://ds' });
        sessions[0]!.fire('topology-changed', 'sfu', room);
        expect(lastTopology(harness.activities), 'the same room, so no new choice').toEqual({
          mode: 'sfu',
          sfu: room,
          at: 1,
        });
      });

      /** A member who joined call-1 before anybody pinned it, and whose session opened `opened`. */
      const openedItsOwnRoom = async (opened: typeof otherRoom, at: number) => {
        const sessions: ReturnType<typeof fakeSession>[] = [];
        const harness = callable({ backend: () => sessions[sessions.push(fakeSession()) - 1]!.session });
        await harness.store.joinCall('call-1');
        await settle();
        const now = vi.spyOn(Date, 'now').mockReturnValue(at);
        sessions[0]!.fire('topology-changed', 'sfu', opened);
        now.mockRestore();
        return { ...harness, pin: lastTopology(harness.activities), sessions };
      };

      for (const [when, laterBy] of [
        ['a moment apart', 1],
        ['in the same millisecond', 0],
      ] as const) {
        it(`brings two members who each opened a room ${when} into one`, async () => {
          const a = await openedItsOwnRoom(room, 5000);
          const b = await openedItsOwnRoom(otherRoom, 5000 + laterBy);

          a.publishesCall('did:b', 'call-1', { topology: b.pin });
          b.publishesCall('did:a', 'call-1', { topology: a.pin });
          await settle();

          // The newer room wins, and on a tie the greater key: both name room-b.
          expect(a.backendArgs[1]?.[1]).toMatchObject({ topology: 'sfu', sfu: otherRoom });
          expect(b.backendArgs, 'the member in the winning room stays').toHaveLength(1);
          expect(lastTopology(a.activities)).toEqual(b.pin);
        });
      }

      /*
        A switches to mesh at 1000. B and C were still joining, and their sessions opened a room
        each after that: newer than A's switch, but nobody switched to them.
      */
      it('keeps a switch made by hand over rooms opened after it', async () => {
        const aSwitch = { mode: 'mesh', at: 1000, by: 'did:a' };
        const b = await openedItsOwnRoom(room, 1001);
        const c = await openedItsOwnRoom(otherRoom, 1002);
        const bPin = b.pin;
        const cPin = c.pin;

        // Presence brings each other's room first, then A's switch.
        b.publishesCall('did:c', 'call-1', { topology: cPin });
        c.publishesCall('did:b', 'call-1', { topology: bPin });
        await settle();
        b.publishesCall('did:a', 'call-1', { topology: aSwitch });
        c.publishesCall('did:a', 'call-1', { topology: aSwitch });
        await settle();

        for (const member of [b, c]) {
          expect(member.backendArgs.at(-1)?.[1]).toMatchObject({ topology: 'mesh' });
          expect(lastTopology(member.activities)).toEqual(aSwitch);
        }
      });

      it('joins on a switch made by hand rather than a newer room nobody switched to', async () => {
        const sessions: ReturnType<typeof fakeSession>[] = [];
        const harness = callable({ backend: () => sessions[sessions.push(fakeSession()) - 1]!.session });
        harness.publishesCall('did:a', 'call-1', { topology: { mode: 'mesh', at: 1, by: 'did:a' } });
        harness.publishesCall('did:c', 'call-1', { topology: { mode: 'sfu', sfu: room, at: 2 } });

        harness.store.joinCall('call-1');
        await settle();

        expect(harness.backendArgs[0]?.[1]).toMatchObject({ topology: 'mesh' });
        expect(harness.backendArgs[0]?.[1]).not.toHaveProperty('sfu');
      });

      /** In `room`, on sessions whose joins fail when `fails` says so, counting from 0. */
      const inRoomWithFailingJoins = async (fails: (session: number) => boolean) => {
        const sessions: ReturnType<typeof fakeSession>[] = [];
        const harness = callable({
          backend: () => {
            const fake = fakeSession();
            const index = sessions.push(fake) - 1;
            if (fails(index)) {
              fake.session.join = async () => {
                throw new Error('timed out');
              };
            }
            return fake.session;
          },
        });
        await harness.store.startCall();
        await settle();
        sessions[0]!.fire('topology-changed', 'sfu', room);
        return { ...harness, sessions };
      };

      it('goes back to the room it was in when the move to another room fails', async () => {
        const { store, backendArgs, sessions, publishesCall } = await inRoomWithFailingJoins((n) => n === 1);
        const id = store.callId() as string;

        publishesCall('did:someone', id, { topology: { mode: 'sfu', sfu: otherRoom, at: Date.now() + 1000 } });
        await settle();

        expect(backendArgs.map((args) => (args[1] as { sfu?: unknown }).sfu)).toEqual([undefined, otherRoom, room]);
        expect(sessions[2]!.session.joinedWith, 'joined on the same devices').toBe(sessions[0]!.session.joinedWith);
        expect(store.problem()).toMatch(/connected as before/);
      });

      it('offers the mesh when the way back to its room is refused too', async () => {
        const sessions: ReturnType<typeof fakeSession>[] = [];
        const harness = callable({
          backend: () => {
            const fake = fakeSession();
            const index = sessions.push(fake) - 1;
            if (index === 1) {
              fake.session.join = async () => {
                throw new Error('timed out');
              };
            }
            if (index === 2) {
              fake.session.join = async () => {
                throw Object.assign(new Error('refused'), { refusal: 'sfu-unreachable' });
              };
            }
            return fake.session;
          },
        });
        await harness.store.startCall();
        await settle();
        sessions[0]!.fire('topology-changed', 'sfu', room);
        const id = harness.store.callId() as string;

        harness.publishesCall('did:someone', id, {
          topology: { mode: 'sfu', sfu: otherRoom, at: Date.now() + 1000 },
        });
        await settle();

        expect(harness.backendArgs).toHaveLength(3);
        expect(harness.store.roomRefusal()).toMatch(/Turn off the relay/);
      });

      it('says nothing about a way back refused after the call was left', async () => {
        const sessions: ReturnType<typeof fakeSession>[] = [];
        let refuse!: () => void;
        const harness = callable({
          backend: () => {
            const fake = fakeSession();
            const index = sessions.push(fake) - 1;
            if (index === 1) {
              fake.session.join = async () => {
                throw new Error('timed out');
              };
            }
            if (index === 2) {
              fake.session.join = () =>
                new Promise((_, reject) => {
                  refuse = () => reject(Object.assign(new Error('refused'), { refusal: 'sfu-unreachable' }));
                });
            }
            return fake.session;
          },
        });
        await harness.store.startCall();
        await settle();
        sessions[0]!.fire('topology-changed', 'sfu', room);
        const id = harness.store.callId() as string;

        harness.publishesCall('did:someone', id, {
          topology: { mode: 'sfu', sfu: otherRoom, at: Date.now() + 1000 },
        });
        await vi.waitFor(() => expect(refuse).toBeDefined());
        harness.store.leave();
        refuse();
        await settle();

        expect(harness.store.roomRefusal()).toBeNull();
        expect(harness.store.problem()).toBeNull();
      });

      it('does not try the room it lost a second time', async () => {
        const { store, backendArgs, sessions } = await inRoomWithFailingJoins((n) => n > 0);

        sessions[0]!.fire('ended', { reason: 'sfu-lost' });
        await settle();

        expect(backendArgs).toHaveLength(2);
        expect(store.problem()).toMatch(/Could not reconnect/);
      });

      it('waits for the room of a switch to the SFU before it follows', async () => {
        const { store, backendArgs, fire, publishesCall } = await inCallWith('did:someone');
        fire('topology-changed', 'mesh');
        const id = store.callId() as string;

        // Without a room, a session would open a room of its own and split the call.
        publishesCall('did:someone', id, { topology: { mode: 'sfu', at: Date.now() + 1000, by: 'did:someone' } });
        await settle();
        expect(backendArgs).toHaveLength(1);

        publishesCall('did:someone', id, {
          topology: { mode: 'sfu', sfu: room, at: Date.now() + 2000, by: 'did:someone' },
        });
        await settle();
        expect(backendArgs[1]?.[1]).toMatchObject({ topology: 'sfu', sfu: room });
      });

      it('moves to a newer SFU room nobody switched to, and not to an older one', async () => {
        const { store, backendArgs, fire, publishesCall } = await inCallWith('did:someone');
        fire('topology-changed', 'sfu', room);
        const id = store.callId() as string;

        publishesCall('did:someone', id, { topology: { mode: 'sfu', sfu: otherRoom, at: 1 } });
        await settle();
        expect(backendArgs, 'an older room stays behind').toHaveLength(1);

        publishesCall('did:someone', id, { topology: { mode: 'sfu', sfu: otherRoom, at: Date.now() + 1000 } });
        await settle();
        expect(backendArgs[1]?.[1]).toMatchObject({ topology: 'sfu', sfu: otherRoom });
      });

      it('says an unreachable relay in the call, and the switch to mesh takes this agent into it', async () => {
        const sessions: ReturnType<typeof fakeSession>[] = [];
        const harness = callable({
          backend: () => {
            const fake = fakeSession();
            if (sessions.length === 0) {
              fake.session.join = async () => {
                throw Object.assign(new Error('refused'), { refusal: 'sfu-unreachable' });
              };
            }
            sessions.push(fake);
            return fake.session;
          },
        });
        harness.publishesCall('did:old', 'call-1', { topology: { mode: 'sfu', sfu: room, at: 1 } });

        await harness.store.joinCall('call-1');
        await settle();

        const { store } = harness;
        expect(store.callId(), 'the call stays open').toBe('call-1');
        expect(store.roomRefusal()).toMatch(/Turn off the relay/);
        expect(store.topology()).toBe('sfu');
        expect(store.problem(), 'said where the call shows its problems').toBe(ROOM_UNREACHABLE);
        expect(sessions[0]!.session.destroyed).toBe(true);

        await store.switchTopology('mesh');
        await settle();

        expect(harness.backendArgs[1]?.[1]).toMatchObject({ topology: 'mesh' });
        expect(harness.backendArgs[1]?.[1]).not.toHaveProperty('sfu');
        expect(store.roomRefusal(), 'joined, so nothing to say').toBeNull();
        expect(store.problem(), 'joined, so nothing to say').toBeNull();
      });

      it('follows a switch somebody else makes while its own join is refused', async () => {
        const harness = callable({
          backend: () => {
            const fake = fakeSession();
            if (harness.backendArgs.length === 1) {
              fake.session.join = async () => {
                throw Object.assign(new Error('refused'), { refusal: 'sfu-unreachable' });
              };
            }
            return fake.session;
          },
        });
        harness.publishesCall('did:old', 'call-1', { topology: { mode: 'sfu', sfu: room, at: 1 } });
        await harness.store.joinCall('call-1');
        await settle();
        expect(harness.store.roomRefusal()).not.toBeNull();

        harness.publishesCall('did:old', 'call-1', {
          topology: { mode: 'mesh', at: Date.now() + 1000, by: 'did:old' },
        });
        await settle();

        expect(harness.backendArgs[1]?.[1]).toMatchObject({ topology: 'mesh' });
        expect(harness.store.roomRefusal()).toBeNull();
      });

      it('says a failed join that is not a refused room as a problem', async () => {
        const harness = callable({
          backend: () => {
            const fake = fakeSession();
            fake.session.join = async () => {
              throw new Error('timed out');
            };
            return fake.session;
          },
        });

        await harness.store.startCall();
        await settle();

        expect(harness.store.roomRefusal()).toBeNull();
        expect(harness.store.problem()).toMatch(/call server/);
      });

      it('joins the call’s room again, on the same devices, when the SFU was lost', async () => {
        const { store, backendArgs, sessions, fire } = await inCallWith('did:someone');
        fire('topology-changed', 'sfu', room);
        const id = store.callId();
        const devices = sessions[0]!.session.joinedWith;

        fire('ended', { reason: 'sfu-lost', error: new Error('sfu-unreachable') });
        await settle();

        expect(store.callId(), 'the call goes on').toBe(id);
        expect(sessions[0]!.session.destroyed).toBe(true);
        expect(backendArgs[1]?.[1]).toMatchObject({ topology: 'sfu', sfu: room });
        expect(sessions[1]!.session.joinedWith).toBe(devices);
        expect(store.problem()).toBeNull();
      });

      it('never reconnects for a topology nobody switched to', async () => {
        // A participant who joined on another topology, say after the space's setting changed.
        const { store, backendArgs, fire, publishesCall } = await inCallWith('did:someone');
        fire('topology-changed', 'mesh');

        publishesCall('did:someone', store.callId() as string, { topology: { mode: 'sfu', at: Date.now() + 1000 } });
        await settle();

        expect(backendArgs).toHaveLength(1);
      });

      it('does nothing when asked to switch to the topology it already runs on', async () => {
        const { store, backendArgs, fire } = await inCallWith('did:someone');
        fire('topology-changed', 'sfu');

        await store.switchTopology('sfu');

        expect(backendArgs).toHaveLength(1);
      });

      /*
        Everyone else in the call, under the host's real reactivity.

        The tests above re-run every effect by hand whenever presence changes, which is exactly what
        hid the failure these are about: the effect that follows somebody else's switch returned
        early on a plain variable before it had read presence, so in Solid it was subscribed to
        `callId` and nothing else — and a switch published afterwards never reached it. Whoever
        pressed "Switch to mesh" reconnected alone, and switching back worked because the others had
        never left.

        So these run on tracked signals, with sessions that behave as the SDK's do: each joins on the
        topology it was asked for (the space's, the SFU, when none) and says so once it has.
      */
      describe('as everyone else in the call sees a switch', () => {
        const deferred = () => {
          let release!: () => void;
          const promise = new Promise<void>((resolve) => (release = resolve));
          return { promise, release };
        };
        const topologies = (args: unknown[][]) => args.map((a) => (a[1] as { topology?: string }).topology);
        const switchTo = (mode: string, at = Date.now() + 1000) => ({ topology: { mode, at, by: 'did:someone' } });

        function switchableCall(
          behaviour: { build?: (n: number) => Promise<void> | void; join?: (n: number) => Promise<void> | void } = {},
        ) {
          const sessions: ReturnType<typeof fakeSession>[] = [];
          let built = 0;
          const harness = callable({
            reactive: true,
            backend: async () => {
              const n = built++;
              const asked = (harness.backendArgs[n]?.[1] as { topology?: string } | undefined)?.topology ?? 'sfu';
              await behaviour.build?.(n);
              const fake = fakeSession();
              const join = fake.session.join;
              fake.session.join = async (stream: MediaStream) => {
                await behaviour.join?.(n);
                await join(stream);
                fake.fire('topology-changed', asked);
              };
              sessions[n] = fake;
              return fake.session;
            },
          });
          return { ...harness, sessions };
        }

        it('follows a switch published after it joined', async () => {
          const { store, backendArgs, publishesCall } = switchableCall();
          await store.startCall();
          await settle();

          publishesCall('did:someone', store.callId() as string, switchTo('mesh'));
          await settle();

          expect(topologies(backendArgs)).toEqual([undefined, 'mesh']);
          expect(store.topology()).toBe('mesh');
        });

        it('follows a switch published while its own session was still being built', async () => {
          const gate = deferred();
          const { store, backendArgs, publishesCall } = switchableCall({
            build: (n) => (n === 0 ? gate.promise : undefined),
          });
          const joining = store.startCall();
          await settle();

          // Stamped as it would be: before this agent's session exists, so before anything it stamps.
          publishesCall('did:someone', store.callId() as string, switchTo('mesh', Date.now() - 1));
          await settle();
          gate.release();
          await joining;
          await settle();

          expect(topologies(backendArgs)).toEqual([undefined, 'mesh']);
          expect(store.topology()).toBe('mesh');
          expect(store.switchingTopology()).toBe(false);
        });

        it('follows a switch published while its session was joining', async () => {
          const gate = deferred();
          const { store, backendArgs, sessions, publishesCall } = switchableCall({
            join: (n) => (n === 0 ? gate.promise : undefined),
          });
          const joining = store.startCall();
          await settle();

          publishesCall('did:someone', store.callId() as string, switchTo('mesh', Date.now() - 1));
          await settle();
          gate.release();
          await joining;
          await settle();

          expect(topologies(backendArgs)).toEqual([undefined, 'mesh']);
          expect(sessions[0]!.session.destroyed).toBe(true);
          expect(sessions[1]!.session.joinedWith, 'joined with the devices, not an empty stream').toBe(
            sessions[0]!.session.joinedWith,
          );
          expect(store.topology()).toBe('mesh');
        });

        it('builds every session in the call’s own space, wherever the agent is looking', async () => {
          const { store, backendArgs, publishesCall } = switchableCall();
          await store.startCall();
          await settle();
          publishesCall('did:someone', store.callId() as string, switchTo('mesh'));
          await settle();

          // The host's factory otherwise reads whatever space is on screen, which after a move is
          // somebody else's neighbourhood: a follower would reconnect into a call nobody is in.
          expect(backendArgs.map((a) => (a[1] as { datasetUri?: string }).datasetUri)).toEqual([
            'inmemory://ds',
            'inmemory://ds',
          ]);
        });

        for (const failing of ['build', 'join'] as const) {
          it(`is left on a working session, saying why, when the new one cannot ${failing}`, async () => {
            const fail = (n: number) => {
              if (n === 1) throw new Error(`no ${failing}`);
            };
            const { store, backendArgs, sessions } = switchableCall({ [failing]: fail });
            await store.startCall();
            await settle();
            const devices = sessions[0]!.session.joinedWith;

            await store.switchTopology('mesh');
            await settle();

            expect(store.problem(), 'the person is told').toMatch(/mesh/);
            expect(store.switchingTopology()).toBe(false);
            expect(topologies(backendArgs), 'back on the topology that worked').toEqual([undefined, 'mesh', 'sfu']);
            expect(sessions[2]!.session.joinedWith).toBe(devices);
            expect(store.topology()).toBe('sfu');

            // And it can be asked again, which clears the message once it works.
            await store.switchTopology('mesh');
            await settle();
            expect(topologies(backendArgs)).toEqual([undefined, 'mesh', 'sfu', 'mesh']);
            expect(store.topology()).toBe('mesh');
            expect(store.problem()).toBeNull();
          });
        }
      });
    });
  });
});

describe('a space’s default for new calls', () => {
  it('is one switch between the SFU and a mesh', async () => {
    const written: unknown[] = [];
    const store = createCallStore({
      signal: <T>(initial: T): [() => T, (next: T) => void] => {
        let value = initial;
        return [() => value, (next: T) => (value = next)];
      },
      state: markState,
      action: markAction,
      settings: () => ({}),
      kernels: {
        call: {
          available: () => false,
          session: () => Promise.reject(new Error('no session here')),
          config: async () => ({}),
          setConfig: async (config: unknown) => {
            written.push(config);
            return true;
          },
          configurable: () => false,
        },
      },
    } as never) as ReturnType<typeof createCallStore> & Record<string, (...args: unknown[]) => unknown>;

    expect(store.newCallsUseSfu()).toBe(false);
    await store.setNewCallsUseSfu(true);
    expect(written.at(-1)).toMatchObject({ mode: 'designated' });
    expect(store.newCallsUseSfu()).toBe(true);
    await store.setNewCallsUseSfu(false);
    expect(written.at(-1)).toMatchObject({ mode: 'mesh' });
  });
});

/**
 * What happens to a call when the user goes somewhere else.
 *
 * The call used to end. Presence is the roster the mesh reconciles against, and the host scoped it
 * to the space on screen — so navigating away emptied the roster and closed every connection, and
 * the store had an effect that finished the job whenever the dataset went null. Both halves are
 * gone: the host keeps a source open for any space holding a live activity, and this file no longer
 * ends a call for any reason except somebody ending it.
 */
describe('a call and the space it happens in', () => {
  function navigable() {
    const signal = <T>(initial: T): [() => T, (next: T) => void] => {
      let value = initial;
      return [() => value, (next: T) => (value = next)];
    };

    // Effects are collected rather than run reactively — the deps are plain closures, so re-running
    // them by hand is how a change of space is simulated.
    const effects: Array<() => void> = [];
    const activities: Array<Record<string, unknown>> = [];
    let dataset: { id: string } | null = { id: 'ds' };
    let uri: string | null = 'inmemory://ds';

    const scope = {
      capabilities: { unicast: 'emulated', broadcast: true, coalesce: true, confidential: false },
      channel: () => ({ publish: () => {}, onMessage: () => () => {} }),
      dispose: () => {},
    };
    let created = 0;

    const store = createCallStore({
      signal,
      state: markState,
      action: markAction,
      effect: (fn: () => void) => effects.push(fn),
      dataset: () => dataset,
      datasetUri: () => uri,
      selfId: () => 'did:test:me',
      onDispose: () => {},
      kernels: {
        ephemeral: () => scope,
        presence: {
          peers: () => [],
          setActivity: (activity: Record<string, unknown>) => activities.push(activity),
          clearActivity: () => {},
        },
        records: { create: async () => `rec-${++created}` },
        peerConnection: { create: () => ({}) as RTCPeerConnection },
      },
    } as never) as ReturnType<typeof createCallStore> & Record<string, (...args: unknown[]) => unknown>;

    return {
      store,
      activities,
      /** Move to another space, or to none, and let everything that watches for it run. */
      goTo(next: { id: string } | null, nextUri: string | null) {
        dataset = next;
        uri = nextUri;
        for (const fn of effects) fn();
      },
    };
  }

  it('says which space it is in, even when it is not about anything', async () => {
    // The host routes a call's activity to that space's own presence source. An unanchored activity
    // was enough only while a call could exist solely in the space you were standing in.
    const { store, activities } = navigable();

    await store.startCall();
    await Promise.resolve();

    const call = activities.find((a) => a.type === 'call');
    expect((call?.anchor as { datasetUri?: string })?.datasetUri).toBe('inmemory://ds');
    // No node — a space-wide call is still space-wide, and `transcribe` reads `anchor?.nodeId`.
    expect((call?.anchor as { nodeId?: string })?.nodeId).toBeUndefined();
  });

  it('stays in the call after moving to another space', async () => {
    const { store, goTo } = navigable();

    await store.startCall();
    await Promise.resolve();
    expect(store.active()).toBe(true);

    goTo({ id: 'elsewhere' }, 'inmemory://elsewhere');

    expect(store.active()).toBe(true);
    expect(store.callId()).not.toBeNull();
  });

  it('stays in the call across a frame with no dataset at all', async () => {
    // The specific shape of the old bug. A null dataset is the boot frame and the gap between two
    // spaces as much as it is anything final, so ending a call on it ended calls for no reason.
    const { store, goTo } = navigable();

    await store.startCall();
    await Promise.resolve();

    goTo(null, null);

    expect(store.active()).toBe(true);
  });

  it('still ends when somebody ends it', async () => {
    // The other half: nothing above should have made a call harder to leave.
    const { store, goTo } = navigable();

    await store.startCall();
    await Promise.resolve();
    goTo({ id: 'elsewhere' }, 'inmemory://elsewhere');

    store.leave();
    expect(store.active()).toBe(false);
  });

  it('replaces the call rather than running two', async () => {
    // Asserted here because the presence work rests on it: the pinned-space set is bounded by there
    // being one call, and a second live call would be a second space pinned indefinitely.
    const { store } = navigable();

    await store.startCall();
    await Promise.resolve();
    const first = store.callId();

    store.joinAnchoredCall('node-1');
    await Promise.resolve();

    expect(store.callId()).not.toBe(first);
    expect(store.active()).toBe(true);
  });
});

/**
 * The rail's call button — one promise across every state it can be pressed in.
 *
 * It used to be wired straight to a bare join, which made it three different things: a no-op in
 * the space call (`join` returns early on a matching id), and a silent teardown of any *other* call,
 * including one running in a space the user had merely navigated away from. A button in permanent
 * chrome is pressed by accident; neither outcome is one it should be able to produce.
 *
 * These pin the three readings down, because all three are invisible from the declaration — the
 * launcher names a method as a string and the host calls whatever it finds.
 */
describe('going to the call', () => {
  function railable(peers: unknown[] = []) {
    const signal = <T>(initial: T): [() => T, (next: T) => void] => {
      let value = initial;
      return [() => value, (next: T) => (value = next)];
    };

    const effects: Array<() => void> = [];
    let dataset: { id: string } | null = { id: 'ds' };
    let uri: string | null = 'inmemory://ds';
    const opened: string[] = [];

    const scope = {
      capabilities: { unicast: 'emulated', broadcast: true, coalesce: true, confidential: false },
      channel: () => ({ publish: () => {}, onMessage: () => () => {} }),
      dispose: () => {},
    };
    let created = 0;
    let onScreen: string | null = null;
    const activities: Record<string, unknown>[] = [];

    const store = createCallStore({
      signal,
      state: markState,
      action: markAction,
      effect: (fn: () => void) => effects.push(fn),
      dataset: () => dataset,
      datasetUri: () => uri,
      selfId: () => 'did:test:me',
      datasets: { get: () => undefined, open: (target: string) => opened.push(target) },
      onDispose: () => {},
      callOnScreen: () => onScreen,
      kernels: {
        ephemeral: () => scope,
        presence: {
          peers: () => peers,
          setActivity: (activity: Record<string, unknown>) => activities.push(activity),
          clearActivity: () => {},
        },
        records: { create: async () => `rec-${++created}` },
        peerConnection: { create: () => ({}) as RTCPeerConnection },
      },
    } as never) as ReturnType<typeof createCallStore> & Record<string, (...args: unknown[]) => unknown>;

    return {
      store,
      opened,
      /** The call activity as peers — and the transcriber — see it. */
      activities,
      /** What the address names, as the host would report it. */
      showing(recordId: string | null) {
        onScreen = recordId;
      },
      goTo(next: { id: string } | null, nextUri: string | null) {
        dataset = next;
        uri = nextUri;
        for (const fn of effects) fn();
      },
      recordsCreated: () => created,
    };
  }

  /**
   * Continuing a past call, which is not the same act as going to one.
   *
   * `goToCall` is a *direction*, so with nothing running it starts a fresh call — right for a
   * launcher, wrong for a row naming the meeting it means. Every "continue this call" button was
   * built out of it, so pressing one wrote a *second* record and joined that: an empty call left in
   * the space, every surface reading `callRecordId` about it, and the transcript going to the record
   * the user had actually chosen. Two calls where one was asked for, disagreeing about which meeting
   * you were in.
   */
  describe('continuing a call that already has a record', () => {
    it('joins the record it is given and writes nothing', async () => {
      const { store, recordsCreated } = railable();

      store.continueCall('rec-from-last-week');
      await Promise.resolve();

      expect(store.active()).toBe(true);
      expect(store.callRecordId()).toBe('rec-from-last-week');
      // The whole bug in one assertion: continuing is not creating.
      expect(recordsCreated()).toBe(0);
    });

    it('lands two people who continue the same record in the same call', async () => {
      // A call *is* its record, so the id is derived rather than minted — which is what makes this
      // safe to press twice, and what makes a second person picking the same meeting up join the
      // first rather than start a parallel one beside it.
      const first = railable();
      const second = railable();

      first.store.continueCall('rec-shared');
      second.store.continueCall('rec-shared');
      await Promise.resolve();

      expect(first.store.callId()).toBe(second.store.callId());
    });

    it('says on its activity that the record was picked back up', async () => {
      /*
        What the transcriber reads to adopt the record before anybody speaks. A started call's record
        is empty and is adopted on the first utterance; a continued one already holds a transcript,
        and without this the two ways into the same call disagreed about whether it had one.
      */
      const { store, activities } = railable();

      store.continueCall('rec-from-last-week');
      await Promise.resolve();

      expect(activities.at(-1)).toMatchObject({ type: 'call', record: 'rec-from-last-week', continued: true });
    });

    it('never says so about a record it just made', async () => {
      const { store, activities } = railable();

      store.goToCall();
      await Promise.resolve();

      expect(activities.at(-1)).toMatchObject({ type: 'call', record: 'rec-1' });
      expect(activities.at(-1)).not.toHaveProperty('continued');
    });

    it('does nothing without a record, rather than starting a call', async () => {
      // The empty-string case a template reaches on a row whose id has not arrived. Starting a fresh
      // call there would be the exact failure this replaced.
      const { store, recordsCreated } = railable();

      store.continueCall('');
      await Promise.resolve();

      expect(store.active()).toBe(false);
      expect(recordsCreated()).toBe(0);
    });
  });

  it('starts the space call when there is not one', async () => {
    const { store } = railable();

    store.goToCall();
    await Promise.resolve();

    expect(store.active()).toBe(true);
    // Getting to a call you have just started means seeing it, and `join` already opens the stage.
    expect(store.stageOpen()).toBe(true);
  });

  it('picks up the call on screen rather than starting one beside it', async () => {
    /*
      The rail's button on a template built around one conversation. Pressing it took the reader
      *out* of the meeting they were plainly in and opened another — the one reading of "start a
      call" nobody wants while a call is on screen.

      A record is continued, not created: the assertion that matters is the count, since starting
      fresh would also leave `active()` true and look right.
    */
    const { store, showing, recordsCreated } = railable();
    showing('rec-from-the-workshop');

    store.goToCall();
    await Promise.resolve();

    expect(store.callRecordId()).toBe('rec-from-the-workshop');
    expect(recordsCreated()).toBe(0);
  });

  it('still starts a fresh call when the address names none', async () => {
    // The ordinary case everywhere but a template built around one call, and the behaviour the
    // launcher had before.
    const { store, recordsCreated } = railable();

    store.goToCall();
    await Promise.resolve();

    expect(store.active()).toBe(true);
    expect(recordsCreated()).toBe(1);
  });

  it('shows the video once you are in the call, and never hides it', async () => {
    /*
      This toggled once, on the reasoning that a rail button is a tab. It made a liar of every
      control that calls it — the button says *go to the call*, and putting the video away is the
      opposite of going to it. Reported from a calls list, where a phone icon beside a finished
      meeting hid the call the user was in.

      Idempotent instead, the way navigation is: pressing Home while on Home does nothing. Hiding
      the video has two controls of its own, neither named after going somewhere.
    */
    const { store } = railable();

    store.goToCall();
    await Promise.resolve();
    expect(store.stageOpen()).toBe(true);

    store.goToCall();
    expect(store.stageOpen()).toBe(true);
    // The controls that *are* for putting it away still do.
    store.closeStage();
    expect(store.stageOpen()).toBe(false);
    // And going back to it brings it up rather than flipping it away again.
    store.goToCall();
    expect(store.stageOpen()).toBe(true);
    // None of it at the cost of the call itself.
    expect(store.active()).toBe(true);
  });

  it('re-asks for the stage every time, so a call already open but out of sight comes forward', async () => {
    /*
      "Go to the call" while the stage is folded, stowed or behind another tab used to be a no-op:
      the flag it set was already true. The `reveal` key is how the re-ask reaches the host — a
      counter, since the ask is an event rather than a state.
    */
    const { store } = railable();

    store.goToCall();
    await Promise.resolve();
    const afterFirst = store.stageReveal() as number;

    // Open-but-out-of-sight: the flag stays true while the ask is repeated.
    store.goToCall();
    expect(store.stageOpen()).toBe(true);
    expect(store.stageReveal() as number).toBeGreaterThan(afterFirst);
  });

  it('leaves the tiles showing for the next call', async () => {
    // A "Video" pressed in one call must not follow into the next: the pictures come back with the
    // stage on `join`, and the flag dies with the call it was set in — like the fake peers.
    const { store } = railable();

    store.goToCall();
    await Promise.resolve();
    store.toggleStage();
    expect(store.tilesHidden()).toBe(true);

    await store.leave();
    expect(store.tilesHidden()).toBe(false);
  });

  it('joins the call already running here rather than starting a second beside it', async () => {
    /*
      The "second call" bug, at the store: a button wired to `startCall` makes another call even
      while presence shows one running. `goToCall` takes the live one instead — which is why the
      header's Call button is allowed to be a Join, and why a second meeting never appears.
    */
    const { store, recordsCreated } = railable([
      {
        agentId: 'did:test:them',
        liveness: 'live',
        activities: [{ type: 'call', id: 'call-theirs', record: 'rec-theirs' }],
      },
    ]);

    store.goToCall();
    await Promise.resolve();

    expect(store.active()).toBe(true);
    expect(store.callId()).toBe('call-theirs');
    // And nothing minted: joining a call writes no record of its own.
    expect(recordsCreated()).toBe(0);
  });

  it('takes you back to a call happening in another space, rather than starting a second one', async () => {
    /*
      The worst of the three old readings. Navigating out of a call's space and pressing the rail
      button tore that call down and started a fresh one where you were standing — every connection
      closed, everyone dropped, no confirmation, from a button whose icon says "call".
    */
    const { store, opened, goTo } = railable();

    store.goToCall();
    await Promise.resolve();
    const original = store.callId();
    store.closeStage();

    goTo({ id: 'elsewhere' }, 'inmemory://elsewhere');
    store.goToCall();
    await Promise.resolve();

    expect(store.callId()).toBe(original);
    expect(opened).toEqual(['inmemory://ds']);
    // Landing in the call's space with only the bar up is arriving at the door. The stage comes back.
    expect(store.stageOpen()).toBe(true);
  });

  it('leaves an anchored call alone', async () => {
    // The same hazard without the navigation: a call *about* a post has a different id from the
    // space call, so the old wiring read the rail's button as "replace it".
    const { store } = railable();

    store.joinAnchoredCall('node-1');
    await Promise.resolve();
    const anchored = store.callId();

    store.goToCall();
    await Promise.resolve();

    expect(store.callId()).toBe(anchored);
    expect(store.active()).toBe(true);
  });

  it('says why rather than throwing when there is no space to call in', async () => {
    const { store, goTo } = railable();
    goTo(null, null);

    expect(() => store.goToCall()).not.toThrow();
    expect(store.problem()).toBeTruthy();
    expect(store.active()).toBe(false);
  });
});

/**
 * The spotlight is a layout, not a bigger cell.
 *
 * It used to be a span in the grid solved for equal tiles, so the focused tile could only ever be
 * two of N — two thirds of the stage at three people and one third at six, which is not a spotlight.
 * These check the two decisions that replaced it: that writing tracks stands the equal-tile solver
 * down, and that the strip lands on the axis with room to spare.
 *
 * Tiles are unreachable without a call, so the strip always holds one here. What varies with the
 * count is inside the track strings, which is why they are asserted as strings.
 */
describe('the spotlight', () => {
  const wide = { width: 1920, height: 900 };
  const tall = { width: 700, height: 1200 };

  const spotlit = (box: { width: number; height: number }) => {
    const store = makeStore();
    store.setStageBox(box);
    store.focusTile('someone');
    return store;
  };

  it('hands the grid back its own solve when nobody is focused', () => {
    // The whole mode switch: `template` takes precedence over `childAspect`, so absent means the
    // equal-tile solver is in charge and present means it stands down. No mode flag to keep in step.
    const store = makeStore();
    expect(store.stageTemplate()).toBeUndefined();
    expect(store.stageRows()).toBeUndefined();
  });

  it('runs the strip down the side of a panel wider than a tile', () => {
    // A 16:9 spotlight in a wider panel is limited by the height, so the spare room is horizontal.
    // The strip is the second *column*; the rows are one per strip tile.
    const store = spotlit(wide);
    expect(store.stageTemplate()).toBe(`1fr ${wide.width * 0.25}px`);
    expect(store.stageRows()).toBe('repeat(1, 1fr)');
  });

  it('runs it underneath a panel that is not', () => {
    const store = spotlit(tall);
    expect(store.stageRows()).toBe(`1fr ${tall.height * 0.25}px`);
    expect(store.stageTemplate()).toBe('repeat(1, 1fr)');
  });

  it('is measured in pixels, not container-query units', () => {
    /*
      A `cq` unit in a container's *own* properties resolves against its ancestor container rather
      than itself — so the stage sizing its own track in `cqw` got a quarter of whatever happened to
      be above it, or of the viewport when nothing was. Verified in Chrome; it is the same
      self-reference the tier sentinel exists for, in the units rather than the queries.
    */
    const store = spotlit(wide);
    expect(store.stageTemplate()).not.toContain('cq');
    expect(store.stageRows()).not.toContain('cq');
  });

  it('leaves a strip that fits alone', () => {
    // The ordinary case is untouched: tiles take a share each, nothing scrolls, and the stage keeps
    // the `overflow: hidden` that makes an overflowing grid a bug to be seen.
    const store = spotlit(wide);
    expect(store.stageOverflow()).toEqual({ overflow: 'hidden' });
    expect(store.stageRows()).toBe('repeat(1, 1fr)');
  });

  it('caps the strip, so one other participant is not half the stage', () => {
    // The natural thickness makes the strip tiles 16:9 along their axis, which for a single tile is
    // most of the panel — the arrangement spotlight exists to get away from.
    const store = spotlit(wide);
    const aspect = store.stageBid().aspect!;

    expect(aspect.ratio).toBeCloseTo(16 / 9);
    expect(aspect.insetX).toBe(STAGE_PADDING_PX * 2 + wide.width * 0.25 + STAGE_GAP_PX);
    expect(aspect.insetY).toBe(STAGE_PADDING_PX * 2 + STAGE_CONTROLS_PX);
  });

  it('gives the whole stage to solo, on the axis the strip was on', () => {
    const store = spotlit(wide);
    store.toggleSolo();

    expect(store.solo()).toBe(true);
    expect(store.stageTemplate()).toBe('1fr');
    expect(store.stageRows()).toBe('1fr');
    // Nothing beside the picture any more, so the fit is the tile's own shape and the padding.
    const aspect = store.stageBid().aspect!;
    expect(aspect.insetX).toBe(STAGE_PADDING_PX * 2);
  });

  it('ends solo when the spotlight does', () => {
    // It is a property of *having* a spotlight. Left armed, it would take effect on whoever was
    // focused next, which nobody asked for.
    const store = spotlit(wide);
    store.toggleSolo();
    store.focusTile('someone');

    expect(store.solo()).toBe(false);
    expect(store.stageTemplate()).toBeUndefined();
  });

  it('refuses solo with nothing to apply it to', () => {
    // The bar only offers it while something is focused, but a store method is reachable by anything
    // a template can write.
    const store = makeStore();
    store.toggleSolo();
    expect(store.solo()).toBe(false);
  });
});

/**
 * Which call this is, published so a surface can follow it.
 *
 * The record is written by `startCall` before anyone joins and republished on every participant's
 * activity, so "which call is this" is answerable from the first second. It was held in a plain
 * `let`, though — a closure over it returns the right value whenever it is *called*, and tells the
 * reactive graph nothing. So anything binding to `callRecordId` was evaluated once, against the
 * frame before the call existed, and never re-evaluated: a board, a transcript feed and an
 * interpretation readout sat empty beside a call that was plainly running.
 *
 * Pinned against a **tracking** primitive rather than the closure the harness above injects,
 * because a plain `let` passes every assertion a non-tracking signal can make — which is the whole
 * bug. Written out here rather than imported: a module depends on no framework, so the test that
 * proves it uses the host's reactivity cannot reach for one either.
 */
describe('the call record a surface follows', () => {
  /** The smallest thing that is actually reactive: a read inside an effect re-runs on a write. */
  function tracking() {
    let listener: (() => void) | null = null;
    return {
      signal: <T>(initial: T): [() => T, (next: T) => void] => {
        let value = initial;
        const readers = new Set<() => void>();
        return [
          () => {
            if (listener) readers.add(listener);
            return value;
          },
          (next: T) => {
            value = next;
            for (const run of [...readers]) run();
          },
        ];
      },
      effect: (fn: () => void) => {
        const run = () => {
          const outer = listener;
          listener = run;
          try {
            fn();
          } finally {
            listener = outer;
          }
        };
        run();
      },
    };
  }

  it('notifies a reader when the call gets its record', async () => {
    let created = 0;
    const scope = {
      capabilities: { unicast: 'emulated', broadcast: true, coalesce: true, confidential: false },
      channel: () => ({ publish: () => {}, onMessage: () => () => {} }),
      dispose: () => {},
    };

    const { signal, effect } = tracking();
    const store = createCallStore({
      signal,
      effect,
      state: markState,
      action: markAction,
      dataset: () => ({ id: 'ds' }),
      datasetUri: () => 'inmemory://ds',
      datasets: { get: () => undefined, open: () => {}, openRef: () => {}, onRemoved: () => () => {} },
      selfId: () => 'did:test:me',
      onDispose: () => {},
      kernels: {
        ephemeral: () => scope,
        presence: { peers: () => [], setActivity: () => {}, clearActivity: () => {} },
        records: { create: async () => `rec-${++created}` },
        peerConnection: { create: () => ({}) as RTCPeerConnection },
      },
    } as never) as ReturnType<typeof createCallStore>;

    const seen: string[] = [];
    effect(() => seen.push(store.callRecordId()));

    // Nothing to follow yet, and the reader has run once against that.
    expect(seen).toEqual(['']);

    await store.startCall();
    await Promise.resolve();

    expect(store.callRecordId()).toBe('rec-1');
    // The half a plain `let` fails: the reader heard about it.
    expect(seen).toContain('rec-1');
  });
});
