/**
 * Two agents negotiating in one process.
 *
 * The mesh is the part of this module that cannot be checked by looking at it: perfect negotiation is
 * a protocol between two peers whose bugs (glare, a lost candidate, a connection that never tears
 * down) only appear when both sides run. `InMemoryBus` — the ephemeral port's second implementation,
 * which exists precisely so the port is not defined by one backend — makes that a unit test rather
 * than a two-laptop manual check.
 *
 * The `RTCPeerConnection` fake is deliberately thin: it models signalling state and the callbacks the
 * mesh drives, and nothing about actual media. What is under test is the negotiation, not the browser.
 */
import { createInMemoryEphemeralPort, InMemoryBus } from '@we/backend-shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createCallMesh,
  DISCONNECT_GRACE_MS,
  HANDSHAKE_GRACE_MS,
  MAX_RECOVERY_ATTEMPTS,
  RECOVERY_INTERVAL_MS,
  type RecoveryRung,
  type SignallingChannel,
} from './mesh';
import { CALL_PROTOCOL_VERSION, parseCallMessage, recordCallId } from './protocol';

// ── A fake RTCPeerConnection ────────────────────────────────────────────────

let nextConnection = 0;

class FakePeerConnection {
  /** Which connection this is, written into every description it makes — see `setRemoteDescription`. */
  readonly id = `pc${(nextConnection += 1)}`;
  /** The connection the remote descriptions applied so far came from. */
  private remoteOrigin: string | null = null;

  signalingState: RTCSignalingState = 'stable';
  connectionState: RTCPeerConnectionState = 'new';
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;

