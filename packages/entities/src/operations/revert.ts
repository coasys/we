/**
 * Replaying an inverse: the undo of a run, as new forward writes, all or nothing.
 *
 * Host code rather than a declared operation, and never on a template's surface. An operation's `find`
 * names its entity literally, so no declared operation could read "the record this inverse names";
 * and the replay's deletes are judged by its guards, not by a confirmation, which only holds while
 * nobody but the host can hand it an inverse.
 *
 * Every write goes through the same entity statics the runner uses, inside one transaction, so the
 * backend's write check judges each one as it would the same write made by hand. What this adds is
 * the guards: before anything is written, every write in the inverse is checked against what is there
 * now — the fields an update left, a record made still as it was made and holding nothing, a relation
 * as the run left it — and if any does not hold, nothing is written. Half an undo is worse than none:
 * a tree move whose ranks went back without its link reads as a different tree.
 *
 * The guards are checked in the order the writes run, each against what is committed with the earlier
 * writes of this replay laid over it, so an inverse whose later write depends on an earlier one (two
 * coalesced edits of one record) is judged as it will land.
 */
import { getEntityForDataset, runEntityTransaction } from '../entityRegistry';
import { preconditionError, staticError } from './errors';
import { deriveRecordId } from './ids';
import { type GuardedWrite, type Inverse, type InverseFields, sameInverseValue } from './inverse';
import { registeredEntities } from './registry';
import type { OperationView } from './run';
import { PROTECTED_ENTITIES } from './values';

export interface RevertOptions {
  dataset: unknown;
  /** Who the replay writes as: the agent whose act it undoes, and the only one who may. */
  invoker: string;
  /** What a record the replay makes again derives its id from. A fresh UUID unless given. */
  invocationId?: string;
  /** The pressing caller's judgement of each entity the replay writes; one it refuses refuses the whole replay. */
  admitChosen?: (entity: string) => boolean;
  /** Read and write through this in place of the backend, as a speculative run does. */
  view?: OperationView;
}

/** What a replay did. */
export type RevertResult =
  | {
      applied: true;
      /** What undoes the replay, for a redo: guarded by what the replay left. */
      inverse: NonNullable<Inverse>;
      /** Records made again, by the id each had to the id it has now. */
      ids: Record<string, string>;
    }
  | {
      applied: false;
      /** Why not, in words for a log. */
      reason: string;
    };

interface Instance {
  id: string;
  save(batch?: string): Promise<unknown>;
  delete(batch?: string): Promise<unknown>;
  [field: string]: unknown;
}

interface Statics {
  findAll(dataset: unknown, query?: Record<string, unknown>): Promise<Instance[]>;
  findOne(dataset: unknown, query?: Record<string, unknown>): Promise<Instance | null>;
  create(dataset: unknown, data: Record<string, unknown>, options?: Record<string, unknown>): Promise<Instance>;
  addRelation(dataset: unknown, id: string, relation: string, target: string, batch?: string): Promise<void>;
  removeRelation(dataset: unknown, id: string, relation: string, target: string, batch?: string): Promise<void>;
  setRelation(
    dataset: unknown,
    id: string,
    relation: string,
    targets: readonly string[],
    batch?: string,
  ): Promise<void>;
}

/** A record as this replay has left it so far: gone, or its fields and relations over what is committed. */
interface Overlay {
  gone?: boolean;
  fields: Record<string, unknown>;
}

/** Not holding: the reason a guard gives. */
class Disturbed extends Error {}

const idsOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value
        .map((entry) => (typeof entry === 'string' ? entry : (entry as { id?: unknown } | null)?.id))
        .filter((id): id is string => typeof id === 'string')
    : [];

const sameMembers = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().every((id, i) => id === [...b].sort()[i]);

/** The entity a write names. */
const entityOf = (write: GuardedWrite): string => (Object.values(write)[0] as { entity: string }).entity;

/**
 * Replay `inverse`: its groups last first, each group's writes in order, every guard checked before
 * anything is written. Answers whether it applied, and if so what undoes it in turn and the ids of
 * the records it made again. Fails (an `OperationError`) only for what pressing again cannot fix: an
 * entity the caller may not write, or a write the backend refused.
 */
