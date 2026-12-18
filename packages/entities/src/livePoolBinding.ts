/**
 * Which backend pool the entity stand-ins' live reads go through.
 *
 * A store reading `Signal.query(…)` through `@we/entities` asks the backend that registered the
 * classes, and the backend shares one subscription per question between every reader of it — a
 * store and a template's `$query` asking the same thing among them — through its pool
 * (`BackendPorts.livePool`). The stand-ins reach the pool bound here.
 *
 * Bound as a getter, resolved at each read: a composition is made before its backend has connected,
 * so the pool is not there to hand over when the binding is made. A read with no pool — before the
 * backend, or with nothing bound — goes to the class as it is.
 */
import type { LivePool } from '@we/backend-shared';

const BOUND_KEY = Symbol.for('we.entities.boundLivePool');
type PoolGetter = () => LivePool | null | undefined;
/** Every binding still alive, the newest last. */
type Bound = { stack: PoolGetter[] };
// On the global object, as the entity registry is: the stand-ins and whoever binds them may be two
// copies of this package in one page.
const bound: Bound = ((globalThis as unknown as Record<symbol, Bound>)[BOUND_KEY] ??= { stack: [] });

/** The pool the stand-ins' live reads go through now, or null when there is none yet. */
export function boundLivePool(): LivePool | null {
  const current = bound.stack[bound.stack.length - 1];
  return current?.() ?? null;
}

/**
 * Bind the pool `pool` answers to the entity stand-ins, for as long as the composition binding it
 * lasts. Returns the unbinding, which takes this binding away and leaves the newest one still alive
 * bound — a stack, for the reason `bindPredictions` is one: compositions do not end in the order they
 * began.
 */
export function bindLivePool(pool: PoolGetter): () => void {
  bound.stack.push(pool);
  let alive = true;
  return () => {
    // Once: a second call must not take away another binding of the same getter.
    if (!alive) return;
    alive = false;
    const at = bound.stack.lastIndexOf(pool);
    if (at >= 0) bound.stack.splice(at, 1);
  };
}
