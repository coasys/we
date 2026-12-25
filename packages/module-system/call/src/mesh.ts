/**
 * The peer-connection mesh — one `RTCPeerConnection` per remote participant.
 *
 * ## Mesh, not SFU
 *
 * Every participant connects to every other, so N participants means N−1 connections each and each
 * peer uploads its video N−1 times. That ceiling is real — roughly four to six before upstream
 * bandwidth becomes the limit — and it is the honest choice here, because an SFU is a *server*, and a
 * local-first app that quietly requires one has stopped being local-first. The alternative is not
 * "mesh but scalable", it is "someone must run infrastructure".
 *
 * ## Membership comes from presence; this file only negotiates
 *
 * {@link CallMesh.setRoster} is called with whoever presence says is in the call. Connections are
 * reconciled against it: appear → connect, disappear → tear down. There is no join or leave message,
 * because a peer that crashes never sends one. See `protocol.ts`.
 *
 * ## Perfect negotiation
 *
 * Both peers see each other join at slightly different moments, both add tracks, and both fire
 * `negotiationneeded` — so offers collide. The mesh implements the standard *perfect negotiation*
 * pattern: each pair has a **polite** peer and an **impolite** one, decided by comparing ids, which is
 * deterministic and needs no agreement round-trip (the same lower-id-wins trick the tab coordinator
 * uses to break leader ties). On collision the impolite peer ignores the incoming offer and the polite
 * peer rolls back its own. Exactly one offer survives.
 *
 * This is also what makes mid-call renegotiation safe, which matters because screen share and
 * reconnects both trigger it.
 *
 * ## The signalling channel is not reliable, and perfect negotiation assumes it is
 *
 * This is the correction that most of the machinery below exists for, and it is worth stating
 * plainly because the original implementation was a faithful copy of a pattern whose unwritten
 * premise does not hold here.
 *
 * Perfect negotiation, as specified, assumes a reliable ordered channel — a WebSocket. What it runs
 * on here is `EphemeralScope.channel`, whose AD4M implementation declares
 * `reliability: 'send-acked'`: the executor confirms it *took* the message and nothing confirms a
 * peer received it. Sends are dispatched concurrently, so there is no ordering either. And the first
 * broadcast on a freshly joined neighbourhood has been measured at **eighteen seconds**.
 *
 * Against that transport, the pattern's failure modes stop being theoretical and become the
 * ordinary experience of starting a call:
 *
 * - **A lost offer deadlocks a pair.** The impolite peer ignores the polite peer's offer on a
 *   collision, expecting its own to win — and its own was the one that was dropped. Both then wait
 *   forever, `connectionState` never reaches `failed`, and the tile says "Connecting…" for the rest
 *   of the call.
 * - **A candidate overtaking its description is discarded.** `addIceCandidate` throws with no remote
 *   description, and on an unordered transport that is the normal case rather than a race.
 * - **Concurrent handling corrupts the state machine.** Two messages for one peer, each awaiting
 *   `setRemoteDescription`, read `makingOffer` and `signalingState` at moments that are stale by the
 *   time they resume.
 *
 * None of those recovered, because nothing ever revisited a connection once it existed. Four
 * mechanisms fix that, and all four are about the same thing — a pair that has not connected is a
 * pair worth trying again with:
 *
 * 1. **Per-peer serialisation.** Signalling for one peer runs one message at a time ({@link enqueue}).
 * 2. **Candidate buffering.** Candidates arriving before a remote description wait for one.
 * 3. **A recovery ladder.** ICE restart → resend the description → rebuild the pair, escalating, on a
 *    sweep ({@link CallMesh.tick}) rather than on a single event.
 * 4. **A `reset` message**, so a rebuild is agreed rather than unilateral. See `protocol.ts`.
 *
 * ## Which connection a message is about
 *
 * Retrying has a cost the four above do not pay on their own: a pair now has many connections over
 * its life, and on this transport the two sides routinely disagree for a moment about which one is
 * current. A rebuild's new offer overtakes its `reset`; a peer that reloads offers from a fresh
 * connection with no reset at all; a resend lands after the pair has moved on. Applied to the wrong
 * connection, each is refused by the browser — "The order of m-lines in subsequent offer doesn't
 * match order from previous offer/answer" — and the pair stays broken until the ladder rebuilds it.
 *
 * So every connection names itself ({@link PeerSlot.generation}) and every message says which
 * connection sent it and which it is for ({@link CallGenerations}). A receiver then has three
 * answers, worked out in {@link placeOf}: the message is for the connection it holds; it is from a
 * connection the peer has replaced, or for one this side has, and is dropped; or it is from a
 * connection this side has not heard of yet — and an offer from one means the peer has started over,
 * so this side does too ({@link handle}). A generation once replaced is never accepted again, which
 * is what lets a late message be told from a new one without either side keeping a clock.
 *
 * ## Who repairs, and why not both
 *
 * Recovery uses the same tie-break as offers: the **impolite** peer acts first. Two peers restarting
 * ICE at each other is the glare problem again one layer up, and this pair already has a
 * deterministic, agreement-free way to pick one of them.
 *
 * The polite peer is not merely passive, though — it runs the same ladder on a doubled deadline. In
 * the ordinary case the impolite side repairs long before that fires and it never comes up. It
 * matters for the case the impolite side cannot see: a peer whose roster never listed the other has
 * no slot, so it has nothing to notice and nothing to repair, and without this the pair would wait on
 * an agent that is not coming.
 *
 * ## Why it types against the DOM's WebRTC classes
 *
 * `RTCPeerConnection` and `MediaStream` are W3C interfaces, not a framework — a host that lacks them
 * has no WebRTC at all, so abstracting over them would buy nothing. The *constructor* is injected all
 * the same, so tests can drive the whole negotiation with a fake and no browser.
 */
import {
  CALL_PROTOCOL_VERSION,
  type CallBody,
  type CallGenerations,
  type CallMessage,
  parseCallMessage,
} from './protocol';

/** Structurally an `EphemeralChannel`, restated so this module is testable with a fake and carries no
 *  import-time dependency on the port. */
export interface SignallingChannel {
  publish(payload: unknown, to?: { agentId?: string }): void;
  onMessage(cb: (from: string, payload: unknown) => void): () => void;
  /**
   * Optional on the port, and optional here for the same reason: a transport that cannot tell what
   * became of a send must not pretend. Where it exists the mesh uses it for one thing — knowing
   * whether a send is still outstanding — which is what separates "the message was lost" from "the
   * message has not gone yet". See {@link outstanding}.
   */
  onPublishResult?(cb: (result: { ok: boolean; ms: number }) => void): () => void;
}

export interface CallMeshOptions {
  /** Which call this mesh serves. A space can host several at once. */
  callId: string;
  selfId: string;
  channel: SignallingChannel;
  /**
   * Injected so tests can supply a fake. Receives the configuration the mesh decided on — the ICE
   * opinion stays here, and the host only lends the constructor.
   */
  createPeerConnection?: (configuration: RTCConfiguration) => RTCPeerConnection;
  /** Fired whenever the set of remote streams changes — a peer joined, left, or started sending. */
  onRemoteStreamsChanged?: (streams: Map<string, MediaStream>) => void;
  onPeerStateChanged?: (peerId: string, state: RTCPeerConnectionState) => void;
  /**
   * A repair was attempted on this pair. Reported so a tile can say "Reconnecting…" rather than
   * showing the same motionless spinner it showed before anything was being done about it.
   */
  onPeerRecovery?: (peerId: string, attempt: { rung: RecoveryRung; attempts: number }) => void;
  /** Reported rather than thrown: one peer failing to negotiate must not take down the call. */
  onError?: (context: string, error: unknown) => void;
  /** Injectable clock, so the recovery ladder is testable without waiting out real deadlines. */
  now?: () => number;
  /** How often the mesh looks at its own connections. `0` disables the timer; {@link CallMesh.tick}
   *  still works, which is how tests drive it. */
  sweepMs?: number;
}

