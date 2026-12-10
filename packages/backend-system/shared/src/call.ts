/**
 * Calls, as a backend capability: building a session for one call, and the space's call policy.
 *
 * The call module already speaks to a session structurally — `CallBackend` in `@we/module-call` —
 * and never names a backend. What was missing was the host's half: the app reached its backend's
 * call API by importing it by name, where every other capability arrives here, on `BackendPorts`,
 * and is read late. This is that half.
 *
 * ## Every operation names its dataset
 *
 * A call is in one space, and that is not always the space on screen: a call outlives navigation,
 * and somebody following a topology switch from another space has to reconnect into the call's own.
 * So the port never reads "the current space". The host decides which dataset a call is in, and
 * refuses rather than guessing when it does not hold it.
 *
 * ## NAT traversal is the backend's
 *
 * A session takes its STUN and TURN servers from the backend's own configuration, so a call never
 * asks for any.
 *
 * ## What it returns is the backend's
 *
 * `createSession` answers with the backend's own session object, which the call module checks
 * against its `CallBackend` shape. Typed `unknown` here because that shape belongs to the module,
 * and the contract must not depend on a module. The policy is `unknown` for the same reason: the
 * call module parses it.
 */
import type { DatasetHandle } from './dataSource';

/**
 * Where a call's SFU room is: the service that holds it and the room's key.
 *
 * A session on the SFU reports the room it joined. The other members pass that room when they
 * join, so that their sessions attach to the same room, also through another executor.
 */
export interface CallRoom {
  /** The URL at which other executors reach the service. Absent when only `executor` can join. */
  url?: string;
  /** The executor that opened the room. */
  executor: string;
  /** The room's key. */
  roomKey: string;
}

/**
 * Why the backend refused a session's room.
 *
 * - `sfu-unreachable`: this executor cannot reach the service that holds the room.
 * - `unknown-room`: the service does not hold the room any more.
 * - `bad-room-key`: the key is not the room's.
 */
export type CallRoomRefusal = 'sfu-unreachable' | 'unknown-room' | 'bad-room-key';

/** What a call asks of a session beyond its id. */
export interface CallSessionOptions {
  /**
   * The topology a running call is on, which wins over the space's policy — a joiner adopting the
   * call's, or everyone following a switch. Absent, the backend starts on what the policy says.
   */
  topology?: 'mesh' | 'sfu';
  /**
   * The SFU room the call runs in. The session joins that room. Absent, the session opens a new
   * room when it runs on the SFU.
   */
  sfu?: CallRoom;
}

export interface CallPort {
  /** Build a session for one call in one dataset. Rejects when the dataset cannot hold a call. */
  createSession(dataset: DatasetHandle, callId: string, options?: CallSessionOptions): Promise<unknown>;
  /**
   * Why a session's join or resume failed, when the backend refused the room. `null` for any other
   * error.
   */
  roomRefusal(error: unknown): CallRoomRefusal | null;
  /**
   * The dataset's call policy, as its creator stored it. A backend that cannot read one answers its
   * defaults rather than failing, so a call can still start.
   */
  config(dataset: DatasetHandle): Promise<unknown>;
  /** Store the dataset's call policy. Resolves false when the backend refuses the write. */
  setConfig(dataset: DatasetHandle, config: unknown): Promise<boolean>;
  /** Whether the dataset has a call policy to configure at all — a personal space has none. */
  configurable(dataset: DatasetHandle): boolean;
}
