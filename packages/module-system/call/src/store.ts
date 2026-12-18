/**
 * The call store — what a template can read and drive.
 *
 * Written against `ModuleStoreDeps` alone: `signal` and `effect` for reactivity, `dataset`/`selfId`
 * for scope, and under `deps.kernels` exactly the six the manifest asks for — `ephemeral` for
 * transport, `presence` for membership, `records` for the call's record, `media` for this agent's
 * devices, `peerConnection` for the mesh, `call` for a session the backend runs. It imports no
 * framework and no backend, which is what lets the whole module ship as schema fragments.
 *
 * ## What a template may reach
 *
 * Members are private to this module's own chrome unless marked with `deps.state` or `deps.action`
 * at the bottom of this file. The marked set is the call's *domain* — who is in it, which record it
 * is, join/leave/mute — and every key a space template already names as `modules.call.<key>`. The
 * stage's plumbing (`stageBid`, the track strings, the per-tile style lookups) is not marked: it is
 * read by the panel declaration and by this module's own fragments, which render at chrome tier and
 * see everything.
 *
 * ## The shape of the thing
 *
 * Three collaborators, each ignorant of the others' failure modes:
 *
 * - **presence** owns *who is in the call* (an activity, expiring on TTL)
 * - **the mesh** owns *connections to them* (reconciled against that roster)
 * - **the media controller** owns *this agent's devices*
 *
 * This file is the only place they meet, and the meeting is deliberately one-directional: presence
 * drives the mesh, and media drives what the mesh sends. Nothing flows back — the mesh never tells
 * presence who is in the call, because a connection failing is not the same as a peer leaving.
 */
import type {
  CallDataMessage,
  CallParticipant,
  CallQuality,
  CallRoom,
  CallSession,
  DockAspect,
  MediaDevice,
  MediaSettings,
  PanelBid,
} from '@we/module-shared';
import type { Activity, Focus, ModuleStoreDeps, Peer } from '@we/module-shared';
import type { EphemeralScope } from '@we/module-shared';
import { activitiesOfType } from '@we/module-shared';
import { planEphemeral } from '@we/module-shared';

import { type DeviceKind, readChosenDevice, writeChosenDevice } from './devices';
import { devPeers, devPeersAvailable, readDevPeerCount, stopDevPeers, writeDevPeerCount } from './devPeers';
import { createMediaController, type MediaController } from './media';
import { type CallMesh, createCallMesh, type RecoveryRung } from './mesh';
import { CALL_KIND, CALL_PROTOCOL_VERSION, recordCallId } from './protocol';
import { solveStrip } from './strip';

// ── Session backend ──────────────────────────────────────────────────
//
// The session a backend runs, under the names this module has always exported. The shapes are the
// `call` kernel's (`@we/module-shared`), which a backend's session satisfies structurally — AD4M's
// `Session` does — so this module carries no import-time dependency on any backend.

/** Quality layer the backend can forward (SFU simulcast). */
export type BackendQuality = CallQuality;

/** A remote participant as reported by the backend. */
export type BackendParticipant = CallParticipant;

/** A data channel message from another participant, relayed through the session. */
export type BackendDataMessage = CallDataMessage;

/** A WebRTC session run by the backend — topology-agnostic. */
export type CallBackend = CallSession;

/** One other session in the call: whose it is, and what it sends. */
interface RemoteSession {
  agent: string;
  stream: MediaStream;
  hasAudio?: boolean;
  hasVideo?: boolean;
}

/**
 * One participant, flattened for a template.
 *
 * Flattened rather than nested so a fragment can reach everything with a plain `$tile.stream` —
 * the same reason `PresentAgent` flattens `tone` onto the peer.
 */
export interface CallTile {
  id: string;
  did: string;
  /** `null` until that peer's media arrives, which is normal for the first second or two. */
  stream: MediaStream | null;
  isSelf: boolean;
}
// No `name` or `avatar` here, and the omission is deliberate rather than an oversight. Both existed,
// both were always undefined, and both were an open invitation to the one mistake this type is
// shaped to prevent: a profile arriving is not a reason to remount somebody's video. They are looked
// up by id instead — see `tileFaces`.

/**
 * A participant's *volatile* state, deliberately kept out of {@link CallTile}.
 *
 * This split is not tidiness, it is the fix for a visible bug. `$each` renders through Solid's
 * `<For>`, which is keyed by reference, so any change to a tile object remounts that row — and a
 * remounted row builds a new `<video>`, which drops and re-attaches `srcObject`. With mute state on
 * the tile, muting your microphone blanked your own video.
 *
 * So the tile carries only what identifies a participant and their stream, and changes rarely. Their
 * flags live here and a fragment reaches them with `find()` over `modules.call.tileStates` — which
 * resolves inside the renderer's prop memo, so it stays reactive while the row itself never remounts.
 */
export interface CallTileState {
  id: string;
  /** Render `contain` rather than `cover` — a cropped desktop is unreadable. From the roster. */
  isScreen: boolean;
  audioEnabled: boolean;
  videoEnabled: boolean;
  /** `undefined` for the self tile, which has no connection to itself. */
  connection?: RTCPeerConnectionState;
  /** This tile is the one the stage is giving most of its room to. */
  focused: boolean;
  /**
   * There is a picture to show right now: a live video track, *and* a sender who says it is on.
   *
   * What decides video-or-avatar, and it has to be this rather than "is there a stream" because the
   * mesh creates a peer's `MediaStream` when the peer appears in the roster, not when media starts
   * flowing. That object is non-null and empty for the whole negotiation, so a check for its
   * existence renders a `<video>` over nothing and paints a black rectangle — the blank tile that
   * outlasted two attempts to explain it, because every explanation assumed the stream was missing
   * when it was present and empty.
   *
   * The roster half matters too: a muted camera keeps its track live and simply stops producing
   * frames, so the track alone cannot tell "off" from "on but silent".
   */
  hasPicture: boolean;
  /**
   * A picture is expected and has not arrived — the honest "wait, this is working" state.
   *
   * Expected, not merely absent: a peer who has turned their camera off is not connecting, and
   * spinning at them forever would be a lie about a state that is never going to change.
   */
  connecting: boolean;
  /**
   * Something is being done about it right now — the mesh is on a rung of its recovery ladder.
   *
   * Distinct from {@link connecting}, which only says a picture is expected. The difference is the
   * one a person actually wants: a spinner that has been turning for thirty seconds says nothing
   * about whether anything is happening, and "Reconnecting…" says the app has noticed and is not
   * waiting for you to. It is also what stops the reconnect button reading as the only hope.
   */
  retrying: boolean;
  /** How many repairs this pair has had, so a tile can stop promising after several. */
  attempts: number;
  /**
   * How this peer's media is reaching us — `host` on a LAN, `srflx` through NAT, `relay` through
   * TURN — or `''` before the connection settles. Diagnostic; shown on the connection badge.
   */
  transport: string;
  /** The connection gave up. Not something waiting will fix, so it must not read as progress. */
  failed: boolean;
}

/**
 * The stage's own padding and the gap between tiles, in pixels — `300` on the space scale.
 *
 * Named because two places have to agree about them and they are far apart: the stage node in
 * `index.ts` sets them as design tokens, and the aspect `stageBid` carries subtracts them so "fit to
 * content" solves for the right height. They drifted apart once already — the aspect ignored them
 * entirely, and the fit came out short by exactly their sum.
 */
export const STAGE_PADDING_PX = 12;
export const STAGE_GAP_PX = 12;

/**
 * How much height everything under the tiles takes, so "fit to content" counts all of it.
 *
 * `STAGE_GAP_PX` between the grid and the controls column, then the column itself, which is two
 * things rather than one: the `call-status` slot above the bar — a 36px line when anything is
 * contributed, plus the *second* `STAGE_GAP_PX` it opens between it and the row — then a row of
 * `md` controls (40px) in a surface padded by `200` a side (8px twice). The `+ 2` is the honest
 * remainder: text metrics the layout rounds up, and a reserve short by a fraction clips the
 * bottom button border.
 *
 * Derived rather than chosen, for the same reason as the padding above: the aspect `stageBid`
 * carries subtracts it so the height the host lands on fits the pictures *and* the bar beneath
 * them, and it has to follow the schema's own sizes when they change.
 */
export const STAGE_CONTROLS_PX = STAGE_GAP_PX + 56 + STAGE_GAP_PX + 36 + 2;

/** The tile aspect the whole stage is laid out from. */
const TILE_ASPECT = 16 / 9;

/** Which edge a stage occupies while it takes room. The host decides; this names the vocabulary. */
export type CallDockEdge = 'left' | 'right' | 'top' | 'bottom';

/** The call topology in use — mesh (peer-to-peer) or sfu (relay server). */
export type CallTopology = 'mesh' | 'sfu';

/**
 * The topology a running call agreed on: since when, and who switched it, if somebody did. On the
 * SFU, also the room the call runs in, so that every member joins the same room.
 */
export interface CallTopologyChoice {
  mode: CallTopology;
  /**
   * The SFU room, as the session that opened it reported it. Only on `sfu`. Absent until that
   * session joined: a switch to the SFU publishes its room when the switcher's session reports it.
   */
  sfu?: CallRoom;
  /** Milliseconds since the epoch; the newest choice wins. */
  at: number;
  /** The agent who switched the call by hand. Absent for the topology the call started on. */
  by?: string;
}

/** A topology choice out of a peer's call activity, or null when it carries none or a malformed one. */
export function parseTopologyChoice(raw: unknown): CallTopologyChoice | null {
  const value = raw as Partial<CallTopologyChoice> | null | undefined;
  if (!value || (value.mode !== 'mesh' && value.mode !== 'sfu') || typeof value.at !== 'number') return null;
  const room = value.mode === 'sfu' ? parseCallRoom(value.sfu) : null;
  return {
    mode: value.mode,
    ...(room ? { sfu: room } : {}),
    at: value.at,
    ...(typeof value.by === 'string' ? { by: value.by } : {}),
  };
}

/** An SFU room out of a session event or a peer's call activity, or null when it is not one. */
export function parseCallRoom(raw: unknown): CallRoom | null {
  const value = raw as Partial<CallRoom> | null | undefined;
  if (!value || typeof value.executor !== 'string' || typeof value.roomKey !== 'string') return null;
  if (!value.executor || !value.roomKey) return null;
  return {
    ...(typeof value.url === 'string' && value.url ? { url: value.url } : {}),
    executor: value.executor,
    roomKey: value.roomKey,
  };
}

/** Whether two SFU rooms are the same room. No room is the same as no other room. */
export function sameCallRoom(a: CallRoom | null | undefined, b: CallRoom | null | undefined): boolean {
  return a?.roomKey === b?.roomKey && a?.executor === b?.executor && a?.url === b?.url;
}

/**
 * Whether choice `a` outranks choice `b`. A switch made by hand (`by`) outranks a choice nobody made,
 * whenever each was made. Otherwise the newer one does. Two sessions can open a room each in the same
 * millisecond, and then the greater room key does, so that every member picks the same one.
 *
 * The one ordering of choices: it picks the choice to join on and decides which one to move to, so
 * that two members who heard the same choices end on the same one.
 */
function outranks(a: CallTopologyChoice, b: CallTopologyChoice): boolean {
  if (!a.by !== !b.by) return !!a.by;
  return a.at > b.at || (a.at === b.at && (a.sfu?.roomKey ?? '') > (b.sfu?.roomKey ?? ''));
}

/** What the More menu says when this agent cannot reach the service that holds the call's room. */
export const ROOM_UNREACHABLE = "You can't reach this call's relay from here. Turn off the relay to join it.";

/** Topology modes a moderator can choose from. */
export type CallConfigMode = 'mesh' | 'designated' | 'gateway' | 'cascaded';

/**
 * A space's call policy — the part of the call configuration its neighbourhood stores.
 *
 * The executor reports more when it is read (its cascade peers, capacity, preferred node), but those
 * are that executor's own settings and it refuses them on a write. So the store keeps and writes the
 * policy alone; see {@link callPolicy}.
 */
export interface CallConfigState {
  mode: CallConfigMode;
  maxMeshParticipants: number;
  /**
   * The relay the space's rooms are on, a `ws://` or `wss://` URL. Absent, a new room is on the
   * relay of whoever opens it.
   */
  service?: string;
}

/** The relay choice in the space's settings: nobody's in particular, this executor's, or a URL. */
export type CallRelayChoice = 'first' | 'mine' | 'other';

/** What the relay field says for an address that is not a `ws://` or `wss://` URL. */
export const RELAY_URL_INVALID = 'Enter an address that starts with wss:// or ws://';

/** Whether `value` is an address a call policy can name as its relay. */
export function isRelayUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'ws:' || url.protocol === 'wss:') && !!url.hostname;
  } catch {
    return false;
  }
}

const MESH_POLICY: CallConfigState = { mode: 'mesh', maxMeshParticipants: 6 };

/** The policy out of whatever the executor answered, so a write never echoes its node fields back. */
export function callPolicy(raw: unknown): CallConfigState {
  const config = (raw ?? {}) as Partial<CallConfigState>;
  return {
    mode: config.mode ?? MESH_POLICY.mode,
    maxMeshParticipants: config.maxMeshParticipants ?? MESH_POLICY.maxMeshParticipants,
    ...(config.service ? { service: config.service } : {}),
  };
}

/** Summary of relay (SFU) availability for the current call. */
export interface RelayInfo {
  relayActive: boolean;
  participantCount: number;
  meshLimitReached: boolean;
}

const MESH_LIMIT = 6;
const AUTO_QUALITY_MEDIUM = 5;
const AUTO_QUALITY_LOW = 9;

/**
 * Whether a stream is actually carrying a picture, rather than merely existing.
 *
 * The distinction the tiles turned on and nobody had drawn. `mesh.ts` builds a peer's `MediaStream`
 * at the moment the peer joins the roster and adds tracks to it later, as `ontrack` fires — so the
 * object is non-null and empty for the whole of negotiation, and on a slow transport that is many
 * seconds. Truthiness of the stream answers "do I know about this person", never "is there anything
 * to watch".
 */
/**
 * Connection states that mean "not on its way" — a pair that had one and lost it, or never will.
 *
 * `new` and `connecting` are absent on purpose: those are the window this whole `connecting` flag
 * exists to cover. So is an absent state, which is a peer the mesh has not negotiated with yet.
 */
const GONE = new Set<string>(['disconnected', 'failed', 'closed']);

/**
 * Whether this stream has a video track that is actually delivering frames.
 *
 * `readyState` alone is not enough. It answers "has this track been stopped",
 * which for a **remote** track is almost never: it stays `live` for as long as the connection object
 * exists, whatever the far end is doing. What says "nothing is arriving" is `muted`, which the
 * browser sets when RTP stops — a peer leaving, crashing, or losing their network — and clears again
 * if it comes back.
 *
 * With `readyState` alone a departed peer reads as having a picture, and the browser goes on
 * painting the last frame it decoded. Both halves are needed: `muted` alone would miss a
 * track that was genuinely stopped, and `readyState` alone misses every way a call actually ends.
 *
 * The mesh re-emits its streams on `mute` and `unmute` so this is re-asked when the answer changes —
 * see `pc.ontrack` there.
 */
function hasLiveVideo(stream: MediaStream | null): boolean {
  return !!stream?.getVideoTracks().some((track) => track.readyState === 'live' && !track.muted);
}