/** Which rung of the recovery ladder an attempt was on — see the ladder in {@link repair}. */
export type RecoveryRung = 'ice-restart' | 'resend' | 'rebuild';

export interface CallMesh {
  /** Reconcile connections against who presence says is in the call. Excludes this agent. */
  setRoster(peerIds: string[]): void;
  /**
   * Set what this agent sends on a track kind. `null` stops sending that kind.
   *
   * Replaces the track on the existing sender where there is one, which is what makes camera↔screen
   * swapping free: `replaceTrack` does not renegotiate, so the switch is instant and cannot fail
   * half-way for one peer and not another.
   */
  setOutboundTrack(kind: 'audio' | 'video', track: MediaStreamTrack | null): Promise<void>;
  remoteStreams(): Map<string, MediaStream>;
  peerStates(): Map<string, RTCPeerConnectionState>;
  /**
   * Throw one pair's connection away and negotiate it again, telling the peer to do the same.
   *
   * The manual rung of the ladder, for the button on a tile. Deliberately reachable from either side
   * regardless of politeness: the person pressing it is looking at the tile that is broken, and
   * telling them the other agent is the one who has to press it would be absurd.
   */
  reconnect(peerId: string): void;
  /**
   * Look at every connection and repair what is stuck. Driven by an internal timer; exposed because
   * a test needs to drive it, and because a failed send is a reason to look now rather than in two
   * seconds' time.
   */
  tick(): void;
  /**
   * How this pair's media is actually reaching the other end — `host` on a LAN, `srflx` through
   * NAT, `relay` through TURN — or `null` when nothing is connected or the host's
   * `RTCPeerConnection` has no `getStats`.
   *
   * The one diagnostic that separates "you need TURN" from "the handshake never finished", which is
   * otherwise a question nobody can answer from outside. Both look identical on the tile.
   */
  transportOf(peerId: string): Promise<string | null>;
  close(): void;
}

/**
 * Public STUN, and no TURN, so a pair behind symmetric NAT will not connect.
 *
 * This mesh runs only where the backend runs no calls, so there is no backend configuration to read a
 * relay from. A backend's own session takes its relay from that configuration.
 *
 * Two servers rather than one because a single point of failure for candidate gathering is a single
 * point of failure for the call, and they cost nothing: ICE queries them in parallel and takes
 * whatever answers.
 */
const ICE_SERVERS: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

/**
 * How long a pair may sit unconnected before the impolite side intervenes.
 *
 * Chosen against the transport rather than against WebRTC: an ordinary handshake is well under a
 * second, but the *first* broadcast on a fresh neighbourhood has been measured at eighteen seconds,
 * and repairing a handshake whose offer simply has not gone yet would add load to the thing already
 * stalled. That case is handled properly by {@link outstanding} — a send in flight defers repair —
 * so this only has to be longer than a healthy negotiation, not longer than the worst transport.
 */
export const HANDSHAKE_GRACE_MS = 10_000;

/** How long each rung of the ladder is given before escalating to the next. */
export const RECOVERY_INTERVAL_MS = 8_000;

/**
 * How long `disconnected` is tolerated before an ICE restart.
 *
 * Shorter than the others because `disconnected` is not a verdict — it is ICE saying it has stopped
 * hearing from the other end, and it very often recovers by itself within a second or two. Restarting
 * immediately would throw away a connection that was about to come back; waiting as long as a failed
 * handshake would leave a call frozen while the picture everyone is looking at is stale.
 */
export const DISCONNECT_GRACE_MS = 5_000;

/**
 * How many times a pair is repaired before the mesh stops and lets the tile say so.
 *
 * Trying forever is not persistence, it is a spinner that never resolves: a pair that has failed a
 * full ladder four times is behind a NAT that needs TURN, or on a network that is down, and neither
 * is fixed by a fifth attempt. Stopping is what lets `failed` reach the tile and the reconnect button
 * become the honest next step.
 */
export const MAX_RECOVERY_ATTEMPTS = 4;

/** How often the mesh looks at its own connections, when not driven by hand. */
export const SWEEP_INTERVAL_MS = 2_000;

/**
 * The shortest gap between two repairs, whatever asks for them.
 *
 * `tick` is not only called by the sweep: a settled send calls it too, so that a lost message is
 * acted on immediately rather than up to two seconds later. Without a floor those two compose
 * badly — a repair publishes, the publish settles, that calls `tick`, which repairs the next pair,
 * which publishes — and a four-person call rebuilds every connection it has in one burst, onto the
 * transport that was already the problem. The "one pair per sweep" rule in {@link tick} bounds a
 * single call; this is what bounds the cascade of calls.
 *
 * Below {@link SWEEP_INTERVAL_MS} on purpose, so the ordinary cadence is never itself throttled.
 */
export const REPAIR_SPACING_MS = 1_500;

/**
 * Candidates held for a remote description that has not arrived.
 *
 * Bounded like `pending` below, and for the same reason: it buffers on behalf of a peer whose
 * signalling is misbehaving. A generous ceiling, because a full gathering round on a multi-homed
 * machine is a few dozen candidates and discarding the tail would silently cost connectivity.
 */
const MAX_EARLY_CANDIDATES = 64;

/**
 * How many of a peer's replaced connections are remembered, so a late message from one is refused.
 *
 * A message is late by seconds, and a pair is rebuilt a handful of times at most before the ladder
 * gives up, so this is generous. Forgetting the oldest costs nothing worse than the bug this exists
 * for, and only for a message delayed past sixteen rebuilds.
 */
const MAX_RETIRED_PER_PEER = 16;

/** A name for a new connection. Unique enough among one peer's connections, which is all it is compared with. */
const newGeneration = () => Math.random().toString(36).slice(2, 10);

/** The handful of `RTCStats` fields {@link CallMesh.transportOf} reads. The DOM types the report as
 *  `ReadonlyMap<string, any>`, so naming what is actually used is the only typing available. */
interface RtcStatReport {
  type?: string;
  id?: string;
  state?: string;
  localCandidateId?: string;
  candidateType?: string;
}

