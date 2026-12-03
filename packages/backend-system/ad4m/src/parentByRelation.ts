/**
 * `parent: { id, relation }` on a create.
 *
 * The contract names where a record goes by the relation it joins (`ParentRef`). `Ad4mModel.create`
 * takes a predicate, or a model class that neutral code cannot hold. So `create` translates a
 * relation-named parent here, through `relationPredicates.ts`, before AD4M gets it. A parent that
 * already names a predicate passes through. A read does not need this: the SPARQL reader resolves
 * the parent itself.
 *
 * The patch is on the base class, as in `relationWrites.ts`: generated, manifest-compiled and
 * foreign-SHACL classes all extend `Ad4mModel`, so all of them take the neutral form.
 */
import type { Ad4mModel } from '@coasys/ad4m';

import { parentPredicate } from './relationPredicates';

/** Marker so a second call does nothing. The adapter can be started more than once in a process. */
const PATCHED = Symbol.for('we.ad4m.parentByRelation');

type Static = (this: unknown, ...args: unknown[]) => unknown;

/** A relation-named parent as AD4M takes one; anything else as it came. */
function translate(parent: unknown): unknown {
  const named = parent as { id?: unknown; relation?: unknown; entity?: unknown } | null | undefined;
  if (typeof named?.relation !== 'string' || typeof named.id !== 'string') return parent;
  return parentPredicate({
    id: named.id,
    relation: named.relation,
    ...(typeof named.entity === 'string' ? { entity: named.entity } : {}),
  });
}

export function installParentByRelation(model: typeof Ad4mModel): void {
  const target = model as unknown as Record<string | symbol, unknown>;
  if (target[PATCHED]) return;
  target[PATCHED] = true;
  const create = target.create as Static;
  target.create = function withNamedParent(this: unknown, perspective: unknown, data: unknown, options?: unknown) {
    const holder = options as { parent?: unknown } | undefined;
    return create.call(
      this,
      perspective,
      data,
      holder?.parent === undefined ? options : { ...holder, parent: translate(holder.parent) },
    );
  };
}