export function createCallStore(deps: ModuleStoreDeps) {
  const {
    signal,
    effect,
    dataset,
    datasetUri,
    selfId,
    identities,
    datasets,
    onDispose,
    callOnScreen,
    showCallOnScreen,
    showCallPage,
    state,
    action,
  } = deps;
  /*
    Only the kernels the manifest names are on the bag, and every one is optional at the type level:
    registration refuses a host that implements none of them, but a module must still degrade rather
    than throw, so each is checked where it is reached. `media` is renamed on the way in because
    `media` below is the signal carrying this agent's mute/camera/share state, which a template reads.
  */
  const { presence, ephemeral, records, media: mediaKernel, peerConnection, call: calls } = deps.kernels;

  /**
   * The transport scope this call holds, so leaving can give it back.
   *
   * `EphemeralScope` is refcounted, and every join acquired one and never disposed it. Ten joins
   * left ten refs outstanding, so the backend's signal handler for that dataset was never
   * removed for the life of the app. `PresenceStore` has always done this correctly; this is the
   * same discipline.
   */
  let scopeHandle: { dispose(): void } | null = null;

  /**
   * An agent id, joined to whatever the host knows about them, in the shape an avatar wants.
   *
   * Computed at the point of display rather than stored, and that is the whole trick: a profile that
   * arrives late must change the picture without changing the roster, because changing the roster
   * remounts video elements. Reading `identities.get` inside a derived value is what makes the
   * picture appear on its own when the fetch lands.
   *
   * `hash` is always supplied, never as a fallback for a missing image: it seeds a generated avatar
   * that is stable per agent, so somebody with no profile picture is still visually distinct from
   * everybody else with no profile picture — and stays the same person between renders. `image` wins
   * where a real one exists.
   */
  function faceOf(agentId: string): { image?: string; hash: string; name?: string } {
    const profile = identities?.get(agentId);
    // Asking is idempotent and the host deduplicates in-flight requests, so this is safe on a hot
    // path — and it is the only thing that ever triggers a fetch for a peer nobody has looked up.
    if (!profile) void identities?.fetch(agentId);
    return { image: profile?.avatar, hash: agentId, name: profile?.name };
  }

  const [callId, setCallId] = signal<string | null>(null);
  const [tiles, setTiles] = signal<CallTile[]>([]);
  const [tileStates, setTileStates] = signal<CallTileState[]>([]);
  /**
   * Whether the stage is on screen. False between calls, and set by `join` — see there.
   *
   * This is the one panel whose openness the module owns rather than the host: whether the stage is
   * up is a fact about the call, and the panel declaration names this key as its `open`. The initial
   * value is the state of a module that is not in a call, which is the only state this is ever read
   * in before one starts — a closed panel is simply not placed.
   */
  const [visible, setVisible] = signal(false);
  /**
   * Whether the pictures are hidden inside an open stage — what the "Video" menu line reads now.
   *
   * A separate flag because putting the tiles away and putting the stage away are different acts:
   * the first leaves the person still able to mute and leave, the second removes both while the
   * call runs on. `visible` is the stage's question and this one is the grid's.
   */
  const [tilesHidden, setTilesHidden] = signal(false);
  /**
   * How many times the stage has been asked for — the panel declaration's `reveal` key.
   *
   * A counter rather than the flag itself, because the host's watcher needs an event: "still open"
   * is no change in `visible`, yet an open-but-folded or tab-behind stage is exactly what
   * "go to the call" is meant to rescue. The host reads this reactively and reveals the panel when
   * it moves; what moves it is any way back to the call, gathered into {@link showStage}.
   */
  const [stageReveal, setStageReveal] = signal(0);
  /**
   * Every way back to the call ends here: show the stage, and tell the host to show it too.
   *
   * The bump is what makes a second press mean anything — `setVisible(true)` alone is a no-op once
   * open, so a stage left folded or behind a tab stayed there while the button looked answered.
   * Closing is deliberately not routed through this: `closeStage` is how you leave the stage, not
   * how you reach it.
   */
  /**
   * How many drawings of the `stage` part are on a page right now — the host calls `stageDrawn` as one is
   * placed and `stageUndrawn` as it is taken down (the part's `whileShown`). The floating stage steps
   * aside while any is up, so the rule is what the page actually draws rather than which address it is:
   * a call page whose main view is its canvas does not place the part, and the floating stage is back.
   */
  const [stagesDrawn, setStagesDrawn] = signal(0);
  const stageOnPage = (): boolean => stagesDrawn() > 0;
  const showStage = () => {
    setStageReveal(stageReveal() + 1);
    setVisible(true);
  };
  /**
   * Whose video the stage is giving most of its room to, or `null` for an even grid.
   *
   * A signal of its own rather than a field on {@link CallTile}, for the reason the tile cache
   * exists at all: `$each` renders through a reference-keyed `<For>`, so writing focus onto a tile
   * object would remount that row and drop its `srcObject`. Clicking a participant to focus them
   * would have blanked the participant you clicked — the mute bug again, with a worse trigger.
   */
  const [focusedId, setFocusedId] = signal<string | null>(null);
  /**
   * Whether the *user* chose the current focus, as opposed to a screen share claiming it.
   *
   * Without this, auto-focus and the user fight: someone starts sharing, you focus a person
   * instead, and the next roster heartbeat drags you back. A screen share is a strong hint about
   * what matters, but only until somebody says otherwise.
   */
  let focusIsManual = false;
  /** The peers already sharing, so a share that has been running for ten minutes cannot re-claim focus. */
  let sharingPeers = new Set<string>();
  const [media, setMedia] = signal<MediaSettings>({
    audioEnabled: true,
    videoEnabled: true,
    screenShareEnabled: false,
  });
  /** Surfaced rather than logged: "the call cannot start here" is something the user must see. */
  const [problem, setProblem] = signal<string | null>(null);
  /** Whether this call runs through the SFU relay or the peer-to-peer mesh. */
  const [topology, setTopology] = signal<CallTopology>('mesh');
  /**
   * This agent's session cannot reach the service that holds the call's room, so it could not join.
   * The More menu says so above the relay line, which is the way back into the call.
   * Cleared when a session joins.
   */
  const [roomRefused, setRoomRefused] = signal(false);
  /**
   * The SFU room this agent's session is in, as it reported it. A switch that fails goes back to it.
   * `null` on a mesh, and on the SFU before the session reports a room.
   */
  let sessionRoom: CallRoom | null = null;
  /** Whether this call uses a Session backend (as opposed to pure-mesh fallback). */
  const [hasSessionBackend, setHasSessionBackend] = signal(false);
  /**
   * The SFU quality layer last asked of the backend. Only meaningful when `topology() === 'sfu'`.
   * Set by the automatic choice by participant count (see `rebuildTiles`) and nowhere else: there is
   * no manual choice, so it is internal and not published.
   */
  const [qualityPreference, setQualityPreferenceSignal] = signal<BackendQuality>('high');

  // ── Call configuration (SFU topology defaults) ──────────────────────
  //
  // Read through the `call` kernel's `config` — the space's own policy.  Loaded once
  // when the dataset changes, refreshed after writes.  The settings UI
  // binds to these signals; the adapter reads them at join time.

  /** Per-neighbourhood SFU configuration — topology defaults set by a moderator.
   *  Always non-null — defaults to pure mesh before the real config loads. */
  const [callConfig, setCallConfig] = signal<CallConfigState>(MESH_POLICY);
  /**
   * Whether the backend supports call configuration, and the open space's config is read. Until a
   * read succeeds, the controls stay hidden, so an edit cannot write another space's policy or the
   * defaults over this one.
   */
  const [callConfigSupported, setCallConfigSupported] = signal(false);
  /** Counts the config reads, so a read for a space left meanwhile is dropped. */
  let configRead = 0;
  /** Whether a config save operation runs right now. */
  const [callConfigSaving, setCallConfigSaving] = signal(false);
  /** The public URL of the relay this agent's executor uses. `null` when others cannot reach it. */
  const [executorService, setExecutorService] = signal<string | null>(null);
  /** "Another host" is chosen and its address is not stored yet. */
  const [enteringRelayUrl, setEnteringRelayUrl] = signal(false);
  const [callRelayError, setCallRelayError] = signal<string | null>(null);

  /**
   * Store a call config, saying so when the executor refuses it.
   *
   * A refusal is ordinary rather than exceptional: only the space's owner on this node may change
   * its call config, so anyone else's edit is turned down. Logging it would leave the field
   * showing a value that was never saved.
   */
  async function writeCallConfig(raw: CallConfigState): Promise<void> {
    if (!calls) return;
    const next = callPolicy(raw);
    setCallConfigSaving(true);
    try {
      if (await calls.setConfig(next)) setCallConfig(next);
      else deps.notify?.('error', 'The call settings were not saved.');
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      deps.notify?.('error', `The call settings were not saved: ${reason}`);
    } finally {
      setCallConfigSaving(false);
    }
  }

  function callRelay(): CallRelayChoice {
    const { service } = callConfig();
    if (enteringRelayUrl()) return 'other';
    if (!service) return 'first';
    return service === executorService() ? 'mine' : 'other';
  }

  /** Choosing "Another host" only shows its address field: the address is what gets stored. */
  async function chooseCallRelay(choice: CallRelayChoice): Promise<void> {
    setCallRelayError(null);
    setEnteringRelayUrl(choice === 'other');
    if (choice === 'other') return;
    const { service: _replaced, ...policy } = callConfig();
    const service = choice === 'mine' ? executorService() : null;
    await writeCallConfig({ ...policy, ...(service ? { service } : {}) });
  }

  async function setCallRelayUrl(value: string): Promise<void> {
    const service = value.trim();
    const valid = isRelayUrl(service);
    setCallRelayError(service && !valid ? RELAY_URL_INVALID : null);
    if (!valid) return;
    await writeCallConfig({ ...callConfig(), service });
    // A refused write leaves the field open, on what was typed.
    if (callConfig().service === service) setEnteringRelayUrl(false);
  }

  /**
   * The camera, refused when the user asked for it.
   *
   * A permission can be granted a moment later, so this clears when a camera arrives; leaving it on
   * screen after the camera starts working would tell the user something they can see is not so.
   */
  const CAMERA_BLOCKED =
    'WE could not turn your camera on. Check that WE has permission to use it, and that no other app has it open.';

  /**
   * The microphone, refused on unmute. Said out loud because, unlike a missing camera, a missing microphone is invisible to the
   * person it belongs to. Clears when a microphone arrives, on the same terms as `CAMERA_BLOCKED`.
   */
  const MIC_BLOCKED =
    'WE could not turn your microphone on. Check that WE has permission to use it, and that no other app has it open.';

  /**
   * The machine cannot capture a screen — as distinct from the user closing the picker.
   *
   * Worth its own message because the remedy is not "try again": on Linux this is usually a desktop
   * with no `org.freedesktop.portal.ScreenCast` interface, which is a missing portal backend rather
   * than anything the user did in WE.
   */
  const SCREEN_UNAVAILABLE =
    'WE could not capture a screen. This computer does not appear to offer screen sharing to apps.';

  /**
   * A device that was working has gone — unplugged, or taken by another application.
   *
   * Two messages rather than one, because the remedy differs and so does the urgency: a camera that
   * vanishes is visible to the person the moment they look at their own tile, where a microphone
   * that vanishes is invisible by construction. They are both worth saying, and the microphone is
   * the one that must be said.
   *
   * Phrased as what happened rather than as an instruction. "Reconnect it" is advice we cannot check
   * — the device may be gone on purpose, and the call carries on perfectly well without it.
   */
  const MIC_LOST =
    'Your microphone is no longer available — it may have been unplugged, or another app may have ' +
    'taken it. You are muted. Unmute to use the system default.';
  const CAMERA_LOST =
    'Your camera is no longer available — it may have been unplugged, or another app may have taken it.';
  /**
   * The chosen device is not connected, and turning it on used the system default instead.
   *
   * The choice is kept, so the device is used again when it returns; the picker shows it as not
   * connected meanwhile (`optionsFor`).
   */
  const MIC_FELL_BACK = 'Your chosen microphone is not connected, so the call uses the system default.';
  const CAMERA_FELL_BACK = 'Your chosen camera is not connected, so the call uses the system default.';
  /**
   * This device joined the same call from another tab, which took the call over from this one.
   *
   * Said rather than left silent, because the call in this tab simply ends: without the sentence it
   * reads as a dropped call, and the natural response, joining again, takes it back from the other
   * tab.
   */
  const REPLACED = 'You joined this call from another tab, so it ended here.';
  /**
   * The session's own verdict that the call is over (`ended` with `reason` `gave-up` or `refused`),
   * as opposed to another tab taking it (`ended` with `reason` `replaced`). `gave-up` is a connection the backend's rebuilds could not save;
   * `refused` is the call server saying this session is another agent's. Both are said plainly,
   * because a silent end reads as a dropped call — and both leave the session already stopped, so
   * joining again is the person's choice rather than anything automatic.
   */
  const CALL_GAVE_UP = 'The call lost its connection for good, so it ended here. You can join again.';
  const CALL_REFUSED = 'The call server refused this session, so the call ended here. You can join again.';
  const CALL_ENDED = 'The call ended here. You can join again.';
  /**
   * The microphone this agent is sending, as a signal rather than a read through to the controller.
   *
   * It has to be a signal because of *when* the stream appears. `join` sets `callId` and only then
   * builds the controller and awaits `getUserMedia`, so a consumer that derived the stream from
   * `callId` would be woken once — while there is still nothing to hear — and never again. The
   * transcriber sat on `no-audio` for the whole call, and its launcher never appeared.
   *
   * Written from `onStateChanged`, which fires when devices are acquired and on every mute since.
   * The controller returns the same `MediaStream` object each time, so those later writes dedupe on
   * `===` and consumers do not churn — which is what keeps muting from tearing down and rebuilding
   * the transcription pipeline. A muted track stays in the stream and simply goes silent.
   *
   * ## Published through the `media` kernel, not by a string key
   *
   * Through `media.publish`: this module says what it is capturing, a module that wants to hear it reads `media.input()`, and neither names the other.
   * The publish happens in the setter so the two cannot disagree — every write to the signal is a
   * publish, and the dedupe above is what keeps a mute from re-announcing the same stream.
   */
  const [localAudio, writeLocalAudio] = signal<MediaStream | null>(null);
  function setLocalAudio(stream: MediaStream | null) {
    // The dedupe is load-bearing for the kernel as much as for the signal: `publish` replaces the
    // current publisher, so re-publishing the same stream on every mute would be noise, and
    // publishing `null` at teardown when nothing was ever published would take *another* module's
    // microphone off the air.
    if (stream === localAudio()) return;
    writeLocalAudio(stream);
    mediaKernel?.publish(stream);
  }

  /*
    What this machine has to capture with, and which of them this agent has picked.

    The list is the host's to answer and changes when hardware moves, so it is a signal refreshed
    from the kernel rather than a value read once. The choices are read from this machine's own
    storage at construction — see `devices.ts` for why they are not module settings — so a call
    joined after a reload uses the microphone the person chose last time without them touching
    anything.

    Held whether or not a call is running: choosing before you join is the case the settings screen
    exists for, and a chooser that only worked mid-call would be the wrong way round.
  */
  const [inputDevices, setInputDevices] = signal<MediaDevice[]>([]);
  /**
   * Whether the chooser is up.
   *
   * The module's own, not the host's, for the reason the stage's openness is: whether somebody is
   * picking a microphone is a fact about this module, and the two places that open it — the call
   * bar's menu and the settings screen — both reach it through the same action.
   */
  const [deviceSettingsOpen, setDeviceSettingsOpen] = signal(false);
  /**
   * Whether this machine has actually been asked, as opposed to not having answered yet.
   *
   * The difference decides what a chooser with nothing in it should say. Before a capture has ever
   * been allowed, a browser lists no devices at all — so "no microphone found on this computer" is
   * a claim about hardware made from a list that was never permitted to mention any. What is true
   * at that point is that we have not been allowed to look, and the useful thing on screen is the
   * button that fixes it. Only after asking and still finding nothing is the stronger sentence
   * honest.
   */
  const [devicesProbed, setDevicesProbed] = signal(false);
  const [audioDevice, setAudioDeviceId] = signal(readChosenDevice('audio'));
  const [videoDevice, setVideoDeviceId] = signal(readChosenDevice('video'));

  /**
   * One kind's devices as a picker's options, with "system default" at the top.
   *
   * Built here rather than in the schema for the reason `appearance.templateOverrideOptions` is: a schema can
   * map a store array into options and cannot *prepend* to one, and without that first entry there
   * is no way back to having no opinion — a picker you can only ever set is one you have to clear
   * by knowing where the storage is.
   *
   * An unnamed device is still offered. Labels are empty until capture has been allowed once, so
   * hiding them would make the list empty in exactly the state a first-run chooser is in; they are
   * numbered instead, which is enough to tell two apart and honest about knowing nothing else.
   */
  function optionsFor(kind: 'audioinput' | 'videoinput', noun: string) {
    const found = inputDevices().filter((device) => device.kind === kind);
    const chosenId = kind === 'audioinput' ? audioDevice() : videoDevice();
    // A chosen device that is not listed — unplugged, or back under another id — stays visible as the
    // selection, so the picker never shows nothing and the person can pick another from it.
    const missing =
      chosenId && !found.some((device) => device.deviceId === chosenId)
        ? [{ label: `${noun.charAt(0).toUpperCase()}${noun.slice(1)} (not connected)`, value: chosenId }]
        : [];
    return [
      { label: `System default ${noun}`, value: '' },
      ...found.map((device, at) => ({
        label: device.label || `${noun.charAt(0).toUpperCase()}${noun.slice(1)} ${at + 1}`,
        value: device.deviceId,
      })),
      ...missing,
    ];
  }

  /**
   * Ask the host what is plugged in.
   *
   * Answers with `[]` on a host that cannot say — a machine with no capture hardware, a browser that
   * has not been asked for permission — which is an ordinary state a chooser draws rather than an
   * error, so nothing here treats it as one. See the kernel.
   */
  async function refreshDevices(): Promise<void> {
    setInputDevices((await mediaKernel?.enumerateDevices()) ?? []);
  }

  /*
    Asked once at boot, so a chooser opened cold has something in it.

    Without this the list was populated only by joining a call or by opening the sheet from the call
    bar — so the settings page, which draws the same chooser inline and calls neither, rendered
    against an empty list and said "no microphone found" on a machine with several. The two surfaces
    disagreed about the hardware, which is a thing neither of them decides.

    A browser that has been granted capture before remembers it, so on the ordinary machine this
    returns real devices with real names straight away. One that has not returns little or nothing,
    which is a state the chooser has to draw anyway — see `devicesProbed`.
  */
  void refreshDevices();

  /*
    The list follows the hardware.

    Without this the choices go stale at exactly the moment they are read: somebody reaches for a
    headset *because* they are about to use it, and a picker still listing what was there a minute
    ago is a picker that lies when it matters. The unsubscribe is a no-op where the host cannot
    watch, so this is the same shape on every platform.
  */
  const stopWatchingDevices = mediaKernel?.onDevicesChanged(() => void refreshDevices());
  onDispose?.(() => stopWatchingDevices?.());

  let mesh: CallMesh | null = null;
  let backend: CallBackend | null = null;
  /**
   * The backend has joined. Before that its tracks come from the stream `join` is given, and a
   * track change has no session to replace into.
   *
   * A signal, where `backend` is a plain variable, because an effect has to be able to wait for it:
   * following another participant's topology switch is only possible once there is a joined session
   * to replace, and an effect that read a plain variable and returned early was never run again.
   */
  const [backendJoined, setBackendJoined] = signal(false);
  let controller: MediaController | null = null;
  /**
   * The media of every session in the call but this one, by participant id.
   *
   * By session rather than by agent, because an agent can be in an SFU call from two devices, and
   * each device sends its own picture. Keyed by agent, the second device's stream overwrote the
   * first's and one of them was never shown. On the mesh the participant id is the DID, so there it
   * is still one entry per agent. `hasAudio`/`hasVideo` are what the session reports, and are read
   * only for this agent's own other devices, which have no presence entry of their own.
   */
  let remoteSessions = new Map<string, RemoteSession>();
  let peerStates = new Map<string, RTCPeerConnectionState>();
  let dataUnsubscribe: (() => void) | null = null;
  const dataListeners: Set<(msg: BackendDataMessage) => void> = new Set();
  const recovering = new Map<string, { rung: RecoveryRung; attempts: number }>();
  const transports = new Map<string, string>();
  const warmed = new WeakSet<object>();

  /**
   * The previous tile object per participant, reused when nothing about them changed.
   *
   * `$each` renders through Solid's `<For>`, which is **keyed by reference**. Rebuilding the tile
   * list produces fresh objects, so every row unmounts and remounts — and a remounted row means a
   * brand-new `<video>` element, which drops `srcObject` and re-attaches it. That is the flicker:
   * every heartbeat, every connection-state change and every mute toggle tore down and rebuilt every
   * video in the call.
   *
   * The codebase already hit this exact failure with `$query` results, where AD4M's prototype `id`
   * getter defeated `reconcile({ key: 'id' })` — see the note in `SchemaRenderer`. Same cause, same
   * symptom, and the fix is the same: keep identity stable across updates that change nothing.
   */
  const tileCache = new Map<string, CallTile>();

  /**
   * Every call activity presence is still prepared to stand behind — the one place liveness is read.
   *
   * ## What it is filtering, and why every reader needs it
   *
   * The kernel lends the RAW peer list: everything the presence driver still holds, which is
   * everyone seen within `evictAfter` — five minutes. Over that time a peer's `liveness` decays
   * through idle and stale to offline, and the activities they last published are carried along
   * completely unchanged. So an agent who closed a tab, crashed, or drove into a tunnel went on
   * saying "I am in this call" for five minutes, because nothing asked how long ago they said it.
   *
   * What that looked like was a tile that would not go away — a frozen last frame, see
   * `hasLiveVideo` for the other half of that, under a badge reading `disconnected` — and a call
   * that stayed joinable in the calls panel long after the last person had left it.
   *
   * It was asked in four places and answered in none of them: this roster, the tile rebuild (which
   * had its own copy of the same loop rather than using it), `liveCalls` and `ongoingPeers`. Hence
   * one helper, so a fix to the question cannot land in three of the four again.
   *
   * ## Why `offline` and not something tighter
   *
   * Two reasons. It is the cut the host already makes for `presenceStore.calls`, so the stage and
   * the calls panel now agree about who is in a call instead of disagreeing for four minutes. And
   * the roster below drives `mesh.setRoster`, so dropping somebody closes their peer connection:
   * cutting at `stale` would tear down a pair after thirty seconds of missed heartbeats that the
   * mesh's own repair ladder is still working on, and a flaky network would be evicted and
   * renegotiated rather than repaired. If the tiles should give up sooner than the mesh does, that
   * is two thresholds, not this one moved.
   *
   * A clean Leave remains the fast path and is untouched: it clears the activity and publishes
   * immediately, so the peer is gone from here on the next tick. This is the backstop for every
   * departure that does not get to say goodbye — which is the one the transport cannot make
   * reliable, since the publish is fire-and-forget over a lossy channel.
   */
  const liveCallActivities = () =>
    activitiesOfType(presence?.peers() ?? [], 'call').filter(({ peer }) => peer.liveness !== 'offline');

  /** Who is in *this* call — the membership the mesh reconciles against. */
  const roster = (): Peer[] => {
    const id = callId();
    if (!id || !presence) return [];
    return liveCallActivities()
      .filter(({ activity }) => activity.id === id)
      .map(({ peer }) => peer);
  };

  /**
   * Rebuild the tile list from the three sources.
   *
   * Driven by the roster, not by the connections: a peer who has joined but not yet negotiated gets a
   * tile with a null stream. Driving it from connections instead would make joiners invisible until
   * their media arrived, which reads as a broken call during the very seconds it is working.
   */
  /**
   * Reuse the previous object for a participant unless their identity or stream changed.
   *
   * Only two fields can force a remount now, and both genuinely require one: a different person, or a
   * different `MediaStream` to attach.
   */
  function stabilise(tile: CallTile): CallTile {
    const previous = tileCache.get(tile.id);
    if (previous && previous.stream === tile.stream && previous.isSelf === tile.isSelf) return previous;
    tileCache.set(tile.id, tile);
    return tile;
  }

  /**
   * Every remote stream the tiles hold, watched for the changes no transport announces.
   *
   * `hasPicture` is read off the tracks at rebuild time, so it is only as fresh as the last rebuild.
   * A remote track's `muted` flips on its own — set when RTP stops, cleared when it resumes — and
   * the browser tells nobody but the track. The SDK's SFU path keeps one `MediaStream` per
   * participant for the whole call and `addTrack`s a fresh track onto it after a reconnect, which
   * fires no `addtrack`, and emits `stream-added` while that track is still muted: so the tile
   * rebuilt then said "no picture", and nothing asked again until an unrelated click rebuilt the
   * tiles. The video sat blank for as long as nobody touched anything.
   *
   * So each stream's tracks are listened to directly — `mute`, `unmute`, `ended` — along with the
   * stream's own `addtrack`/`removetrack`, and any of them rebuilds. Reconciled on every rebuild
   * (which every transport event already causes), so a track the SDK added by hand is picked up the
   * moment it says so, and a stream no tile holds any longer is let go. The tile objects are still
   * `stabilise`d: the stream is the same object, so a rebuild here changes `tileStates` and never
   * remounts a `<video>`.
   */
  const watchedStreams = new Map<MediaStream, { sync: () => void; stop: () => void }>();

  function watchStream(stream: MediaStream) {
    const tracks = new Map<MediaStreamTrack, () => void>();
    const changed = () => rebuildTiles();
    const watchTrack = (track: MediaStreamTrack) => {
      if (tracks.has(track) || typeof track.addEventListener !== 'function') return;
      for (const event of ['mute', 'unmute', 'ended']) track.addEventListener(event, changed);
      tracks.set(track, () => {
        for (const event of ['mute', 'unmute', 'ended']) track.removeEventListener(event, changed);
      });
    };
    const sync = () => {
      const present = new Set(stream.getTracks());
      for (const [track, stop] of tracks) {
        if (present.has(track)) continue;
        stop();
        tracks.delete(track);
      }
      for (const track of present) watchTrack(track);
    };
    // The track list changed; `sync` runs inside the rebuild that follows.
    const listener = typeof stream.addEventListener === 'function';
    if (listener) {
      stream.addEventListener('addtrack', changed);
      stream.addEventListener('removetrack', changed);
    }
    sync();
    return {
      sync,
      stop: () => {
        for (const stop of tracks.values()) stop();
        tracks.clear();
        if (listener) {
          stream.removeEventListener('addtrack', changed);
          stream.removeEventListener('removetrack', changed);
        }
      },
    };
  }

  function watchRemoteStreams() {
    const held = new Set([...remoteSessions.values()].map((session) => session.stream).filter(Boolean));
    for (const [stream, watcher] of watchedStreams) {
      if (held.has(stream)) continue;
      watcher.stop();
      watchedStreams.delete(stream);
    }
    for (const stream of held) {
      const watcher = watchedStreams.get(stream);
      if (watcher) watcher.sync();
      else watchedStreams.set(stream, watchStream(stream));
    }
  }

  /*
    How many synthetic participants the call bar's dev controls have asked for — see `devPeers`.

    A signal rather than a read per rebuild, so pressing `+` re-solves the stage on the click
    instead of waiting for whatever roster event happens next. It belongs to the call it is
    raised in — `teardown` zeroes it, because a count that outlives its call is a fake
    participant joining the next one unasked.
  */
  const [fakePeerCount, setFakePeerCountSignal] = signal(readDevPeerCount());

  function stepFakePeers(by: number) {
    setFakePeerCountSignal(writeDevPeerCount(fakePeerCount() + by));
    rebuildTiles();
  }

  function rebuildTiles() {
    const id = callId();
    const me = selfId?.() ?? null;
    if (!id) {
      for (const watcher of watchedStreams.values()) watcher.stop();
      watchedStreams.clear();
      tileCache.clear();
      setTiles([]);
      setTileStates([]);
      stopDevPeers();
      return;
    }

    watchRemoteStreams();
    const next: CallTile[] = [];
    const states: Omit<CallTileState, 'focused'>[] = [];

    if (me) {
      const state = controller?.state();
      const own = controller?.displayStream() ?? null;
      const ownWantsPicture = (state?.videoEnabled ?? false) || (state?.screenShareEnabled ?? false);
      const ownPicture = ownWantsPicture && hasLiveVideo(own);
      next.push(stabilise({ id: me, did: me, stream: own, isSelf: true }));
      states.push({
        id: me,
        isScreen: state?.screenShareEnabled ?? false,
        audioEnabled: state?.audioEnabled ?? false,
        videoEnabled: state?.videoEnabled ?? false,
        hasPicture: ownPicture,
        // Your own tile waits on the device rather than on a peer: `join` announces before it calls
        // `getUserMedia`, so this covers the seconds a permission prompt is on screen.
        connecting: ownWantsPicture && !ownPicture,
        // There is no connection to yourself to repair or to describe.
        retrying: false,
        attempts: 0,
        transport: '',
        failed: false,
      });
    }

    /*
      The sessions in the call, grouped by agent. Presence says who is in the call, and it says it per
      agent; the session says how many devices each of them is in it from. So an agent gets one tile
      per session, and one tile keyed by their DID while no session of theirs has arrived yet, which
      is the tile that says "Connecting…" during the first seconds.
    */
    const sessionsOf = new Map<string, string[]>();
    for (const [sessionId, session] of remoteSessions) {
      const ids = sessionsOf.get(session.agent);
      if (ids) ids.push(sessionId);
      else sessionsOf.set(session.agent, [sessionId]);
    }

    const pushRemote = (tileId: string, did: string, settings: Partial<MediaSettings> | undefined) => {
      const stream = remoteSessions.get(tileId)?.stream ?? null;
      next.push(stabilise({ id: tileId, did, stream, isSelf: false }));
      const connection = peerStates.get(tileId);
      const repair = recovering.get(tileId);
      const wantsPicture = (settings?.videoEnabled ?? true) || (settings?.screenShareEnabled ?? false);
      const picture = wantsPicture && hasLiveVideo(stream);
      states.push({
        id: tileId,
        // Read from the roster, never inferred from the track — the sender is the only one who knows
        // whether the video it is sending is a camera or a desktop.
        isScreen: settings?.screenShareEnabled ?? false,
        audioEnabled: settings?.audioEnabled ?? true,
        videoEnabled: settings?.videoEnabled ?? true,
        connection,
        hasPicture: picture,
        /*
          Expected and not yet arrived. Keyed on the track rather than on `peerStates`, which holds
          nothing until the first negotiation — exactly the window that showed nothing at all.

          Not once a connection has been made and lost, which is a different sentence. A muted track
          reads as no picture — see `hasLiveVideo` — so without `GONE` this would put "Connecting…"
          under somebody who has just left the call; `failed`, `disconnected` and `closed` are all
          excluded. What a genuine blip shows instead is
          `retrying`, which the mesh sets when it actually starts repairing the pair, and which says
          "Reconnecting…" — true of a connection coming back, and not claimed of one that never
          connected.
        */
        connecting: wantsPicture && !picture && !GONE.has(connection ?? ''),
        // A repair is only worth announcing while the connection has not come back. Reading the
        // connection rather than clearing the map on every state change keeps the two in step
        // without a second source of truth.
        retrying: !!repair && connection !== 'connected',
        attempts: repair?.attempts ?? 0,
        transport: transports.get(tileId) ?? '',
        failed: connection === 'failed',
      });
    };

    // Through the shared helper, so a peer who has stopped heartbeating does not keep a tile.
    for (const { peer, activity } of liveCallActivities()) {
      if (activity.id !== id || peer.agentId === me) continue;
      const sessions = sessionsOf.get(peer.agentId);
      // The media settings are the agent's, as presence carries them, so every device of theirs
      // shows the same ones.
      for (const tileId of sessions?.length ? sessions : [peer.agentId])
        pushRemote(tileId, peer.agentId, activity.media);
    }

    /*
      This agent's own other devices, which the roster above can never list: presence holds one
      entry per agent, and the one for this agent is drawn as this tab. What they send is read off the
      session instead.
    */
    if (me) {
      for (const tileId of sessionsOf.get(me) ?? []) {
        const session = remoteSessions.get(tileId);
        pushRemote(tileId, me, {
          audioEnabled: session?.hasAudio ?? true,
          videoEnabled: session?.hasVideo ?? true,
          screenShareEnabled: false,
        });
      }
    }

    /*
      Synthetic participants, when a developer has asked for them — see `devPeers`.

      Appended here rather than injected into the roster, so they cost the mesh and presence nothing
      and cannot be mistaken for a real peer by anything upstream. They go through `stabilise` and
      `tileStates` like everyone else, which is the point: the tiling solve, the spotlight's axis and
      fit-to-content all see exactly what they would in a real call.
    */
    for (const peer of devPeers(fakePeerCount())) {
      next.push(stabilise({ id: peer.id, did: peer.id, stream: peer.stream, isSelf: false }));
      states.push({
        id: peer.id,
        isScreen: false,
        audioEnabled: peer.audioEnabled,
        videoEnabled: true,
        connection: 'connected',
        hasPicture: peer.stream !== null,
        connecting: false,
        retrying: false,
        attempts: 0,
        // A synthetic participant has no connection, so it has no transport to describe. Left empty
        // rather than faked: this exists to make a layout testable, not to make a diagnostic lie.
        transport: '',
        failed: false,
      });
    }

    // Drop anyone who left, so the cache cannot grow across a long-lived session.
    const present = new Set(next.map((tile) => tile.id));
    for (const key of [...tileCache.keys()]) if (!present.has(key)) tileCache.delete(key);

    const focus = reconcileFocus(states, present);

    setTiles(next);
    setTileStates(states.map((state) => ({ ...state, focused: state.id === focus })));

    // ── Auto quality ──────────────────────────────────────────────────
    //
    // Adjusts the SFU simulcast layer based on participant count when
    // by participant count: more participants → lower quality → less
    // bandwidth per stream. This is the only way quality is chosen.
    if (topology() === 'sfu' && backend) {
      const count = next.length;
      let target: BackendQuality = 'high';
      if (count >= AUTO_QUALITY_LOW) target = 'low';
      else if (count >= AUTO_QUALITY_MEDIUM) target = 'medium';
      if (target !== qualityPreference()) {
        setQualityPreferenceSignal(target);
        void backend.setQualityPreference(target);
      }
    }
  }

  /**
   * Decide what the stage should be showing, from what changed rather than from what is true.
   *
   * "Somebody is sharing" is the wrong question — it is true for the whole ten minutes of a demo,
   * so answering it would re-take focus from the user on every heartbeat. The question is *who
   * started sharing since last time*, which is why the set of sharers is remembered here rather than
   * recomputed. Somebody else's screen appearing is the one event worth overriding a default for;
   * your own is not, because you know what you just did and you are usually looking elsewhere.
   */
  function reconcileFocus(states: Omit<CallTileState, 'focused'>[], present: Set<string>): string | null {
    const me = selfId?.() ?? null;
    const sharing = new Set(states.filter((state) => state.isScreen).map((state) => state.id));
    const started = [...sharing].find((peerId) => !sharingPeers.has(peerId) && peerId !== me);
    sharingPeers = sharing;

    let focus = focusedId();
    // A focused participant who left takes the focus with them, back to an even grid.
    if (focus && !present.has(focus)) {
      focus = null;
      focusIsManual = false;
    }
    if (started && !focusIsManual) focus = started;

    if (focus !== focusedId()) setFocusedId(focus);
    return focus;
  }

  /**
   * What this call is *about*, held rather than passed around.
   *
   * `attachAnchor` can set one mid-call, so a parameter forwarded by every `publishActivity` call
   * could carry a stale value. One place to read it from, so nothing can disagree.
   */
  let anchor: Focus | undefined;

  /**
   * Whether the call this agent is in belongs to a space other than the one on screen.
   *
   * A function rather than an inline comparison because two things ask it — the bar's way back, and
   * the rail's launcher — and they have to agree. The bar showing "back to the call" while the rail
   * thought it was already there would be one of the two doing nothing.
   */
  function callIsElsewhere(): boolean {
    return callId() !== null && !!anchor?.datasetUri && anchor.datasetUri !== (datasetUri?.() ?? null);
  }

  /** Go back to the space the call is in. No-op outside a call. */
  function returnToCall() {
    const uri = anchor?.datasetUri;
    if (callId() && uri) datasets?.open(uri);
  }

  /**
   * The call record this call is about — see `recordCallId`.
   *
   * Held beside `anchor` and for the same reason: it is republished on every activity, so reading it
   * from one place is what stops a later `publishActivity` dropping it.
   *
   * A **signal**, unlike `anchor`, because it is published on the store as `callRecordId` and a
   * template binds to it. A plain `let` is invisible to the reactive graph, so every surface reading
   * "which call is this" resolved once — against the frame before the call existed — and never
   * heard about the record that arrived a moment later. It read as the board, the transcript and
   * the interpretation panel all ignoring a call that was plainly running.
   */
  const [callRecord, setCallRecord] = signal<string | null>(null);

  /**
   * The record this agent picked back up, when the call was continued rather than started.
   *
   * Published beside `record` so the transcriber can tell the two apart. A started call's record is
   * empty until somebody speaks, so it waits for the first utterance before writing into it; a
   * continued call's record already holds last time's words, and waiting left every surface reading
   * "nothing has been said" over a transcript that was plainly there. The transcript panel's own
   * Continue button worked around this by telling the transcriber directly, which the rail's path
   * could not do — so the two ways into the same call disagreed about whether it had a transcript.
   *
   * A plain `let` compared against the signal rather than a flag on `join`, because `join` tears the
   * previous call down first and teardown clears the record; the comparison is what survives that.
   */
  let continuedRecord: string | null = null;

  /** Republish the call activity so peers see mute/camera/screen changes. */
  function publishActivity() {
    const id = callId();
    if (!id || !presence) return;
    presence.setActivity({
      type: 'call',
      id,
      media: media(),
      ...(anchor ? { anchor } : {}),
      // What lets transcribe write into the right record without electing a creator, and what a
      // joining peer adopts rather than deriving. Every participant republishes it, so the record
      // survives the starter leaving.
      ...(callRecord() ? { record: callRecord() } : {}),
      // And whether that record pre-existed the call — see `continuedRecord`.
      ...(callRecord() && callRecord() === continuedRecord ? { continued: true } : {}),
      // The topology this call runs on, so a joiner adopts it — see `callTopology`.
      ...(callTopology() ? { topology: callTopology() } : {}),
    });
  }

  /**
   * The topology this call runs on, as its participants agree it — not the space's setting.
   *
   * The space's setting only decides how a *new* call starts. Once a call runs, every participant
   * publishes the topology it joined with in its call activity, and a joiner adopts the newest one,
   * so changing the setting mid-call cannot split the call between mesh and SFU. `by` is set only
   * when somebody switched this call by hand: that is the one change everyone else follows, so a
   * call reconnects only because a person asked it to. It ends with the call — nothing is stored.
   */
  const [callTopology, setCallTopology] = signal<CallTopologyChoice | null>(null);
  /** A switch is tearing the session down and building the next one. */
  const [switchingTopology, setSwitchingTopology] = signal(false);

  /**
   * The highest-ranked topology (see `outranks`) another session in call `id` publishes: another
   * participant's, or this agent's own on another device or tab. Never this session's own.
   *
   * An agent's other clients are folded into its one presence entry, where this session's activity
   * for the call covers theirs, so theirs are read from `siblingActivities`. They are how a second
   * device of one agent learns the call's room when nobody else is in the call.
   *
   * A switch to the SFU without a room is left out: the switcher's session has not reported its
   * room yet, and a session that joined without it would open a room of its own and split the call.
   */
  function newestCallTopology(id: string): CallTopologyChoice | null {
    const me = selfId?.() ?? null;
    let newest: CallTopologyChoice | null = null;
    const published = liveCallActivities()
      .filter(({ peer }) => peer.agentId !== me)
      .map(({ activity }): Activity => activity);
    const mine = presence?.peers().find((peer) => peer.agentId === me);
    for (const activity of [...published, ...(mine?.siblingActivities ?? [])]) {
      if (activity.type !== 'call' || (activity as { id?: unknown }).id !== id) continue;
      const choice = parseTopologyChoice((activity as { topology?: unknown }).topology);
      if (!choice || (choice.mode === 'sfu' && choice.by && !choice.sfu)) continue;
      if (!newest || outranks(choice, newest)) newest = choice;
    }
    return newest;
  }

  /**
   * Whether this agent follows `next`, a choice another participant published, from `mine`: when it
   * outranks `mine` (see `outranks`) and is either a switch somebody made by hand (`by`) or another
   * SFU room.
   *
   * Another room without `by` is how two members who joined at the same moment, each into a room of
   * its own, end up in one. A choice nobody made is stamped when the session joins, which can be
   * after a switch published while it joined; that is why a switch outranks it however new it is.
   */
  function followsChoice(next: CallTopologyChoice, mine: CallTopologyChoice | null): boolean {
    if (mine && !outranks(next, mine)) return false;
    return !!next.by || (mine?.mode === 'sfu' && !!next.sfu && !sameCallRoom(next.sfu, mine.sfu));
  }

  /**
   * Listen to one session: its participants, peer repairs, topology and data. Returns the function
   * that reads its participants into the tiles.
   */
  function attachSession(session: CallBackend): () => void {
    // A session can still emit while it is being destroyed, after `teardown` has reset the state
    // these handlers write — so each answers only while its session is the current one.
    const on = (event: string, handler: (...args: unknown[]) => void) =>
      session.on(event, (...args) => {
        if (backend === session) handler(...args);
      });

    const syncStreams = () => {
      // Called directly after a join as well as from events, and joining can hand the call straight
      // to a switch — whose new session's streams these would overwrite.
      if (backend !== session) return;
      remoteSessions = new Map(
        session.participants.map((p) => [
          p.participantId,
          { agent: p.agentDid, stream: p.stream, hasAudio: p.hasAudio, hasVideo: p.hasVideo },
        ]),
      );
      rebuildTiles();
    };
    // `participant-updated`: a rebuilt connection has a new stream object, and a track that stops
    // receiving goes muted rather than ended — neither adds or removes a stream.
    for (const event of [
      'participant-joined',
      'participant-left',
      'stream-added',
      'stream-removed',
      'participant-updated',
    ]) {
      on(event, syncStreams);
    }
    // Per-peer connection state and repairs, kept as the mesh path keeps them (`onPeerStateChanged`).
    on('peer-state', (peerId, state) => {
      if (typeof peerId !== 'string') return;
      peerStates.set(peerId, state as RTCPeerConnectionState);
      if (state === 'connected') {
        recovering.delete(peerId);
        void session.transportOf?.(peerId).then((kind) => {
          if (!kind || backend !== session) return;
          transports.set(peerId, kind);
          rebuildTiles();
        });
      }
      if (state === 'closed') transports.delete(peerId);
      rebuildTiles();
    });
    on('peer-recovery', (peerId, attempt) => {
      if (typeof peerId !== 'string') return;
      recovering.set(peerId, attempt as { rung: RecoveryRung; attempts: number });
      rebuildTiles();
    });
    on('topology-changed', (topo, rawRoom) => {
      if (topo !== 'mesh' && topo !== 'sfu') return;
      setTopology(topo);
      const room = topo === 'sfu' ? parseCallRoom(rawRoom) : null;
      sessionRoom = room;
      const pin = callTopology();
      /*
        The first to run a call says what it runs on, and in which room; a joiner adopted that
        already. A switch to the SFU gets its room here, from the switcher's own session.
      */
      if (pin && !(room && pin.mode === 'sfu' && !pin.sfu)) return;
      setCallTopology({ at: Date.now(), ...pin, mode: topo, ...(room ? { sfu: room } : {}) });
      publishActivity();
    });
    /*
      The session ended the call itself, and says why in `reason`. The session is already stopped —
      and its roster already emptied — so the call is let go like a leave (devices released, the
      session destroyed) and the reason said, rather than rebuilt or silently dead. Joining again is
      the person's choice.

      - `replaced`: another tab of this device joined the call and took it over (the SFU holds one
        session per device).
      - `gave-up`: the backend's rebuilds ran out.
      - `refused`: the call server said this session is another agent's.

      `sfu-lost` is not an end of the call: on a resume, the service that holds the room could not
      be reached. This agent joins the call's room again on the same devices, and a service still
      out of reach shows as a refused room.

      `teardown` also takes this tab's call activity out of presence. That is this tab's own record,
      not the agent's: the other tab holds its own, and the tab coordinator hands publishing to it
      when this tab stops holding a call (see `setPinned` in the app shell's `tabCoordinator`).
    */
    on('ended', (event) => {
      const reason = (event as { reason?: unknown } | null)?.reason;
      if (reason === 'sfu-lost') {
        const pin = callTopology();
        void reconnectSession(pin?.mode ?? 'sfu', pin?.sfu);
        return;
      }
      teardown();
      setProblem(
        reason === 'replaced'
          ? REPLACED
          : reason === 'refused'
            ? CALL_REFUSED
            : reason === 'gave-up'
              ? CALL_GAVE_UP
              : CALL_ENDED,
      );
    });
    session.on('error', (err: unknown) => console.error('call: backend error', err));

    // Subscribe to data channel messages from other participants.
    dataUnsubscribe = session.onData((msg) => {
      for (const cb of dataListeners) {
        try {
          cb(msg);
        } catch (e) {
          console.error('call: data listener error', e);
        }
      }
    });
    return syncStreams;
  }

  /**
   * What a session for this call is built with: the topology when one is decided, the SFU room when
   * the call has one, and the space the call is in.
   *
   * The space travels because the host's factory otherwise reads whichever space is on screen. That
   * is the call's own at the moment of joining, but a switch is followed wherever the agent is —
   * and somebody who had moved to another space reconnected into a session in that one, a call with
   * nobody in it.
   *
   * The room travels so that every member's session attaches to the room the call runs in, also
   * when another executor holds it. Without a room, a session on the SFU opens a new one.
   */
  function sessionOptions(mode?: CallTopology, room?: CallRoom | null) {
    const uri = anchor?.datasetUri;
    return {
      ...(mode ? { topology: mode } : {}),
      ...(room ? { sfu: room } : {}),
      ...(uri ? { datasetUri: uri } : {}),
    };
  }

  /**
   * Record that `err` refused the call's SFU room, when it did, and answer whether it did. The
   * refusal enables the More menu's relay line, which is how this agent gets into the call.
   */
  function showRoomRefusal(err: unknown): boolean {
    if (!calls?.roomRefusal(err)) return false;
    setRoomRefused(true);
    return true;
  }

  /** The words for a topology in a sentence about reconnecting: "…the call as a mesh". */
  const topologyWords = (mode: CallTopology) => (mode === 'sfu' ? 'through the SFU' : 'as a mesh');

  /** The message the last failed switch put up, so the switch that works can take it down again. */
  let switchProblem: string | null = null;

  /**
   * The first session of a call is being built or joined. A switch waits for it rather than racing
   * it: until it has joined, the devices may not be open yet, and a session built beside it would be
   * joined with an empty stream.
   */
  let joiningSession = false;

  /**
   * Join `session` with `media`'s devices. Answers the step that sends any device turned on while the
   * join ran; call it once `backendJoined` is set.
   *
   * `onTrackChanged` waits for `backendJoined`, and `join` takes the stream as it stands, so a
   * device turned on in between would reach nobody. Calls start with both devices off, so a camera
   * pressed straight after Join lands in this window. The step reads the devices when it runs, not
   * when `join` ends, so a device that lands before the flag is set is still sent.
   *
   * The microphone is read from the local stream and the picture from the display stream, as
   * `onTrackChanged` sends them: while sharing, the display stream is the screen, with no microphone.
   */
  async function joinSession(session: CallBackend, media: MediaController): Promise<() => void> {
    const stream = media.displayStream() ?? media.localStream() ?? new MediaStream();
    const joinedWith = { audio: stream.getAudioTracks()[0] ?? null, video: stream.getVideoTracks()[0] ?? null };
    await session.join(stream);
    return () => {
      const now = {
        audio: media.localStream()?.getAudioTracks()[0] ?? null,
        video: media.displayStream()?.getVideoTracks()[0] ?? null,
      };
      for (const kind of ['audio', 'video'] as const) {
        if (now[kind] !== joinedWith[kind]) void session.replaceTrack(kind, now[kind]);
      }
    };
  }

  /**
   * Build a session on `mode` for call `id` and join it with `media`'s devices. Resolves `true` once
   * it is the call's joined session, `false` when the call moved on meanwhile (and the session has
   * been let go). Rejects when it could not be built or joined — with nothing left behind: a
   * session that failed to join is destroyed rather than kept as a `backend` that sends nothing.
   */
  async function connectSession(
    id: string,
    media: MediaController,
    mode: CallTopology,
    room?: CallRoom | null,
  ): Promise<boolean> {
    const next = await calls!.session(id, sessionOptions(mode, room));
    // Left, or switched again, while the session was being built.
    if (callId() !== id || controller !== media || backend) {
      next.destroy().catch((err) => console.error('call: backend destroy', err));
      return false;
    }
    backend = next;
    const syncStreams = attachSession(next);
    let sendLate: () => void;
    try {
      sendLate = await joinSession(next, media);
    } catch (err) {
      if (backend === next) detachSession();
      next.destroy().catch((e) => console.error('call: backend destroy', e));
      throw err;
    }
    if (backend !== next) return false;
    setRoomRefused(false);
    setBackendJoined(true);
    sendLate();
    // A fresh session starts at the backend's default (high); keep the signal in step so the
    // automatic choice re-applies from there rather than comparing against the last session's layer.
    setQualityPreferenceSignal('high');
    syncStreams();
    return true;
  }

  /** Forget the current session and everything read off it, leaving the call itself running. */
  function detachSession() {
    backend = null;
    setBackendJoined(false);
    dataUnsubscribe?.();
    dataUnsubscribe = null;
    remoteSessions = new Map();
    peerStates = new Map();
    recovering.clear();
    transports.clear();
    rebuildTiles();
  }

  /**
   * Leave the call's session and join a new one on `mode`, on the same devices and in the same call.
   *
   * Every participant's media stops until the new session connects: this runs only when somebody
   * switched the call by hand, here or on another participant's screen.
   *
   * ## When the new session cannot be had
   *
   * It goes back to the topology it was on, and to the SFU room when the move was to another one,
   * and says so. Stopping at the message would leave the
   * person in a call with no media and no way out short of leaving. The call's published topology is left as the switch
   * made it, since that is what everyone else is on; asking again is how this agent joins them.
   *
   * `room` is the SFU room to join. Absent on the SFU, the new session opens a room. When the
   * backend refuses the room, the More menu says so (see `showRoomRefusal`).
   */
  async function reconnectSession(mode: CallTopology, room?: CallRoom | null) {
    const id = callId();
    const old = backend;
    const media = controller;
    if (!id || !media || !calls?.available()) return;
    const previous = topology();
    const previousRoom = sessionRoom;
    setSwitchingTopology(true);
    detachSession();
    if (old) await old.destroy().catch((err) => console.error('call: backend destroy', err));
    try {
      if (await connectSession(id, media, mode, room)) {
        if (switchProblem && problem() === switchProblem) setProblem(null);
        switchProblem = null;
      }
    } catch (err) {
      console.error('call: switching topology failed', err);
      if (callId() !== id || controller !== media) return;
      showRoomRefusal(err);
      let message = `Could not reconnect the call ${topologyWords(mode)}. Try switching again, or leave and rejoin.`;
      // A move to another room on the SFU goes back too. A rejoin of the room that was lost does not.
      const movedRoom = !!room && !!previousRoom && !sameCallRoom(room, previousRoom);
      if (previous !== mode || movedRoom) {
        try {
          if (await connectSession(id, media, previous, previousRoom)) {
            message =
              previous === mode
                ? 'Could not move you to the others, so you are still connected as before. Leave and rejoin to reach them.'
                : `Could not reconnect the call ${topologyWords(mode)}, so you are still connected ${topologyWords(previous)}. Try switching again.`;
          }
        } catch (fallbackErr) {
          console.error('call: going back to the previous topology failed', fallbackErr);
          // Left, or in another call, while the way back ran: this call's words belong to no call.
          if (callId() !== id || controller !== media) return;
          // The way back can be refused too, and then the More menu must offer the mesh.
          showRoomRefusal(fallbackErr);
          message =
            previous === mode
              ? 'Could not reconnect the call. Leave and rejoin.'
              : `Could not reconnect the call ${topologyWords(mode)}, or go back ${topologyWords(previous)}. Try switching again, or leave and rejoin.`;
        }
      }
      if (callId() !== id || controller !== media) return;
      switchProblem = message;
      setProblem(message);
    } finally {
      if (callId() === id) setSwitchingTopology(false);
    }
  }

  /**
   * Switch this call to `mode` for everyone in it. Each of them reconnects at once.
   *
   * Refused while the first session is still joining, and while a switch is under way. Allowed with
   * no session at all — a switch that failed both ways leaves none — so the person can try again.
   */
  async function switchTopology(mode: CallTopology) {
    if (!callId() || !hasSessionBackend() || joiningSession || switchingTopology()) return;
    if (mode !== 'mesh' && mode !== 'sfu') return;
    if (backendJoined() && mode === topology()) return;
    setCallTopology({ mode, at: Date.now(), by: selfId?.() ?? 'unknown' });
    publishActivity();
    await reconnectSession(mode);
  }

  /*
    Follow a switch somebody else made in this call: adopt it, republish it, reconnect.

    Every read comes before any return. An effect is subscribed to what it read on its last run, so
    a read an early return skipped is a change it never hears about. So it does not return on
    `!backend`, a plain variable, before it has read presence; it waits on `backendJoined`, a
    signal, so a switch published while this agent's session is being built or joined is followed
    the moment it has joined.

    `mine` blocks only a switch it has already seen. A topology nobody switched to — the one the
    first participant stamped when its session came up — says nothing about switches: it is stamped
    when the session joins, which can be after a switch somebody published while it was joining, and
    comparing against it dropped that switch.
  */
  effect?.(() => {
    const id = callId();
    const joined = backendJoined();
    const refused = roomRefused();
    const switching = switchingTopology();
    const next = id ? newestCallTopology(id) : null;
    const mine = callTopology();
    if (!id || !(joined || refused) || switching || !next || !followsChoice(next, mine)) return;
    setCallTopology(next);
    publishActivity();
    // Another room is a reconnect too, and so is any choice while this agent has no session.
    const moves = refused || next.mode !== topology() || (!!next.sfu && !sameCallRoom(next.sfu, sessionRoom));
    if (moves) void reconnectSession(next.mode, next.sfu);
  });

  function teardown() {
    const id = callId();
    if (dataUnsubscribe) {
      dataUnsubscribe();
      dataUnsubscribe = null;
    }
    dataListeners.clear();
    if (backend) {
      backend.destroy().catch((err) => console.error('call: backend destroy', err));
      backend = null;
      setBackendJoined(false);
    }
    mesh?.close();
    mesh = null;
    controller?.stop();
    controller = null;
    scopeHandle?.dispose();
    scopeHandle = null;
    setLocalAudio(null);
    remoteSessions = new Map();
    peerStates = new Map();
    recovering.clear();
    transports.clear();
    if (id) presence?.clearActivity('call', id);
    setCallId(null);
    setTopology('mesh');
    sessionRoom = null;
    setRoomRefused(false);
    setCallTopology(null);
    setSwitchingTopology(false);
    joiningSession = false;
    switchProblem = null;
    setHasSessionBackend(false);
    setQualityPreferenceSignal('high');
    anchor = undefined;
    setCallRecord(null);
    setVisible(false);
    setTilesHidden(false);
    setFocusedId(null);
    focusIsManual = false;
    sharingPeers = new Set();
    setTiles([]);
    /*
      Synthetic participants die with the call they were asked in — a fake participant is off
      unless asked, and "asked" means asked *here*, never inherited from a call that is over or a
      space that was visited before. `devPeers` holds the count in memory for the session, so the
      same `+` press is the only way the next call gets one.
    */
    stopDevPeers();
    setFakePeerCountSignal(writeDevPeerCount(0));
  }

  /**
   * Start a call: make its record, then join it.
   *
   * ## Why the record comes first, and is never cleaned up
   *
   * Everything a live call needs to hold — which entities to extract, what it is called, who is in it
   * — needs somewhere to live before anybody speaks, and a record made by the first speaker would let
   * two agents speaking at once race to create two records for one call.
   *
   * Nothing deletes an empty one. A call that produced no transcript still happened, and the only
   * agent who could decide it was worth discarding is one who can see the whole call — which in a
   * partition is nobody. That is the same trap as `mode: 'feed'`: a peer who cannot see the other
   * half of the conversation must never conclude the conversation was empty. The Calls list folds
   * empties away instead, which is a display decision and reversible.
   *
   * A failure to create is a refusal to start, not a call without a record: half a call is worse
   * than an error, because the transcript would silently go nowhere.
   */
  /**
   * Open the transport a call would run on, or say why it cannot.
   *
   * Every refusal `join` makes that is knowable without a call id: a signed-in agent, a transport, a
   * shared space, and a capability profile that can carry unicast. Answers with the *scope* rather
   * than a verdict, and the caller hands it back to `join` — asking the question requires opening
   * one, and opening a second would be a reference to account for on every path through both.
   */
  function openCallScope(): { scope: EphemeralScope } | { reason: string } {
    const handle = dataset?.() ?? null;
    const me = selfId?.() ?? null;
    if (!handle || !me) return { reason: 'A call needs a space and a signed-in agent.' };
    if (!ephemeral || !presence) return { reason: 'This host has no transport for calls.' };
    /*
      The manifest requires this kernel, so registration should already have refused a host without
      it — this is the degradation the contract asks for anyway, since a required kernel absent from
      the bag is a host bug and not a reason to throw from a button. Refused here, with the other
      refusals knowable without a call id, so `startCall` writes no record for a call the mesh could
      never carry. Warned as well as surfaced, because the sentence the user sees says what they
      cannot do and the console line says why the host let it get this far.
    */
    if (!peerConnection) {
      console.warn('call: the host lends no `peerConnection` kernel, so no connection can be made');
      return { reason: 'This host cannot connect a call between peers.' };
    }

    const scope = ephemeral(handle);
    // A personal space has no neighbourhood — there is nobody to call. Say so rather than
    // presenting controls that will never connect.
    if (!scope) return { reason: 'Calls need a shared space. This one is personal.' };

    /*
      Refuse loudly rather than half-working, the same discipline as `planQuery`. A transport with
      `unicast: 'none'` would deliver every offer to everyone, and each bystander would negotiate a
      connection nobody asked for.

      `confidential` is deliberately *not* requested. It would be the honest flag — an SDP offer
      names your host candidates — but demanding native unicast would refuse to run on AD4M, whose
      addressing is emulated. The trade is stated rather than hidden: on an emulated transport,
      everyone in the space can see the handshake, and the media itself is still DTLS-encrypted
      end-to-end regardless.
    */
    const plan = planEphemeral({ consumer: 'call', unicast: 'emulated' }, scope.capabilities);
    if (plan.runnable) return { scope };

    // Released, not abandoned: a refused join must not leak a reference on the backend's scope.
    scope.dispose();
    return { reason: plan.gaps.map((gap) => gap.note).join(' ') };
  }

  async function startCall(anchorNodeId?: string) {
    // Whatever this makes is new, so nothing about a continued record carries over.
    continuedRecord = null;
    const uri = datasetUri?.() ?? null;
    if (!uri) {
      setProblem('A call needs a space.');
      return;
    }
    if (!records) {
      setProblem('This host cannot record calls.');
      return;
    }
    setProblem(null);

    /*
      Everything `join` would refuse for, asked *before* anything is written.

      A failed start must not leave a `CollectionBlock` in the space for a call that never happened.

      Duplicated rather than shared with `join` because `join` is also reached from the roster — a
      peer's call already exists, so its refusals have nothing to undo and it stays the one place
      that owns the message. Here the question is only "is it worth writing a record", and the
      answer must be reached without writing one.
    */
    const opened = openCallScope();
    if ('reason' in opened) {
      setProblem(opened.reason);
      return;
    }

    let recordId: string | null = null;
    try {
      recordId = await records.create(
        'CollectionBlock',
        // Feed mode: every participant's transcriber appends to this one record, so it has no single
        // authoring agent and must never be reconciled.
        { kind: CALL_KIND, mode: 'feed' },
        // A call about a record is a response to it, filed by the host where that record lives; any
        // other call is the space's own.
        anchorNodeId ? { parent: { id: anchorNodeId, relation: 'responses' } } : { topLevel: true },
      );
    } catch (cause) {
      console.error('call: could not create the call record', cause);
    }
    if (!recordId) {
      // The transport was opened to answer the question above; nothing is going to use it now.
      opened.scope.dispose();
      setProblem('Could not start the call.');
      return;
    }
    await join(
      recordCallId(recordId),
      anchorNodeId ? { datasetUri: uri, nodeId: anchorNodeId } : undefined,
      recordId,
      opened.scope,
    );
  }

  /**
   * Start a call **on a record that already exists** — picking a past conversation back up.
   *
   * `startCall` writes a record and joins the call that record names. Continuing one is the same act
   * with the first half already done, so it does not go through `startCall`, which would write a
   * *second* `CollectionBlock`.
   *
   * A call *is* its record — `recordCallId` derives the id from it — so continuing needs no new
   * identity and no write. Anyone else who picks the same record up lands in the same call, which is
   * the property that makes this safe to press twice.
   *
   * Joining rather than checking for a live one first, as `goToCall` does: this names the call it
   * wants, so "is something else running" is not the question. `join` tears down whatever is running
   * before it starts, which is the same one-call-at-a-time rule every other entry point obeys.
   */
  async function continueCall(recordId: string) {
    if (!recordId) return;
    continuedRecord = recordId;
    const uri = datasetUri?.() ?? null;
    if (!uri) {
      setProblem('A call needs a space.');
      return;
    }
    setProblem(null);

    // The same question `startCall` asks before it writes: can this transport carry a call at all?
    // Asked here too, so continuing into a space that cannot host one says so rather than failing
    // silently halfway through a join.
    const opened = openCallScope();
    if ('reason' in opened) {
      setProblem(opened.reason);
      return;
    }

    await join(recordCallId(recordId), { datasetUri: uri }, recordId, opened.scope);
  }

  /**
   * `preopened` is the scope `startCall` already opened to decide whether to write a record at all.
   * Passed through rather than opened again, so one join is one reference however it was reached.
   */
  async function join(id: string, joinAnchor?: Focus, recordId?: string, preopened?: EphemeralScope) {
    if (callId() === id) {
      preopened?.dispose();
      return;
    }
    // One call at a time, and this is where that is decided: joining a second tears the first down
    // rather than running both. Everything below assumes a single mesh, a single scope and a single
    // set of local tracks, and the stage has one spotlight.
    if (callId()) teardown();

    setProblem(null);

    const uri = datasetUri?.() ?? null;

    /*
      A call always says which space it is in, even when it is not *about* anything in particular.

      A call outlives navigating away from it, so the space is not derivable from where you happen to be — the host routes the activity to the call's own presence
      source, and this is what tells it which that is.

      A space-wide call carries `datasetUri` and no `nodeId`, which is exactly what consumers already
      test for: `transcribe` reads `anchor?.nodeId ?? null`, so this reads identically to the absent
      anchor it replaces.
    */
    anchor = joinAnchor ?? (uri ? { datasetUri: uri } : undefined);
    // Given by `startCall`, otherwise read off whoever is already in this call. A call with neither
    // is one whose starter has left and whose record nobody republished, which the roster cannot
    // happen while anyone is in it.
    setCallRecord(recordId ?? liveCalls().find((call) => call.id === id)?.recordId ?? null);

    // Every refusal lives in `openCallScope`, so joining from the roster and starting a call check
    // exactly the same things and say exactly the same words.
    const opened = preopened ? { scope: preopened } : openCallScope();
    if ('reason' in opened) {
      setProblem(opened.reason);
      return;
    }
    const scope = opened.scope;
    // `openCallScope` already refused an absent identity; re-read for the type rather than
    // asserting, so a sign-out racing the join still ends here rather than half way in.
    const me = selfId?.() ?? null;
    if (!me) {
      scope.dispose();
      setProblem('A call needs a space and a signed-in agent.');
      return;
    }
    // Same shape as `me`: `openCallScope` refused its absence, and this re-read is for the type.
    const connections = peerConnection;
    if (!connections) {
      scope.dispose();
      setProblem('This host cannot connect a call between peers.');
      return;
    }

    scopeHandle = scope;
    setCallId(id);
    /*
      Starting a call shows the call.

      Nothing did this, so the first thing that happened when you pressed the call button was that
      the bar appeared and the video did not: the panel is placed only while `stageOpen` is true, and
      nothing set it. The only way to a visible stage was the expand toggle, which reads as a way to
      *change* something already on screen — so the call looked like it had failed to start any
      picture at all.

      Placing it is a separate question from showing it, and not this module's: the stage opens as a
      floating card, and where it goes from there is the host's, on the panel itself. Leaving a call
      sets this back off, so it means "this call is showing" rather than a preference that outlives
      the call it was made in.
    */
    showStage();

    /*
      And the address names it — coasys/we#304.

      Every way into a call puts it in the address, so a link copied from the screen names the call.
      Asked here, where every
      way into a call arrives, rather than at each of them. The host owns the address and decides
      whether to write; this only says which record, and which space it is in.
    */
    const record = callRecord();
    if (record) {
      // The call's own page, full screen, where the host can go there; otherwise just name it.
      if (showCallPage) showCallPage(record, anchor?.datasetUri ?? uri);
      else showCallOnScreen?.(record, anchor?.datasetUri ?? uri);
    }

    controller = createMediaController({
      devices: mediaKernel
        ? {
            getUserMedia: (constraints) => mediaKernel.getUserMedia(constraints),
            getDisplayMedia: (constraints) => mediaKernel.getDisplayMedia(constraints),
          }
        : undefined,
      onTrackChanged: (kind, track) => {
        if (backend) {
          if (backendJoined()) void backend.replaceTrack(kind, track);
        } else void mesh?.setOutboundTrack(kind, track);
      },
      onStateChanged: (state) => {
        setMedia({ ...state });
        // Devices arrived after all — most likely the user granted the permission and pressed the
        // camera button. Each message clears on its own condition, and only its own, so neither a
        // structural problem nor the other media one is swallowed.
        const local = controller?.localStream();
        if (problem() === CAMERA_BLOCKED && local?.getVideoTracks().length) setProblem(null);
        if (problem() === MIC_BLOCKED && local?.getAudioTracks().length) setProblem(null);
        // A lost device that has come back clears its own message, on the same terms as the two
        // above: each on its own condition, so one recovery cannot swallow another's report.
        if (problem() === MIC_LOST && local?.getAudioTracks().length) setProblem(null);
        if (problem() === CAMERA_LOST && local?.getVideoTracks().length) setProblem(null);
        /*
          Fires once when a microphone is acquired, and on every mute after — the first is what tells
          a listener the microphone exists at all. Only a stream with a microphone in it: a call joins
          with the microphone off and an empty stream, and a listener handed that stream would build
          an audio graph from nothing and fail.
        */
        setLocalAudio(local?.getAudioTracks().length ? local : null);
        publishActivity();
        rebuildTiles();
      },
      /*
        A device left. The controller has already corrected the state and republished; this is the
        half that tells the person, because the microphone case is otherwise undiscoverable — they
        look muted to everyone and there is nothing on their own screen to say why.
      */
      onDeviceLost: (kind) => setProblem(kind === 'audio' ? MIC_LOST : CAMERA_LOST),
      onDeviceFallback: (kind) => setProblem(kind === 'audio' ? MIC_FELL_BACK : CAMERA_FELL_BACK),
      onError: (context, error) => console.error(`call: ${context}`, error),
    });

    // Snapshot the controller so a teardown that fires while the permission prompt is up does not
    // leave a stale join running — `teardown` nulls `controller`, and the check after `start()`
    // detects the mismatch.
    const started = controller;

    /*
      Microphone and camera start off: nobody is heard or seen until they turn one on. With both
      off, `start` opens nothing, so there is no prompt and no camera light on joining; the first
      unmute or camera press acquires that device.

      Set here, before the first wait, as are the devices below: a press made while the session is
      still being built is kept, not turned off again or reopened on the chosen device. Turning a
      device off and recording a choice both happen before the next line runs.
    */
    void started.setAudioEnabled(false);
    void started.setVideoEnabled(false);

    /*
      Told which devices to use before it opens anything.

      `setDevice` with nothing open only records the choice, which is exactly what is wanted here:
      the controller then asks for them on its first acquisition rather than opening the system
      default and switching a moment later, which would prompt twice on some platforms and show a
      second of the wrong camera on all of them.

      A stored id is a hint rather than a promise — see `devices.ts` — so one that has since been
      unplugged makes the acquisition fail, and the controller's own ladder takes over: audio-only,
      then nothing, each reported. That is the right answer for a device that has gone, and it is
      why the choice is pinned with `exact` rather than hinted: a soft constraint would silently
      open something else while the picker went on claiming the device it no longer had.

      Once permission has been answered, the list is asked for again: labels are empty until a
      capture has been granted at least once, so this is the first moment it can have names in it.
    */
    void started.setDevice('audio', audioDevice());
    void started.setDevice('video', videoDevice());
    const acquire = async () => {
      await started.start();
      setDevicesProbed(true);
      void refreshDevices();
    };

    // ── Resolve backend ──────────────────────────────────────────────
    //
    // A session the backend runs, through the `call` kernel, wherever the backend can run one —
    // scoped to this call room, with the topology, signalling and policy the backend owns. Without
    // one, the call runs on this module's own mesh below.
    if (calls?.available()) {
      // A call already running keeps its topology: a joiner adopts it rather than the space's
      // setting, which may have changed since, so the call cannot split. On the SFU it also joins
      // the call's room, which can be on another executor's service.
      const adopted = newestCallTopology(id);
      setCallTopology(adopted);
      joiningSession = true;
      try {
        const created = await calls.session(id, sessionOptions(adopted?.mode, adopted?.sfu));
        // Left while the session was being built: `teardown` has run and will not see this one.
        if (controller !== started) {
          created.destroy().catch((err) => console.error('call: backend destroy', err));
          return;
        }
        backend = created;
      } catch (err) {
        joiningSession = false;
        console.error('call: session failed', err);
        scope.dispose();
        setProblem('Could not connect to the call server.');
        return;
      }
    }

    if (backend) {
      setHasSessionBackend(true);
      // ── Session backend path ────────────────────────────────────────
      //
      // The backend (Session from @coasys/ad4m) manages topology, signalling, roster polling,
      // and peer connections internally. The store only drives lifecycle and reads participants.
      const session = backend;
      const syncStreams = attachSession(session);

      // Announce before acquiring devices, same as the mesh path.
      publishActivity();
      rebuildTiles();

      // Acquire media, then join the backend with the local stream.
      joiningSession = true;
      let sendLate: () => void;
      try {
        await acquire();
        if (controller !== started) return;
        sendLate = await joinSession(session, started);
      } catch (err) {
        if (controller !== started || backend !== session) return;
        /*
          The session could not join. The call stays open on this agent's devices, without a
          session, so that the relay line in the More menu can take this agent into the call.
          A refused room says which line that is; the switch that connects takes the words down.
        */
        console.error('call: joining the session failed', err);
        detachSession();
        session.destroy().catch((e) => console.error('call: backend destroy', e));
        if (showRoomRefusal(err)) {
          setTopology('sfu');
          switchProblem = ROOM_UNREACHABLE;
          setProblem(ROOM_UNREACHABLE);
        } else setProblem('Could not connect to the call server.');
        return;
      } finally {
        if (controller === started) joiningSession = false;
      }
      // Left while joining: `teardown` has destroyed the session and nulled `backend`.
      if (backend !== session) return;
      // Joined last, so the effect following a switch — which waits on this — sees a whole session.
      setBackendJoined(true);
      sendLate();

      // Seed remote streams from anyone already in the room.
      syncStreams();
    } else {
      // ── Mesh path (default — WE's built-in peer-to-peer mesh) ───────
      setTopology('mesh');

      // coalesce: false, emphatically. Presence heartbeats are last-write-wins so a dropped one costs
      // nothing; an SDP offer dropped because the previous send was slow is simply lost, and that peer
      // never connects.
      const channel = scope.channel('rtc', { coalesce: false });

      /*
        Spend the transport's first-send cost on something that does not matter.

        The AD4M adapter documents it: the *first* `sendBroadcastU` on a freshly joined neighbourhood
        has been measured at eighteen seconds, and every send after it at tens of milliseconds — the
        signature of two conductors discovering each other, paid once per channel. Until now the
        message that paid it was the first SDP offer, so the opening handshake of a call could sit
        unsent for the better part of twenty seconds while both peers waited on each other.

        So a throwaway goes first. It parses to nothing on every peer — `parseCallMessage` rejects a
        missing `kind` — which is the entire design: it has to be a real publish to be worth anything,
        and it must mean nothing to anybody who receives it.

        Once per channel, not once per join: `scope.channel` returns the same object for a tag, so a
        second call in the same space would be sending a message with nothing left to buy.
      */
      if (!warmed.has(channel)) {
        warmed.add(channel);
        channel.publish({ v: CALL_PROTOCOL_VERSION, call: id, warm: true });
      }

      mesh = createCallMesh({
        callId: id,
        selfId: me,
        channel,
        // The host lends the constructor; the ICE opinion stays the mesh's.
        createPeerConnection: (configuration) => connections.create(configuration),
        onRemoteStreamsChanged: (streams) => {
          // The mesh is one session per agent, so its participant id is the DID.
          remoteSessions = new Map([...streams].map(([agent, stream]) => [agent, { agent, stream }]));
          rebuildTiles();
        },
        onPeerStateChanged: (peerId, state) => {
          peerStates.set(peerId, state);
          if (state === 'connected') {
            recovering.delete(peerId);
            void mesh?.transportOf(peerId).then((kind) => {
              if (!kind) return;
              transports.set(peerId, kind);
              rebuildTiles();
            });
          }
          if (state === 'closed') transports.delete(peerId);
          rebuildTiles();
        },
        onPeerRecovery: (peerId, attempt) => {
          recovering.set(peerId, attempt);
          rebuildTiles();
        },
        onError: (context, error) => console.error(`call: ${context}`, error),
      });

      publishActivity();
      rebuildTiles();

      await acquire();
      // The call can end while the permission prompt is up — a hot reload, a second join, somebody
      // pressing leave. `teardown` nulls the controller, so the check is against the one this join
      // created rather than against whatever is current.
      if (controller !== started) return;
    }
  }

  /*
    Reconcile the call against the roster. This is the whole membership mechanism — see mesh.ts.

    A Session backend manages its own connections, so only this module's mesh is told who to
    connect to. The tiles follow the roster either way, not only the session's own events,
    because presence says a peer has gone much sooner than a session notices.
  */
  effect?.(() => {
    const peers = roster();
    if (!callId()) return;
    if (!backend && mesh) mesh.setRoster(peers.map((peer) => peer.agentId));
    rebuildTiles();
  });

  /*
    Leaving the space does not leave the call.

    This store holds its own refcounted handle on the call's scope for as long as the call lasts,
    and the host keeps a presence source open for any space holding a live activity, so the roster
    survives too. Being dropped out of a call
    because you went to look something up is the surprise; a call you have to stay still for is not
    one you can use. So the call ends when somebody ends it, and nothing else — hanging up, joining
    another (see `join`), or losing the module.

    Nothing replaces this effect. There is deliberately no "the dataset went away" case: a null
    dataset is the boot frame and the moment between spaces as much as it is anything final, and
    tearing a call down on it is what this was doing wrong in the first place.
  */

  /*
    Signing out leaves the call.

    `SessionStore.logout` locks the agent and returns to the sign-in screen; nothing called `leave`,
    so the `getUserMedia` tracks, the peer connections and the presence scope survived it. The
    camera light stayed on through the login screen and after signing back in — on desktop, where
    the app does not reload. Web was fine only by accident: it reloads, which closes everything.

    Watched through `selfId` rather than through a new lifecycle hook, because that is exactly what
    signing out *is* from a module's point of view — the agent this call belongs to is no longer
    here. The `hadIdentity` latch is what keeps it from firing on the boot frames before the first
    login, where `selfId` is null and always was.
  */
  let hadIdentity = false;
  effect?.(() => {
    if (selfId?.()) {
      hadIdentity = true;
      return;
    }
    if (hadIdentity && callId()) teardown();
  });

  // ── Load call config when the dataset changes ─────────────────────────
  //
  // Fires on every navigation.  The read itself is cheap (one RPC round trip),
  // and the result is used by the settings UI and by `join` to pick the right
  // topology.  Absence of the port means "no SFU support" — the signals stay
  // at their defaults and the settings section hides.
  effect?.(() => {
    // Touch the reactive accessor so the effect re-fires on navigation.
    const ds = dataset?.();
    const uri = datasetUri?.();

    // The relay field belongs to the space it was typed in.
    setEnteringRelayUrl(false);
    setCallRelayError(null);

    // Probe synchronously — avoids a wasted async round trip on personal spaces.
    const supported = !!ds && !!uri && !!calls?.configurable();
    const read = ++configRead;
    // Hidden until this space's config is read (see `callConfigSupported`).
    setCallConfigSupported(false);
    setCallConfig(MESH_POLICY);
    setExecutorService(null);
    if (!supported) return;

    // A read that ends after the space changed again belongs to the space left, and is dropped. A
    // read that fails leaves the controls hidden: an edit would save the defaults over the policy.
    void calls
      ?.config()
      .then((raw) => {
        if (read !== configRead) return;
        setCallConfig(callPolicy(raw));
        setExecutorService((raw as { executorService?: string } | null)?.executorService ?? null);
        setCallConfigSupported(true);
      })
      .catch((err: unknown) => console.error('call: could not read the call policy', err));
  });

  /*
    Deleting the call's space ends the call.

    Nothing did. `removeDataset` tore the dataset down and left this store holding the
    `getUserMedia` tracks, every `RTCPeerConnection` in the mesh and a presence lease still
    heartbeating into a dataset that no longer existed — a call whose space had been deleted
    carried on, with a camera light and no way back to what it was about.

    Subscribed rather than derived, because the absence a removal leaves is indistinguishable from
    every other absence: `datasets.get(uri)` is `undefined` during boot, while the list loads, and
    for a space this agent never joined. Only the host can say which one is a removal.

    `anchor.datasetUri` is what a call is anchored to, so that is what is compared. A call with no
    anchor is in a personal space, which has no uri and cannot be the subject of one of these.
  */
  onDispose?.(
    datasets?.onRemoved?.((removedUri) => {
      if (callId() && anchor?.datasetUri === removedUri) teardown();
    }) ?? (() => {}),
  );

  /**
   * Losing the module leaves the call too.
   *
   * Until the contract had teardown, unregistering this module — or merely re-registering it, which
   * a hot reload does — dropped the only reference to live `RTCPeerConnection`s and a
   * `getUserMedia` stream. Nothing was left able to close them and the camera light stayed on. It is
   * the same `teardown()` a deliberate hangup runs; the only new thing is that somebody now calls it.
   */
  onDispose?.(() => teardown());

  /**
   * How the tiles are arranged, as reported by the stage.
   *
   * This module does not decide it: the panel's *shape* is an input, and only the stage can measure
   * it. `Grid`'s `childAspect` solves it — largest 16:9 tiles for the box, both axes — and
   * reports what it settled on. Read here for two things only the module can answer: what shape the
   * panel wants at fit-to-content, and where a spotlight should put everyone else.
   */
  const [arrangement, setArrangement] = signal<{ columns: number; rows: number }>({ columns: 1, rows: 1 });

  /**
   * The stage's own box, reported by the grid — see `Grid`'s `onMeasure`.
   *
   * Used for one decision and no arithmetic: which edge the filmstrip runs along. The thicknesses
   * themselves are written in container-query units, so they stay right between measurements rather
   * than lagging a frame behind a drag.
   */
  const [stageBox, setStageBox] = signal<{ width: number; height: number }>({ width: 0, height: 0 });

  /**
   * Whether the spotlight has the stage to itself.
   *
   * A second mode rather than a third click, because a three-state cycle on one gesture cannot say
   * which state it is in — the same trap the show/hide toggle was split apart to escape. It is a
   * toggle in the bar, visible only while something is focused, so the state is on screen and the
   * move has a name.
   *
   * The strip is what you give up, and it is worth giving up mainly for a shared screen: reading
   * somebody's desktop you want every pixel and the faces are not the point.
   */
  const [solo, setSolo] = signal(false);

  /** How many tiles the strip holds — everyone but the one with the stage. */
  const stripCount = () => Math.max(1, tiles().length - 1);

  /** The strip's own solve, against the box the grid last reported — see `solveStrip`. */
  const stripLayout = () => solveStrip(stripCount(), stageBox(), { aspect: TILE_ASPECT, gap: STAGE_GAP_PX });

  /**
   * Every call running in this space right now, whichever this agent is in — the join surface.
   *
   * This replaced a single derived id. While a space could hold exactly one call, "is there a call
   * on?" was a membership test against `spaceCallId(uri)` and a prompt could say *the* call. Calls
   * are now identified by their own record, so there can be several, and the question a person is
   * actually asking is "which of these do I want" — a list, not a boolean.
   *
   * Assembled from presence alone, so a call appears here the instant its starter publishes and
   * disappears on TTL when the last participant goes, with no store of its own to keep in step.
   * Peers in a call whose record nobody has republished are still listed: an unnamed call you can
   * join is better than a call that is invisible.
   */
  const liveCalls = () => {
    const uri = datasetUri?.() ?? null;
    const me = selfId?.() ?? null;
    if (!uri || !presence) return [];
    const byCall = new Map<
      string,
      { id: string; recordId: string | null; anchorNodeId: string | null; peers: string[] }
    >();
    for (const { peer, activity } of liveCallActivities()) {
      const anchorOf = (activity as { anchor?: Focus }).anchor;
      if (anchorOf?.datasetUri && anchorOf.datasetUri !== uri) continue;
      const recordId = (activity as { record?: string }).record ?? null;
      const existing = byCall.get(activity.id);
      if (existing) {
        if (!existing.peers.includes(peer.agentId)) existing.peers.push(peer.agentId);
        existing.recordId ??= recordId;
        continue;
      }
      byCall.set(activity.id, {
        id: activity.id,
        recordId,
        anchorNodeId: anchorOf?.nodeId ?? null,
        peers: [peer.agentId],
      });
    }
    return [...byCall.values()].map((call) => {
      const faces = call.peers.map((agentId) => {
        const face = faceOf(agentId);
        return { image: face.image, hash: face.hash, initials: face.name, did: agentId };
      });
      /*
        What the call is called, derived rather than stored.

        A list of calls needs each row to be tellable from the others, and the honest answer is who
        is in it — which is live, so it needs no writing and cannot go stale. Writing a title at
        creation would have to guess: the only agent present when the record is made is the one
        starting it, so "Anna's call" would be the name of a meeting of six.

        Falls back to "Call" rather than to a timestamp: a row already sits beside its own faces and
        a count, and a clock reading would be the least distinguishing thing on it.
      */
      const names = call.peers
        .map((agentId) => identities?.get(agentId)?.name)
        .filter((name): name is string => !!name);
      return {
        ...call,
        faces,
        count: call.peers.length,
        mine: !!me && call.peers.includes(me),
        label: names.length ? names.join(', ') : 'Call',
      };
    });
  };

  /** Everyone in a call in this space, whether or not this agent has joined — so the bar can offer
   *  "3 in a call · Join" rather than only appearing once you are already in one. */
  const ongoingPeers = () => {
    const uri = datasetUri?.() ?? null;
    if (!uri || !presence) return [];
    return (
      liveCallActivities()
        .filter(({ activity }) => {
          const anchorOf = (activity as { anchor?: Focus }).anchor;
          return !anchorOf?.datasetUri || anchorOf.datasetUri === uri;
        })
        // Faces, not peers. This feeds an `AvatarStack`, which reads `image`/`hash`/`initials` and
        // draws a generic person glyph for anything else — so handing it raw presence records, which
        // carry an agent id and no profile at all, drew one grey silhouette per participant.
        // No `tone`: everyone in this list is in the call right now, so a liveness ring would be
        // encoding a distinction that cannot vary here. `initials` rather than `name`, because
        // that is the prop an avatar asks for — it derives the letters from the name it is given.
        .map(({ peer }) => {
          const face = faceOf(peer.agentId);
          return { image: face.image, hash: face.hash, initials: face.name, did: peer.agentId };
        })
    );
  };

  /**
   * The shape the stage's content wants, so the host can offer "fit to content".
   *
   * Every tile is 16:9 and they divide the stage evenly, so for any width there is exactly one
   * height at which no band of empty panel is left above or below the pictures — the thing
   * hand-resizing can never quite land on. `cols × 16 / (rows × 9)` is that shape.
   *
   * The insets are the stage's own fixed pixels: `STAGE_PADDING_PX` on each side,
   * `STAGE_GAP_PX` between tiles, and `STAGE_CONTROLS_PX` for the control row under them. Left
   * out — as they were at first — the host solved on the full panel width, made the box about
   * twenty pixels too short for its pictures, and the tiles answered by shrinking to the height
   * and leaving a gap down each side. They are constants at a given tile count, which is what
   * lets this stay a value rather than a callback taking a width.
   *
   * The arrangement is the one the stage is *currently in*, not one solved again here. That is
   * deliberate: with the width fixed, any column count can be made to fit perfectly, so "fit" that
   * re-solved could rearrange the call under a click that only asked to remove the empty band.
   * This takes the slack out and leaves the tiles where they are.
   */
  function stageAspect(): DockAspect {
    /*
      Spotlight and solo are one 16:9 picture with a band beside or beneath it, so the shape is the
      tile's and the strip is an inset — which is exactly the pair this contract asks for, and the
      same band the tracks are written from.
    */
    if (focusedId() !== null) {
      const strip = stripLayout();
      const band = solo() ? 0 : strip.thickness + STAGE_GAP_PX;
      const beside = !solo() && strip.side;
      return {
        ratio: TILE_ASPECT,
        insetX: STAGE_PADDING_PX * 2 + (beside ? band : 0),
        insetY: STAGE_PADDING_PX * 2 + STAGE_CONTROLS_PX + (!solo() && !strip.side ? band : 0),
      };
    }

    const { columns, rows } = arrangement();
    return {
      ratio: (columns * 16) / (rows * 9),
      insetX: STAGE_PADDING_PX * 2 + (columns - 1) * STAGE_GAP_PX,
      insetY: STAGE_PADDING_PX * 2 + (rows - 1) * STAGE_GAP_PX + STAGE_CONTROLS_PX,
    };
  }

  return {
    // ── State ────────────────────────────────────────────────────────────────
    callId: state(callId, 'The id of the call this agent is in, or null between calls.'),
    /** The call record this agent's call writes into — what transcribe and the panels read. */
    callRecordId: state(
      () => callRecord() ?? '',
      "The id of the call record this agent's call writes into — what a transcript, a board or a call's page follows — or empty between calls.",
    ),
    liveCalls: state(
      liveCalls,
      'Every call running in the space on screen, whichever this agent is in — { id, recordId, anchorNodeId, peers, faces, count, mine, label } per call.',
    ),
    tiles: state(
      tiles,
      'One entry per participant in the call — { id, did, stream, isSelf } — changing only when somebody joins, leaves or their stream changes.',
    ),
    tileStates: state(
      tileStates,
      "Each participant's volatile flags by id — muted, camera, screen, connection, focused, hasPicture, plus retrying, attempts and transport for how the connection is faring — looked up with find() so a tile never remounts.",
    ),
    focusedId: state(focusedId, 'Whose tile the stage is giving most of its room to, or null for an even grid.'),
    media: state(
      media,
      "This agent's own { audioEnabled, videoEnabled, screenShareEnabled } — what the mute, camera and share toggles reflect.",
    ),
    microphones: state(
      () => inputDevices().filter((device) => device.kind === 'audioinput'),
      'The microphones this machine has — { deviceId, label, groupId } each. A label is empty until capture has been allowed once.',
    ),
    cameras: state(
      () => inputDevices().filter((device) => device.kind === 'videoinput'),
      'The cameras this machine has, on the same terms as microphones.',
    ),
    audioDevice: state(audioDevice, 'The microphone this agent has chosen, or empty for whatever the system offers.'),
    videoDevice: state(videoDevice, 'The camera this agent has chosen, or empty for whatever the system offers.'),
    microphoneOptions: state(
      () => optionsFor('audioinput', 'microphone'),
      'The microphones as picker options, "System default" first — ready for a we-select.',
    ),
    cameraOptions: state(
      () => optionsFor('videoinput', 'camera'),
      'The cameras as picker options, on the same terms as microphoneOptions.',
    ),
    devicesProbed: state(
      devicesProbed,
      'Whether this machine has been asked for a device yet. Until it has, an empty device list means "not allowed to look", not "none here".',
    ),
    devicesNamed: state(
      () => inputDevices().some((device) => !!device.label),
      'Whether this machine will say what its devices are called. False until capture has been allowed once.',
    ),
    deviceSettingsOpen: state(deviceSettingsOpen, 'Whether the camera and microphone chooser is open.'),
    problem: state(
      problem,
      'Why the call could not start or a device could not be reached, as a sentence to show, or null.',
    ),
    topology: state(
      topology,
      "Whether this call runs through the SFU relay ('sfu') or the peer-to-peer mesh ('mesh').",
    ),
    hasSessionBackend: state(hasSessionBackend, 'Whether this call uses a Session backend.'),
    switchingTopology: state(
      switchingTopology,
      'Whether this call is reconnecting everyone onto another topology, after somebody switched it.',
    ),
    topologySwitchedBy: state(
      () => callTopology()?.by ?? null,
      'The DID of whoever switched this call to its topology by hand, or null if it runs on the one it started with.',
    ),
    roomRefusal: state(
      () => (roomRefused() ? ROOM_UNREACHABLE : null),
      "Why this agent could not join the call's SFU relay, as a sentence to show beside the switch to mesh, or null.",
    ),
    switchTopology: action(
      (mode: CallTopology) => switchTopology(mode),
      "Switch this call to 'mesh' or 'sfu' for everyone in it, for this call only. Everyone reconnects at once.",
    ),
    relayInfo: (): RelayInfo => ({
      relayActive: topology() === 'sfu',
      participantCount: tiles().length,
      meshLimitReached: topology() === 'mesh' && tiles().length > MESH_LIMIT,
    }),

    // ── What the host reads to place the stage ────────────────────────────────
    /**
     * How the stage would like to open — the panel declaration's `bid`, read as a store key because
     * the shape is state.
     *
     * The module's entire statement about geometry, and it is an opening bid and nothing else: the
     * right edge, a small card, floating. It does not know the sidebar's width, the module rail's,
     * or the size of the window — the host owns all of that, which is what lets the same declaration
     * inset on a monitor and overlay on a laptop with nothing here changing. Size, position, whether
     * it displaces content and whether it covers the screen are all the host's afterwards, on the
     * panel's own titlebar, so this module has no opinion about layout left beyond "a card, to begin
     * with".
     *
     * `float` because the stage floats when it opens; whether it goes on to *take room* is the
     * host's toggle, and this module neither sets it nor reads it. That is the point of the split: a
     * call knows how much of your attention it wants, and the app knows how the app is laid out.
     *
     * `aspect` is the one part that varies — see `stageAspect`. It is why this is a key rather than
     * a static bid on the declaration: the shape the panel wants at "fit to content" depends on how
     * many people are in the call and who has the spotlight.
     *
     * Openness is the panel's own `open` key (`stageOpen`), so the bid says what it wants and
     * nothing else.
     */
    /*
      The right edge, not the bottom: a floating card on the bottom edge sits dead centre over the
      Feed's message box, so a person on a call could not write to the space they were calling in.
      On the right it is vertically centred, which clears the composer along the bottom at the
      smallest window this app supports, and the host still lets them move it anywhere.
    */
    stageBid: (): PanelBid => ({ edge: 'right', size: 'sm', float: true, aspect: stageAspect() }),

    /*
      Synthetic participants, and the two controls that change how many — see `devPeers`.

      Spread conditionally rather than declared and left inert, so a production build's store does
      not carry a `setFakePeers` a template could find and call. Nothing else here is conditional;
      this is the one member that must not exist rather than merely do nothing.
    */
    ...(devPeersAvailable
      ? {
          fakePeerCount,
          /*
            A step rather than a setter, because the schema layer has no arithmetic — there is no
            token for "the current count minus one", so a `+`/`−` pair has to be two actions.

            Both re-solve the stage on the click. Reading storage per rebuild instead would leave it
            showing the old count until whatever roster event happened next, which for a button you
            press while watching the thing it changes is the whole of the feedback.
          */
          addFakePeer: () => stepFakePeers(1),
          removeFakePeer: () => stepFakePeers(-1),
        }
      : {}),

    /**
     * Whether the video is showing at all — what the show/hide button reflects, and the panel
     * declaration's `open` key. Module-owned because it is a fact about the call, not the screen:
     * `join` raises it and `teardown` lowers it, and the host reads rather than holds it.
     */
    stageOpen: () => visible() && !stageOnPage(),
    /**
     * Whether a page is drawing the stage — the call's own page in its media view, which holds it in
     * its middle. The floating panel is closed (`stageOpen`) and its stand-in strip is not shown while
     * this is true — never two copies of the video. Leaving the page, or switching it to its canvas
     * (which does not place the stage), turns it false and the floating stage comes back.
     *
     * Marked, as is every member the `stage` and `tile` parts read: a template places those parts on
     * its own pages, and a part placed there sees only marked members. An unmarked one reads as
     * missing, so the page drew an empty stage while the dock drew the same node whole.
     */
    stageOnPage: state(
      stageOnPage,
      'Whether a page is drawing the stage (the call page, in its media view). The page shows the stage, so the floating one is closed.',
    ),
    /*
      The host's to call, as the `stage` part is drawn and taken down — see `whileShown` on the part.
      Counted, so a stage drawn twice keeps the floating one closed until both are gone.
    */
    stageDrawn: action(
      () => setStagesDrawn(stagesDrawn() + 1),
      'The stage is drawn on a page: close the floating one.',
      { ambient: true },
    ),
    stageUndrawn: action(
      () => setStagesDrawn(Math.max(0, stagesDrawn() - 1)),
      'One drawing of the stage on a page was taken down.',
      { ambient: true },
    ),
    /**
     * Whether the tiles are hidden inside the stage — the "Video" menu line's check.
     */
    tilesHidden: state(tilesHidden, 'Whether the pictures are hidden in the stage (the "Video" menu line is off).'),
    /**
     * The panel declaration's `reveal` — bumped by every way back to the call, so the host can
     * bring an open-but-out-of-sight stage forward. Unmarked, and never read into a schema: a
     * counter's only reader is the host's watcher, which turns it into a reveal.
     */
    stageReveal,
    /**
     * Show the video. The panel declaration's `show` — a template's `meta.panels` entry naming this
     * module's stage calls it to open it, since the module owns the flag the host would otherwise
     * have set itself. Idempotent, like `goToCall`'s use of the same setter.
     */
    openStage: showStage,

    // ── How the tiles pack ────────────────────────────────────────────────────
    /**
     * What the stage settled on — wired to `Grid`'s `onArrange`.
     *
     * A setter on the store because the arrangement is decided where it can be measured, and needed
     * where the panel's geometry is decided. The alternative was for this module to import the
     * solver and re-derive it, which would mean a module depending on the design system — an edge
     * the package layering does not have — and two copies of an answer that must agree.
     *
     * Public, because an interface that draws its own stage out of the `tile` part has to report
     * what its grid settled on the same way this module's stage does, or "fit to content" fits the
     * wrong shape.
     */
    setArrangement: action(
      setArrangement,
      'Report the { columns, rows } a stage grid settled on, so fit-to-content can solve for it.',
      { ambient: true },
    ),
    arrangement: state(arrangement, 'The { columns, rows } the stage is currently laid out in.'),
    setStageBox: action(setStageBox, "Report the stage grid's measured { width, height }.", { ambient: true }),
    solo: state(solo, 'Whether the spotlight has the stage to itself, with everyone else hidden.'),

    /**
     * The stage's grid tracks while somebody has the spotlight — `undefined` the rest of the time.
     *
     * Undefined is what hands the layout back to `Grid`'s own solver: `template` takes precedence
     * over `childAspect`, so writing tracks here turns the equal-tile solve off and leaving it
     * absent turns it back on. Two modes, one prop, and no mode flag to keep in step with anything.
     *
     * Spotlight is not a span in the equal grid: tracks solved for N tiles of one size would make
     * the spotlight only ever two of them. The tracks are the spotlight's own.
     */
    stageTemplate: state((): string | undefined => {
      if (focusedId() === null) return undefined;
      if (solo()) return '1fr';
      const strip = stripLayout();
      const track = strip.scroll ? `${strip.tile}px` : '1fr';
      return strip.side ? `1fr ${strip.thickness}px` : `repeat(${strip.count}, ${track})`;
    }, "The stage grid's column tracks while somebody has the spotlight; undefined otherwise."),

    stageRows: state((): string | undefined => {
      if (focusedId() === null) return undefined;
      if (solo()) return '1fr';
      const strip = stripLayout();
      const track = strip.scroll ? `${strip.tile}px` : '1fr';
      return strip.side ? `repeat(${strip.count}, ${track})` : `1fr ${strip.thickness}px`;
    }, "The stage grid's row tracks while somebody has the spotlight; undefined otherwise."),

    /**
     * The picture box's own sizing.
     *
     * A 16:9 box as wide as the cell's height allows, so the picture is the right shape whatever
     * proportions the panel has been dragged to — and the name and badges anchored to its corner land
     * *on the video* rather than in the empty half of a cell they nominally shared.
     *
     * The container query is what makes that possible: `container-type: size` on the cell (see
     * `tileCells`) is what `100cqh` measures.
     */
    pictureStyle: state(
      (): Record<string, string> => ({
        'aspect-ratio': '16 / 9',
        width: 'min(100%, calc(100cqh * 16 / 9))',
        margin: 'auto',
      }),
      "A tile picture's 16:9 box styles.",
    ),

    /**
     * Each participant's face, looked up by id exactly as their volatile flags are.
     *
     * Not on the tile, for the reason nothing else is: `$each` renders through a reference-keyed
     * `<For>`, so folding a profile onto the tile object would remount that participant's row the
     * moment their picture arrived — and a remounted row drops `srcObject`. Somebody's video would
     * blink out precisely when their avatar loaded, which is a strange enough symptom to be worth
     * naming twice.
     */
    tileFaces: state(
      (): { id: string; image?: string; hash: string; name?: string }[] =>
        tiles().map((entry) => ({ id: entry.id, ...faceOf(entry.did) })),
      "Each participant's face (picture, hash, name), by tile id.",
    ),

    tileCells: state((): { id: string; style: Record<string, string | number> }[] => {
      const focus = focusedId();
      /*
        Where the spotlight sits in the tracks `stageTemplate` wrote.

        It takes the whole of the axis the strip does not run along — the full height beside a strip
        down the side, the full width above one underneath — and the others auto-place into what is
        left, one per track, in the order they are in. Explicit placement rather than `order`.
      */
      /*
        The spotlight's cell fills with its box rather than centring it.

        Every other cell centres what it holds, which is right for a picture smaller than its cell.
        This one holds the *pinned* box — see `tilePins` — and a sticky element's range is measured
        from where it would have sat: centred in a column several times the height of the stage, it
        starts halfway down and scrolls out of view before it ever reaches the top edge it is
        supposed to stick to. Stretched from the start of the cell, it pins as intended.
      */
      const fills: Record<string, string | number> = { 'justify-content': 'flex-start', 'align-items': 'stretch' };
      const spotlight: Record<string, string | number> = stripLayout().side
        ? { ...fills, 'grid-column': '1', 'grid-row': '1 / -1' }
        : { ...fills, 'grid-row': '1', 'grid-column': '1 / -1' };
      /**
       * Every cell is a size container, which is what lets the picture inside it be the right shape.
       *
       * A cell is whatever the panel's proportions make it — and a picture cannot be fitted into an
       * arbitrary box by CSS alone unless something can be measured. `container-type: size` makes the
       * cell measurable, so the tile can ask for "as wide as 16:9 allows at this height" rather than
       * being a full-height box with a band of video in the middle, with the name and the mute badge
       * floating well below the picture they belong to.
       *
       * Unconditional: every stage divides a box the user dragged, so no row collapses under size
       * containment.
       */
      /*
        The cell no longer measures itself: the box inside it does — see `tilePins`. A pinned
        spotlight is shorter than the cell it spans, and the picture has to be sized from the part
        that is on screen rather than from the whole scrollable column.
      */
      const cell: Record<string, string | number> = {};
      /*
        Solo hides the others rather than dropping them from the list.

        `tiles` is a reference-keyed `$each`, so removing an entry unmounts its row and takes the
        `<video>` with it — everyone's picture would go black on the way in and have to renegotiate
        on the way out. Hidden, they keep their streams and come back instantly.
      */
      const hidden: Record<string, string | number> = { display: 'none' };
      return tiles().map((entry) => {
        if (entry.id === focus) return { id: entry.id, style: { ...cell, ...(focus ? spotlight : {}) } };
        return { id: entry.id, style: focus !== null && solo() ? hidden : cell };
      });
    }, "Each tile's grid cell styles, by tile id."),
    /**
     * The box inside each tile that the picture is measured against.
     *
     * Ordinarily it simply fills the cell, and the picture sizes itself from it exactly as it did
     * when the cell was the container. The one that matters is the spotlight's while the strip
     * scrolls: it spans every row of a column taller than the stage, so a picture measured from the
     * cell would be sized for a box mostly off screen. Pinning this box to the visible band and
     * measuring *it* is what keeps the spotlight the size of what you can see.
     *
     * `position: sticky` rather than anything measured per frame: the browser holds it against the
     * scroll for free, and the height it is held at is the one number the stage already reports.
     */
    tilePins: state((): { id: string; style: Record<string, string | number> }[] => {
      const focus = focusedId();
      const box = stageBox();
      const strip = stripLayout();
      const base: Record<string, string | number> = { 'container-type': 'size', width: '100%', height: '100%' };
      const pinned: Record<string, string | number> = strip.side
        ? { ...base, position: 'sticky', top: '0', height: `${Math.round(box.height)}px` }
        : { ...base, position: 'sticky', left: '0', width: `${Math.round(box.width)}px` };

      return tiles().map((entry) => ({
        id: entry.id,
        style: entry.id === focus && !solo() && strip.scroll ? pinned : base,
      }));
    }, "Each tile's picture box styles, by tile id; the spotlight's is pinned while the strip scrolls."),

    /**
     * Which way the stage scrolls, which is only ever the axis the strip runs along.
     *
     * Hidden on the other, because nothing should ever overflow it — the spotlight is fitted to the
     * box and the strip is one line. A stage that scrolled both ways would be hiding a bug rather
     * than offering a feature.
     */
    stageOverflow: state((): Record<string, string> => {
      if (focusedId() === null || solo()) return { overflow: 'hidden' };
      const strip = stripLayout();
      if (!strip.scroll) return { overflow: 'hidden' };
      return strip.side
        ? { 'overflow-y': 'auto', 'overflow-x': 'hidden' }
        : { 'overflow-x': 'auto', 'overflow-y': 'hidden' };
    }, 'The stage grid overflow styles: it scrolls only along the strip, and only when the strip overflows.'),

    /**
     * True when this agent is in a call — the call bar's visibility condition, and the key
     * `contributes.holds` names so the bar survives navigating to a space without calls.
     */
    active: state(() => callId() !== null, 'Whether this agent is in a call right now.'),

    /**
     * In a call that is happening somewhere other than the space on screen.
     *
     * The condition for the bar's way back, and it has to be a comparison rather than a flag: you
     * can leave the call's space and come back to it, and the affordance has to disappear again when
     * you do. `anchor.datasetUri` is set for every call — see `join`.
     */
    elsewhere: state(
      callIsElsewhere,
      'Whether the call this agent is in belongs to a space other than the one on screen.',
    ),

    /**
     * The space this call is in, named — or `null` when there is no call.
     *
     * Read through the host's dataset directory rather than remembered at join time, so a name or
     * picture that loads afterwards appears on its own. The uri is always there; the rest is
     * whatever the host knows, and a space whose record has not arrived yet simply has no name to
     * show, which the bar handles.
     */
    callSpace: state(() => {
      const uri = anchor?.datasetUri;
      if (!callId() || !uri) return null;
      const known = datasets?.get(uri);
      return { uri, name: known?.name ?? '', avatar: known?.avatar ?? '' };
    }, 'The space the call is in as { uri, name, avatar } — name and avatar empty until the host knows them — or null between calls.'),

    /** Go back to the space the call is in. No-op outside a call. */
    returnToCall: action(returnToCall, 'Go back to the space the call is in; does nothing outside a call.', {
      ambient: true,
    }),

    /**
     * The microphone this call is sending, for a module that wants to listen to it.
     *
     * Reached through the `media` kernel — `media.input()` — rather than off this store: every write
     * to this signal is also a `media.publish`, so the host routes it without the two modules knowing
     * about each other. Kept on the store, unmarked, for this module's own chrome and its tests; a
     * template has no business with a `MediaStream`. The live stream rather than a copy,
     * deliberately: muting disables the track rather than removing it, so a listener receives
     * silence and stops producing — which is what makes "mute the call" also mean "stop
     * transcribing", with no coordination between the two and no way for them to disagree.
     */
    localAudio,

    /**
     * True where a call could actually be started.
     *
     * A personal space has no neighbourhood and therefore no transport, so there is nobody to call.
     * Offering the button anyway and explaining the failure afterwards is worse than not offering it:
     * the answer never changes, so it is not a failure, it is a property of the space.
     */
    canCall: state(
      () => (datasetUri?.() ?? null) !== null,
      'Whether a call could be started here — false in a personal space, which has nobody to call.',
    ),
    ongoing: state(
      ongoingPeers,
      'Everyone in any call in the space on screen, as avatar faces { image, hash, initials, did }, whether or not this agent has joined.',
    ),

    // ── Actions ──────────────────────────────────────────────────────────────

    /**
     * The rail's call button, in every state it can be pressed in. One promise: *go to the call.*
     *
     * A bare join would mean three different things depending on what you were already doing:
     *
     * - In this space's call, `join` returns early on the matching id — a silently dead button.
     *   Nothing in permanent chrome should absorb a click and do nothing.
     * - In an anchored call, or a call in another space, the ids differ — so it would **tear that
     *   call down** with no confirmation. A rail button is pressed by accident; ending a live
     *   conversation is not something it should be able to do.
     *
     * So this never calls `join` while a call is running. What is left is the reading that holds in
     * all three states — bring me to the call — and it costs nothing when there is no call, because
     * starting one is how you get to it.
     *
     * Switching between calls is still expressible; it just is not this button. `joinCall` and
     * `joinAnchoredCall` keep their replace-the-current-call semantics for the template controls that
     * mean it — a card's Continue, a post's call button — where the target is named and the intent
     * is explicit.
     *
     * ## It shows, and never hides
     *
     * This toggled the stage once, on the reasoning that a rail button is a tab and a tab's second
     * press closes what the first opened. It made a liar of every control that calls it: the button
     * says *go to the call* and hiding the video is the opposite of going to it, so pressing the lit
     * rail tab — or a card's button — put the call away. Reported within a day of shipping, from a
     * calls list, which is exactly where it reads worst.
     *
     * "Go to" is a direction, so this is idempotent the way every other navigation is: pressing Home
     * while on Home does nothing and surprises nobody. Putting the video away is a real thing to
     * want and has two controls of its own — the panel's close button, and Video in the call bar —
     * neither of which is named after going somewhere.
     */
    goToCall: action(() => {
      if (!callId()) {
        // Join whatever is already running here rather than starting a second one beside it. With
        // one call per space this was the same act; now that it is not, a launcher that always
        // started a new call would split a meeting in two every time somebody arrived late.
        const ongoing = liveCalls()[0];
        if (ongoing) {
          void join(ongoing.id, undefined, ongoing.recordId ?? undefined);
          return;
        }
        /*
          Pick up the call the reader is looking at, rather than opening a fresh one beside it.

          On a template built around one conversation — the workshop's `?call=` — pressing the rail
          took you *out* of the meeting you were plainly in and started another, which is the one
          reading of "start a call" nobody wants while a call is on screen. The address is what
          knows; the host publishes it, because a module has no route access and a value a template
          sets on a click does not survive the refresh this is most needed after.

          Only in this branch, and that is the safety gate rather than an accident of placement.
          Continuing a past call *while another is running* tears the live one down and re-points
          every peer's transcript at the old record, since peers adopt an announced record over
          their own. Both branches above have already ruled that out: something is running, so
          "go to the call" can only mean the one that is.
        */
        const onScreen = callOnScreen?.();
        if (onScreen) {
          void continueCall(onScreen);
          return;
        }
        void startCall();
        return;
      }
      // The call is somewhere else: take the user to it, and show it when they land. `returnToCall`
      // is left alone to be pure navigation — it is the bar's button, and the bar is already in the
      // call, so it has no business deciding whether the video is up.
      // The call's own page is where the call is: the stage fills it, so going to the call is going there.
      const record = callRecord();
      if (record && showCallPage) {
        showStage();
        showCallPage(record, anchor?.datasetUri ?? datasetUri?.() ?? null);
        return;
      }
      if (callIsElsewhere()) {
        showStage();
        returnToCall();
        return;
      }
      // In the call, here. Nowhere to travel to, so the whole of "go to it" is having it on screen.
      showStage();
    }, 'Go to the call: join the one running here, pick up the one on screen, or start one; in a call already, bring it up.'),

    /** Start a new call here, whether or not one is already running. Resolves once it is joined. */
    startCall: action(
      // Only an id is an anchor. A button wired without `args` hands over the click, and taking that
      // for the record the call is about sent an event to the backend, which refused the write.
      (anchorNodeId?: unknown) =>
        startCall(typeof anchorNodeId === 'string' && anchorNodeId ? anchorNodeId : undefined),
      'Start a new call in the space on screen, optionally about the record whose id is given; resolves once joined.',
    ),

    /**
     * Pick a past call back up: start one on the record it already has, writing nothing new.
     *
     * What "continue this call" needs and `goToCall` cannot give it — that verb is a *direction*, so
     * with nothing running it starts a fresh call, which is right for a launcher and wrong for a row
     * naming the meeting it means.
     */
    continueCall: action(
      (recordId: string) => continueCall(recordId),
      'Pick a past call back up by its record id, joining anyone already in it and writing no new record.',
    ),

    /** Join a call somebody else started, by the id the roster carries. */
    joinCall: action((id: string) => {
      if (!id) return;
      const ongoing = liveCalls().find((call) => call.id === id);
      void join(id, undefined, ongoing?.recordId ?? undefined);
    }, 'Join a running call by its id, as liveCalls lists it, leaving any call this agent is in.'),

    /**
     * Point an in-progress call at a node, without rejoining it.
     *
     * For the case where a call starts loose and turns out to be *about* something — someone opens
     * the post they are discussing, and from then on the transcript should belong to it.
     *
     * Emphatically not a re-join, and not a change of call id. The mesh reconciles against the roster
     * keyed by call id, so promoting `space:<uri>` to `node:<uri>:<id>` mid-call would read as every
     * peer leaving one call and joining another: every connection torn down and rebuilt, and the
     * media with it. The id stays; only what the call says it is about changes.
     */
    attachAnchor: action((nodeId: string) => {
      const uri = datasetUri?.() ?? null;
      if (!callId() || !uri || !nodeId) return;
      anchor = { datasetUri: uri, nodeId };
      publishActivity();
    }, 'Make the running call about the record whose id is given, without rejoining it.'),

    /**
     * "Call on this post" — join the call already happening about that node, or start one.
     *
     * A node can host several calls over its life, and more than one at a time, because the id is
     * the call's own record rather than the node's. What it must not do is start a *second* call on
     * a post while one is running.
     */
    joinAnchoredCall: action((nodeId: string) => {
      if (!nodeId) {
        setProblem('A call needs a space and something to anchor to.');
        return;
      }
      const ongoing = liveCalls().find((call) => call.anchorNodeId === nodeId);
      if (ongoing) {
        void join(ongoing.id, undefined, ongoing.recordId ?? undefined);
        return;
      }
      void startCall(nodeId);
    }, 'Join the call already happening about the record whose id is given, or start one about it.'),

    leave: action(teardown, 'Leave the call, releasing the camera, the microphone and every connection.'),

    toggleAudio: action(async () => {
      const wanted = !media().audioEnabled;
      // The call the unmute was for: a prompt can outlast it, and its answer says nothing of the next.
      const asked = controller;
      await asked?.setAudioEnabled(wanted);
      // Asked on the outcome, as `toggleVideo` does: wanting the microphone and not having it.
      if (wanted && asked && asked === controller && !asked.state().audioEnabled) setProblem(MIC_BLOCKED);
    }, 'Mute or unmute this agent’s microphone.'),
    /**
     * Turn the camera on or off — and say so when it refuses.
     *
     * Asked on the outcome rather than caught from an error, which keeps this free of matching on
     * message text: wanting the camera and not having it afterwards is the whole condition. Until
     * this, a refusal reached the console and nowhere else, so the button appeared to do nothing.
     */
    toggleVideo: action(async () => {
      const wanted = !media().videoEnabled;
      // The call the camera was for, as in `toggleAudio`: a prompt can outlast it.
      const asked = controller;
      await asked?.setVideoEnabled(wanted);
      if (wanted && asked && asked === controller && !asked.state().videoEnabled) setProblem(CAMERA_BLOCKED);
    }, 'Turn this agent’s camera on or off, reporting through problem when it is refused.'),
    /**
     * Send a different microphone or camera, in a call or before one.
     *
     * Remembered on this machine either way — the choice outlives the call, which is the whole point
     * of choosing rather than being assigned. In a call it takes effect at once, without
     * renegotiating: `replaceTrack` is the same path screen share has always used.
     *
     * The choice is written before the switch is attempted and kept even when the switch fails, so a
     * device that is momentarily busy — another app holding it, a hub waking up — is still the one
     * asked for next time rather than being forgotten because of one refusal. What a failure costs
     * is that the call carries on with the previous device, which is stated by the switch answering
     * `false` and by nothing appearing to change.
     *
     * An empty id is "whatever the system offers", which is how a chooser goes back to no opinion.
     */
    setDevice: action(async (kind: DeviceKind, deviceId: string) => {
      writeChosenDevice(kind, deviceId);
      if (kind === 'audio') setAudioDeviceId(deviceId);
      else setVideoDeviceId(deviceId);
      const switched = await controller?.setDevice(kind, deviceId);
      // A choice that took effect answers the fallback notice: the call no longer uses the default
      // in place of a missing device.
      if (switched && problem() === (kind === 'audio' ? MIC_FELL_BACK : CAMERA_FELL_BACK)) setProblem(null);
      // Names may have arrived with the first grant this switch triggered.
      void refreshDevices();
    }, 'Use a different microphone or camera; an empty id means whatever the system offers.'),
    /**
     * Ask the machine what it has to capture with.
     *
     * Called by a chooser as it opens rather than held permanently up to date, because enumerating
     * is a question for the host and most of the app never asks it. The list keeps itself current
     * from then on — the store watches for hardware moving.
     */
    refreshDevices: action(() => void refreshDevices(), 'Re-read which microphones and cameras this machine has.', {
      ambient: true,
    }),
    /**
     * Open the chooser, and ask what is here on the way in.
     *
     * The refresh is the point of pairing them: a list gathered when the module was constructed is
     * a list from before anything was plugged in, and the moment somebody opens a chooser is the
     * moment it has to be true.
     */
    openDeviceSettings: action(
      () => {
        void refreshDevices();
        setDeviceSettingsOpen(true);
      },
      'Open the camera and microphone chooser.',
      { ambient: true },
    ),
    closeDeviceSettings: action(() => setDeviceSettingsOpen(false), 'Close the camera and microphone chooser.', {
      ambient: true,
    }),
    /**
     * Ask for a device once, purely so the machine will say what its hardware is called.
     *
     * Labels are withheld until capture has been allowed at least once — a page that could read them
     * without asking could fingerprint a machine by its hardware. So a chooser opened before any
     * call has ever run shows numbered devices and nothing else, and this is the way out of that:
     * acquire, learn the names, and let go again immediately.
     *
     * Only outside a call. In one the devices are already open and the names are already known, and
     * a second acquisition would be a second camera light for no reason.
     */
    nameDevices: action(async () => {
      if (callId() || !mediaKernel) return;
      try {
        const probe = await mediaKernel.getUserMedia({ audio: true, video: true });
        for (const track of probe.getTracks()) track.stop();
      } catch {
        // Refused, or no such device. Still a probe: we asked, and what came back — nothing, or a
        // refusal — is now a fact about this machine rather than a question nobody had put.
      }
      setDevicesProbed(true);
      void refreshDevices();
    }, 'Ask for a device once so this machine will say what its hardware is called.'),
    toggleScreenShare: action(async () => {
      if (media().screenShareEnabled) {
        controller?.stopScreenShare();
        return;
      }
      // Only a genuine failure is worth a message. Closing the picker is an answer, not a fault.
      if ((await controller?.startScreenShare()) === 'failed') setProblem(SCREEN_UNAVAILABLE);
    }, 'Start or stop sharing this agent’s screen; sharing replaces the camera until it stops.'),
    /**
     * Show the pictures, or put them away.
     *
     * Not the stage itself, which would put mute and Leave out of reach while the call ran on. The
     * pictures are the only thing that answer:
     * `tilesHidden` gates the grid and nothing else, so the panel the menu lives in stays up.
     *
     * Marked, because the stage's own menu calls it wherever the stage is placed. `closeStage` and
     * `openStage` stay unmarked: only the panel declaration names them, and a space template opens
     * the stage by declaring the panel in its `meta.panels`, which is the host's door.
     */
    toggleStage: action(
      () => setTilesHidden(!tilesHidden()),
      'Hide or show the pictures in the stage (the "Video" menu line). The controls stay.',
    ),
    /** Put the video away. The panel declaration's `close`, so the titlebar has a way to dismiss it. */
    closeStage: () => setVisible(false),

    /**
     * Give this participant the stage, or take it back if they already have it.
     *
     * Marks the focus as the user's, which is what stops a running screen share from reclaiming it
     * on the next heartbeat. Clearing focus counts as a choice too — "show me everyone" is an
     * instruction, not an absence of one.
     */
    focusTile: action(
      (id: string) => {
        const next = focusedId() === id ? null : id;
        focusIsManual = true;
        setFocusedId(next);
        // Letting everyone back on the stage ends solo with it: it is a property of *having* a
        // spotlight, and a mode left armed with nothing to apply to would take effect on whoever was
        // focused next, which nobody asked for.
        if (next === null) setSolo(false);
        // The states array carries `focused`, so the change has to reach it for the layout to move.
        rebuildTiles();
      },
      'Give the participant with this id the spotlight, or take it back if they already have it.',
      { ambient: true },
    ),

    /**
     * Give the spotlight the stage to itself, or bring the others back.
     *
     * Only meaningful while something is focused, and the bar only shows it then — but guarded here
     * too, since a store method is reachable by anything a template can write.
     */
    toggleSolo: action(
      () => {
        if (focusedId() === null) return;
        setSolo(!solo());
      },
      'Hide everyone but the spotlight, or bring them back; does nothing while nobody is focused.',
      { ambient: true },
    ),

    dismissProblem: action(() => setProblem(null), 'Dismiss the problem message.', { ambient: true }),

    reconnectPeer: action((id: string) => {
      // A session backend repairs a peer only when it is a mesh session.
      const target = mesh ?? backend;
      if (!id || !target?.reconnect) return;
      if (id === (selfId?.() ?? null)) return;
      recovering.set(id, { rung: 'rebuild', attempts: 0 });
      transports.delete(id);
      target.reconnect(id);
      rebuildTiles();
    }, "Build one peer's connection again from scratch, without leaving the call."),

    sendData: async (label: string, data: string, binary?: boolean) => {
      if (backend) await backend.sendData(label, data, binary);
    },

    onData: (cb: (msg: BackendDataMessage) => void) => {
      dataListeners.add(cb);
      return () => {
        dataListeners.delete(cb);
      };
    },

    // ── Call config (space-level topology defaults) ──────────────────────

    callConfig: state(
      callConfig,
      "This space's call policy — { mode, maxMeshParticipants, service? } — as its creator stored it in the neighbourhood.",
    ),
    callConfigSupported: state(
      callConfigSupported,
      "Whether the backend can read and write call configuration, and the open space's config is read. False on executors without SFU support, and until a read of the open space succeeds.",
    ),
    callConfigSaving: state(callConfigSaving, 'Whether a call config write is in flight.'),

    setCallConfigField: action(
      (field: string, value: unknown) => writeCallConfig({ ...callConfig(), [field]: value }),
      'Write one field of the call config.',
    ),

    saveCallConfig: action((config: CallConfigState) => writeCallConfig(config), 'Replace the entire call config.'),

    newCallsUseSfu: state(
      () => callConfig().mode !== 'mesh',
      "Whether this space's new calls start on the SFU rather than as a mesh. Running calls keep their own.",
    ),
    setNewCallsUseSfu: action(
      (on: boolean) => writeCallConfig({ ...callConfig(), mode: on ? 'designated' : 'mesh' }),
      "Make this space's new calls start on the SFU (true) or as a mesh (false). Running calls are not touched.",
    ),

    callRelay: state(
      callRelay,
      "What the relay picker shows: 'first' (that of whoever opens the room), 'mine' (this executor's) or 'other' (an address). Choosing 'other' saves nothing until an address is entered: the saved address is callConfig.service.",
    ),
    callRelayOptions: state(
      () => [
        { label: 'First to join', value: 'first' },
        ...(executorService() ? [{ label: 'My relay', value: 'mine' }] : []),
        { label: 'Another host', value: 'other' },
      ],
      "The relay choices as picker options. This executor's relay is offered only when others can reach it.",
    ),
    callRelayUrl: state(() => callConfig().service ?? '', "The address of the space's relay, or empty."),
    callRelayError: state(
      callRelayError,
      'Why the typed relay address is not a valid address, or null. A save the executor refuses is told in a notification, not here.',
    ),
    chooseCallRelay: action(
      (choice: CallRelayChoice) => chooseCallRelay(choice),
      "Choose which relay this space's calls use.",
    ),
    setCallRelayUrl: action(
      (url: string) => setCallRelayUrl(url),
      "Store another host's address as this space's relay.",
    ),

    connectionInfo: () => ({
      topology: topology(),
      hasBackend: hasSessionBackend(),
      participantCount: tiles().length,
      meshLimitReached: topology() === 'mesh' && tiles().length > MESH_LIMIT,
      configMode: callConfig().mode,
    }),
  };
}
