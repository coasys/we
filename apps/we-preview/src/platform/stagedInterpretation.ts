import type { DatasetHandle, InterpretationPort, InterpretationProposal } from '@we/backend-shared';
import type { Fixture } from '@we/template-fixtures';

/** A record's statics, as far as settling a suggestion needs them. */
interface Statics {
  findOne(dataset: unknown, query: { where: { id: string } }): Promise<{ delete(): Promise<unknown> } | null>;
  update(dataset: unknown, id: string, data: Record<string, unknown>): Promise<unknown>;
}

/**
 * The suggestions a fixture says a pass left waiting (`Fixture.proposals`), served as an
 * interpretation port would serve them, so a call's review can be drawn with no model behind it.
 *
 * This host has no model, so it makes nothing: `interpret` refuses, as a backend with no model does.
 * Keeping a suggestion stops it being one; dropping it removes the record, as rejecting a whole
 * record a pass made does. A suggested change (`Fixture.changes`) writes its values when kept and is
 * forgotten when dropped. Undefined for a fixture with nothing staged, so every other fixture keeps
 * the host it had, with no interpretation at all.
 */
export function stagedInterpretation(
  fixture: Fixture,
  getEntity: (name: string, dataset: unknown) => unknown,
): InterpretationPort | undefined {
  if (!fixture.proposals?.length && !fixture.changes?.length) return undefined;
  const records = new Map((fixture.records ?? []).map((record) => [record.id, record]));
  const staged = new Set((fixture.proposals ?? []).filter((id) => records.has(id)));
  const changes = new Map((fixture.changes ?? []).filter((c) => records.has(c.id)).map((c) => [c.id, c]));
  // The conversation each came out of: whichever record names it in its `extracted` relation.
  const from = new Map<string, string>();
  for (const record of fixture.records ?? []) {
    const extracted = record.relations?.extracted;
    for (const id of Array.isArray(extracted) ? extracted : extracted ? [extracted] : []) from.set(id, record.id);
  }
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((listener) => listener());

  const settle = async (dataset: DatasetHandle, id: string, drop: boolean): Promise<boolean> => {
    const change = changes.get(id);
    if (change) {
      changes.delete(id);
      if (!drop) await (getEntity(records.get(id)!.entity, dataset) as Statics).update(dataset, id, change.values);
      changed();
      return true;
    }
    if (!staged.delete(id)) return false;
    const record = records.get(id)!;
    if (drop) {
      const found = await (getEntity(record.entity, dataset) as Statics).findOne(dataset, { where: { id } });
      await found?.delete();
    }
    changed();
    return true;
  };

  return {
    available: () => true,
    interpret: () => Promise.reject(new Error('interpretation: this host has no model')),
    proposals: (_dataset, scope) => {
      const about = scope?.provenance?.id ?? scope?.parent.id;
      return Promise.resolve(
        [...staged]
          .filter((id) => !about || from.get(id) === about || !from.has(id))
          .map((id): InterpretationProposal => {
            const record = records.get(id)!;
            return { id, kind: 'create', entity: record.entity, values: { ...record.fields } };
          })
          .concat(
            [...changes.values()]
              .filter((c) => !about || c.from === about)
              .map((c) => ({ id: c.id, kind: 'update', entity: records.get(c.id)!.entity, values: { ...c.values } })),
          ),
      );
    },
    accept: (dataset, id) => settle(dataset, id, false),
    reject: (dataset, id) => settle(dataset, id, true),
    onProposalsChanged: (_dataset, listener) => {
      listeners.add(listener);
      return Promise.resolve(() => void listeners.delete(listener));
    },
  };
}
