/**
 * Entity proxies — how WE's vocabulary stays one name with many implementations.
 *
 * A consumer writes `Space.findAll(dataset, …)` and `space.save()` exactly as it always has. What
 * it imports is not a class but a stand-in that forwards every access to whichever implementation
 * the connected backend registered for that name. AD4M registers decorated model classes;
 * another backend registers its own equivalents, generated from the same manifests.
 *
 * Why a proxy rather than resolving at each call site (`entities.for('Space').findAll(…)`): the
 * ergonomics of the model layer — typed instances, `include` projections, relation helpers — are
 * worth keeping, and they survive untouched here. Instances come back from the real
 * implementation, so their methods are the implementation's own.
 *
 * The trade is that resolution happens at call time, so a missing implementation is a runtime
 * error rather than a compile error. That error is therefore made as loud and specific as
 * possible: silence would reproduce exactly the failure mode this contract exists to prevent — a
 * seam that resolves to nothing and breaks somewhere unrelated.
 *
 * ## The one thing a stand-in cannot do
 *
 * A proxy forwards *operations*, but it cannot forward *identity*. Anything that keys off the
 * class object itself — AD4M's decorator metadata (`getPropertiesMetadata`), its memoised SHACL,
 * a `WeakMap` of any kind — will look up the stand-in, find nothing, and quietly behave as though
 * the class had no properties. Calls succeed; metadata vanishes.
 *
 * So the rule: **code that hands a model class to a backend's own APIs lives in that backend's
 * package and imports the classes locally** (the AD4M lane's `src/models`). Application code,
 * which only ever calls statics and instance methods, uses the root and stays neutral — and since
 * the block layer's metadata now comes from the manifest, the backend adapters are the only code
 * left with a reason to hold a real class.
 */
import { frozenInDev, type LivePool, pooledReads } from '@we/backend-shared';
import { type LivePage, type LiveQuery, type QueryOptions } from '@we/query';

import { type EntityClass, getEntity } from './entityRegistry';
import { boundLivePool } from './livePoolBinding';
import { withPredictions } from './predictions/live';
import { boundPredictions, type Predictions } from './predictions/registry';

/**
 * Each implementation's reads as a store makes them: every live read through the backend's pool
 * (`bindLivePool`), so a store asking what a template's `$query` asks shares its one subscription;
 * this agent's pending writes laid over them (`bindPredictions`), so a store reading `Signal.query(…)`
 * sees a reaction pressed a moment ago, as a template does; and, in a development build, a live
 * view's rows frozen as they are handed out, since they are every reader's rows (`frozenInDev`).
 * With neither a pool nor predictions bound, the class's reads as they are. See `predictions/`.
 *
 * Made once per set of predictions, pool and class, so a lookup answers with the same object.
 */
const NONE = {};
const made = new WeakMap<object, WeakMap<object, WeakMap<object, object>>>();
const PREDICTED_READS = new Set<PropertyKey>(['query', 'findAll', 'findOne']);
function predictedOf(cls: EntityClass, name: string): object {
  const predictions = boundPredictions();
  const pool = boundLivePool();
  if (!predictions && !pool) return cls;
  let byPool = made.get(predictions ?? NONE);
  if (!byPool) made.set(predictions ?? NONE, (byPool = new WeakMap()));
  let byClass = byPool.get(pool ?? NONE);
  if (!byClass) byPool.set(pool ?? NONE, (byClass = new WeakMap()));
  let found = byClass.get(cls);
  if (!found) byClass.set(cls, (found = storeReads(cls, name, predictions, pool)));
  return found;
}

/** Whether a read answered with a live query — a fake in a test may not. */
const isLive = (value: unknown): value is LiveQuery<LivePage<unknown>> =>
  !!value &&
  typeof (value as LiveQuery<unknown>).subscribe === 'function' &&
  typeof (value as LiveQuery<unknown>).getSnapshot === 'function' &&
  typeof (value as { first?: { then?: unknown } }).first?.then === 'function';

function storeReads(cls: EntityClass, name: string, predictions: Predictions | null, pool: LivePool | null): object {
  const pooled = pool ? pooledReads(pool, cls, [name]) : cls;
  const read = predictions ? withPredictions(predictions, pooled, [name]) : pooled;
  const query = (dataset: unknown, options: QueryOptions, ...rest: unknown[]) => {
    const answer = (read as unknown as { query: (...args: unknown[]) => unknown }).query(dataset, options, ...rest);
    return isLive(answer) ? frozenInDev(answer) : answer;
  };
  return new Proxy(read, {
    get: (target, property, receiver) =>
      property === 'query' ? query : (Reflect.get(target, property, receiver) as unknown),
  });
}

/**
 * A stand-in for the entity named `name`. Typed as the implementation's own class so statics,
 * instance types and relation helpers all carry through:
 *
 * ```ts
 * export type Space = SpaceClass;                        // instance type
 * export const Space = defineEntity('Space') as typeof SpaceClass;
 * ```
 */
export function defineEntity(name: string): EntityClass {
  const resolve = (): EntityClass => {
    try {
      return getEntity(name);
    } catch {
      throw new Error(
        `Entity "${name}" has no implementation registered. A backend supplies these when it ` +
          `connects (see BackendConnector.initialize → ports). This usually means the entity was ` +
          `used before boot completed, or the connector never registered its models.`,
      );
    }
  };

  // `function(){}` as the target: `apply`/`construct` stay available, so `new Space(...)` and any
  // callable use forward too rather than throwing an unrelated proxy error.
  return new Proxy(function entityStandIn() {} as unknown as EntityClass, {
    get: (_target, prop, receiver): unknown =>
      PREDICTED_READS.has(prop)
        ? Reflect.get(predictedOf(resolve(), name), prop, receiver)
        : Reflect.get(resolve() as object, prop, receiver),
    set: (_target, prop, value) => Reflect.set(resolve() as object, prop, value),
    has: (_target, prop) => Reflect.has(resolve() as object, prop),
    ownKeys: () => Reflect.ownKeys(resolve() as object),
    getOwnPropertyDescriptor: (_target, prop) => {
      const descriptor = Reflect.getOwnPropertyDescriptor(resolve() as object, prop);
      // Proxy invariants require reported own properties to be configurable when the target
      // (an empty function) has no matching own property.
      return descriptor ? { ...descriptor, configurable: true } : undefined;
    },
    getPrototypeOf: () => Reflect.getPrototypeOf(resolve() as object),
    construct: (_target, args) => Reflect.construct(resolve() as unknown as new () => object, args) as object,
    apply: (_target, thisArg, args) =>
      Reflect.apply(resolve() as unknown as (...a: unknown[]) => unknown, thisArg, args),
  });
}
