/**
 * Who a spoken name is: the members of the space an agent relation can hold, found by name.
 *
 * ## Why the host does it
 *
 * A relation declared `target: ''` holds agents by DID (`WeNode.participants`, a bundle's `owners`).
 * The model that reads a conversation is never given the members' DIDs — the executor takes turns of
 * `{ speaker, text }` and nothing else — so what it can stage for "Alice will do it" is the name it
 * heard, and a name stored where a DID belongs reads back as nobody. The names are resolved here, when
 * a person keeps the suggestion, against the members the host knows; the staged names are dropped and
 * the DIDs written in their place.
 *
 * (The other way is to hand the model the roster with the turns, so it answers in DIDs. That needs the
 * executor to carry a field the one-shot request does not have today, and it puts every member's DID
 * in every prompt; a model that miscopies one writes a stranger. The host's exact match cannot.)
 *
 * ## What counts as a match
 *
 * The whole name or the first name of exactly one human member, ignoring case. A bot is never one;
 * two members answering to the same name are nobody; a name that matches no member is dropped. A
 * wrong person on a record is worse than an empty one, and an empty one is one press to fill in.
 */
import type { DatasetHandle, EntityManifestEntry, InterpretationPort } from '@we/backend-shared';

/** A member, as the host knows them: `kind` is `bot` where a profile says the agent is a program. */
export interface Person {
  did: string;
  name?: string;
  firstName?: string;
  kind?: string;
}

const norm = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();

/** The one human member a name stands for, or `null` for none or more than one. */
export function resolveMember(said: string, people: readonly Person[]): string | null {
  const wanted = norm(said);
  if (!wanted) return null;
  const humans = people.filter((p) => p.kind !== 'bot');
  const named = (name: string) => norm(name) === wanted || norm(name).split(' ')[0] === wanted;
  // A DID the model copied from the transcript is a member exactly when it is one.
  const byDid = humans.filter((p) => p.did === said.trim());
  if (byDid.length === 1) return byDid[0].did;
  const found = humans.filter((p) => named(p.name ?? '') || (p.firstName ? named(p.firstName) : false));
  const dids = [...new Set(found.map((p) => p.did))];
  return dids.length === 1 ? dids[0] : null;
}

/** What a staged value of an agent relation says, as members' DIDs: each once, the unresolved dropped. */
export function resolveAgents(value: unknown, people: readonly Person[]): string[] {
  const said = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  const dids: string[] = [];
  for (const entry of said) {
    if (typeof entry !== 'string') continue;
    const did = resolveMember(entry, people);
    if (did && !dids.includes(did)) dids.push(did);
  }
  return dids;
}

/**
 * The relations of an entity that hold agents: a many-valued relation naming no class and not read as
 * whatever it points at, which is how `target: ''` with `polymorphic: false` is declared. The entry
 * says `polymorphic: false` only for that declaration: a URI property of a shape read back from storage
 * (a foreign `url`, one or many) never does, so it keeps what was staged.
 */
export function agentRelationsOf(entries: readonly EntityManifestEntry[], entity: string): string[] {
  const entry = entries.find((e) => e.name === entity);
  return (entry?.properties ?? [])
    .filter((p) => p.type === 'uri' && p.isCollection && !p.relatedEntity && p.polymorphic === false && !p.reverse)
    .map((p) => p.name);
}

export interface AgentRelationDeps {
  /** The members of this dataset, or `null` where the host cannot read them (it is not the space on screen). */
  people: (dataset: DatasetHandle) => Person[] | null;
  /** The declared entities of this dataset. */
  entities: (dataset: DatasetHandle) => readonly EntityManifestEntry[];
  /** Put these DIDs on a record's relation, leaving what it holds. Throws where the record is gone. */
  add: (dataset: DatasetHandle, entity: string, id: string, relation: string, dids: string[]) => Promise<void>;
}

/** What the record's entity class does for an addition: read the record, and link one more member. */
interface RelationHolder {
  findOne(dataset: DatasetHandle, query: { where: { id: string } }): Promise<Record<string, unknown> | null>;
  addRelation(dataset: DatasetHandle, id: string, relation: string, target: string): Promise<unknown>;
}

/**
 * Link these DIDs onto a record's relation, each one as its own link and only those it does not hold.
 * A link is added, never the whole list written back, so a member another write put there between the
 * read and this write stays. Throws where the record is gone.
 */
export async function addAgents(
  holder: RelationHolder,
  dataset: DatasetHandle,
  id: string,
  relation: string,
  dids: readonly string[],
): Promise<void> {
  const record = await holder.findOne(dataset, { where: { id } });
  if (!record) throw new Error(`${id} is gone: its people were not written.`);
  const held = Array.isArray(record[relation]) ? (record[relation] as string[]) : [];
  for (const did of new Set(dids)) if (!held.includes(did)) await holder.addRelation(dataset, id, relation, did);
}

export interface SettledPeople {
  /** The suggestion was about nothing but these relations: there is nothing left to keep. */
  only: boolean;
  /** Write the resolved DIDs, once the rest has been kept. */
  after: () => Promise<void>;
}

/**
 * Settle the agent relations of a staged suggestion before it is kept: the names the model staged are
 * dropped from it and the members they stand for are written after. Answers `undefined` for a
 * suggestion with no agent relation in what is being kept.
 *
 * A record the suggestion would *make* does not exist until it is kept, so its people are written once
 * the whole of it is; keeping only one of its relations alone drops the names and writes nobody.
 */
export async function settleNamedPeople(
  dataset: DatasetHandle,
  id: string,
  property: string | undefined,
  port: Pick<InterpretationPort, 'proposals' | 'reject'>,
  deps: AgentRelationDeps,
): Promise<SettledPeople | undefined> {
  const proposal = (await port.proposals(dataset)).find((p) => p.id === id);
  if (!proposal?.entity) return undefined;
  const entity = proposal.entity;
  const relations = agentRelationsOf(deps.entities(dataset), entity).filter(
    (name) => name in proposal.values && (property === undefined || property === name),
  );
  if (!relations.length) return undefined;

  // The roster is the suggestion's own space's. Where the host cannot read it, nothing is dropped: a
  // name settled against another space's members could put the wrong person on this record.
  const people = deps.people(dataset);
  if (!people) throw new Error('The members of this suggestion’s space are not on screen: open that space to keep it.');
  // Only a relation this call took off the suggestion is written: a `false` is somebody else's settlement.
  const resolved: (readonly [string, string[]])[] = [];
  for (const name of relations)
    if (await port.reject(dataset, id, name)) resolved.push([name, resolveAgents(proposal.values[name], people)]);
  if (!resolved.length) return undefined;

  return {
    only: property !== undefined || Object.keys(proposal.values).every((name) => relations.includes(name)),
    after: async () => {
      if (proposal.kind === 'create' && property !== undefined) return;
      for (const [name, dids] of resolved) if (dids.length) await deps.add(dataset, entity, id, name, dids);
    },
  };
}