interface PeerSlot {
  pc: RTCPeerConnection;
  /** This connection's name, sent on everything it says. See "Which connection a message is about". */
  generation: string;
  /** The peer's connection this one is talking to, once the peer has named it. */
  remoteGeneration: string | null;
  /** Decided by id comparison — symmetric, so the two peers always disagree, which is the point. */
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  stream: MediaStream;
  /**
   * The sender carrying each kind, remembered rather than looked up.
   *
   * `getSenders().find((s) => s.track?.kind === kind)` cannot find a sender whose track is `null`,
   * and a sender's track *is* null for the whole time this agent is sending nothing of that kind —
   * which is precisely what `replaceTrack(null)` leaves behind when a screen share stops with no
   * camera to fall back to.
   *
   * The consequence was not a missing frame, it was a permanent one. Sharing again found no sender,
   * took the `addTrack` branch, and gave the peer a *second* video track; their `<video>` renders
   * the first one in the stream, which is the dead one. Their view froze on the last shared frame
   * and never recovered, for the rest of the call.
   */
  senders: Map<'audio' | 'video', RTCRtpSender>;
  /**
   * The tail of this peer's signalling, so messages are applied one at a time.
   *
   * `setRemoteDescription` and `setLocalDescription` are operations on a state machine and each one
   * awaits. Handled concurrently, the collision test reads `makingOffer` and `signalingState` at a
   * moment that may already be wrong, and two descriptions can be applied out of order — which is
   * not hypothetical here, because `release` replays a whole held queue at once and the transport
   * delivers without ordering.
   */
  work: Promise<void>;
  /**
   * The tail of this pair's outbound-track application, so swaps apply one at a time.
   *
   * The same serialisation argument as {@link work}, one layer up: `setOutboundTrack` is fired
   * without being awaited, and a swap is `replaceTrack` then a tune of *the same sender* the camera
   * uses — each half awaiting. Two swaps in flight would interleave, and the older one writing its
   * settings last is how a camera ends up holding a screen's frame-rate cap and codec order.
   */
  mediaWork: Promise<void>;
  /**
   * What the video transceiver's codec preferences were last set to, or `null` before first use.
   *
   * There is no `getCodecPreferences` to diff against, so the mesh remembers: a policy that matches
   * skips the write, and a changed one owes the pair a negotiation — see {@link requestNegotiation}.
   */
  videoCodecPolicy: 'screen' | 'default' | null;
  /**
   * A negotiation this side owes the pair.
   *
   * Set where a change needs an offer/answer round that the browser will not start itself —
   * `setCodecPreferences` never raises `negotiationneeded`, so on an established pair the new order
   * would stay local until some unrelated exchange happened to run, which may be never. Drained the
   * next time signalling is stable: in {@link requestNegotiation} when it is marked, and at the end
   * of each description applied in {@link handle}.
   */
  negotiationOwed: boolean;
  /** A remote description has been applied, so candidates can be too. */
  remoteReady: boolean;
  /**
   * Candidates that cannot be applied yet, each with the peer connection that gathered it: those
   * that arrived before {@link remoteReady}, replayed the moment it is true, and those from a peer
   * connection this side has not heard describe itself, carried over if it turns out to be the new one.
   */
  earlyCandidates: { gen?: string; candidate: RTCIceCandidateInit }[];
  /** The last description this side sent, so a lost one can be sent again rather than rebuilt. */
  lastSent: Extract<CallBody, { kind: 'description' }> | null;
  /** How many offers this connection has made: the last one's `offer` number. */
  offers: number;
  /** The `offer` number of the peer's last applied offer, which this side's answer names. */
  remoteOffer: number | undefined;
  /**
   * The `sdp` of the description this pair has already had resent once.
   *
   * What stops the second rung becoming a loop. Resending is worth exactly one try: if the peer did
   * not act on the same description twice, the message is not what is wrong, and sending it a third
   * time is a slower way of never escalating to a rebuild.
   */
  lastResent: string | null;
  /**
   * This pair has been `connected` at least once.
   *
   * What separates "the handshake never finished" from "the connection died" — two failures that
   * want opposite repairs. Resending a description is right for the first and pointless for the
   * second: a pair that connected is a pair whose messages demonstrably arrived, so what broke is
   * the transport, and only ICE has anything to say about that.
   */
  everConnected: boolean;
  /** An offer this side held back until the pair connects; see the negotiationneeded handler. */
  offerDeferred: boolean;
  /**
   * When this side sent an offer that has had no answer yet, or 0.
   *
   * Tracked apart from the connection state because a pair renegotiates after it connects: the
   * answerer's media travels in an offer of its own, sent once the pair is up. See the connected
   * case in {@link dueForRepair}.
   */
  offeredAt: number;
  /** The pending offer was made while the pair was already connected: a renegotiation. */
  renegotiating: boolean;
  /** When this slot was created or last rebuilt — where the handshake deadline counts from. */
  since: number;
  /** When the last repair was attempted, so rungs are spaced rather than fired in a burst. */
  lastAttempt: number;
  /** How many repairs this pair has had. Reset by a successful connection. */
  attempts: number;
  /** When ICE first reported `disconnected`, or 0. Its own grace period — see the constant. */
  disconnectedAt: number;
}

