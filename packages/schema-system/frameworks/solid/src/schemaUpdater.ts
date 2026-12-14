import type { SchemaNode, TemplateSchema, ValidationError } from '@we/schema-shared';
import { findMutations, isLengthMutation } from '@we/schema-shared';
import { validateStructure } from '@we/schema-shared';
import { produce, SetStoreFunction } from 'solid-js/store';

export type SchemaUpdateResult = { applied: boolean; errors?: ValidationError[] };

// The result is a shallow copy of `node` with null children dropped from the same keys, so it keeps
// the caller's type.
function cleanSchemaNode<T>(node: T): T {
  if (!node || typeof node !== 'object') return node;
  const cleaned: Record<string, unknown> = { ...(node as Record<string, unknown>) };
  if (Array.isArray(cleaned.children)) {
    cleaned.children = (cleaned.children as unknown[])
      .filter((child) => child !== null && child !== undefined)
      .map(cleanSchemaNode);
  }
  if (cleaned.slots && typeof cleaned.slots === 'object') {
    cleaned.slots = Object.fromEntries(Object.entries(cleaned.slots).map(([k, v]) => [k, cleanSchemaNode(v)]));
  }
  if (Array.isArray(cleaned.routes)) {
    cleaned.routes = (cleaned.routes as unknown[]).map(cleanSchemaNode);
  }
  return cleaned as T;
}

export function updateSchema<T extends TemplateSchema | SchemaNode>(
  oldNode: T,
  newNode: T,
  setSchema: SetStoreFunction<T>,
): SchemaUpdateResult {
  // clean up schema before applying mutations
  newNode = cleanSchemaNode(newNode);

  // Validate the schema node
  const { valid, errors } = validateStructure(newNode);
  if (!valid) {
    console.error('Invalid schema node:', errors);
    return { applied: false, errors };
  }

  // Find mutations between the old and new nodes
  const mutations = findMutations(oldNode, newNode);
  if (!mutations.length) return { applied: true };

  // Separate length (truncation) mutations from normal mutations.
  // Length mutations set array.length to shrink arrays — Solid stores
  // don't shrink arrays via per-index undefined, so we apply these
  // inside produce where we can mutate .length directly.
  const normalMuts = mutations.filter((m) => !isLengthMutation(m));
  const lengthMuts = mutations.filter(isLengthMutation);

  // Apply normal mutations via produce so that object-valued replacements
  // create new reactive proxies (rather than merging into existing ones).
  // This ensures SolidJS <For> sees a reference change when a node's type
  // changes, forcing a component remount instead of reusing stale state.
  if (normalMuts.length > 0) {
    setSchema(
      produce((draft: T) => {
        for (const { path, value } of normalMuts) {
          /*
            No path: the whole tree is replaced, as `findMutations` asks of the root when its
            `$localState` or `$queries` change. Without this, `path[-1]` is undefined, and the new
            tree was written under a key named "undefined", which the next validation refused.
          */
          if (path.length === 0) {
            const whole = draft as Record<string, unknown>;
            const next = value as Record<string, unknown>;
            for (const key of Object.keys(whole)) if (!(key in next)) delete whole[key];
            Object.assign(whole, next);
            continue;
          }
          let target = draft as Record<string, unknown>;
          for (let i = 0; i < path.length - 1; i++) {
            const key = path[i];
            if (!target[key]) target[key] = typeof path[i + 1] === 'number' ? [] : {};
            target = target[key] as Record<string, unknown>;
          }
          const lastKey = path[path.length - 1];
          if (value === undefined) delete target[lastKey];
          else target[lastKey] = value;
        }
      }),
    );
  }

  // Apply array truncation mutations via produce (the only way to
  // reliably shrink arrays inside Solid stores).
  if (lengthMuts.length > 0) {
    setSchema(
      produce((draft: T) => {
        for (const { path, value } of lengthMuts) {
          let target: unknown = draft;
          // Navigate to the array (path minus the trailing 'length')
          for (let i = 0; i < path.length - 1; i++) {
            target = (target as Record<string, unknown>)[path[i]];
          }
          if (Array.isArray(target)) {
            target.length = value as number;
          }
        }
      }),
    );
  }

  return { applied: true };
}