  onnegotiationneeded: (() => void) | null = null;
  onicecandidate: ((e: { candidate: { toJSON(): RTCIceCandidateInit } | null }) => void) | null = null;
  ontrack: ((e: { track: unknown }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;

  senders: {
    track: MediaStreamTrack | null;
    replaceTrack(t: MediaStreamTrack | null): Promise<void>;
    params: Record<string, unknown>;
    getParameters(): Record<string, unknown>;
    setParameters(p: Record<string, unknown>): Promise<void>;
  }[] = [];
  /** Codec preferences set per sender, for the screen-share tuning tests. */
  codecPreferences = new Map<unknown, unknown[]>();
  addedTracks: unknown[] = [];
  /** The m-sections this connection has negotiated, which is the thing the fix is about. */
  transceivers: { kind: string; direction: string }[] = [];
  closed = false;

  /**
   * Fire `negotiationneeded` once per task, as a browser does.
   *
   * The spec sets a flag and fires the event when the operations chain next empties, so declaring
   * an audio and a video section together produces *one* negotiation. Firing per call instead
   * produced a second offer on top of the first and left both peers mid-handshake — a failure of
   * this double, not of the mesh, and one that would have made the transceiver change look broken.
   */
  private negotiationNeeded = false;
  private negotiationQueued = false;
  private queueNegotiation() {
    this.negotiationNeeded = true;
    if (this.negotiationQueued) return;
    this.negotiationQueued = true;
    queueMicrotask(() => {
      this.negotiationQueued = false;
      // Cleared by `setLocalDescription` — a peer that has just answered an offer describing the
      // very sections it was waiting to negotiate does not then turn round and offer them again.
      if (!this.negotiationNeeded) return;
      // And never mid-handshake: the spec aborts the event unless the connection is stable, so a
      // connection that is already applying an offer answers it rather than offering over it.
      if (this.signalingState !== 'stable') return;
      this.onnegotiationneeded?.();
    });
  }

  private makeSender(track: MediaStreamTrack | null) {
    const sender = {
      track,
      async replaceTrack(next: MediaStreamTrack | null) {
        sender.track = next;
      },
      params: {} as Record<string, unknown>,
      getParameters() {
        return structuredClone(sender.params);
      },
      async setParameters(p: Record<string, unknown>) {
        sender.params = structuredClone(p);
      },
    };
    this.senders.push(sender);
    return sender;
  }

  addTransceiver(kind: string, init?: { direction?: string }) {
    this.transceivers.push({ kind, direction: init?.direction ?? 'sendrecv' });
    // Declaring a section is a topology change, so it renegotiates — once, when the peer connects.
    this.queueNegotiation();
    const sender = this.makeSender(null);
    const transceiver = {
      sender,
      setCodecPreferences: (codecs: unknown[]) => {
        this.codecPreferences.set(sender, codecs);
      },
    };
    this.allTransceivers.push(transceiver);
    return transceiver;
  }

  allTransceivers: { sender: unknown; setCodecPreferences(c: unknown[]): void }[] = [];
  getTransceivers() {
    return this.allTransceivers;
  }

  addTrack(track: MediaStreamTrack) {
    this.addedTracks.push(track);
    // Adding a sender is what fires renegotiation in a real connection.
    this.queueNegotiation();
    return this.makeSender(track);
  }

  getSenders() {
    return this.senders;
  }

  private offersMade = 0;
  private remoteOfferSeq = 0;

  async setLocalDescription(description?: RTCSessionDescriptionInit) {
    // The spec updates the negotiation-needed flag here, which is what stops an answer being
    // chased by a redundant offer.
    this.negotiationNeeded = false;
    // Mirrors the browser: with no argument it picks offer or answer from the signaling state.
    const type = description?.type ?? (this.signalingState === 'have-remote-offer' ? 'answer' : 'offer');
    // As a browser does: an offer only when not answering one, an answer only to an offer.
    if ((type === 'offer') !== (this.signalingState !== 'have-remote-offer')) {
      throw new Error(`InvalidStateError: cannot set a local ${type} in state ${this.signalingState}`);
    }
    // An offer is `offer-sdp@pc1#2` (pc1's second offer); an answer names the offer it answers,
    // `answer-sdp@pc2>pc1#2`, which is what lets `setRemoteDescription` refuse a stale one.
    const sdp =
      type === 'offer'
        ? `offer-sdp@${this.id}#${(this.offersMade += 1)}`
        : `answer-sdp@${this.id}>${this.remoteDescription?.sdp?.split('@')[1] ?? ''}`;
    this.localDescription = { type: type as RTCSdpType, sdp };
    this.signalingState = type === 'offer' ? 'have-local-offer' : 'stable';
  }

  /**
   * Refuses a description from a different connection than the one it has been talking to.
   *
   * The browser's version of this is "The order of m-lines in subsequent offer doesn't match order
   * from previous offer/answer": a fresh connection numbers its sections from scratch, so its offer
   * cannot be applied to a connection that negotiated with its predecessor. Modelled by origin
   * rather than by m-lines, because which connection a description came from is the whole fact;
   * a hand-written description with no origin is accepted, as before.
   *
   * Refuses, too, an answer to another offer than the one out — the browser's "The order of m-lines
   * in answer doesn't match order in offer": a connection that has made a newer offer cannot apply
   * the answer to an older one.
   */
  async setRemoteDescription(description: RTCSessionDescriptionInit) {
    const [, tail] = description.sdp?.split('@') ?? [];
    const origin = tail?.split(/[#>]/)[0] ?? null;
    if (origin && this.remoteOrigin && origin !== this.remoteOrigin) {
      throw new Error(
        "InvalidAccessError: Failed to set remote offer sdp: The order of m-lines in subsequent offer doesn't match order from previous offer/answer.",
      );
    }
    // An offer older than one applied describes m-lines the connection has moved past.
    const offerSeq = Number(tail?.split('>')[0].split('#')[1]);
    if (description.type === 'offer' && offerSeq < this.remoteOfferSeq) {
      throw new Error(
        "InvalidAccessError: Failed to set remote offer sdp: The order of m-lines in subsequent offer doesn't match order from previous offer/answer.",
      );
    }
    if (description.type === 'offer' && offerSeq) this.remoteOfferSeq = offerSeq;
    const answers = tail?.split('>')[1];
    if (description.type === 'answer' && answers && answers !== this.localDescription?.sdp?.split('@')[1]) {
      throw new Error(
        "InvalidAccessError: Failed to set remote answer sdp: The order of m-lines in answer doesn't match order in offer. Rejecting answer.",
      );
    }
    if (origin) this.remoteOrigin = origin;
    this.remoteDescription = description;
    this.signalingState = description.type === 'offer' ? 'have-remote-offer' : 'stable';
  }

  candidates: RTCIceCandidateInit[] = [];
  async addIceCandidate(candidate: RTCIceCandidateInit) {
    if (this.signalingState === 'stable' && !this.remoteDescription) {
      throw new Error('no remote description');
    }
    this.candidates.push(candidate);
  }

  /** How many ICE restarts this connection was asked for — the cheapest rung of the ladder. */
  restartIceCalls = 0;
  restartIce() {
    this.restartIceCalls += 1;
    // A real restart re-gathers and renegotiates, which is the whole point of preferring it.
    this.queueNegotiation();
  }

  /** What `transportOf` reads. Empty unless a test says otherwise. */
  stats: Record<string, unknown>[] = [];
  async getStats() {
    return new Map(this.stats.map((report) => [report.id as string, report]));
  }

  close() {
    this.closed = true;
  }

  /** Test helper: pretend ICE produced a candidate. */
  emitCandidate(candidate: RTCIceCandidateInit) {
    this.onicecandidate?.({ candidate: { toJSON: () => candidate } });
  }

  /** Test helper: drive the connection state the recovery ladder reads. */
  setConnectionState(state: RTCPeerConnectionState) {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }
}

interface MeshOptions {
  /**
   * Swallow an outgoing message instead of publishing it — a lossy transport, which is what the
   * real one is. Mutable so a test can lose the opening handshake and then let the repair through.
   */
  drop?: (payload: unknown) => boolean;
}

/**
 * A clock the tests move by hand.
 *
 * The recovery ladder is defined in seconds and a test that waited them out would take a minute and
 * be flaky besides. Nothing here sleeps: `advance` moves the clock and `mesh.tick()` is the sweep.
 */
function makeClock() {
  let at = 1_000;
  return { now: () => at, advance: (ms: number) => (at += ms) };
}

function makeMesh(
  bus: InMemoryBus,
  dataset: object,
  selfId: string,
  callId: string,
  options: MeshOptions & { now?: () => number } = {},
) {
  const port = createInMemoryEphemeralPort(bus, selfId);
  const scope = port(dataset);
  if (!scope) throw new Error('expected a scope');

  const connections: FakePeerConnection[] = [];
  const streams: Map<string, MediaStream>[] = [];
  const errors: { context: string; error: unknown }[] = [];
  const recoveries: { peerId: string; rung: RecoveryRung; attempts: number }[] = [];
  const configs: RTCConfiguration[] = [];
  const sent: unknown[] = [];

  const underlying = scope.channel('rtc', { coalesce: false });
  const watchers = new Set<(result: { ok: boolean; ms: number }) => void>();
  underlying.onPublishResult?.((result) => watchers.forEach((cb) => cb(result)));

  /*
    Wrapped rather than replaced, so everything the in-memory port does still happens.

    `drop` models the transport's actual failure, which is the part worth getting right: a lost
    message is one the executor **accepted** and no peer received. That is precisely what
    `reliability: 'send-acked'` promises and the whole of what it promises. Reporting a *failure*
    instead would be a different bug — the mesh treats an unreported send as still in flight and
    would rightly refuse to repair around it forever.
  */
  const channel: SignallingChannel = {
    publish(payload, to) {
      sent.push(payload);
      if (options.drop?.(payload)) {
        watchers.forEach((cb) => cb({ ok: true, ms: 0 }));
        return;
      }
      underlying.publish(payload, to);
    },
    onMessage: (cb) => underlying.onMessage(cb),
    onPublishResult: (cb) => {
      watchers.add(cb);
      return () => watchers.delete(cb);
    },
  };

  const mesh = createCallMesh({
    callId,
    selfId,
    channel,
    now: options.now,
    // No timer: every test drives `tick()` itself, so a sweep never fires between an act and its
    // assertion. The interval is exercised by its own test below.
    sweepMs: 0,
    createPeerConnection: (configuration) => {
      configs.push(configuration);
      const pc = new FakePeerConnection();
      connections.push(pc);
      return pc as unknown as RTCPeerConnection;
    },
    onRemoteStreamsChanged: (s) => streams.push(s),
    onPeerRecovery: (peerId, attempt) => recoveries.push({ peerId, ...attempt }),
    onError: (context, error) => errors.push({ context, error }),
  });

  /** The connection currently serving a pair — the last one built, after any rebuilds. */
  const live = () => connections[connections.length - 1];

  return { mesh, connections, streams, errors, recoveries, configs, sent, live };
}

/** Everything the mesh published, narrowed to one message kind. */
const kinds = (sent: unknown[]) => sent.map((payload) => (payload as { kind?: string }).kind);

/** Let queued microtasks and promise chains settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// ── Tests ───────────────────────────────────────────────────────────────────

describe('call mesh', () => {
  let bus: InMemoryBus;
  const dataset = { id: 'space-1' };
  const callId = recordCallId('rec-abc');

  beforeEach(() => {
    bus = new InMemoryBus();
  });

  it('connects two peers, with exactly one surviving offer', async () => {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    const bob = makeMesh(bus, dataset, 'did:bob', callId);

    // Presence says both are in the call. Note neither sent a join message — see protocol.ts.
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    bob.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();

    expect(alice.connections).toHaveLength(1);
    expect(bob.connections).toHaveLength(1);

    /*
      Negotiation begins with the connection, not with the first track.

      This used to wait for `setOutboundTrack` — "no tracks, so nothing fired negotiationneeded" —
      and that premise was the bug: an agent sending nothing negotiated no m-sections, so there was
      nowhere for the *other* side's media to arrive either. Both sections are now declared up
      front, so the handshake happens once, when the pair connects.
    */
    await settle();
    await settle();

    expect(alice.connections[0].signalingState).toBe('stable');
    expect(bob.connections[0].signalingState).toBe('stable');
    // Exactly one offer survived the collision: one side answered the other.
    const answered = [alice, bob].filter((peer) => peer.connections[0].localDescription?.type === 'answer');
    expect(answered).toHaveLength(1);

    // And a track needs no further handshake — it attaches to a section that already exists.
    await alice.mesh.setOutboundTrack('audio', { kind: 'audio' } as MediaStreamTrack);
    await settle();

    expect(alice.connections[0].addedTracks).toEqual([]);
    expect(alice.errors).toEqual([]);
    expect(bob.errors).toEqual([]);
  });

  it('tunes the video sender for a screen track and restores it for the camera', async () => {
    vi.stubGlobal('RTCRtpSender', {
      getCapabilities: () => ({
        codecs: [
          { mimeType: 'video/AV1' },
          { mimeType: 'video/H264' },
          { mimeType: 'video/rtx' },
          { mimeType: 'video/VP8' },
        ],
      }),
    });
    try {
      const alice = makeMesh(bus, dataset, 'did:alice', callId);
      alice.mesh.setRoster(['did:alice', 'did:bob']);
      await settle();
      const pc = alice.connections[0];
      const video = pc.allTransceivers[1]!;
      const sender = video.sender as (typeof pc.senders)[number];

      await alice.mesh.setOutboundTrack('video', { kind: 'video', contentHint: 'detail' } as MediaStreamTrack);
      expect(sender.params).toMatchObject({
        encodings: [{ maxFramerate: 15, maxBitrate: 2_500_000 }],
        degradationPreference: 'maintain-resolution',
      });
      expect((pc.codecPreferences.get(sender) as { mimeType: string }[]).map((c) => c.mimeType)).toEqual([
        'video/VP8',
        'video/H264',
        'video/AV1',
        'video/rtx',
      ]);

      await alice.mesh.setOutboundTrack('video', { kind: 'video', contentHint: '' } as MediaStreamTrack);
      const encoding = (sender.params as { encodings: Record<string, unknown>[] }).encodings[0]!;
      expect(encoding.maxFramerate).toBeUndefined();
      expect(encoding.maxBitrate).toBeUndefined();
      expect(pc.codecPreferences.get(sender)).toEqual([]);
      expect(alice.errors).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('renegotiates an established connection so new codec preferences take effect', async () => {
    /*
      `setCodecPreferences` never raises `negotiationneeded`: on an established pair the new order
      is local until the next offer/answer, and nothing else was going to negotiate — so without an
      explicit exchange the screen's codec order (and the restored default after) never reached the
      wire. Both transitions must send a new offer through the ordinary negotiation path.
    */
    vi.stubGlobal('RTCRtpSender', {
      getCapabilities: () => ({
        codecs: [{ mimeType: 'video/VP8' }, { mimeType: 'video/H264' }, { mimeType: 'video/AV1' }],
      }),
    });
    try {
      const alice = makeMesh(bus, dataset, 'did:alice', callId);
      const bob = makeMesh(bus, dataset, 'did:bob', callId);
      alice.mesh.setRoster(['did:alice', 'did:bob']);
      bob.mesh.setRoster(['did:alice', 'did:bob']);
      await settle();
      await settle();
      await settle();
      // A connected pair, its opening exchanges done — the state a share actually starts in.
      alice.live().setConnectionState('connected');
      bob.live().setConnectionState('connected');
      await settle();
      await settle();

      const descriptions = () => alice.sent.filter((p) => (p as { kind?: string }).kind === 'description').length;
      const before = descriptions();

      await alice.mesh.setOutboundTrack('video', { kind: 'video', contentHint: 'detail' } as MediaStreamTrack);
      await settle();
      await settle();

      expect(descriptions(), 'the codec change offered again').toBeGreaterThan(before);
      expect(alice.live().signalingState).toBe('stable');
      expect(bob.live().signalingState).toBe('stable');

      const restored = descriptions();
      await alice.mesh.setOutboundTrack('video', { kind: 'video', contentHint: '' } as MediaStreamTrack);
      await settle();
      await settle();

      expect(descriptions(), 'restoring the defaults offered again too').toBeGreaterThan(restored);
      expect(alice.live().signalingState).toBe('stable');
      expect(bob.live().signalingState).toBe('stable');
      expect(alice.errors).toEqual([]);
      expect(bob.errors).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('applies overlapping video swaps in order, so the camera cannot keep the screen tuning', async () => {
    /*
      The store fires `setOutboundTrack` without awaiting it, so a quick start-then-stop is two
      calls in flight at once — each `replaceTrack` then a tune of the *same* sender. Held back on
      the first write, the unserialised version let the screen tune resolve last and stamp its caps
      and codec order onto the camera that had already resumed.
    */
    vi.stubGlobal('RTCRtpSender', {
      getCapabilities: () => ({ codecs: [{ mimeType: 'video/VP8' }, { mimeType: 'video/H264' }] }),
    });
    try {
      const alice = makeMesh(bus, dataset, 'did:alice', callId);
      alice.mesh.setRoster(['did:alice', 'did:bob']);
      await settle();
      const pc = alice.connections[0];
      const sender = pc.allTransceivers[1]!.sender as (typeof pc.senders)[number];

      // Hold the screen tune's parameter write, so the camera swap catches up mid-tune.
      let writes = 0;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const apply = sender.setParameters;
      sender.setParameters = (p: Record<string, unknown>) => {
        writes += 1;
        return writes === 1 ? gate.then(() => apply(p)) : apply(p);
      };

      const sharing = alice.mesh.setOutboundTrack('video', {
        kind: 'video',
        contentHint: 'detail',
      } as MediaStreamTrack);
      const stopping = alice.mesh.setOutboundTrack('video', { kind: 'video', contentHint: '' } as MediaStreamTrack);
      await settle();
      release();
      await Promise.all([sharing, stopping]);
      await settle();

      const encoding = (sender.params as { encodings: Record<string, unknown>[] }).encodings[0]!;
      expect(encoding.maxFramerate).toBeUndefined();
      expect(encoding.maxBitrate).toBeUndefined();
      expect(pc.codecPreferences.get(sender)).toEqual([]);
      expect(alice.errors).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('retries a refused camera reset, and reports a refusal that persists', async () => {
    /*
      `setParameters` can refuse — the transceiver is mid-negotiation, or the browser just will not.
      A single swallowed refusal leaves the resumed camera capped and ordered like a share, so the
      write is tried once more; a sender that still refuses is reported rather than left.
    */
    vi.stubGlobal('RTCRtpSender', {
      getCapabilities: () => ({ codecs: [{ mimeType: 'video/VP8' }, { mimeType: 'video/H264' }] }),
    });
    try {
      const alice = makeMesh(bus, dataset, 'did:alice', callId);
      alice.mesh.setRoster(['did:alice', 'did:bob']);
      await settle();
      const pc = alice.connections[0];
      const sender = pc.allTransceivers[1]!.sender as (typeof pc.senders)[number];
      const realSet = sender.setParameters;

      await alice.mesh.setOutboundTrack('video', { kind: 'video', contentHint: 'detail' } as MediaStreamTrack);

      // The camera reset is refused once — a transient refusal is reconciled by the retry.
      let refused = false;
      sender.setParameters = (p: Record<string, unknown>) => {
        if (!refused) {
          refused = true;
          return Promise.reject(new Error('InvalidStateError'));
        }
        return realSet(p);
      };

      await alice.mesh.setOutboundTrack('video', { kind: 'video', contentHint: '' } as MediaStreamTrack);
      const encoding = (sender.params as { encodings: Record<string, unknown>[] }).encodings[0]!;
      expect(encoding.maxFramerate).toBeUndefined();
      expect(encoding.maxBitrate).toBeUndefined();
      expect(alice.errors, 'reconciled without reporting').toEqual([]);

      // A refusal that persists is not silently left — the share goes out untuned and says so.
      sender.setParameters = () => Promise.reject(new Error('still refused'));
      await alice.mesh.setOutboundTrack('video', { kind: 'video', contentHint: 'detail' } as MediaStreamTrack);
      expect(alice.errors.length, 'a persistent refusal is reported').toBeGreaterThan(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('negotiates a video section even when this agent has no camera', async () => {
    /*
      The bug this whole arrangement exists for, reported from two-agent testing: with the camera
      blocked, the other agent's video stayed on "Connecting…" forever — and starting a *screen
      share* made it appear, which is what identified it. A peer connection carries only the kinds
      it negotiated a section for, so an agent sending no video agreed no video m-line, and their
      camera had nowhere to land. Sharing a screen added a video track, which created the section,
      which finally let the incoming video through.
    */
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();

    // Audio only — a camera-blocked agent, which is the reported case.
    await alice.mesh.setOutboundTrack('audio', { kind: 'audio' } as MediaStreamTrack);
    await settle();

    expect(alice.connections[0].transceivers.map((t) => t.kind).sort()).toEqual(['audio', 'video']);
  });

  it('survives glare: both peers offering at once still converges', async () => {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    const bob = makeMesh(bus, dataset, 'did:bob', callId);

    alice.mesh.setRoster(['did:alice', 'did:bob']);
    bob.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();

    // Both connections declare their sections in the same tick, so both offer — the collision
    // perfect negotiation exists to resolve, and now the ordinary case rather than a contrived one.
    await Promise.all([
      alice.mesh.setOutboundTrack('audio', { kind: 'audio' } as MediaStreamTrack),
      bob.mesh.setOutboundTrack('audio', { kind: 'audio' } as MediaStreamTrack),
    ]);
    await settle();
    await settle();
    await settle();

    // 'did:bob' > 'did:alice', so Bob is polite and yields. Both must end stable: the failure this
    // guards is the symmetric one where each ignores the other and neither ever connects.
    expect(alice.connections[0].signalingState).toBe('stable');
    expect(bob.connections[0].signalingState).toBe('stable');
    expect(alice.errors).toEqual([]);
    expect(bob.errors).toEqual([]);
  });

  it('tears down a connection when presence drops the peer from the roster', async () => {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    makeMesh(bus, dataset, 'did:bob', callId);

    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();
    expect(alice.connections[0].closed).toBe(false);

    // Bob's laptop closed. Presence evicts him on TTL; no 'leave' message is ever sent.
    alice.mesh.setRoster(['did:alice']);
    expect(alice.connections[0].closed).toBe(true);
    expect(alice.mesh.remoteStreams().size).toBe(0);
  });

  it('ignores signalling from an agent the roster does not include', async () => {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    alice.mesh.setRoster(['did:alice']);

    // A stranger offers out of the blue. Without the roster check this would open a connection.
    bus.deliver(bus.keyFor(dataset), 'rtc', 'did:mallory', {
      v: CALL_PROTOCOL_VERSION,
      call: callId,
      to: 'did:alice',
      kind: 'description',
      description: { type: 'offer', sdp: 'x' },
    });
    await settle();

    expect(alice.connections).toHaveLength(0);
    expect(alice.errors).toEqual([]);
  });

  it('ignores traffic for a different call in the same space', async () => {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    const other = recordCallId('rec-other');
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();

    const before = alice.connections[0].remoteDescription;
    bus.deliver(bus.keyFor(dataset), 'rtc', 'did:bob', {
      v: CALL_PROTOCOL_VERSION,
      call: other,
      to: 'did:alice',
      kind: 'description',
      description: { type: 'offer', sdp: 'wrong-call' },
    });
    await settle();

    // Two calls in one space share a channel, so without the id check a renegotiation in the
    // anchored call would be applied to the space call's connection.
    expect(alice.connections[0].remoteDescription).toBe(before);
  });

  it('re-emits when an inbound track stops receiving, and again when it comes back', async () => {
    /*
      The frozen-peer bug, from the receiving side.

      A remote track does not END when its sender goes away — it stays `readyState === 'live'` for as
      long as the connection object exists, and what changes is `muted`, which the browser sets when
      RTP stops arriving. Only `ended` was wired up, for the camera→screen replacement case, so
      nothing told the store that a peer's picture had stopped: their `<video>` kept its `srcObject`
      and went on painting the last frame it had decoded, for as long as the roster kept the tile.

      Both edges, because a connection that recovers unmutes the same track and a tile that had
      fallen back to an avatar has to come back without waiting for some unrelated event.
    */
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();

    const listeners = new Map<string, () => void>();
    const track = {
      kind: 'video',
      readyState: 'live',
      muted: false,
      addEventListener: (name: string, cb: () => void) => listeners.set(name, cb),
    } as unknown as MediaStreamTrack;

    alice.connections[0].ontrack?.({ track });
    const afterArrival = alice.streams.length;
    expect(listeners.has('mute'), 'the mesh listens for the track going quiet').toBe(true);
    expect(listeners.has('unmute'), 'and for it coming back').toBe(true);

    listeners.get('mute')?.();
    expect(alice.streams.length, 'a muted track is reported').toBe(afterArrival + 1);

    listeners.get('unmute')?.();
    expect(alice.streams.length, 'so is it unmuting').toBe(afterArrival + 2);

    // The track stays in the stream through both: muting is not removal, and a tile that dropped its
    // track object would remount the `<video>` rather than swapping what it draws.
    expect(alice.streams[alice.streams.length - 1].get('did:bob')?.getVideoTracks()).toEqual([track]);
  });

  it('replaces rather than re-adds when an outbound track changes', async () => {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();

    const camera = { kind: 'video' } as MediaStreamTrack;
    const screen = { kind: 'video' } as MediaStreamTrack;

    await alice.mesh.setOutboundTrack('video', camera);
    await alice.mesh.setOutboundTrack('video', screen);

    // One sender, swapped, and no topology change at all — this is what makes camera↔screen
    // instant and renegotiation-free.
    expect(alice.connections[0].addedTracks).toEqual([]);
    expect(alice.connections[0].getSenders().filter((s) => s.track)).toHaveLength(1);
    expect(alice.connections[0].getSenders().find((s) => s.track)?.track).toBe(screen);
  });

  it('reuses the sender after the outbound track is cleared, rather than adding a second one', async () => {
    /*
      The frozen-screen bug, in three calls.

      Stopping a share from the browser's own "Stop sharing" bar with no camera to fall back to
      publishes `null`, which becomes `replaceTrack(null)` — and a sender whose track is null cannot
      be found by `getSenders().find((s) => s.track?.kind === 'video')`. Sharing again therefore took
      the `addTrack` branch and gave the peer a *second* video track. Their `<video>` renders the
      first one in the stream, which is the dead one, so their view stayed frozen on the last shared
      frame for the rest of the call — restarting the share did not recover it.
    */
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();

    const screen = { kind: 'video' } as MediaStreamTrack;
    const screenAgain = { kind: 'video' } as MediaStreamTrack;

    await alice.mesh.setOutboundTrack('video', screen);
    await alice.mesh.setOutboundTrack('video', null);
    await alice.mesh.setOutboundTrack('video', screenAgain);

    // No `addTrack` at all: the second share reuses the section the peer already has, so it needs
    // no renegotiation and their existing tile simply resumes.
    expect(alice.connections[0].addedTracks).toEqual([]);
    expect(alice.connections[0].getSenders().filter((s) => s.track)).toHaveLength(1);
    expect(alice.connections[0].getSenders().find((s) => s.track)?.track).toBe(screenAgain);
  });

  it('stops sending when the outbound track is cleared', async () => {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();

    await alice.mesh.setOutboundTrack('video', { kind: 'video' } as MediaStreamTrack);
    await alice.mesh.setOutboundTrack('video', null);

    expect(alice.connections[0].getSenders().every((sender) => sender.track === null)).toBe(true);
  });

  it('sends a peer joining mid-call the media already being sent', async () => {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    alice.mesh.setRoster(['did:alice']);
    const track = { kind: 'audio' } as MediaStreamTrack;
    await alice.mesh.setOutboundTrack('audio', track);

    // Bob arrives after Alice's mic was already on.
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();

    // Attached to the section created with the connection, rather than added as a new one.
    expect(alice.connections[0].addedTracks).toEqual([]);
    expect(alice.connections[0].getSenders().find((sender) => sender.track)?.track).toBe(track);
  });

  it('stops negotiating once closed', async () => {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();

    alice.mesh.close();
    expect(alice.connections[0].closed).toBe(true);

    bus.deliver(bus.keyFor(dataset), 'rtc', 'did:bob', {
      v: CALL_PROTOCOL_VERSION,
      call: callId,
      to: 'did:alice',
      kind: 'description',
      description: { type: 'offer', sdp: 'late' },
    });
    await settle();

    expect(alice.errors).toEqual([]);
  });
});

describe('an unordered transport', () => {
  /**
   * The channel dispatches sends concurrently and the port's own capabilities say
   * `reliability: 'send-acked'` — so a candidate overtaking the description it belongs to is not a
   * race to be defended against, it is the ordinary case. It used to be thrown away: `addIceCandidate`
   * throws with no remote description, and the mesh caught that and moved on.
   */
  let bus: InMemoryBus;
  const dataset = { id: 'space-1' };
  const callId = recordCallId('rec-abc');

  beforeEach(() => {
    bus = new InMemoryBus();
  });

  const offerFrom = (from: string) => ({
    v: CALL_PROTOCOL_VERSION,
    call: callId,
    to: 'did:alice',
    kind: 'description' as const,
    description: { type: 'offer' as const, sdp: `${from}-offer` },
  });

  const candidateFrom = (candidate: string) => ({
    v: CALL_PROTOCOL_VERSION,
    call: callId,
    to: 'did:alice',
    kind: 'ice' as const,
    candidate: { candidate },
  });

  it('holds candidates that arrive before the description, and applies them after', async () => {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    alice.mesh.setRoster(['did:alice', 'did:aaron']);
    await settle();

    // Three candidates overtake the offer they belong to.
    bus.deliver(bus.keyFor(dataset), 'rtc', 'did:aaron', candidateFrom('a'));
    bus.deliver(bus.keyFor(dataset), 'rtc', 'did:aaron', candidateFrom('b'));
    bus.deliver(bus.keyFor(dataset), 'rtc', 'did:aaron', candidateFrom('c'));
    await settle();

    // Nothing applied and, crucially, nothing lost or reported as an error.
    expect(alice.live().candidates).toEqual([]);
    expect(alice.errors).toEqual([]);

    bus.deliver(bus.keyFor(dataset), 'rtc', 'did:aaron', offerFrom('did:aaron'));
    await settle();

    // All three, in the order they were sent: a candidate is not optional, it is a route that may
    // be the only one that works.
    expect(alice.live().candidates.map((c) => c.candidate)).toEqual(['a', 'b', 'c']);
    expect(alice.errors).toEqual([]);
  });

  it('does not hold candidates without bound, for a peer whose description never comes', async () => {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    alice.mesh.setRoster(['did:alice', 'did:aaron']);
    await settle();

    for (let n = 0; n < 500; n += 1) {
      bus.deliver(bus.keyFor(dataset), 'rtc', 'did:aaron', candidateFrom(`c${n}`));
    }
    await settle();
    bus.deliver(bus.keyFor(dataset), 'rtc', 'did:aaron', offerFrom('did:aaron'));
    await settle();

    // Bounded, and it kept the *earliest* — a full gathering round is what matters, and host
    // candidates come first and are the ones most likely to connect.
    expect(alice.live().candidates.length).toBeLessThanOrEqual(64);
    expect(alice.live().candidates[0]?.candidate).toBe('c0');
  });

  it('applies signalling one message at a time', async () => {
    /*
      Two descriptions delivered in the same tick used to run concurrently: each awaits
      `setRemoteDescription`, so the collision test read `makingOffer` and `signalingState` at a
      moment that was already stale, and the two could be applied out of order. The queue is what
      makes the state machine a state machine.
    */
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    alice.mesh.setRoster(['did:alice', 'did:aaron']);
    await settle();

    bus.deliver(bus.keyFor(dataset), 'rtc', 'did:aaron', offerFrom('first'));
    bus.deliver(bus.keyFor(dataset), 'rtc', 'did:aaron', {
      ...offerFrom('second'),
      description: { type: 'offer' as const, sdp: 'second-offer' },
    });
    await settle();
    await settle();

    // The later one is what the connection ends up on, and nothing threw on the way.
    expect(alice.live().remoteDescription?.sdp).toBe('second-offer');
    expect(alice.errors).toEqual([]);
  });
});

describe('recovering a pair that did not connect', () => {
  let bus: InMemoryBus;
  const dataset = { id: 'space-1' };
  const callId = recordCallId('rec-abc');

  beforeEach(() => {
    bus = new InMemoryBus();
  });

  it('resends a description that was lost, rather than rebuilding the connection', async () => {
    /*
      The deadlock, end to end, and the reason any of this exists.

      Alice is impolite ('did:alice' < 'did:bob'), so on a collision she ignores Bob's offer and
      expects her own to win. Her own is the one the transport drops. Both then wait forever:
      `connectionState` never reaches `failed`, so nothing was even reportable — the tile spun
      "Connecting…" for the rest of the call, and leaving and rejoining was the only way out.
    */
    const clock = makeClock();
    let losing = true;
    const alice = makeMesh(bus, dataset, 'did:alice', callId, {
      now: clock.now,
      drop: (payload) => losing && (payload as { kind?: string }).kind === 'description',
    });
    const bob = makeMesh(bus, dataset, 'did:bob', callId, { now: clock.now });

    alice.mesh.setRoster(['did:alice', 'did:bob']);
    bob.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();
    await settle();
    await settle();

    // Deadlocked exactly as described: Alice never heard an answer, Bob never heard an offer he
    // could use, and neither connection is anywhere near `failed`.
    expect(alice.live().signalingState).toBe('have-local-offer');
    expect(alice.live().remoteDescription).toBeNull();

    // The transport recovers, and the sweep notices the handshake never finished.
    losing = false;
    clock.advance(HANDSHAKE_GRACE_MS + 1);
    alice.mesh.tick();
    await settle();
    await settle();
    await settle();

    expect(alice.recoveries.map((r) => r.rung)).toEqual(['resend']);
    // The connection was never rebuilt — nothing was wrong with it, only with the message.
    expect(alice.connections).toHaveLength(1);
    expect(bob.live().remoteDescription?.type).toBe('offer');
    expect(alice.live().signalingState).toBe('stable');
    expect(alice.errors).toEqual([]);
    expect(bob.errors).toEqual([]);
  });

  it("holds the answerer's own offer until the pair connects", async () => {
    /*
      Answering leaves Bob with transceivers of his own to negotiate, so an offer follows at once. If
      his answer was lost, Alice still has her offer out, reads his as glare and negotiates afresh,
      and both take the same DTLS role — "Failed to set SSL role for the transport". Connecting is
      what proves the answer arrived, so his offer waits for it.
    */
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    const bob = makeMesh(bus, dataset, 'did:bob', callId, {
      drop: (payload) => (payload as { description?: { type?: string } }).description?.type === 'answer',
    });
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    bob.mesh.setRoster(['did:alice', 'did:bob']);
    // As in a browser: Bob's own sections are not all in Alice's offer, so his answer leaves them to
    // negotiate, and `negotiationneeded` fires while the answer is still being set.
    const pc = bob.live() as unknown as {
      setLocalDescription(description?: RTCSessionDescriptionInit): Promise<void>;
      localDescription: RTCSessionDescriptionInit | null;
      queueNegotiation(): void;
    };
    const setLocal = pc.setLocalDescription.bind(pc);
    pc.setLocalDescription = async (description) => {
      await setLocal(description);
      if (pc.localDescription?.type === 'answer') pc.queueNegotiation();
    };
    for (let i = 0; i < 4; i += 1) await settle();

    const lastFromBob = () =>
      bob.sent
        .map((payload) => (payload as { description?: { type?: string } }).description?.type)
        .filter(Boolean)
        .slice(-1)[0];
    expect(bob.live().localDescription?.type).toBe('answer');
    expect(lastFromBob()).toBe('answer');
    expect(alice.live().signalingState).toBe('have-local-offer');

    // Connected: the answer demonstrably arrived, and the held offer goes.
    bob.live().setConnectionState('connected');
    for (let i = 0; i < 4; i += 1) await settle();
    expect(lastFromBob()).toBe('offer');
    expect(alice.errors).toEqual([]);
    expect(bob.errors).toEqual([]);
  });

  it('resends the answer when that is the half that was lost', async () => {
    /*
      The other direction of the same failure, and the one the first version of this ladder missed.

      When the *answer* is dropped, the answerer has a remote description and believes it is done
      while the offerer is still waiting — so a rung gated on "we never got a remote description"
      skipped straight past the cheap fix and rebuilt both connections to recover one message.
      Nothing is wrong with either peer connection here.
    */
    const clock = makeClock();
    const alice = makeMesh(bus, dataset, 'did:alice', callId, { now: clock.now });
    // Bob answers, and his answer never arrives. He is polite, so his deadline is the doubled one.
    const bob = makeMesh(bus, dataset, 'did:bob', callId, {
      now: clock.now,
      drop: (payload) => (payload as { kind?: string }).kind === 'description',
    });

    alice.mesh.setRoster(['did:alice', 'did:bob']);
    bob.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();
    await settle();
    await settle();

    // Bob heard the offer and answered it; Alice heard nothing back.
    expect(bob.live().remoteDescription?.type).toBe('offer');
    expect(bob.live().localDescription?.type).toBe('answer');
    expect(alice.live().remoteDescription).toBeNull();

    clock.advance(HANDSHAKE_GRACE_MS * 2 + 1);
    bob.mesh.tick();
    await settle();

    expect(bob.recoveries.map((r) => r.rung)).toEqual(['resend']);
    expect(bob.connections).toHaveLength(1);
  });

  it('resends a description once, then escalates rather than repeating it', async () => {
    // A peer that did not act on the same description twice is not a peer waiting for a third copy.
    const clock = makeClock();
    const alice = makeMesh(bus, dataset, 'did:alice', callId, {
      now: clock.now,
      drop: (payload) => (payload as { kind?: string }).kind === 'description',
    });
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();
    await settle();

    clock.advance(HANDSHAKE_GRACE_MS + 1);
    alice.mesh.tick();
    await settle();
    clock.advance(RECOVERY_INTERVAL_MS + 1);
    alice.mesh.tick();
    await settle();
    await settle();

    expect(alice.recoveries.map((r) => r.rung)).toEqual(['resend', 'rebuild']);
  });

  it('restarts ICE when a connected pair fails, before throwing anything away', async () => {
    const clock = makeClock();
    const alice = makeMesh(bus, dataset, 'did:alice', callId, { now: clock.now });
    const bob = makeMesh(bus, dataset, 'did:bob', callId, { now: clock.now });

    alice.mesh.setRoster(['did:alice', 'did:bob']);
    bob.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();
    await settle();
    await settle();

    alice.live().setConnectionState('connected');
    alice.live().setConnectionState('failed');
    await settle();

    clock.advance(RECOVERY_INTERVAL_MS + 1);
    alice.mesh.tick();
    await settle();

    // The rung the W3C's own perfect-negotiation example includes and this file did not: the peer
    // connection, its transceivers and its DTLS session all survive, and only the route is re-gathered.
    expect(alice.live().restartIceCalls).toBe(1);
    expect(alice.recoveries.map((r) => r.rung)).toEqual(['ice-restart']);
    expect(alice.connections).toHaveLength(1);
  });

  it('gives a disconnected pair a shorter grace, since it often comes back by itself', async () => {
    const clock = makeClock();
    const alice = makeMesh(bus, dataset, 'did:alice', callId, { now: clock.now });
    const bob = makeMesh(bus, dataset, 'did:bob', callId, { now: clock.now });

    alice.mesh.setRoster(['did:alice', 'did:bob']);
    bob.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();
    await settle();
    await settle();

    alice.live().setConnectionState('connected');
    alice.live().setConnectionState('disconnected');

    clock.advance(DISCONNECT_GRACE_MS - 1);
    alice.mesh.tick();
    expect(alice.live().restartIceCalls).toBe(0);

    clock.advance(2);
    alice.mesh.tick();
    await settle();
    expect(alice.live().restartIceCalls).toBe(1);
  });

  it('rebuilds the pair, and says so, once the cheaper rungs have not worked', async () => {
    const clock = makeClock();
    const alice = makeMesh(bus, dataset, 'did:alice', callId, { now: clock.now });
    const bob = makeMesh(bus, dataset, 'did:bob', callId, { now: clock.now });

    alice.mesh.setRoster(['did:alice', 'did:bob']);
    bob.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();
    await settle();
    await settle();

    // A pair that connected, so there is a remote description and nothing to resend — but whose
    // `restartIce` the host does not implement. Straight to the last rung.
    alice.live().setConnectionState('connected');
    alice.live().setConnectionState('failed');
    (alice.live() as { restartIce?: unknown }).restartIce = undefined;

    clock.advance(RECOVERY_INTERVAL_MS + 1);
    alice.mesh.tick();
    await settle();
    await settle();

    expect(alice.recoveries.map((r) => r.rung)).toEqual(['rebuild']);
    expect(alice.connections).toHaveLength(2);
    expect(alice.connections[0].closed).toBe(true);
    // And the peer is told, or it would be left holding a connection to a session that is gone.
    expect(kinds(alice.sent)).toContain('reset');
    expect(bob.connections).toHaveLength(2);
  });

  it('answers a reset without sending one back', async () => {
    // Two peers each answering a reset with a reset is a loop with no floor, and it would run for
    // as long as the call did.
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();

    bus.deliver(bus.keyFor(dataset), 'rtc', 'did:bob', {
      v: CALL_PROTOCOL_VERSION,
      call: callId,
      to: 'did:alice',
      kind: 'reset',
    });
    await settle();
    await settle();

    expect(alice.connections).toHaveLength(2);
    expect(kinds(alice.sent)).not.toContain('reset');
  });

  it('stops repairing after a few attempts, so a spinner is not a promise', async () => {
    const clock = makeClock();
    const alice = makeMesh(bus, dataset, 'did:alice', callId, { now: clock.now });
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();

    for (let n = 0; n < MAX_RECOVERY_ATTEMPTS + 3; n += 1) {
      clock.advance(HANDSHAKE_GRACE_MS + RECOVERY_INTERVAL_MS + 1);
      alice.mesh.tick();
      await settle();
    }

    // A pair that has failed a full ladder is behind a NAT that needs TURN or on a network that is
    // down, and a fifth attempt is not persistence. Stopping lets the tile say so.
    expect(alice.recoveries.length).toBe(MAX_RECOVERY_ATTEMPTS);
  });

  it('lets the impolite peer repair first, and the polite one wait', async () => {
    const clock = makeClock();
    // Alice is impolite for this pair; Bob is polite. Neither ever hears from the other.
    const alice = makeMesh(bus, dataset, 'did:alice', callId, { now: clock.now, drop: () => true });
    const bob = makeMesh(bus, dataset, 'did:bob', callId, { now: clock.now, drop: () => true });

    alice.mesh.setRoster(['did:alice', 'did:bob']);
    bob.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();
    await settle();

    clock.advance(HANDSHAKE_GRACE_MS + 1);
    alice.mesh.tick();
    bob.mesh.tick();
    await settle();

    // Two peers restarting ICE at each other is the glare problem one layer up, and this pair
    // already has a deterministic way to pick one of them.
    expect(alice.recoveries).toHaveLength(1);
    expect(bob.recoveries).toHaveLength(0);

    // The polite side is not merely passive, though — it covers the case the impolite side cannot
    // see, where that peer has no slot for this pair at all and so notices nothing.
    clock.advance(HANDSHAKE_GRACE_MS + 1);
    bob.mesh.tick();
    await settle();
    expect(bob.recoveries).toHaveLength(1);
  });

  it('waits while a send is still outstanding, rather than piling onto a stalled transport', async () => {
    /*
      The distinction the whole ladder turns on. An offer that has not been delivered and an offer
      that was lost look identical from here — and the AD4M adapter measures the *first* broadcast on
      a fresh neighbourhood at eighteen seconds. Repairing that one adds sends to the executor that is
      the reason nothing has moved.
    */
    const clock = makeClock();
    const results: ((r: { ok: boolean; ms: number }) => void)[] = [];
    let published = 0;

    const channel: SignallingChannel = {
      publish: () => (published += 1),
      onMessage: () => () => {},
      onPublishResult: (cb) => {
        results.push(cb);
        return () => {};
      },
    };

    const mesh = createCallMesh({
      callId,
      selfId: 'did:alice',
      channel,
      now: clock.now,
      sweepMs: 0,
      createPeerConnection: () => new FakePeerConnection() as unknown as RTCPeerConnection,
    });

    mesh.setRoster(['did:alice', 'did:bob']);
    await settle();
    const duringHandshake = published;
    expect(duringHandshake).toBeGreaterThan(0);

    clock.advance(HANDSHAKE_GRACE_MS * 4);
    mesh.tick();
    await settle();

    // Nothing added while the offer is unaccounted for.
    expect(published).toBe(duringHandshake);

    // The transport reports, so now the silence means something.
    results.forEach((cb) => cb({ ok: true, ms: 18_000 }));
    await settle();
    mesh.tick();
    await settle();

    expect(published).toBeGreaterThan(duringHandshake);
    mesh.close();
  });

  it('forgets a pair’s failures once it connects', async () => {
    // The budget bounds one failure, not a session: a call that drops and recovers twice must not
    // arrive at the ceiling while nothing is wrong.
    const clock = makeClock();
    const alice = makeMesh(bus, dataset, 'did:alice', callId, { now: clock.now });
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();

    clock.advance(HANDSHAKE_GRACE_MS + 1);
    alice.mesh.tick();
    await settle();
    expect(alice.recoveries).toHaveLength(1);

    alice.live().setConnectionState('connected');
    alice.live().setConnectionState('failed');

    for (let n = 0; n < MAX_RECOVERY_ATTEMPTS; n += 1) {
      clock.advance(RECOVERY_INTERVAL_MS + 1);
      alice.mesh.tick();
      await settle();
    }

    // Four more after the reset, rather than three more before hitting a ceiling it had already
    // spent one attempt against.
    expect(alice.recoveries).toHaveLength(1 + MAX_RECOVERY_ATTEMPTS);
  });

  it('reconnects one peer on request, whatever the connection claims to be', async () => {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    const bob = makeMesh(bus, dataset, 'did:bob', callId);
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    bob.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();
    await settle();
    await settle();

    // Deliberately healthy: whether a connection is bad enough is a judgement the person watching it
    // makes better than `connectionState` does.
    alice.live().setConnectionState('connected');
    alice.mesh.reconnect('did:bob');
    await settle();
    await settle();

    expect(alice.connections).toHaveLength(2);
    expect(alice.connections[0].closed).toBe(true);
    expect(kinds(alice.sent)).toContain('reset');
    // And the other end starts from the same place, rather than holding a session that is gone.
    expect(bob.connections).toHaveLength(2);
  });

  it('does nothing when asked to reconnect someone who is not in the call', async () => {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();

    alice.mesh.reconnect('did:nobody');
    await settle();

    expect(alice.connections).toHaveLength(1);
    expect(kinds(alice.sent)).not.toContain('reset');
  });

  it('repairs one pair per sweep', async () => {
    // A call whose network has just come back has every pair due at once, and rebuilding all of them
    // in one tick is a burst of offers onto the transport that made them fail.
    const clock = makeClock();
    const alice = makeMesh(bus, dataset, 'did:alice', callId, { now: clock.now });
    alice.mesh.setRoster(['did:alice', 'did:bob', 'did:carol', 'did:dave']);
    await settle();

    clock.advance(HANDSHAKE_GRACE_MS + 1);
    alice.mesh.tick();
    await settle();

    expect(alice.recoveries).toHaveLength(1);
  });
});

describe('a connected pair whose renegotiation went unanswered', () => {
  let bus: InMemoryBus;
  const dataset = { id: 'space-1' };
  const callId = recordCallId('rec-abc');

  beforeEach(() => {
    bus = new InMemoryBus();
  });

  /** Alice and Bob, negotiated and connected, with Bob's descriptions and Alice's answers droppable from here on. */
  async function connectedPair() {
    const clock = makeClock();
    const bobLoses = { description: false };
    const aliceLoses = { answer: false };
    const alice = makeMesh(bus, dataset, 'did:alice', callId, {
      now: clock.now,
      drop: (payload) =>
        aliceLoses.answer && (payload as { description?: { type?: string } }).description?.type === 'answer',
    });
    const bob = makeMesh(bus, dataset, 'did:bob', callId, {
      now: clock.now,
      drop: (payload) => bobLoses.description && (payload as { kind?: string }).kind === 'description',
    });
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    bob.mesh.setRoster(['did:alice', 'did:bob']);
    for (let i = 0; i < 4; i += 1) await settle();
    alice.live().setConnectionState('connected');
    bob.live().setConnectionState('connected');
    expect(alice.live().signalingState).toBe('stable');
    expect(bob.live().signalingState).toBe('stable');
    return { clock, alice, bob, bobLoses, aliceLoses };
  }

  /** The descriptions a mesh has published, newest last. */
  const descriptions = (sent: unknown[]) =>
    sent.filter((payload) => (payload as { kind?: string }).kind === 'description');

  /** Hand one of Bob's held messages to Alice, as though it had just arrived. */
  const toAlice = (payload: unknown) => bus.deliver(bus.keyFor(dataset), 'rtc', 'did:bob', payload);

  it('repairs a renegotiation reordered behind the answer it follows', async () => {
    /*
      The ordering the libwebrtc run found, pinned without timing. Bob answers Alice's offer, then
      offers his own media. His offer reaches Alice first, while hers is still out; Alice is
      impolite, so she reads it as glare and ignores it. Then the answer lands and the pair looks
      settled, with Bob's offer never answered.
    */
    const { clock, alice, bob, bobLoses } = await connectedPair();
    bobLoses.description = true;

    alice.live().restartIce();
    for (let i = 0; i < 4; i += 1) await settle();
    expect(bob.live().signalingState, 'Bob answered Alice').toBe('stable');
    bob.live().restartIce();
    for (let i = 0; i < 4; i += 1) await settle();
    const [answer, offer] = descriptions(bob.sent).slice(-2) as { description: { type: string } }[];
    expect(answer.description.type).toBe('answer');
    expect(offer.description.type).toBe('offer');

    toAlice(offer);
    for (let i = 0; i < 4; i += 1) await settle();
    toAlice(answer);
    for (let i = 0; i < 4; i += 1) await settle();
    expect(alice.live().signalingState, 'Alice settled on the answer').toBe('stable');
    expect(bob.live().signalingState, "and Bob's own offer was never answered").toBe('have-local-offer');

    bobLoses.description = false;
    clock.advance(RECOVERY_INTERVAL_MS);
    bob.mesh.tick();
    for (let i = 0; i < 4; i += 1) await settle();

    expect(bob.recoveries.map((r) => r.rung)).toEqual(['resend']);
    expect(bob.live().signalingState).toBe('stable');
    expect(alice.errors).toEqual([]);
    expect(bob.errors).toEqual([]);
  });

  it('drops a late duplicate answer instead of reporting an error', async () => {
    // Slow rather than lost: the resend fires, the peer answers both copies, and the second answer
    // arrives with nothing left to settle.
    const { clock, alice, bob, aliceLoses } = await connectedPair();

    aliceLoses.answer = true;
    bob.live().restartIce();
    for (let i = 0; i < 4; i += 1) await settle();
    const late = descriptions(alice.sent).slice(-1)[0];
    expect(bob.live().signalingState).toBe('have-local-offer');

    aliceLoses.answer = false;
    clock.advance(RECOVERY_INTERVAL_MS);
    bob.mesh.tick();
    for (let i = 0; i < 4; i += 1) await settle();
    expect(bob.live().signalingState).toBe('stable');

    bus.deliver(bus.keyFor(dataset), 'rtc', 'did:alice', late);
    for (let i = 0; i < 4; i += 1) await settle();

    expect(bob.errors).toEqual([]);
    expect(bob.live().signalingState).toBe('stable');
  });

  it('drops an answer to an offer the connection has since replaced', async () => {
    // A late copy of the answer to Bob's last offer reaches him while his next offer is out. Applied,
    // the browser refuses it ("The order of m-lines in answer doesn't match order in offer").
    const { clock, alice, bob, aliceLoses } = await connectedPair();
    bob.live().restartIce();
    for (let i = 0; i < 4; i += 1) await settle();
    const stale = descriptions(alice.sent).slice(-1)[0] as { description: { type: string } };
    expect(stale.description.type).toBe('answer');

    aliceLoses.answer = true;
    bob.live().restartIce();
    for (let i = 0; i < 4; i += 1) await settle();
    expect(bob.live().signalingState).toBe('have-local-offer');
    bus.deliver(bus.keyFor(dataset), 'rtc', 'did:alice', stale);
    for (let i = 0; i < 4; i += 1) await settle();
    expect(bob.errors).toEqual([]);
    expect(bob.live().signalingState).toBe('have-local-offer');

    // The answer to the current offer still settles it.
    aliceLoses.answer = false;
    clock.advance(RECOVERY_INTERVAL_MS);
    bob.mesh.tick();
    for (let i = 0; i < 4; i += 1) await settle();
    expect(bob.live().signalingState).toBe('stable');
    expect(bob.errors).toEqual([]);
  });

  it('ignores an offer overtaken by a later one', async () => {
    // Alice's earlier offer arrives after Bob applied her next one.
    const { alice, bob } = await connectedPair();
    alice.live().restartIce();
    for (let i = 0; i < 4; i += 1) await settle();
    const overtaken = descriptions(alice.sent).slice(-1)[0] as { description: { type: string } };
    expect(overtaken.description.type).toBe('offer');
    alice.live().restartIce();
    for (let i = 0; i < 4; i += 1) await settle();
    expect(bob.live().signalingState).toBe('stable');

    bus.deliver(bus.keyFor(dataset), 'rtc', 'did:alice', overtaken);
    for (let i = 0; i < 4; i += 1) await settle();
    expect(bob.errors).toEqual([]);
    expect(bob.live().signalingState).toBe('stable');
  });

  it("answers the peer's offer when negotiation is asked for while it is applied", async () => {
    /*
      The browser can fire `negotiationneeded` during the rollback that accepting the peer's offer
      starts. A description picked from the state when the handler runs is then the answer, and the
      answering path, finding the connection stable, makes an offer in its place: the roles swap.
    */
    const { alice, bob } = await connectedPair();
    const pc = bob.live() as unknown as {
      setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void>;
      onnegotiationneeded: (() => void) | null;
    };
    const setRemote = pc.setRemoteDescription.bind(pc);
    pc.setRemoteDescription = async (description) => {
      await setRemote(description);
      if (description.type === 'offer') pc.onnegotiationneeded?.();
    };
    const before = descriptions(bob.sent).length;

    alice.live().restartIce();
    for (let i = 0; i < 4; i += 1) await settle();

    const sent = descriptions(bob.sent).slice(before) as { description: { type: string } }[];
    expect(sent.map((message) => message.description.type)).toEqual(['answer']);
    expect(alice.live().signalingState).toBe('stable');
    expect(bob.live().signalingState).toBe('stable');
    expect(bob.errors).toEqual([]);
  });

  it('stops repairing a peer that never answers a renegotiation, across rebuilds', async () => {
    /*
      Each rebuilt connection connects before it renegotiates, which resets a slot's own budget. The
      renegotiation budget is the peer's, so resend → rebuild → connect → unanswered still runs out
      rather than dropping both sides' media every interval for the rest of the call.
    */
    const { clock, bob, bobLoses } = await connectedPair();
    bobLoses.description = true;

    for (let round = 0; round < MAX_RECOVERY_ATTEMPTS + 2; round += 1) {
      bob.live().setConnectionState('connected');
      bob.live().restartIce();
      for (let i = 0; i < 4; i += 1) await settle();
      clock.advance(RECOVERY_INTERVAL_MS);
      bob.mesh.tick();
      for (let i = 0; i < 4; i += 1) await settle();
    }
    const spent = bob.recoveries.length;
    expect(spent).toBeGreaterThan(0);

    bob.live().setConnectionState('connected');
    bob.live().restartIce();
    for (let i = 0; i < 4; i += 1) await settle();
    for (let n = 0; n < 4; n += 1) {
      clock.advance(RECOVERY_INTERVAL_MS);
      bob.mesh.tick();
      for (let i = 0; i < 4; i += 1) await settle();
    }

    expect(bob.recoveries).toHaveLength(spent);
  });

  it('gives a peer its renegotiation budget back once one is answered', async () => {
    const { clock, bob, bobLoses } = await connectedPair();

    for (let round = 0; round < MAX_RECOVERY_ATTEMPTS + 1; round += 1) {
      bobLoses.description = true;
      bob.live().setConnectionState('connected');
      bob.live().restartIce();
      for (let i = 0; i < 4; i += 1) await settle();
      bobLoses.description = false;
      clock.advance(RECOVERY_INTERVAL_MS);
      bob.mesh.tick();
      for (let i = 0; i < 4; i += 1) await settle();
      expect(bob.live().signalingState, `round ${round} recovered`).toBe('stable');
    }
  });

  it('gives the budget back when the repaired offer went out before the pair connected', async () => {
    /*
      The answerer's own offer usually leaves while ICE is still connecting, so it is not marked as
      a renegotiation when sent. Its repair happens once the pair reads connected, and the answer to
      that repair has to clear the budget too — or every reconnect that hits the reordering spends
      one attempt for good, and the fifth is left with no picture.
    */
    const clock = makeClock();
    const bobLoses = { description: false };
    const alice = makeMesh(bus, dataset, 'did:alice', callId, { now: clock.now });
    const bob = makeMesh(bus, dataset, 'did:bob', callId, {
      now: clock.now,
      drop: (payload) => bobLoses.description && (payload as { kind?: string }).kind === 'description',
    });
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    bob.mesh.setRoster(['did:alice', 'did:bob']);
    for (let i = 0; i < 4; i += 1) await settle();

    for (let round = 0; round < MAX_RECOVERY_ATTEMPTS + 1; round += 1) {
      bobLoses.description = true;
      bob.live().setConnectionState('connecting');
      bob.live().restartIce();
      for (let i = 0; i < 4; i += 1) await settle();
      bob.live().setConnectionState('connected');
      alice.live().setConnectionState('connected');
      bobLoses.description = false;
      clock.advance(RECOVERY_INTERVAL_MS);
      bob.mesh.tick();
      for (let i = 0; i < 4; i += 1) await settle();
      expect(bob.live().signalingState, `round ${round} recovered`).toBe('stable');
    }
  });

  it('resends an offer that never got its answer, though the pair reads connected', async () => {
    /*
      The answerer's media travels in an offer of its own, sent once the pair is up. Reordered behind
      the answer it follows, it reaches an impolite peer still waiting on its own offer, which reads
      it as glare and ignores it; lost outright, it never arrives. Either way the pair says
      `connected` and that direction carries nothing, and the ladder never looked at a connected
      pair. Found by running three meshes on libwebrtc over a reordering channel.
    */
    const { clock, alice, bob, bobLoses } = await connectedPair();

    bobLoses.description = true;
    bob.live().restartIce();
    await settle();
    await settle();
    expect(bob.live().signalingState).toBe('have-local-offer');
    expect(alice.live().signalingState, 'alice never heard it').toBe('stable');

    bobLoses.description = false;
    clock.advance(RECOVERY_INTERVAL_MS - 1);
    bob.mesh.tick();
    expect(bob.recoveries, 'not before the interval').toEqual([]);

    clock.advance(1);
    bob.mesh.tick();
    for (let i = 0; i < 3; i += 1) await settle();

    expect(bob.recoveries.map((r) => r.rung)).toEqual(['resend']);
    expect(bob.connections, 'a resend, not a rebuild').toHaveLength(1);
    expect(bob.live().signalingState).toBe('stable');
    expect(alice.errors).toEqual([]);
    expect(bob.errors).toEqual([]);
  });

  it('leaves a connected pair alone while nothing it offered is pending', async () => {
    const { clock, alice, bob } = await connectedPair();

    clock.advance(RECOVERY_INTERVAL_MS * 4);
    alice.mesh.tick();
    bob.mesh.tick();
    await settle();

    expect(alice.recoveries).toEqual([]);
    expect(bob.recoveries).toEqual([]);
  });

  it('rebuilds the pair when the resent offer goes unanswered too', async () => {
    const { clock, bob, bobLoses } = await connectedPair();

    bobLoses.description = true;
    bob.live().restartIce();
    await settle();
    await settle();

    clock.advance(RECOVERY_INTERVAL_MS);
    bob.mesh.tick();
    await settle();
    // The resend is lost as well, so a second interval later the ladder escalates.
    clock.advance(RECOVERY_INTERVAL_MS);
    bob.mesh.tick();
    await settle();

    expect(bob.recoveries.map((r) => r.rung)).toEqual(['resend', 'rebuild']);
    expect(kinds(bob.sent)).toContain('reset');
  });
});

describe('what a call is told about its own connections', () => {
  let bus: InMemoryBus;
  const dataset = { id: 'space-1' };
  const callId = recordCallId('rec-abc');

  beforeEach(() => {
    bus = new InMemoryBus();
  });

  it('gathers through public STUN, with a candidate pool ready before anybody asks', async () => {
    // ICE otherwise starts gathering at `setLocalDescription`, so the STUN round trip is spent
    // inside the handshake rather than while the permission prompt is still on screen.
    const { mesh, configs } = makeMesh(bus, dataset, 'did:alice', callId);
    mesh.setRoster(['did:alice', 'did:bob']);
    await settle();
    expect(configs[0]).toEqual({
      iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }],
      iceCandidatePoolSize: 1,
    });
  });

  it('says how the media is actually reaching the other end', async () => {
    /*
      The one fact that separates "this pair needs a relay" from "this pair's handshake was lost",
      which are otherwise the same spinner. `relay` means it only works because a TURN server is
      carrying it; nothing at all means nothing connected.
    */
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();

    alice.live().stats = [
      { id: 'pair-1', type: 'candidate-pair', state: 'failed', localCandidateId: 'cand-1' },
      { id: 'pair-2', type: 'candidate-pair', state: 'succeeded', localCandidateId: 'cand-2' },
      { id: 'cand-1', type: 'local-candidate', candidateType: 'host' },
      { id: 'cand-2', type: 'local-candidate', candidateType: 'relay' },
    ];

    expect(await alice.mesh.transportOf('did:bob')).toBe('relay');
    expect(await alice.mesh.transportOf('did:nobody')).toBeNull();
  });

  it('answers nothing rather than guessing when no pair has succeeded', async () => {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();

    alice.live().stats = [{ id: 'pair-1', type: 'candidate-pair', state: 'in-progress', localCandidateId: 'cand-1' }];
    expect(await alice.mesh.transportOf('did:bob')).toBeNull();
  });

  it('sweeps on its own timer when it is given one', async () => {
    // Every other test drives `tick()` by hand, which would leave the one line that actually makes
    // this run in production untested.
    const port = createInMemoryEphemeralPort(bus, 'did:alice');
    const scope = port(dataset);
    if (!scope) throw new Error('expected a scope');

    const clock = makeClock();
    const recoveries: RecoveryRung[] = [];
    const mesh = createCallMesh({
      callId,
      selfId: 'did:alice',
      channel: scope.channel('rtc', { coalesce: false }),
      now: clock.now,
      sweepMs: 1,
      createPeerConnection: () => new FakePeerConnection() as unknown as RTCPeerConnection,
      onPeerRecovery: (_peerId, attempt) => recoveries.push(attempt.rung),
    });

    mesh.setRoster(['did:alice', 'did:bob']);
    await settle();
    clock.advance(HANDSHAKE_GRACE_MS + 1);
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(recoveries.length).toBeGreaterThan(0);
    mesh.close();

    // And the timer goes with the mesh, or a closed call keeps sweeping for the life of the tab.
    const after = recoveries.length;
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(recoveries).toHaveLength(after);
  });
});

describe('protocol parsing', () => {
  const good = {
    v: CALL_PROTOCOL_VERSION,
    call: 'space:x',
    kind: 'description' as const,
    description: { type: 'offer' as const, sdp: 'v=0' },
  };

  it('accepts a well-formed description', () => {
    expect(parseCallMessage(good)).toEqual(good);
  });

  it.each([
    ['a mismatched version', { ...good, v: 99 }],
    ['a missing call id', { ...good, call: '' }],
    ['an unknown kind', { ...good, kind: 'chat' }],
    ['a non-object description', { ...good, description: 'offer' }],
    ['an invalid sdp type', { ...good, description: { type: 'nonsense', sdp: 'x' } }],
    ['a null payload', null],
    ['a string payload', 'offer'],
  ])('rejects %s', (_label, payload) => {
    expect(parseCallMessage(payload)).toBeNull();
  });

  it('carries which connections a message is between, and only as strings', () => {
    expect(parseCallMessage({ ...good, gen: 'g1', peerGen: 'g2' })).toEqual({ ...good, gen: 'g1', peerGen: 'g2' });
    // A malformed generation is dropped rather than failing the message: without one, the message
    // is read the way a peer predating generations is read.
    expect(parseCallMessage({ ...good, gen: 7, peerGen: { x: 1 } })).toEqual(good);
    expect(parseCallMessage({ v: CALL_PROTOCOL_VERSION, call: 'space:x', kind: 'reset', gen: 'g1' })).toEqual({
      v: CALL_PROTOCOL_VERSION,
      call: 'space:x',
      kind: 'reset',
      gen: 'g1',
    });
  });

  it('derives the same space call id on every peer', () => {
    // The whole point: no round trip is needed to agree on it, which would be circular.
    expect(recordCallId('rec-abc')).toBe(recordCallId('rec-abc'));
    expect(recordCallId('rec-abc')).not.toBe(recordCallId('rec-def'));
  });
});

describe('signalling that arrives before the roster', () => {
  /**
   * Dropping it was normally self-healing — both peers add tracks, so a discarded offer is followed
   * by another `negotiationneeded` a moment later. **A peer who denied the microphone has no
   * outbound tracks, so it never fires.** They joined, appeared on everyone's roster, and connected
   * to nobody in either direction, showing "Connecting…" forever because `connectionState` never
   * reaches `failed` and the honest error badge never appears.
   */
  let bus: InMemoryBus;
  const dataset = { id: 'space-1' };
  const callId = recordCallId('rec-abc');

  beforeEach(() => {
    bus = new InMemoryBus();
  });

  it('connects a peer whose roster arrived after the offer, with no tracks of their own', async () => {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    const bob = makeMesh(bus, dataset, 'did:bob', callId);

    // Alice knows about Bob and starts sending. Bob's presence has not ticked yet.
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await alice.mesh.setOutboundTrack('audio', { kind: 'audio' } as MediaStreamTrack);
    await settle();
    await settle();

    // Bob has no connection at all yet, so Alice's offer had nowhere to go.
    expect(bob.connections).toHaveLength(0);

    bob.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();
    await settle();

    /*
      Held rather than dropped: Alice's offer is replayed the moment the roster vouches for her, so
      it is acted on instead of being lost.

      The original reasoning here was that Bob "could not re-offer anyway, having denied the
      microphone and added no track". That is no longer true, and the change is the fix for the
      camera-blocked bug: every connection now declares its audio and video sections up front, so
      Bob has something to negotiate whether or not he has a single device. Which side ends up
      offering and which answering is then down to collision resolution and is not what this test is
      about — that the held message was replayed at all, and that the pair converges, is.
    */
    expect(bob.connections).toHaveLength(1);
    expect(bob.connections[0].remoteDescription?.type).toBe('offer');
    expect(bob.errors).toEqual([]);
    expect(alice.errors).toEqual([]);
  });

  it('does not negotiate with an agent the roster never lists', async () => {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    const stranger = makeMesh(bus, dataset, 'did:stranger', callId);

    // The stranger believes they are in the call and offers.
    stranger.mesh.setRoster(['did:stranger', 'did:alice']);
    await stranger.mesh.setOutboundTrack('audio', { kind: 'audio' } as MediaStreamTrack);
    await settle();
    await settle();

    // Alice's roster names somebody else entirely. Holding a message is not a promise to negotiate.
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();

    expect(alice.connections).toHaveLength(1);
    expect(alice.connections[0].remoteDescription).toBeNull();
  });

  it('bounds what it holds for an agent nobody has vouched for', async () => {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    const bob = makeMesh(bus, dataset, 'did:bob', callId);

    bob.mesh.setRoster(['did:alice', 'did:bob']);
    // Forty renegotiations and candidates before Alice ever hears of Bob. This buffers messages from
    // an agent the roster has not vouched for, so it must not be a memory target.
    for (let n = 0; n < 40; n += 1) {
      await bob.mesh.setOutboundTrack('audio', { kind: 'audio' } as MediaStreamTrack);
      await bob.mesh.setOutboundTrack('audio', null);
      bob.live().emitCandidate({ candidate: `c${n}` });
    }
    await settle();

    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();
    await settle();

    // It replayed something rather than nothing, and did not replay everything.
    expect(alice.connections[0].remoteDescription).not.toBeNull();
    expect(alice.connections[0].candidates.length).toBeLessThan(40);
  });

  it('keeps the held offer when its candidates overflow the buffer', async () => {
    // An offer is followed by many candidates; held for a peer the roster has not listed yet, the
    // overflow must not take the offer with it.
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    const bob = makeMesh(bus, dataset, 'did:bob', callId);

    alice.mesh.setRoster(['did:alice', 'did:bob']);
    await settle();
    await settle();
    for (let i = 0; i < 40; i += 1) {
      alice.live().emitCandidate({ candidate: `candidate:${i} 1 udp 1 10.0.0.${i} 9 typ host`, sdpMid: '0' });
    }

    bob.mesh.setRoster(['did:alice', 'did:bob']);
    for (let i = 0; i < 4; i += 1) await settle();

    expect(bob.live().remoteDescription?.type).toBe('offer');
    expect(bob.errors).toEqual([]);
  });
});

describe('a description from a different connection', () => {
  /**
   * Signalling names a call and a sender, and used to name nothing else — so a message from one of
   * the peer's connections was applied to whichever connection this side happened to hold. The
   * browser refuses a description from a connection it did not negotiate with, and the pair stayed
   * broken until the recovery ladder worked its way up to a rebuild:
   *
   *   Failed to set remote offer sdp: The order of m-lines in subsequent offer doesn't match order
   *   from previous offer/answer.
   *
   * Each case below is a way the two sides come to hold different generations of the pair.
   */
  let bus: InMemoryBus;
  const dataset = { id: 'space-1' };
  const callId = recordCallId('rec-abc');

  beforeEach(() => {
    bus = new InMemoryBus();
  });

  const settleAll = async () => {
    for (let n = 0; n < 6; n += 1) await settle();
  };

  async function connected() {
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    const bob = makeMesh(bus, dataset, 'did:bob', callId);
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    bob.mesh.setRoster(['did:alice', 'did:bob']);
    await settleAll();
    expect(alice.live().signalingState).toBe('stable');
    expect(bob.live().signalingState).toBe('stable');
    return { alice, bob };
  }

  it('follows a peer that reloaded while it was still on the roster', async () => {
    /*
      The commonest way in. A reload, a crash or a reconnecting app starts a brand-new connection
      and offers from it, and sends no reset — it has no memory of the old one. Presence is slow to
      notice the peer ever left, so this side's connection survives and the fresh offer lands on it.
    */
    const { alice, bob } = await connected();
    bob.mesh.close();

    const bobAgain = makeMesh(bus, dataset, 'did:bob', callId);
    bobAgain.mesh.setRoster(['did:alice', 'did:bob']);
    await settleAll();

    expect(alice.errors).toEqual([]);
    expect(bobAgain.errors).toEqual([]);
    // Alice started over to match, rather than applying the offer to a connection it was not for.
    expect(alice.connections).toHaveLength(2);
    expect(alice.connections[0].closed).toBe(true);
    expect(alice.live().signalingState).toBe('stable');
    expect(bobAgain.live().signalingState).toBe('stable');
    expect(bobAgain.live().remoteDescription?.type).toBe('answer');
  });

  it('is not undone by the reset that the new offer overtook', async () => {
    /*
      A rebuild sends `reset` and then offers from the new connection. On a transport that does not
      keep order the offer can arrive first — and the reset, arriving late, used to tear down the
      connection that offer had just made.
    */
    let holding = false;
    const held: unknown[] = [];
    const alice = makeMesh(bus, dataset, 'did:alice', callId, {
      drop: (payload) => {
        if (!holding || (payload as { kind?: string }).kind !== 'reset') return false;
        held.push(payload);
        return true;
      },
    });
    const bob = makeMesh(bus, dataset, 'did:bob', callId);
    alice.mesh.setRoster(['did:alice', 'did:bob']);
    bob.mesh.setRoster(['did:alice', 'did:bob']);
    await settleAll();

    holding = true;
    alice.mesh.reconnect('did:bob');
    await settleAll();

    expect(held).toHaveLength(1);
    expect(bob.errors).toEqual([]);
    expect(bob.connections).toHaveLength(2);

    // Now the reset turns up.
    bus.deliver(bus.keyFor(dataset), 'rtc', 'did:alice', held[0]);
    await settleAll();

    expect(bob.connections).toHaveLength(2);
    expect(bob.live().closed).toBe(false);
    expect(bob.live().signalingState).toBe('stable');
    expect(alice.live().signalingState).toBe('stable');
    expect(bob.errors).toEqual([]);
    expect(alice.errors).toEqual([]);
  });

  it('ignores an offer from a connection the peer has since replaced', async () => {
    const { alice, bob } = await connected();
    const staleOffer = bob.sent.find((payload) => (payload as { kind?: string }).kind === 'description');
    bob.mesh.close();

    const bobAgain = makeMesh(bus, dataset, 'did:bob', callId);
    bobAgain.mesh.setRoster(['did:alice', 'did:bob']);
    await settleAll();
    const before = alice.connections.length;

    // The first Bob's offer, delayed until after Alice has moved on to the second.
    bus.deliver(bus.keyFor(dataset), 'rtc', 'did:bob', staleOffer);
    await settleAll();

    expect(alice.connections).toHaveLength(before);
    expect(alice.live().signalingState).toBe('stable');
    expect(alice.errors).toEqual([]);
  });

  it('ignores signalling addressed to a connection of its own that it has replaced', async () => {
    const { alice, bob } = await connected();
    const toOldAlice = bob.sent.filter((payload) => (payload as { kind?: string }).kind === 'description');

    // Alice rebuilds; Bob follows. Anything Bob said to the first Alice is now about nothing.
    alice.mesh.reconnect('did:bob');
    await settleAll();
    const before = { alice: alice.connections.length, bob: bob.connections.length };

    for (const payload of toOldAlice) bus.deliver(bus.keyFor(dataset), 'rtc', 'did:bob', payload);
    await settleAll();

    expect(alice.connections).toHaveLength(before.alice);
    expect(bob.connections).toHaveLength(before.bob);
    expect(alice.errors).toEqual([]);
  });

  it('still answers a peer that does not say which connection it is', async () => {
    // A peer predating generations sends none. Such a message is read exactly as it always was,
    // so mixed versions in one call still connect.
    const alice = makeMesh(bus, dataset, 'did:alice', callId);
    alice.mesh.setRoster(['did:alice', 'did:aaron']);
    await settle();

    bus.deliver(bus.keyFor(dataset), 'rtc', 'did:aaron', {
      v: CALL_PROTOCOL_VERSION,
      call: callId,
      to: 'did:alice',
      kind: 'description',
      description: { type: 'offer', sdp: 'offer-sdp@legacy' },
    });
    await settleAll();

    expect(alice.live().remoteDescription?.sdp).toBe('offer-sdp@legacy');
    expect(alice.errors).toEqual([]);
  });
});
