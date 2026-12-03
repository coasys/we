/**
 * Containment, stored the way AD4M stores it.
 *
 * The rest of WE names containment as `CONTAINMENT_PREDICATE` — the backend-neutral key the manifest
 * declares and `schemas.entries` reports. Callers name it by relation (`{ id, relation: 'children' }`).
 * On this backend that relation is AD4M's own `ad4m://has_child`, so a container written here is a
 * container to anything else reading the perspective, and the executor's native containment
 * (ancestor wake-ups, declared roles) applies to it without a mapping triple.
 *
 * The neutral key is translated at the boundary, through this file and nowhere else: the decorators
 * the manifest compiles to, `relationPredicates.ts` (which every relation-named reference resolves
 * through, so `parent: { relation: 'children' }` lands on `has_child`), and a `parent` scope that
 * arrives already naming a predicate. The translation is idempotent, so a predicate that already
 * has the AD4M spelling — a foreign shape's relation, say — passes through unchanged.
 */
import type { Ad4mModel } from '@coasys/ad4m';
import { CONTAINMENT_PREDICATE } from '@we/backend-shared';

/** AD4M's containment predicate — what `CONTAINMENT_PREDICATE` is stored as on this backend. */
export const AD4M_CONTAINMENT_PREDICATE = 'ad4m://has_child';

/** A predicate in the form this backend stores it: containment becomes `has_child`, anything else is untouched. */
export function toAd4mPredicate(predicate: string): string;
export function toAd4mPredicate(predicate: string | undefined): string | undefined;
export function toAd4mPredicate(predicate: string | undefined): string | undefined {
  return predicate === CONTAINMENT_PREDICATE ? AD4M_CONTAINMENT_PREDICATE : predicate;
}

/**
 * An anchor (`{ id, predicate }`, or the traverse form's `{ ids, predicate, … }`) with its predicate
 * in this backend's terms. The model form, which names a relation instead of a predicate, carries
 * nothing to translate — the relation's decorator already says `has_child`.
 */
export function toAd4mScope<T>(scope: T): T {
  if (!scope || typeof scope !== 'object' || !('predicate' in scope)) return scope;
  const predicate = (scope as { predicate?: unknown }).predicate;
  if (typeof predicate !== 'string') return scope;
  const translated = toAd4mPredicate(predicate);
  return translated === predicate ? scope : { ...scope, predicate: translated };
}

/** `options.parent` translated, leaving the rest of the object as it was. */
function withAd4mParent<O>(options: O): O {
  if (!options || typeof options !== 'object' || !('parent' in options)) return options;
  const parent = (options as { parent?: unknown }).parent;
  const translated = toAd4mScope(parent);
  return translated === parent ? options : { ...options, parent: translated };
}

const INSTALLED = Symbol.for('we.ad4m.containmentPredicate');

/**
 * Make `create` accept the neutral containment key in its `parent`.
 *
 * Callers reach the model statics directly, through `@we/entities`' class proxy, so the translation
 * has to be on the static. Patched once on `Ad4mModel`, it reaches every class that extends it:
 * generated, compiled from the manifest, or built from a foreign shape. A read does not need it: the
 * SPARQL reader translates the parent itself.
 */
export function installContainmentPredicate(Model: typeof Ad4mModel): void {
  const statics = Model as unknown as Record<string | symbol, unknown>;
  if (statics[INSTALLED]) return;
  statics[INSTALLED] = true;

  const create = statics.create as (...a: unknown[]) => unknown;
  statics.create = function (this: unknown, perspective: unknown, data: unknown, options?: unknown) {
    return create.call(this, perspective, data, withAd4mParent(options));
  };
}
