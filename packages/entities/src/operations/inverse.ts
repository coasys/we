/**
 * What undoes an operation's run, recorded by the runner as it writes.
 *
 * An undo on shared data is a new forward write, guarded by what the writer left: "put the card back
 * where it was, if it is still where I moved it". Only the runner can say what that is, because only
 * the runner reads each record before it writes it — so the runner records it, and a host replays it
 * (`revertInverse`). An operation's author writes nothing for it, except where a create or a delete
 * can be undone at all: `inverse` on the step says so, and the leaf rule below says where it may.
 *
 * ## The shapes
 *
 * One {@link InverseGroup} per invocation, its writes in the reverse of the order they were made, each
 * carrying what it expects to find:
 *
 * - `set` undoes an update: `expect` is the fields as written, `fields` what each held before;
 * - `remove` undoes a create made with `inverse: true`, expecting the fields as made;
 * - `make` undoes a delete made with `inverse`, from the fields the step named;
 * - `link` / `unlink` undo the other, `relate` undoes a whole relation set.
 *
 * A value no record holds — absent, `''` or `null` — is recorded as `null`, which a write takes as
 * "no value". Anything else is recorded as the backend stored it, so a guard compares raw values with
 * raw values and nothing is normalised on the way.
 */
import type { EntitySchema, OperationDefinition, OperationStep, RelationSchema } from '@we/backend-shared';

import { stepParts } from './values';

export type InverseFields = Record<string, unknown>;

export type GuardedWrite =
  | { set: { entity: string; id: string; expect: InverseFields; fields: InverseFields } }
  | {
      remove: {
        entity: string;
        id: string;
        expect: InverseFields;
        parent?: { id: string; relation: string; entity?: string };
      };
    }
  | {
      make: {
        entity: string;
        /** The id the record had: a record made again has a new one, which a replay answers with. */
        id?: string;
        fields: InverseFields;
        parent?: { id: string; relation: string; entity?: string };
        unless?: Record<string, unknown>;
      };
    }
  | { link: { entity: string; id: string; relation: string; target: string } }
  | { unlink: { entity: string; id: string; relation: string; target: string } }
  | { relate: { entity: string; id: string; relation: string; expect: string[]; targets: string[] } };

/** The writes that undo one invocation, all or nothing. */
export interface InverseGroup {
  writes: GuardedWrite[];
}

/** What undoes a run: its groups, or null when the run cannot be undone. */
export type Inverse = { groups: InverseGroup[] } | null;

/**
 * The most a delete's kept fields may weigh, as JSON. Past it the run records no inverse at all: an
 * undo stack holding a record's whole body is a copy of it nobody asked for. The delete still runs.
 */
export const INVERSE_FIELD_BUDGET = 16 * 1024;

/** No value, `''` and `null` are one value to a record: none. */
export function inverseValue(value: unknown): unknown {
  if (value === undefined || value === null || value === '') return null;
  if (Array.isArray(value))
    return (value as unknown[]).map((entry): unknown =>
      entry && typeof entry === 'object' && typeof (entry as { id?: unknown }).id === 'string'
        ? (entry as { id: string }).id
        : entry,
    );
  return value;
}

/**
 * Whether a stored value is the one recorded: equal raw values, with no value, `''` and `null` one,
 * lists compared entry by entry (a record by its id), and objects key by key.
 */
export function sameInverseValue(stored: unknown, recorded: unknown): boolean {
  const a = inverseValue(stored);
  const b = inverseValue(recorded);
  if (a === null || b === null) return a === b;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((entry, i) => sameInverseValue(entry, b[i]));
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every((key) =>
      sameInverseValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    );
  }
  return a === b;
}

/**
 * What one run is recording. Writes go in as they are made; the group comes out with them reversed.
 * `spoil` marks the run as one nothing can undo.
 */
export class InverseRecorder {
  private writes: GuardedWrite[] = [];
  private spoiled = false;
  /** Index of the `set` recorded for each record this run edited, so a second edit keeps the first's before. */
  private sets = new Map<string, number>();
  /** Records this run made with an inverse: an edit of one after is covered by its `remove`. */
  private made = new Map<string, number>();

  spoil(): void {
    this.spoiled = true;
  }

  created(
    entity: string,
    id: string,
    fields: InverseFields,
    parent?: { id: string; relation: string; entity?: string },
  ): void {
    this.made.set(id, this.writes.length);
    this.writes.push({ remove: { entity, id, expect: plain(fields), ...(parent ? { parent } : {}) } });
  }

  updated(entity: string, id: string, before: InverseFields, written: InverseFields): void {
    const made = this.made.get(id);
    if (made !== undefined) {
      // The undo deletes the record, so it expects the record as it now stands.
      const remove = this.writes[made] as { remove: { expect: InverseFields } };
      Object.assign(remove.remove.expect, plain(written));
      return;
    }
    const at = this.sets.get(id);
    if (at !== undefined) {
      const set = (this.writes[at] as { set: { expect: InverseFields; fields: InverseFields } }).set;
      for (const [field, value] of Object.entries(written)) {
        if (!(field in set.fields)) set.fields[field] = inverseValue(before[field]);
        set.expect[field] = inverseValue(value);
      }
      return;
    }
    this.sets.set(id, this.writes.length);
    this.writes.push({
      set: {
        entity,
        id,
        expect: plain(written),
        fields: Object.fromEntries(Object.keys(written).map((field) => [field, inverseValue(before[field])])),
      },
    });
  }