export function createCallMesh(options: CallMeshOptions): CallMesh {
  const { callId, selfId, channel } = options;
  const now = options.now ?? (() => Date.now());
  const configuration: RTCConfiguration = {
    iceServers: ICE_SERVERS,
    /*
      Gather one candidate set before anybody asks for it.

      ICE normally starts gathering at `setLocalDescription`, so the STUN round trip is spent inside
      the handshake. With a pool it is spent while the user is still reading the permission prompt,
      and the offer goes out with candidates already in hand. Worth a little more traffic on a
      transport whose first send can take eighteen seconds.
    */
    iceCandidatePoolSize: 1,
  };
  const createPeerConnection =
    options.createPeerConnection ?? ((config: RTCConfiguration) => new RTCPeerConnection(config));

  const slots = new Map<string, PeerSlot>();
  const states = new Map<string, RTCPeerConnectionState>();
  const outbound = new Map<'audio' | 'video', MediaStreamTrack | null>();
  /** One stream for all of this agent's outbound tracks, so a remote peer receives mic and camera
   *  grouped as one stream rather than two unrelated ones it would have to correlate itself. */
  const outboundStream = new MediaStream();
  let closed = false;

  /**
   * How many sends this mesh has published and not yet heard the outcome of.
   *
   * The whole reason it is counted: with an unreliable transport, "the peer never answered" and "the
   * message has not left yet" look identical from here, and repairing the second one is actively
   * harmful — it piles more sends onto an executor that is already stalled, which is the state that
   * produced the eighteen-second first broadcast in the first place.
   *
   * `onPublishResult` is explicitly *not* correlated with individual messages, and does not need to
   * be for this: one publish yields exactly one result, so a count is exact even though a pairing is
   * not available. Where the transport does not report at all this stays zero and the ladder behaves
   * as though every send landed instantly, which is the right degradation — it is what the mesh did
   * before any of this existed.
   */
  let outstanding = 0;
  /** When a sweep last repaired something — the floor {@link REPAIR_SPACING_MS} describes. */
  let lastRepairAt = 0;
  /**
   * Repairs of a connected pair's unanswered renegotiation, per peer, kept across rebuilds.
   *
   * A slot's `attempts` resets when its connection connects, and a rebuilt pair connects before it
   * renegotiates again — so against a peer that never answers a renegotiation, resend → rebuild →
   * connect → unanswered would repeat for the whole call, dropping media both ways each time. Only
   * an answered renegotiation clears it.
   */
  const renegotiationRepairs = new Map<string, number>();
  /**
   * Whether outcomes are reported at all.
   *
   * Counted only where they are, because a count that goes up and never comes down would hold the
   * ladder closed for the life of the call — the exact opposite of what it is for, and a far worse
   * bug than the one it guards against.
   */
  const reportsSends = typeof channel.onPublishResult === 'function';
  const unwatchPublish = channel.onPublishResult?.(() => {
    outstanding = Math.max(0, outstanding - 1);
    /*
      A send whose outcome is known is a reason to look now rather than in two seconds. Deferred a
      microtask rather than called straight out, because a transport may report synchronously from
      inside `publish` — the in-memory one does — and `repair` publishes, so a direct call would
      re-enter the sweep from the middle of a repair it is halfway through.
    */
    queueMicrotask(tick);
  });

  const fail = (context: string, error: unknown) => options.onError?.(context, error);

  const emitStreams = () => {
    const streams = new Map<string, MediaStream>();
    for (const [peerId, slot] of slots) streams.set(peerId, slot.stream);
    options.onRemoteStreamsChanged?.(streams);
  };

  /**
   * Addressed twice, on purpose.
   *
   * `to` on the publish lets a backend with **native** unicast actually send to one peer. The
   * recipient is *also* in the payload because `unicast: 'emulated'` means the transport fans out and
   * filters on receipt — and on a fanout-only transport it would not filter at all, so a third peer
   * would apply an offer meant for someone else and negotiate a connection nobody asked for. The
   * duplicated field costs a few bytes and makes the mesh correct on every transport tier.
   *
   * It is addressing, never privacy: on an emulated transport every peer still receives the bytes.
   */
  const send = (to: string, message: CallBody & CallGenerations) => {
    if (reportsSends) outstanding += 1;
    channel.publish({ v: CALL_PROTOCOL_VERSION, call: callId, to, ...message }, { agentId: to });
  };

  /** Which connections a message from this slot is between — see {@link CallGenerations}. */
  const stamp = (slot: PeerSlot): CallGenerations =>
    slot.remoteGeneration ? { gen: slot.generation, peerGen: slot.remoteGeneration } : { gen: slot.generation };

  const sendFrom = (peerId: string, slot: PeerSlot, message: CallBody) => send(peerId, { ...message, ...stamp(slot) });
  /**
   * Send the connection's local description, numbered as {@link CallBody} describes, and remember it
   * so the resend rung sends the same message — number included — rather than rebuilding it.
   */
  const sendDescription = (peerId: string, slot: PeerSlot) => {
    const local = slot.pc.localDescription;
    if (!local) return;
    const { type, sdp } = local;
    /*
      An answer is generated with the codec preferences as they now stand, so it discharges a debt
      {@link negotiationOwed} marked while the peer's offer was in hand — the preferences are on the
      wire without a further offer of our own.
    */
    if (type === 'answer') slot.negotiationOwed = false;
    const offer = type === 'offer' ? ++slot.offers : slot.remoteOffer;
    slot.lastSent = { kind: 'description', description: { type, sdp }, ...(offer !== undefined ? { offer } : {}) };
    sendFrom(peerId, slot, slot.lastSent);
  };

  /**
   * Make an offer and send it — the one negotiation path this mesh has, driven by
   * `onnegotiationneeded`, by the deferred-offer release on `connected`, and by
   * {@link drainNegotiation} where a codec-preference change is owed an exchange.
   */
  async function negotiate(peerId: string, slot: PeerSlot) {
    const pc = slot.pc;
    /*
      An answerer's first offer waits until the pair connects.

      Both sides declare their own audio and video transceivers, so answering the peer's first
      offer leaves this side with m-lines of its own to negotiate, and `negotiationneeded` fires
      straight after the answer. Before the pair connects this side cannot know its answer
      arrived; if it was lost, the peer still has its offer out, reads this offer as glare and
      negotiates afresh, and both sides take the same DTLS role ("Failed to set SSL role").
      Connecting proves the peer applied the answer: DTLS needs the fingerprint it carries. Once
      connected the roles are fixed, so later offers go at once.

      Read from the connection rather than from what was sent: the browser can fire this while
      the peer's offer is still being applied, before any answer exists.
    */
    if (pc.remoteDescription?.type === 'offer' && !slot.everConnected) {
      slot.offerDeferred = true;
      // The deferred offer is generated when it finally goes, so it carries whatever preferences
      // stand then. The debt is discharged by asking for it.
      slot.negotiationOwed = false;
      return;
    }
    slot.offerDeferred = false;
    /*
      An offer of ours is already in flight. Re-entering would have a second `setLocalDescription`
      refused against the first, and whatever changed since it went is still marked — drained once
      the answer lands and signalling is stable again.
    */
    if (slot.makingOffer) return;
    try {
      slot.makingOffer = true;
      /*
        Always an offer, never "whatever the state calls for". The browser can fire this during
        the rollback that accepting the peer's offer starts; a description picked from the state
        when the call runs is then the answer, and the answering path makes an offer in its place
        — the roles swap. If the peer's offer got here first the browser refuses, and asks again
        once stable.
      */
      /*
        Cleared here rather than when the offer goes out: what a codec change needs is an exchange
        generated after it happened, and this one is. A change that lands during the await re-marks
        the debt, and {@link drainNegotiation} collects it when signalling is stable again.
      */
      slot.negotiationOwed = false;
      await pc.setLocalDescription({ type: 'offer' });
      slot.offeredAt = now();
      slot.renegotiating = pc.connectionState === 'connected';
      // Remembered so a lost one can be sent again. Resending the exact description is the
      // difference between the second rung of the ladder and the third: the peer connection is
      // intact and only the message was dropped, so nothing needs rebuilding.
      sendDescription(peerId, slot);
    } catch (error) {
      // The one refusal this expects: the peer's offer got here first, and the browser asks again
      // once stable. Anything else is a real failure, including one with this side's offer out.
      if (pc.signalingState !== 'have-remote-offer') fail(`negotiating with ${peerId}`, error);
    } finally {
      slot.makingOffer = false;
    }
  }

  /**
   * Pay a negotiation the pair is owed where signalling is stable enough to start one.
   *
   * The states the flag is left in are the ones an in-flight exchange covers or resolves: while
   * `makingOffer` or `have-local-offer` the answer that lands is applied in {@link handle}, which
   * drains again; `have-remote-offer` is on the way to an answer that carries the current
   * preferences itself — see {@link sendDescription}.
   */
  function drainNegotiation(peerId: string, slot: PeerSlot) {
    if (closed || !slot.negotiationOwed || slot.makingOffer || slot.pc.signalingState !== 'stable') return;
    void negotiate(peerId, slot);
  }

  /** Mark that this pair needs an offer/answer round, and start it where signalling allows. */
  function requestNegotiation(peerId: string, slot: PeerSlot) {
    slot.negotiationOwed = true;
    drainNegotiation(peerId, slot);
  }

  /** The peer connections each peer has replaced. Kept past a slot, so a late message cannot revive one. */
  const retired = new Map<string, string[]>();

  function retire(peerId: string, generation: string | null | undefined) {
    if (!generation) return;
    const list = retired.get(peerId) ?? [];
    if (list.includes(generation)) return;
    list.push(generation);
    if (list.length > MAX_RETIRED_PER_PEER) list.shift();
    retired.set(peerId, list);
  }

  function connect(peerId: string): PeerSlot {
    const existing = slots.get(peerId);
    if (existing) return existing;

    const pc = createPeerConnection(configuration);
    const slot: PeerSlot = {
      pc,
      generation: newGeneration(),
      remoteGeneration: null,
      // Comparing ids gives each pair exactly one polite side without a round trip.
      polite: selfId > peerId,
      makingOffer: false,
      ignoreOffer: false,
      stream: new MediaStream(),
      senders: new Map(),
      work: Promise.resolve(),
      mediaWork: Promise.resolve(),
      videoCodecPolicy: null,
      negotiationOwed: false,
      remoteReady: false,
      earlyCandidates: [],
      lastSent: null,
      offers: 0,
      remoteOffer: undefined,
      lastResent: null,
      everConnected: false,
      offerDeferred: false,
      offeredAt: 0,
      renegotiating: false,
      since: now(),
      lastAttempt: 0,
      attempts: 0,
      disconnectedAt: 0,
    };
    slots.set(peerId, slot);

    pc.onnegotiationneeded = () => void negotiate(peerId, slot);

    pc.onicecandidate = ({ candidate }) => {
      if (candidate) sendFrom(peerId, slot, { kind: 'ice', candidate: candidate.toJSON() });
    };

    pc.ontrack = ({ track }) => {
      slot.stream.addTrack(track);
      // A replaced track (camera → screen) arrives as a new track and the old one ends. Without this
      // the tile would accumulate dead tracks and keep rendering the first one.
      track.addEventListener('ended', () => {
        slot.stream.removeTrack(track);
        emitStreams();
      });
      /*
        A remote track that stops receiving goes MUTED, not ended — and that is the frozen frame.

        `ended` is about the sender deliberately stopping a track, which is the replacement case
        above. When a peer leaves, crashes or drops off the network, nothing ends: the track stays
        `readyState === 'live'` for as long as the connection object exists, and what changes is
        `muted`, which the browser sets when RTP stops arriving. Nothing was listening, so the
        `<video>` kept its `srcObject` and went on painting the last frame it had decoded — for the
        minutes it took the roster to drop the peer.

        Re-emitting on both edges rather than only on `mute`: a connection that recovers unmutes the
        same track, and a tile that had fallen back to an avatar has to come back to the picture
        without waiting for some other event to happen to fire.

        No state of its own. The streams map is rebuilt from the slots and the store reads the tracks
        it holds, so re-emitting is the whole of telling it something changed — see `hasLiveVideo`.
      */
      track.addEventListener('mute', emitStreams);
      track.addEventListener('unmute', emitStreams);
      emitStreams();
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      states.set(peerId, state);
      if (state === 'connected') {
        slot.everConnected = true;
        /*
          A pair that connected has no history worth holding against it.

          Not merely tidiness: without this, a call that drops and recovers twice arrives at
          MAX_RECOVERY_ATTEMPTS and stops repairing itself while nothing is actually wrong. The
          budget is meant to bound one *failure*, not a session.
        */
        slot.attempts = 0;
        slot.disconnectedAt = 0;
        // Nothing held for this connection is needed now. Anything from a peer connection it has not
        // met stays: that may be the one the peer is about to offer from.
        slot.earlyCandidates = slot.earlyCandidates.filter((held) => held.gen && held.gen !== slot.remoteGeneration);
        // The offer held back while this side could not know its answer had arrived.
        if (slot.offerDeferred && pc.signalingState === 'stable') void negotiate(peerId, slot);
      }
      if (state === 'disconnected' && !slot.disconnectedAt) slot.disconnectedAt = now();
      if (state === 'connected' || state === 'failed') slot.disconnectedAt = 0;
      options.onPeerStateChanged?.(peerId, state);
      // `failed` is actionable immediately — there is nothing in flight to wait for.
      if (state === 'failed') tick();
    };

    /*
      Both m-lines, before there is anything to put in them.

      A peer connection can only carry media of a kind it negotiated an m-section for, and
      `addTrack` is what creates one. So an agent sending no video negotiated **no video m-line at
      all** — and since the topology is agreed between the pair, that left the *other* peer's camera
      with nowhere to arrive. Block your camera and their video never appeared, however healthy the
      connection was; start a screen share and theirs would suddenly turn up, because adding a video
      track of your own finally created the m-line their video had been waiting for. That is the
      symptom this fixes, and it is worth stating plainly: it was never about their camera.

      Declaring both up front makes the topology a constant rather than a consequence. Every
      connection has one audio and one video section from the moment it exists, so what either side
      happens to be sending is a question about tracks — answered by `replaceTrack` — instead of a
      question about SDP. That also means muting, unmuting, and swapping camera for screen never
      renegotiate at all.

      `sendrecv` with no track attached is exactly right: it says "I will receive this kind, and I
      may send it", which is the honest description of an agent whose camera is off.
    */
    for (const kind of ['audio', 'video'] as const) {
      try {
        slot.senders.set(kind, pc.addTransceiver(kind, { direction: 'sendrecv', streams: [outboundStream] }).sender);
      } catch (error) {
        fail(`preparing ${kind} for ${peerId}`, error);
      }
    }

    // Attach whatever is already being sent. A peer joining mid-call must receive our media without
    // waiting for us to toggle something — and this is now an attachment, not a topology change.
    // Queued like any other swap: a join can land while a swap is still applying, and the two are
    // the same sequence of writes on the same sender.
    for (const [kind, track] of outbound) {
      if (!track) continue;
      void queueTrack(peerId, slot, kind, track);
    }

    return slot;
  }

  /**
   * Apply the kind's track to one pair, after whatever that pair is still applying.
   *
   * The store fires {@link CallMesh.setOutboundTrack} without awaiting it, so two calls are
   * routinely in flight at once — camera→screen on one keypress, screen→camera on the next. Each is
   * `replaceTrack` then a tune of the *same* sender, both halves awaiting; unserialised, the older
   * call writes its screen settings last and the resumed camera keeps them. Chained per slot, the
   * later call's writes always land after — and therefore over — the earlier one's.
   */
  function queueTrack(
    peerId: string,
    slot: PeerSlot,
    kind: 'audio' | 'video',
    track: MediaStreamTrack | null,
  ): Promise<void> {
    slot.mediaWork = slot.mediaWork.then(async () => {
      /*
        The pair was rebuilt while this waited its turn. The replacement attaches the current
        tracks when it connects, so the only right write on the slot that was thrown away is none.
      */
      if (closed || slots.get(peerId) !== slot) return;
      try {
        // The transceiver created with the connection — see the note in `connect`. Every track
        // change is a `replaceTrack` on a section that already exists, so none of them renegotiate:
        // not muting, not unmuting, not swapping camera for screen.
        const sender = slot.senders.get(kind);
        if (sender) {
          await sender.replaceTrack(track);
          if (kind === 'video') await tuneVideoSender(peerId, slot, sender, track);
        } else if (track) {
          // Only reachable if `addTransceiver` failed above. Adding a sender here *does* fire
          // `negotiationneeded`, which perfect negotiation resolves.
          slot.senders.set(kind, slot.pc.addTrack(track, outboundStream));
        }
      } catch (error) {
        // A slot thrown away mid-write refuses everything after `close` — that is the rebuild, not
        // a fault worth reporting.
        if (slots.get(peerId) === slot) fail(`setting ${kind} track for ${peerId}`, error);
      }
    });
    return slot.mediaWork;
  }

  /**
   * Keep a screen share's *resolution* stable on the wire. The video sender is shared with the
   * camera (`replaceTrack`), so this runs on every video swap — serialised by {@link queueTrack} —
   * and a screen track (`contentHint === 'detail'`, set in `media.ts`) gets a frame-rate and bitrate
   * cap, `maintain-resolution`, and VP8/H264 preferred; anything else gets the defaults back. A
   * receiver whose decoder is reconfigured every time the sender's resolution changes can crash its
   * renderer, so resolution is what we hold fixed.
   *
   * Best effort: every API is feature-detected, and a browser missing one just sends untuned. A
   * browser that *refuses* the write is different — left there, a camera reset that failed once
   * keeps the screen's caps — so it is tried once more while this is still the track in place, and
   * reported if it still refuses.
   */
  async function tuneVideoSender(peerId: string, slot: PeerSlot, sender: RTCRtpSender, track: MediaStreamTrack | null) {
    const screen = track?.contentHint === 'detail';
    let refused: unknown = null;
    for (let attempt = 0; attempt < 2 && sender.track === track; attempt += 1) {
      refused = await writeEncodingLimits(sender, screen);
      if (!refused) break;
    }
    // A sender that took these writes before and now refuses them twice is reporting something real.
    if (refused && sender.track === track) fail(`tuning the video sender for ${peerId}`, refused);
    // A newer swap owns the sender now — its own pass writes what that track wants, so this one stops.
    if (sender.track !== track) return;

    try {
      const transceiver = slot.pc.getTransceivers?.().find((t) => t.sender === sender);
      const capabilities = typeof RTCRtpSender !== 'undefined' ? RTCRtpSender.getCapabilities?.('video') : null;
      if (!transceiver || typeof transceiver.setCodecPreferences !== 'function' || !capabilities) return;
      const policy = screen ? 'screen' : 'default';
      /*
        Every swap runs this; only a real change needs the write and the negotiation it owes. The
        browser's own order is already the default, so an untouched transceiver asked for 'default'
        needs neither — a camera-only call never renegotiates on this account.
      */
      if (slot.videoCodecPolicy === policy || (!slot.videoCodecPolicy && policy === 'default')) return;
      const rank = (codec: RTCRtpCodec) => {
        const at = SCREEN_CODECS.indexOf(codec.mimeType.toLowerCase());
        return at < 0 ? SCREEN_CODECS.length : at;
      };
      // Stable sort: preferred codecs first; RTX/RED/FEC and the rest keep their order after them.
      // An empty list restores the browser default for the camera.
      transceiver.setCodecPreferences(screen ? [...capabilities.codecs].sort((a, b) => rank(a) - rank(b)) : []);
      slot.videoCodecPolicy = policy;
      /*
        The new order is local until an offer/answer carries it — `setCodecPreferences` never raises
        `negotiationneeded`, so on an established pair it would sit there until something unrelated
        negotiated, which may be never. Ask for the exchange through the one negotiation path.
      */
      requestNegotiation(peerId, slot);
    } catch {
      // Not supported (or refused mid-negotiation): the browser's own codec order stands.
    }
  }

  function disconnect(peerId: string) {
    const slot = slots.get(peerId);
    if (!slot) return;
    slot.pc.onnegotiationneeded = null;
    slot.pc.onicecandidate = null;
    slot.pc.ontrack = null;
    slot.pc.onconnectionstatechange = null;
    try {
      slot.pc.close();
    } catch (error) {
      fail(`closing connection to ${peerId}`, error);
    }
    slots.delete(peerId);
    states.delete(peerId);
    // Whatever the peer's connection was saying to this one is over, whether or not the peer knows
    // yet. A late message from it must not be mistaken for a new connection when the peer returns.
    retire(peerId, slot.remoteGeneration);
    // Held signalling belongs to the connection that is going away. Kept, it would be replayed into
    // a connection it was never part of the moment the peer reappeared on the roster.
    pending.delete(peerId);
  }

  const unsubscribe = channel.onMessage((from, payload) => {
    if (closed || from === selfId) return;

    const message = parseCallMessage(payload);
    if (!message || message.call !== callId) return;

    // See `send` — the recipient is carried in the payload so a fanout-only transport cannot cause a
    // bystander to negotiate.
    const to = (payload as { to?: unknown }).to;
    if (typeof to === 'string' && to !== selfId) return;

    // Only negotiate with peers the roster put in the call. Without this, anyone on the channel could
    // open a connection by sending an offer.
    const slot = slots.get(from);
    if (!slot) {
      hold(from, message);
      return;
    }

    enqueue(from, slot, message);
  });

  /**
   * Signalling that arrived before the roster had caught up, kept until it does.
   *
   * Dropping it was normally self-healing: both peers add tracks, so whoever's offer was discarded
   * fires `negotiationneeded` again a moment later. **A peer who denied the microphone has no
   * outbound tracks, so it never fires at all.** They joined, appeared on everyone's roster, and
   * connected to nobody in either direction — showing "Connecting…" forever, since `connectionState`
   * never reaches `failed` and the honest error badge never appears.
   *
   * Bounded on both axes, because this buffers messages from agents the roster has not vouched for
   * and an unbounded one is a memory target for anybody on the channel. Overflow drops the oldest
   * message that is not a description or a reset: an offer is followed by its candidates, and
   * dropping the oldest message would drop the offer, which the pair cannot start without.
   */
  const pending = new Map<string, CallMessage[]>();
  const MAX_PENDING_PEERS = 16;
  const MAX_PENDING_PER_PEER = 32;

  function hold(peerId: string, message: CallMessage): void {
    if (!pending.has(peerId) && pending.size >= MAX_PENDING_PEERS) return;
    const queue = pending.get(peerId) ?? [];
    queue.push(message);
    while (queue.length > MAX_PENDING_PER_PEER) {
      const spare = queue.findIndex((held) => held.kind !== 'description' && held.kind !== 'reset');
      queue.splice(spare === -1 ? 0 : spare, 1);
    }
    pending.set(peerId, queue);
  }

  /** Replay what this peer sent while we were still learning they were here. */
  function release(peerId: string, slot: PeerSlot): void {
    const queue = pending.get(peerId);
    if (!queue) return;
    pending.delete(peerId);
    // Enqueued rather than started: replaying a queue with `void handle(...)` in a loop starts every
    // message at once on a connection that is also about to fire `negotiationneeded` from the
    // transceivers `connect` just added. That is the worst concurrency this file sees, and it is on
    // the first-contact path, which is where the reported flakiness lives.
    for (const message of queue) enqueue(peerId, slot, message);
  }

  /**
   * Put one message on this peer's queue.
   *
   * The chain is never rejected — `handle` reports its own failures — so nothing has to guard
   * against a poisoned tail silently swallowing every message behind it.
   */
  function enqueue(peerId: string, slot: PeerSlot, message: CallMessage): void {
    slot.work = slot.work.then(async () => {
      if (closed) return;
      const current = slots.get(peerId);
      if (!current) return;
      /*
        The pair was rebuilt while this waited its turn. A message that says which connections it is
        between can follow the pair to its replacement and be judged there — it may be from the very
        peer connection the rebuild was for. One that does not say is about a connection that no
        longer exists, as far as anything can tell.
      */
      if (current !== slot) {
        if (message.gen) enqueue(peerId, current, message);
        return;
      }
      await handle(peerId, slot, message);
    });
  }

  /**
   * Where a message stands against the connection this side holds for its sender.
   *
   * - `current` — it is from the peer connection this one is talking to, or from the first one to
   *   name itself, or it names nothing (a peer predating generations, read as it always was).
   * - `stale` — it is for a connection of this side's that has been replaced, or from one of the
   *   peer's that has. Nothing it says applies to anything.
   * - `newer` — it is from a peer connection this side has not met: the peer has started over.
   */
  function placeOf(peerId: string, slot: PeerSlot, message: CallMessage): 'current' | 'stale' | 'newer' {
    if (message.peerGen && message.peerGen !== slot.generation) return 'stale';
    if (!message.gen) return 'current';
    if (retired.get(peerId)?.includes(message.gen)) return 'stale';
    if (!slot.remoteGeneration || slot.remoteGeneration === message.gen) return 'current';
    return 'newer';
  }

  async function handle(peerId: string, slot: PeerSlot, message: CallMessage) {
    try {
      const place = placeOf(peerId, slot, message);
      if (place === 'stale') return;
      if (place === 'current' && message.gen && !slot.remoteGeneration) slot.remoteGeneration = message.gen;

      if (message.kind === 'reset') {
        // The peer is starting over. Rebuild to match, and say nothing back — two peers each
        // answering a reset with a reset is a loop with no floor. The connection it was sent from
        // is finished with, so nothing more from it is accepted.
        retire(peerId, message.gen);
        rebuild(peerId, { announce: false, rung: 'rebuild' });
        return;
      }

      if (place === 'newer') {
        // A candidate can overtake the offer it belongs to, so it waits to see whether that offer
        // comes rather than being dropped.
        if (message.kind === 'ice') {
          if (slot.earlyCandidates.length < MAX_EARLY_CANDIDATES) {
            slot.earlyCandidates.push({ gen: message.gen, candidate: message.candidate });
          }
          return;
        }
        /*
          The peer has a connection this side has never heard from, so it has started over: a
          reload, a rebuild whose reset was lost, a reset this offer overtook. Applying its offer to
          the connection held here is the "order of m-lines" refusal, so this side starts over too.

          Handled now rather than queued, and on purpose. The new connection fires
          `negotiationneeded` once it settles, and an offer of its own would collide with the very
          offer it was made for — which on the impolite side would be ignored, and the peer would
          have to start over a second time. Applying the offer first leaves nothing to negotiate.

          An answer from an unknown connection is the peer's new connection answering this side's
          old offer. There is nothing to apply it to, so this side starts over and offers afresh,
          and the peer follows that offer the same way.
        */
        const next = rebuild(peerId, { announce: false, rung: 'rebuild' });
        next.earlyCandidates = slot.earlyCandidates.filter((held) => held.gen === message.gen);
        if (message.kind === 'description' && message.description.type === 'offer') {
          next.remoteGeneration = message.gen ?? null;
          next.work = handle(peerId, next, message);
        }
        return;
      }

      if (message.kind === 'description') {
        const { description } = message;
        // An offer older than one already applied — overtaken on this unordered transport —
        // describes m-lines the connection has moved past. The same number again is the resend
        // rung's copy, and is answered.
        if (
          description.type === 'offer' &&
          message.offer !== undefined &&
          slot.remoteOffer !== undefined &&
          message.offer < slot.remoteOffer
        )
          return;
        const collision = description.type === 'offer' && (slot.makingOffer || slot.pc.signalingState !== 'stable');

        // The impolite peer wins a collision by ignoring the other's offer; the polite peer yields,
        // and `setRemoteDescription` performs the implicit rollback that lets it accept.
        slot.ignoreOffer = !slot.polite && collision;
        if (slot.ignoreOffer) return;
        // An answer with no offer out is a late duplicate: the resend rung got one answer per copy.
        // Expected on this transport, so not an error.
        if (description.type === 'answer' && slot.pc.signalingState === 'stable') return;
        // An answer to an earlier offer of this connection — a late copy from the resend rung — would
        // be refused against the offer out now ("The order of m-lines in answer doesn't match order
        // in offer"). Dropped, and the answer to the current offer settles it.
        if (description.type === 'answer' && message.offer !== undefined && message.offer !== slot.offers) return;

        await slot.pc.setRemoteDescription(description);
        if (description.type === 'offer') slot.remoteOffer = message.offer;
        // An answer settles this side's offer, and accepting the peer's offer rolled it back. Either
        // way none is pending. An answered renegotiation is the evidence the connected-pair repair
        // waits for, so only that clears its budget.
        if (description.type === 'answer' && slot.renegotiating) {
          renegotiationRepairs.delete(peerId);
          if (slot.pc.connectionState === 'connected') slot.attempts = 0;
        }
        slot.offeredAt = 0;
        slot.renegotiating = false;
        /*
          Candidates become applicable exactly here, and not before.

          Flushing after the description rather than discarding on arrival is what makes this mesh
          correct on an unordered transport. The old code let `addIceCandidate` throw and swallowed
          it, which reads as defensive and is actually lossy: on a channel that dispatches sends
          concurrently, a candidate overtaking its offer is the ordinary case, and every one of them
          was thrown away.
        */
        slot.remoteReady = true;
        await flushCandidates(peerId, slot);

        if (description.type === 'offer') {
          // Named rather than left to the state: see `negotiate`.
          await slot.pc.setLocalDescription({ type: 'answer' });
          sendDescription(peerId, slot);
        }
        // Whatever was marked while this exchange was in flight — a codec-preference change is the
        // case — is owed a round of its own now that signalling is stable.
        drainNegotiation(peerId, slot);
        return;
      }

      if (!slot.remoteReady) {
        if (slot.earlyCandidates.length < MAX_EARLY_CANDIDATES) {
          slot.earlyCandidates.push({ gen: message.gen, candidate: message.candidate });
        }
        return;
      }

      try {
        await slot.pc.addIceCandidate(message.candidate);
      } catch (error) {
        // Candidates for an offer we deliberately ignored will fail, and that is expected — the
        // connection they belong to was never established. Anything else is real.
        if (!slot.ignoreOffer) throw error;
      }
    } catch (error) {
      fail(`handling ${message.kind} from ${peerId}`, error);
    }
  }

  async function flushCandidates(peerId: string, slot: PeerSlot) {
    if (!slot.earlyCandidates.length) return;
    // Only this connection's. A candidate from a peer connection it has not met stays held.
    const mine = (held: { gen?: string }) => !held.gen || held.gen === slot.remoteGeneration;
    const ready = slot.earlyCandidates.filter(mine).map((held) => held.candidate);
    slot.earlyCandidates = slot.earlyCandidates.filter((held) => !mine(held));
    for (const candidate of ready) {
      try {
        await slot.pc.addIceCandidate(candidate);
      } catch (error) {
        // One stale candidate must not stop the rest: these were buffered across a negotiation, so
        // some may belong to an ICE generation that has since been replaced.
        fail(`applying a held candidate from ${peerId}`, error);
      }
    }
  }

  /**
   * Throw this pair away and start again.
   *
   * The last rung, and the only one that cannot be done alone — hence `announce`. Attempts carry over
   * the new slot rather than resetting with it, or a pair that rebuilds every time would never reach
   * {@link MAX_RECOVERY_ATTEMPTS} and would retry forever.
   */
  function rebuild(peerId: string, opts: { announce: boolean; rung: RecoveryRung }): PeerSlot {
    const previous = slots.get(peerId);
    const attempts = (previous?.attempts ?? 0) + 1;
    // Sent from the connection being thrown away, so the peer can tell a late reset from a new one.
    const farewell = previous ? stamp(previous) : {};
    disconnect(peerId);
    if (opts.announce) send(peerId, { kind: 'reset', ...farewell });
    const slot = connect(peerId);
    slot.attempts = attempts;
    slot.lastAttempt = now();
    // The tiles hold a `MediaStream` per peer and this one is new, so the stage has to be told or it
    // renders the old, now-dead object.
    emitStreams();
    options.onPeerRecovery?.(peerId, { rung: opts.rung, attempts });
    return slot;
  }

  /**
   * One pair, one repair, on whichever rung its state calls for.
   *
   * The ladder, cheapest first, because each rung costs more than the one below and throws away more
   * of what is already working:
   *
   * 1. **ICE restart.** Keeps the peer connection, the transceivers and the DTLS session, and only
   *    re-gathers the transport. The right answer to `failed` and to a `disconnected` that did not
   *    come back — and the one the W3C's own perfect-negotiation example includes and this file did
   *    not.
   * 2. **Resend the description.** For a handshake that never completed while the connection is
   *    otherwise fine, which on this transport means a message was dropped. Nothing is wrong with
   *    either peer connection, so rebuilding them would be destroying working state to recover a lost
   *    packet.
   * 3. **Rebuild.** When there is no description to resend, or the rungs above have been tried. Costs
   *    the peer their tile for a moment, which is why it is last.
   */
  function repair(peerId: string, slot: PeerSlot) {
    const at = now();
    slot.lastAttempt = at;
    const attempts = slot.attempts + 1;
    slot.attempts = attempts;

    const state = slot.pc.connectionState;
    const canRestart = typeof slot.pc.restartIce === 'function';

    // A connection that got far enough to fail has a transport to re-gather; one that never got a
    // remote description has nothing for ICE to restart and needs the message resent instead.
    if ((state === 'failed' || state === 'disconnected') && canRestart && slot.remoteReady) {
      try {
        slot.pc.restartIce();
        options.onPeerRecovery?.(peerId, { rung: 'ice-restart', attempts });
        return;
      } catch (error) {
        fail(`restarting ice with ${peerId}`, error);
      }
    }

    /*
      Resend whatever this side said last, whichever half of the handshake it was.

      This used to require `!slot.remoteReady`, which covered only the offerer — and left the more
      common case to the expensive rung. When it is the *answer* that is dropped, the answerer has a
      remote description and believes it is done, while the offerer is still waiting: nothing is
      wrong with either peer connection, only with one message, and rebuilding both to recover it
      would be destroying working state. Bounded to one attempt per description by `lastResent`, so
      it escalates rather than repeating.
    */
    const unanswered = slot.offeredAt > 0 && slot.pc.signalingState === 'have-local-offer';
    if (state === 'connected') {
      renegotiationRepairs.set(peerId, (renegotiationRepairs.get(peerId) ?? 0) + 1);
      // The offer being repaired may have gone out while the pair was still connecting — the
      // answerer's own offer usually does — so it was never marked as a renegotiation. Mark it now,
      // or its answer would not clear the budget and each such repair would spend it for good.
      slot.renegotiating = true;
    }
    if ((!slot.everConnected || unanswered) && slot.lastSent && slot.lastSent.description.sdp !== slot.lastResent) {
      slot.lastResent = slot.lastSent.description.sdp ?? null;
      sendFrom(peerId, slot, slot.lastSent);
      options.onPeerRecovery?.(peerId, { rung: 'resend', attempts });
      return;
    }

    // Undo the increment `rebuild` is about to make again, so one repair counts once.
    slot.attempts = attempts - 1;
    rebuild(peerId, { announce: true, rung: 'rebuild' });
  }

  /** Whether this pair has been given long enough, and whether it is this side's turn to act. */
  function dueForRepair(peerId: string, slot: PeerSlot, at: number): boolean {
    const state = slot.pc.connectionState;
    if (slot.attempts >= MAX_RECOVERY_ATTEMPTS) return false;

    /*
      Connected, with an offer of this side's never answered.

      A pair renegotiates after it connects — the answerer's media travels in its own offer — and on
      an unordered transport that offer can reach an impolite peer before the answer it follows. The
      impolite peer is still waiting on its own offer, reads the new one as glare, and ignores it.
      The answer then lands, the pair reads `connected`, and the media in that direction never
      arrives, because nothing revisited a connected pair. Only this side can see the offer is still
      pending, so it acts without the polite wait.
    */
    if (state === 'connected') {
      if (!slot.offeredAt || slot.pc.signalingState !== 'have-local-offer') return false;
      if ((renegotiationRepairs.get(peerId) ?? 0) >= MAX_RECOVERY_ATTEMPTS) return false;
      return at - Math.max(slot.offeredAt, slot.lastAttempt) >= RECOVERY_INTERVAL_MS;
    }

    /*
      The impolite peer repairs first; the polite one waits twice as long.

      Not a fallback nobody reaches — it is the only cover for the asymmetric case, where the
      impolite side has no slot for this pair at all (its roster never listed the peer) and so has
      nothing to notice. In the symmetric case the impolite side has repaired long before this
      doubles out, and the polite side's own deadline never arrives.
    */
    const patience = slot.polite ? 2 : 1;

    if (state === 'disconnected' && slot.disconnectedAt) {
      return at - slot.disconnectedAt >= DISCONNECT_GRACE_MS * patience;
    }
    if (state === 'failed') {
      return at - Math.max(slot.lastAttempt, slot.since) >= RECOVERY_INTERVAL_MS * patience;
    }
    // 'new' | 'connecting' | 'closed' — a handshake that has not finished.
    const from = slot.lastAttempt || slot.since;
    const deadline = slot.lastAttempt ? RECOVERY_INTERVAL_MS : HANDSHAKE_GRACE_MS;
    return at - from >= deadline * patience;
  }

  function tick() {
    if (closed) return;
    /*
      Nothing is repaired while a send is unaccounted for.

      The distinction this whole mechanism turns on: an offer that has not been delivered and an
      offer that was lost look the same from here, and repairing the first is worse than useless —
      it adds sends to an executor that is already the reason nothing has moved. `outstanding` is the
      only thing that can tell them apart, and where the transport does not report, this is zero and
      the ladder runs as though sends were instant.
    */
    if (outstanding > 0) return;
    const at = now();
    // See REPAIR_SPACING_MS: a settled send calls `tick`, and a repair publishes, so without a floor
    // the two chase each other through every pair in the call.
    if (lastRepairAt && at - lastRepairAt < REPAIR_SPACING_MS) return;
    for (const [peerId, slot] of [...slots]) {
      if (!dueForRepair(peerId, slot, at)) continue;
      lastRepairAt = at;
      repair(peerId, slot);
      // One pair per sweep. A call whose network has just come back has every pair due at once, and
      // rebuilding all of them in one tick is a burst of offers onto the transport that made them
      // fail. The next sweep is two seconds away.
      break;
    }
  }

  const sweepMs = options.sweepMs ?? SWEEP_INTERVAL_MS;
  const sweep = sweepMs > 0 ? setInterval(tick, sweepMs) : null;

  return {
    setRoster(peerIds) {
      if (closed) return;
      const wanted = new Set(peerIds.filter((id) => id !== selfId));

      for (const peerId of slots.keys()) {
        if (!wanted.has(peerId)) {
          disconnect(peerId);
          renegotiationRepairs.delete(peerId);
        }
      }
      for (const peerId of wanted) {
        if (!slots.has(peerId)) release(peerId, connect(peerId));
      }
      // Anything held for an agent the roster does not list is not going to be wanted.
      for (const peerId of pending.keys()) {
        if (!wanted.has(peerId)) pending.delete(peerId);
      }
      emitStreams();
    },

    async setOutboundTrack(kind, track) {
      const previous = outbound.get(kind);
      outbound.set(kind, track);
      if (previous) outboundStream.removeTrack(previous);
      if (track) outboundStream.addTrack(track);
      if (closed) return;

      // Serialised per pair — see `queueTrack`. Resolves when every connection has applied the
      // track, as before; callers that do not await still get the ordering, which is the point.
      await Promise.all([...slots.entries()].map(([peerId, slot]) => queueTrack(peerId, slot, kind, track)));
    },

    remoteStreams() {
      const streams = new Map<string, MediaStream>();
      for (const [peerId, slot] of slots) streams.set(peerId, slot.stream);
      return streams;
    },

    peerStates() {
      return new Map(states);
    },

    reconnect(peerId) {
      if (closed || !slots.has(peerId)) return;
      // The budget is for *automatic* repair. Somebody pressing a button has decided to spend
      // another attempt, and refusing them because a timer already spent four would be the app
      // arguing with the person looking at the broken tile.
      const slot = slots.get(peerId);
      if (slot) slot.attempts = 0;
      renegotiationRepairs.delete(peerId);
      rebuild(peerId, { announce: true, rung: 'rebuild' });
    },

    tick,

    async transportOf(peerId) {
      const slot = slots.get(peerId);
      if (!slot || typeof slot.pc.getStats !== 'function') return null;
      try {
        /*
          Two passes rather than one, because the answer is spread over two report types: the pair
          says which candidates won, and the candidate says what kind it is. Collected into plain
          arrays first — `RTCStatsReport` is a `ReadonlyMap<string, any>`, so nothing here is typed
          by the DOM anyway and reading it in one pass would depend on report order, which is not
          specified.
        */
        const reports: RtcStatReport[] = [];
        (await slot.pc.getStats()).forEach((report: RtcStatReport) => reports.push(report));

        const winner = reports.find((report) => report.type === 'candidate-pair' && report.state === 'succeeded');
        const localId = winner?.localCandidateId;
        if (!localId) return null;

        const local = reports.find((report) => report.type === 'local-candidate' && report.id === localId);
        return local?.candidateType ?? null;
      } catch (error) {
        fail(`reading transport stats for ${peerId}`, error);
        return null;
      }
    },

    close() {
      closed = true;
      if (sweep) clearInterval(sweep);
      unwatchPublish?.();
      unsubscribe();
      pending.clear();
      renegotiationRepairs.clear();
      for (const peerId of [...slots.keys()]) disconnect(peerId);
      emitStreams();
    },
  };
}

