/**
 * How every action ends: one result shape for every `$invoke`.
 *
 * An action is done, pending or refused, whatever it was: a record write, a declared operation, a
 * workflow move waiting for agreement, a host action the person declined to confirm, a write the
 * space's policy refuses, a backend that failed. A template handles the three the same way for all
 * of them (`onSuccess`, `onPending`, `onRefused`), and `why` says which kind of pending or refusal
 * it is. New `why` values are additive: a template handles one it does not know by its status.
 *
 * ```
 * { status: 'done', value }               the action happened; value is what it answered
 * { status: 'pending', why, ...detail }   asked and recorded; it happens later, or not, by itself
 * { status: 'refused', why, message? }    nothing happened; message is for a person
 * ```
 *
 * A host answers an outcome from an action by building one here (`pending`, `refused`), which brands
 * it, so a returned value that merely has a `status` field — a task record — is never mistaken for
 * one. Anything else an action answers is `done` with it as the value. See
 * `docs/spec/template/handlers.md`, "How an action ends".
 */
import { REFUSED } from './gesture';

const OUTCOME: unique symbol = Symbol.for('we.outcome');

export type ActionOutcome =
  | { status: 'done'; value?: unknown }
  | { status: 'pending'; why: string; [detail: string]: unknown }
  | { status: 'refused'; why: string; message?: string; [detail: string]: unknown };

function brand<T extends object>(outcome: T): T {
  Object.defineProperty(outcome, OUTCOME, { value: true, enumerable: false });
  return outcome;
}

/** The action happened, answering `value`. */
export function done(value?: unknown): ActionOutcome {
  return brand(value === undefined ? { status: 'done' as const } : { status: 'done' as const, value });
}

/** Asked and recorded, happening later by itself or not at all: `why` says what it waits on. */
export function pending(why: string, detail: Record<string, unknown> = {}): ActionOutcome {
  return brand({ ...detail, status: 'pending' as const, why });
}

/** Nothing happened: `why` is the kind of refusal, `message` the sentence for a person. */
export function refused(why: string, message?: string, detail: Record<string, unknown> = {}): ActionOutcome {
  return brand({ ...detail, status: 'refused' as const, why, ...(message ? { message } : {}) });
}

/** Whether `value` is an outcome a host built, rather than a value that happens to look like one. */
export function isOutcome(value: unknown): value is ActionOutcome {
  return !!value && typeof value === 'object' && (value as Record<symbol, unknown>)[OUTCOME] === true;
}

/**
 * What an action answered, as an outcome. `REFUSED` is a confirmation the person declined; an
 * outcome stays itself; anything else is done with it as the value.
 */
export function toOutcome(answer: unknown): ActionOutcome {
  if (answer === REFUSED) return refused('declined');
  if (isOutcome(answer)) return answer;
  return done(answer);
}

/**
 * A failure as an outcome: refused, with the error's `code` as why where it has one (an operation's
 * `recordExists`, a policy's `not-permitted`), else `failed`, and its message for a person.
 */
export function fromError(error: unknown): ActionOutcome {
  if (isOutcome(error)) return error;
  const record = error && typeof error === 'object' ? (error as { code?: unknown; message?: unknown }) : {};
  const why = typeof record.code === 'string' && record.code ? record.code : 'failed';
  const message = typeof record.message === 'string' ? record.message : typeof error === 'string' ? error : undefined;
  return refused(why, message);
}