  /** Keep what makes a deleted record again; false when its fields are over the budget and nothing was kept. */
  deleted(
    entity: string,
    id: string,
    fields: InverseFields,
    parent?: { id: string; relation: string; entity?: string },
    unless?: Record<string, unknown>,
  ): boolean {
    const kept = plain(fields);
    if (JSON.stringify(kept).length > INVERSE_FIELD_BUDGET) {
      this.spoil();
      return false;
    }
    this.writes.push({
      make: { entity, id, fields: kept, ...(parent ? { parent } : {}), ...(unless ? { unless } : {}) },
    });
    return true;
  }

  linked(entity: string, id: string, relation: string, target: string): void {
    this.writes.push({ unlink: { entity, id, relation, target } });
  }

  unlinked(entity: string, id: string, relation: string, target: string): void {
    this.writes.push({ link: { entity, id, relation, target } });
  }

  related(entity: string, id: string, relation: string, before: string[], written: string[]): void {
    this.writes.push({ relate: { entity, id, relation, expect: [...written], targets: [...before] } });
  }

  /** The run's inverse: its writes as one group, last first — or null when it cannot be undone. */
  result(): Inverse {
    if (this.spoiled) return null;
    return { groups: [{ writes: [...this.writes].reverse() }] };
  }
}

function plain(fields: InverseFields): InverseFields {
  return Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, inverseValue(value)]));
}

// ── The leaf rule ─────────────────────────────────────────────────────────────

/** Entity schemas by name, as whoever judges the rule has them. */
export type EntitiesInView = Record<string, EntitySchema>;

/** An entity's relations, inherited ones included. */
function relationsOf(entities: EntitiesInView, name: string, seen = new Set<string>()): Record<string, RelationSchema> {
  const schema = entities[name];
  if (!schema || seen.has(name)) return {};
  seen.add(name);
  return { ...(schema.extends ? relationsOf(entities, schema.extends, seen) : {}), ...schema.relations };
}

/** Whether `name` is `base` or descends from it. */
function isA(entities: EntitiesInView, name: string, base: string): boolean {
  const seen = new Set<string>();
  for (let at: string | undefined = name; at && !seen.has(at); at = entities[at]?.extends) {
    if (at === base) return true;
    seen.add(at);
  }
  return false;
}

/**
 * Why `entity` is not a leaf, or undefined when it is one: it holds nothing (no to-many relation of
 * its own), no relation of any entity in view names it or a base of it as its target, and no create
 * in view is made under one of its records. Only a leaf can be deleted and made again by an undo
 * without leaving something that pointed at it pointing at nothing.
 *
 * A relation with no target names no entity, and does not count: that is how a record refers to one
 * of any type, which the leaf's own fields do and nothing typed does to it.
 */
export function notLeafReason(
  entity: string,
  entities: EntitiesInView,
  operations: Iterable<OperationDefinition> = [],
): string | undefined {
  for (const [relation, schema] of Object.entries(relationsOf(entities, entity)))
    if (schema.cardinality === 'many') return `${entity} holds records through "${relation}"`;
  for (const [name, schema] of Object.entries(entities))
    for (const [relation, rel] of Object.entries(schema.relations ?? {}))
      if (rel.target && isA(entities, entity, rel.target)) return `${name}.${relation} points at ${rel.target}`;
  for (const op of operations)
    if (parentedUnder(op.steps, entities, entity)) return `a record is made under a ${entity}`;
  return undefined;
}

function parentedUnder(steps: readonly OperationStep[], entities: EntitiesInView, entity: string): boolean {
  for (const step of steps) {
    const { verb, body } = stepParts(step);
    if (verb === 'create') {
      const parent = body.parent as { entity?: string } | undefined;
      if (parent?.entity && isA(entities, entity, parent.entity)) return true;
    }
    if (verb === 'forEach' && parentedUnder(body.steps as OperationStep[], entities, entity)) return true;
  }
  return false;
}

/**
 * One inverse for two runs made one after the other, `later` after `earlier`, as one act: a single
 * group whose replay undoes both. Where both edited a record, one `set` keeps the earlier run's
 * before-values and the later run's written values; where the earlier made a record the later
 * edited, its `remove` expects the record as the later left it and the later's `set` goes. Null
 * when either is null: an act part of which cannot be undone cannot be undone whole.
 */
export function coalesceInverse(earlier: Inverse, later: Inverse): Inverse {
  if (!earlier || !later) return null;
  // Replay order: the later run's writes first, then the earlier's.
  const writes = [...[...later.groups].reverse(), ...[...earlier.groups].reverse()].flatMap((group) =>
    group.writes.map((write) => structuredClone(write)),
  );
  const out: (GuardedWrite | null)[] = [];
  const setAt = new Map<string, number>();
  for (const write of writes) {
    if ('set' in write) {
      const at = setAt.get(write.set.id);
      if (at !== undefined) {
        const kept = (out[at] as { set: { expect: InverseFields; fields: InverseFields } }).set;
        // The earlier edit's before-values win; the later's written values win.
        for (const [field, value] of Object.entries(write.set.expect))
          if (!(field in kept.expect)) kept.expect[field] = value;
        Object.assign(kept.fields, write.set.fields);
        continue;
      }
      setAt.set(write.set.id, out.length);
    } else if ('remove' in write) {
      const at = setAt.get(write.remove.id);
      if (at !== undefined) {
        // The record the earlier run made: deleting it undoes the later edit too.
        const later = (out[at] as { set: { expect: InverseFields } }).set;
        write.remove.expect = { ...write.remove.expect, ...later.expect };
        out[at] = null;
      }
    }
    out.push(write);
  }
  return { groups: [{ writes: out.filter((write): write is GuardedWrite => write !== null) }] };
}