export async function revertInverse(inverse: Inverse, options: RevertOptions): Promise<RevertResult> {
  if (!inverse || !inverse.groups.length) return { applied: false, reason: 'there is nothing to undo' };
  const writes = [...inverse.groups].reverse().flatMap((group) => group.writes);
  for (const write of writes) {
    const entity = entityOf(write);
    if (PROTECTED_ENTITIES.has(entity)) throw staticError('protectedEntity', `An undo may not write ${entity}`);
    if (options.admitChosen && !options.admitChosen(entity))
      throw staticError('notGranted', `The caller may not write ${entity}`);
  }
  const invocationId = options.invocationId ?? crypto.randomUUID();
  const statics = (entity: string): Statics => {
    const found = (
      options.view ? options.view.entity(entity, options.dataset) : getEntityForDataset(entity, options.dataset)
    ) as Statics | undefined;
    if (!found) throw staticError('unknownEntity', `No entity "${entity}" is registered for this dataset`);
    return found;
  };
  const transaction = <R>(fn: (tx: { batchId?: string }) => Promise<R>) =>
    options.view ? options.view.transaction(options.dataset, fn) : runEntityTransaction(options.dataset, fn);

  return transaction(async ({ batchId }) => {
    const overlay = new Map<string, Overlay>();
    const instances = new Map<string, Instance>();
    const ids: Record<string, string> = {};
    const made = new Map<number, string>();

    /** A record as committed with this replay's writes laid over it, or null when there is none. */
    const read = async (entity: string, id: string): Promise<Record<string, unknown> | null> => {
      const over = overlay.get(id);
      if (over?.gone) return null;
      let instance = instances.get(id);
      if (!instance && !over) {
        instance = (await statics(entity).findOne(options.dataset, { where: { id } })) ?? undefined;
        if (instance) instances.set(id, instance);
      }
      if (!instance && !over) return null;
      return { ...(instance ?? {}), ...(over?.fields ?? {}) };
    };
    const lay = (id: string, fields: Record<string, unknown>, gone = false) => {
      const over = overlay.get(id) ?? { fields: {} };
      Object.assign(over.fields, fields);
      if (gone) over.gone = true;
      else delete over.gone;
      overlay.set(id, over);
    };
    const expectFields = (record: Record<string, unknown>, expect: InverseFields, what: string) => {
      for (const [field, value] of Object.entries(expect))
        if (!sameInverseValue(record[field], value)) throw new Disturbed(`${what}: "${field}" has changed since`);
    };

    try {
      // The guards, in order, against what is there with the earlier writes laid over it.
      for (const [index, write] of writes.entries()) {
        if ('set' in write) {
          const { entity, id, expect, fields } = write.set;
          const record = await read(entity, id);
          if (!record) throw new Disturbed(`${entity} ${id} is gone`);
          expectFields(record, expect, `${entity} ${id}`);
          lay(id, fields);
        } else if ('remove' in write) {
          const { entity, id, expect } = write.remove;
          const record = await read(entity, id);
          if (!record) throw new Disturbed(`${entity} ${id} is gone already`);
          expectFields(record, expect, `${entity} ${id}`);
          await nothingHeldOrPointing(entity, id, record);
          lay(id, {}, true);
        } else if ('make' in write) {
          const { entity, fields, parent, unless } = write.make;
          if (unless) {
            const query: Record<string, unknown> = { where: unless, limit: 1 };
            if (parent)
              query.parent = {
                id: parent.id,
                relation: parent.relation,
                ...(parent.entity ? { entity: parent.entity } : {}),
              };
            const back = await statics(entity).findAll(options.dataset, query);
            if (back.some((row) => !overlay.get(row.id)?.gone))
              throw new Disturbed(`a ${entity} like the one taken away is back already`);
          }
          const id = await deriveRecordId(invocationId, [String(index)]);
          made.set(index, id);
          if (write.make.id) ids[write.make.id] = id;
          lay(id, { ...fields });
        } else if ('link' in write || 'unlink' in write) {
          const adding = 'link' in write;
          const { entity, id, relation, target } = adding ? write.link : write.unlink;
          const record = await read(entity, id);
          if (!record) throw new Disturbed(`${entity} ${id} is gone`);
          const members = idsOf(record[relation]);
          // The forward write is undone only where it still stands as it left it.
          if (adding === members.includes(target)) throw new Disturbed(`${entity} ${id}.${relation} has changed since`);
          lay(id, { [relation]: adding ? [...members, target] : members.filter((m) => m !== target) });
        } else {
          const { entity, id, relation, expect, targets } = write.relate;
          const record = await read(entity, id);
          if (!record) throw new Disturbed(`${entity} ${id} is gone`);
          if (!sameMembers(idsOf(record[relation]), expect))
            throw new Disturbed(`${entity} ${id}.${relation} has changed since`);
          lay(id, { [relation]: [...targets] });
        }
      }
    } catch (error) {
      if (error instanceof Disturbed) return { applied: false as const, reason: error.message };
      throw error;
    }

    // Every guard held: the writes, and what undoes each of them in turn.
    const redo: GuardedWrite[] = [];
    for (const [index, write] of writes.entries()) {
      if ('set' in write) {
        const { entity, id, expect, fields } = write.set;
        const instance = instances.get(id) ?? (await statics(entity).findOne(options.dataset, { where: { id } }));
        if (!instance) throw preconditionError('notFound', `No ${entity} ${id}`);
        Object.assign(instance, fields);
        await instance.save(batchId);
        redo.push({ set: { entity, id, expect: fields, fields: expect } });
      } else if ('remove' in write) {
        const { entity, id, expect, parent } = write.remove;
        const instance = instances.get(id) ?? (await statics(entity).findOne(options.dataset, { where: { id } }));
        if (instance) await instance.delete(batchId);
        redo.push({ make: { entity, id, fields: expect, ...(parent ? { parent } : {}) } });
      } else if ('make' in write) {
        const { entity, fields, parent } = write.make;
        const id = made.get(index)!;
        await statics(entity).create(options.dataset, fields, {
          id,
          ...(batchId ? { batchId } : {}),
          ...(parent ? { parent } : {}),
        });
        redo.push({ remove: { entity, id, expect: fields, ...(parent ? { parent } : {}) } });
      } else if ('link' in write) {
        const { entity, id, relation, target } = write.link;
        await statics(entity).addRelation(options.dataset, id, relation, target, batchId);
        redo.push({ unlink: write.link });
      } else if ('unlink' in write) {
        const { entity, id, relation, target } = write.unlink;
        await statics(entity).removeRelation(options.dataset, id, relation, target, batchId);
        redo.push({ link: write.unlink });
      } else {
        const { entity, id, relation, expect, targets } = write.relate;
        await statics(entity).setRelation(options.dataset, id, relation, targets, batchId);
        redo.push({ relate: { entity, id, relation, expect: targets, targets: expect } });
      }
    }
    return { applied: true as const, inverse: { groups: [{ writes: redo.reverse() }] }, ids };
  });

  /**
   * A record an undo deletes holds nothing and nothing points at it — not since it was made, either:
   * every to-many relation it has is empty, and no relation of any registered entity naming it as a
   * target holds it. The leaf rule makes both true when it is made; this checks they still are.
   */
  async function nothingHeldOrPointing(entity: string, id: string, record: Record<string, unknown>): Promise<void> {
    const entities = registeredEntities();
    const relationsOf = (
      name: string | undefined,
      seen = new Set<string>(),
    ): Record<string, { target: string; cardinality: string }> =>
      name && entities[name] && !seen.has(name)
        ? { ...relationsOf(entities[name].extends, seen.add(name)), ...entities[name].relations }
        : {};
    for (const [relation, rel] of Object.entries(relationsOf(entity)))
      if (rel.cardinality === 'many' && idsOf(record[relation]).length)
        throw new Disturbed(`${entity} ${id} holds something since it was made`);
    for (const [name, schema] of Object.entries(entities))
      for (const [relation, rel] of Object.entries(schema.relations ?? {})) {
        if (rel.target !== entity) continue;
        const where = rel.cardinality === 'many' ? { [relation]: { some: { id } } } : { [relation]: id };
        const holders = await statics(name).findAll(options.dataset, { where, limit: 1 });
        if (holders.length) throw new Disturbed(`${name}.${relation} points at ${entity} ${id} since it was made`);
      }
  }
}
