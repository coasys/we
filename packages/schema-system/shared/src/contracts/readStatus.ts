/**
 * One read status, the same for every read a template makes.
 *
 * A contract's state member and a node's hoisted query both answer later than the template first
 * draws, and a template must tell "nothing there" from "not answered yet". Each read therefore has a
 * status beside it, read by the read's own name with `Status` after it: `recordTypes.declaredStatus`,
 * `local.tasksStatus`. Its shape is fixed (charter: new states are never added; detail goes in
 * `why`):
 *
 * - `loading`: no answer yet. The value reads as its empty default.
 * - `ready`: the value is the latest answer.
 * - `stale`: the value is an earlier answer: the read is being asked again (its operands changed),
 *   or a later read failed and the earlier answer stands.
 * - `error`: the first read failed, and there is no answer. `why` says why.
 *
 * So "answered" is `state != 'loading'`, and "show the empty state" is that and an empty value.
 * See `docs/spec/host-contracts/README.md`, "Read status", and `docs/spec/template/query.md`.
 */

/** The four states a read can be in. */
export type ReadState = 'loading' | 'ready' | 'stale' | 'error';

/** A read's status: `{ state }`, with `why` for an `error`, and MAY carry it for `stale`. */
export interface ReadStatus {
  state: ReadState;
  why?: string;
}

/** Appended to a read's name to read its status. */
export const READ_STATUS_SUFFIX = 'Status';

/** The name a template reads `member`'s status by: `declared` → `declaredStatus`. */
export function statusName(member: string): string {
  return `${member}${READ_STATUS_SUFFIX}`;
}

/** The properties of a status, for a validator that checks reads off it. */
export const READ_STATUS_PROPERTIES: readonly string[] = ['state', 'why'];

/** The shape of a status member, as a contract listing writes shapes. */
export const READ_STATUS_SHAPE = "{ state: 'loading' | 'ready' | 'stale' | 'error', why?: string }";

/** A status that never changes, for a read the host answers at once. */
export const READY: ReadStatus = Object.freeze({ state: 'ready' });
/** No answer yet. */
export const LOADING: ReadStatus = Object.freeze({ state: 'loading' });