const SCREEN_MAX_FRAMERATE = 15;
const SCREEN_MAX_BITRATE = 2_500_000;
/** Codecs a screen share prefers, in order. VP8 and H264 decode on the widest range of receivers. */
const SCREEN_CODECS = ['video/vp8', 'video/h264'];

/**
 * Write the encoding caps a screen share wants, or lift them back to the defaults for anything else.
 *
 * Returns the refusal where the browser threw, `null` where it took the write or lacks the APIs —
 * so {@link tuneVideoSender} can retry a refused write without mistaking "unsupported" for it.
 */
async function writeEncodingLimits(sender: RTCRtpSender, screen: boolean): Promise<unknown> {
  try {
    if (typeof sender.getParameters === 'function' && typeof sender.setParameters === 'function') {
      const params = sender.getParameters();
      const encodings = params.encodings?.length ? params.encodings : [{}];
      for (const encoding of encodings) {
        if (screen) {
          encoding.maxFramerate = SCREEN_MAX_FRAMERATE;
          encoding.maxBitrate = SCREEN_MAX_BITRATE;
        } else {
          delete encoding.maxFramerate;
          delete encoding.maxBitrate;
        }
      }
      params.encodings = encodings;
      params.degradationPreference = screen ? 'maintain-resolution' : 'balanced';
      await sender.setParameters(params);
    }
    return null;
  } catch (error) {
    // Unsupported parameter on this browser: send untuned.
    return error;
  }
}
