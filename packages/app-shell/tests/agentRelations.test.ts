/**
 * A relation of agents (`target: ''`): what a name the model staged becomes, and that the picker's write
 * stores the DID list and reads back as it.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import {
  type EntityManifest,
  type EntityManifestEntry,
  type InterpretationProposal,
  manifestEntries,
} from '@we/backend-shared';
import { getEntityForDataset, runOperation } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { projectManagementShapes } from '@we/template-cartridges';
import { describe, expect, it, vi } from 'vitest';

import {
  addAgents,
  type AgentRelationDeps,
  agentRelationsOf,
  type Person,
  resolveAgents,
  resolveMember,
  settleNamedPeople,
} from '../src/shared/interpretation/agentRelations';

const ALICE: Person = { did: 'did:test:alice', name: 'Alice Archer', firstName: 'Alice' };
const BOB: Person = { did: 'did:test:bob', name: 'Bob Baker', firstName: 'Bob' };
const HEX: Person = { did: 'did:test:hex', name: 'Hex', firstName: 'Hex', kind: 'bot' };
const SAM_A: Person = { did: 'did:test:sam1', name: 'Sam Smith', firstName: 'Sam' };
const SAM_B: Person = { did: 'did:test:sam2', name: 'Sam Jones', firstName: 'Sam' };
const PEOPLE = [ALICE, BOB, HEX, SAM_A, SAM_B];

describe('a spoken name is one human member', () => {
  it('"Alice will do it" is Alice, by her first name or her whole name, in any case', () => {
    expect(resolveMember('Alice', PEOPLE)).toBe(ALICE.did);
    expect(resolveMember('alice archer', PEOPLE)).toBe(ALICE.did);
    expect(resolveMember('  ALICE ', PEOPLE)).toBe(ALICE.did);
  });

  it('"Hex will do it" is nobody: a bot is never an owner', () => {
    expect(resolveMember('Hex', PEOPLE)).toBeNull();
    expect(resolveAgents(['Hex'], PEOPLE)).toEqual([]);
  });

  it('a bot’s DID copied from the transcript is refused as its name is, and a human’s is taken', () => {
    expect(resolveMember(HEX.did, PEOPLE)).toBeNull();
    expect(resolveAgents([HEX.did, BOB.did], PEOPLE)).toEqual([BOB.did]);
    expect(resolveMember(ALICE.did, PEOPLE)).toBe(ALICE.did);
  });

  it('two members called Sam are nobody; the whole name settles it', () => {
    expect(resolveMember('Sam', PEOPLE)).toBeNull();
    expect(resolveMember('Sam Jones', PEOPLE)).toBe(SAM_B.did);
  });

  it('a name nobody has, a group and an empty name are nobody', () => {
    expect(resolveMember('Zed', PEOPLE)).toBeNull();
    expect(resolveMember('everyone', PEOPLE)).toBeNull();
    expect(resolveMember('', PEOPLE)).toBeNull();
  });

  it('keeps each person once, in the order said, and a member’s own DID', () => {
    expect(resolveAgents(['Bob', 'Alice', 'bob', 'Hex', 'Zed'], PEOPLE)).toEqual([BOB.did, ALICE.did]);
    expect(resolveAgents('Alice', PEOPLE)).toEqual([ALICE.did]);
    expect(resolveAgents(ALICE.did, PEOPLE)).toEqual([ALICE.did]);
    expect(resolveAgents(undefined, PEOPLE)).toEqual([]);
  });
});

const entries: EntityManifestEntry[] = [
  ...manifestEntries(CORE_MANIFEST),
  ...projectManagementShapes.flatMap((shape) =>
    manifestEntries(shape.manifest as EntityManifest, { parents: CORE_MANIFEST }),
  ),
];

describe('which relations hold agents', () => {
  it('are the untyped, non-polymorphic ones: a work item’s owners, a goal’s assignees, a node’s participants', () => {
    expect(agentRelationsOf(entries, 'WorkItem')).toEqual(expect.arrayContaining(['owners', 'participants']));
    expect(agentRelationsOf(entries, 'StateOfAffair')).toContain('assignees');
  });

  it('are not a record relation, a polymorphic one, or a property', () => {
    const work = agentRelationsOf(entries, 'WorkItem');
    for (const other of ['partOf', 'extractedFrom', 'title', 'children']) expect(work).not.toContain(other);
  });
});

describe('a plain link is not a relation of agents', () => {
  const link = (isCollection: boolean): EntityManifestEntry[] => [
    {
      name: 'Bookmark',
      targetClass: 'x://Bookmark',
      properties: [{ name: 'url', predicate: 'x://url', type: 'uri', isCollection, required: false, writable: true }],
    },
  ];

  it('a single-valued URI property of a foreign shape keeps its staged URL on Keep', () => {
    expect(agentRelationsOf(link(false), 'Bookmark')).toEqual([]);
  });

  it('a many-valued one with no class is not either: only a relation declared not polymorphic holds agents', () => {
    expect(agentRelationsOf(link(true), 'Bookmark')).toEqual([]);
  });

  it('keeping a suggestion of many URLs keeps them all: nothing is dropped or written as people', async () => {
    const { port, deps, added, reject } = fixture({
      id: 'b1',
      kind: 'update',
      entity: 'Bookmark',
      values: { url: ['https://coasys.org', 'https://ad4m.dev'] },
    });
    deps.entities = () => link(true);
    expect(await settleNamedPeople({ id: 'ds' } as never, 'b1', undefined, port as never, deps)).toBeUndefined();
    expect(reject).not.toHaveBeenCalled();
    expect(added).toEqual([]);
  });
});

function fixture(
  proposal: InterpretationProposal,
  people: Person[] | null = PEOPLE,
  rejects: (relation?: string) => boolean = () => true,
) {
  const added: string[][] = [];
  const reject = vi.fn((_dataset: unknown, _id: string, relation?: string) => Promise.resolve(rejects(relation)));
  const port = { proposals: () => Promise.resolve([proposal]), reject };
  const deps: AgentRelationDeps = {
    people: () => people,
    entities: () => entries,
    add: (_dataset, entity, id, relation, dids) => {
      added.push([entity, id, relation, ...dids]);
      return Promise.resolve();
    },
  };
  return { port, deps, added, reject };
}

describe('keeping a suggestion that names people', () => {
  const dataset = { id: 'ds' } as never;

  it('drops the staged names and writes the members they stand for, once the rest is kept', async () => {
    const { port, deps, added, reject } = fixture({
      id: 'w1',
      kind: 'update',
      entity: 'WorkItem',
      values: { owners: ['Alice', 'Hex', 'Zed'], title: 'Ship it' },
    });
    const settled = await settleNamedPeople(dataset, 'w1', undefined, port as never, deps);
    expect(reject).toHaveBeenCalledWith(dataset, 'w1', 'owners');
    expect(settled?.only).toBe(false);
    expect(added).toEqual([]);
    await settled!.after();
    expect(added).toEqual([['WorkItem', 'w1', 'owners', ALICE.did]]);
  });

  it('writes nobody for an ambiguous name, and still drops it', async () => {
    const { port, deps, added, reject } = fixture({
      id: 'w1',
      kind: 'update',
      entity: 'WorkItem',
      values: { owners: 'Sam' },
    });
    const settled = await settleNamedPeople(dataset, 'w1', 'owners', port as never, deps);
    expect(reject).toHaveBeenCalledWith(dataset, 'w1', 'owners');
    expect(settled?.only).toBe(true);
    await settled!.after();
    expect(added).toEqual([]);
  });

  it('has nothing to settle in a suggestion without an agent relation, or for another property', async () => {
    const plain = fixture({ id: 'w1', kind: 'update', entity: 'WorkItem', values: { title: 'x' } });
    expect(await settleNamedPeople(dataset, 'w1', undefined, plain.port as never, plain.deps)).toBeUndefined();
    const named = fixture({ id: 'w1', kind: 'update', entity: 'WorkItem', values: { owners: 'Alice', title: 'x' } });
    expect(await settleNamedPeople(dataset, 'w1', 'title', named.port as never, named.deps)).toBeUndefined();
    expect(named.reject).not.toHaveBeenCalled();
  });

  it('writes nothing, and drops nothing, for a space whose members it cannot read', async () => {
    const { port, deps, added, reject } = fixture(
      { id: 'w1', kind: 'update', entity: 'WorkItem', values: { owners: 'Alice' } },
      null,
    );
    await expect(settleNamedPeople(dataset, 'w1', undefined, port as never, deps)).rejects.toThrow(/members/);
    expect(reject).not.toHaveBeenCalled();
    expect(added).toEqual([]);
  });

  it('writes no owner for a suggestion somebody else already settled', async () => {
    const { port, deps, added } = fixture(
      { id: 'w1', kind: 'update', entity: 'WorkItem', values: { owners: 'Alice' } },
      PEOPLE,
      () => false,
    );
    expect(await settleNamedPeople(dataset, 'w1', 'owners', port as never, deps)).toBeUndefined();
    expect(added).toEqual([]);
  });

  it('writes only the relations it settled itself when another was settled by somebody else', async () => {
    const { port, deps, added } = fixture(
      { id: 'w1', kind: 'update', entity: 'WorkItem', values: { owners: 'Alice', participants: 'Bob' } },
      PEOPLE,
      (relation) => relation === 'participants',
    );
    const settled = await settleNamedPeople(dataset, 'w1', undefined, port as never, deps);
    await settled!.after();
    expect(added).toEqual([['WorkItem', 'w1', 'participants', BOB.did]]);
  });

  it('does not write onto a record that does not exist until it is kept, when one relation alone is kept', async () => {
    const { port, deps, added } = fixture({
      id: 'w1',
      kind: 'create',
      entity: 'WorkItem',
      values: { owners: 'Alice', title: 'x' },
    });
    const settled = await settleNamedPeople(dataset, 'w1', 'owners', port as never, deps);
    await settled!.after();
    expect(added).toEqual([]);
  });
});

describe('the picker’s write', () => {
  it('stores the DID list through record.update and reads it back as the same DIDs', async () => {
    const ME = 'did:test:me';
    const ports = createInMemoryBackendPorts(
      { selfId: () => ME },
      { agent: { id: ME, unlocked: true }, datasets: [{ id: 'ds-pm', name: 'PM' }] },
    );
    for (const shape of projectManagementShapes)
      ports.schemas.declare(shape.manifest as EntityManifest, { moduleId: 'project-management' });
    const dataset = (await ports.lifecycle.get('ds-pm'))!.handle;
    const WorkItem = getEntityForDataset('WorkItem', dataset) as unknown as {
      create(d: unknown, data: Record<string, unknown>): Promise<{ id: string }>;
      findOne(d: unknown, q: Record<string, unknown>): Promise<{ owners?: string[] } | null>;
    };
    const made = await WorkItem.create(dataset, { title: 'Ship it' });
    const edit = (owners: string[]) =>
      runOperation(
        'core.editRecord',
        { entity: 'WorkItem', id: made.id, fields: { owners } },
        { dataset, invoker: ME },
      );
    const owners = async () => (await WorkItem.findOne(dataset, { where: { id: made.id } }))?.owners;

    await edit([ALICE.did, BOB.did]);
    expect(await owners()).toEqual([ALICE.did, BOB.did]);
    await edit([BOB.did]);
    expect(await owners()).toEqual([BOB.did]);
    await edit([]);
    expect(await owners()).toEqual([]);
  });
});

describe('adding the members a name stands for', () => {
  it('keeps a member another write put there between the read and the add', async () => {
    const ME = 'did:test:me';
    const ports = createInMemoryBackendPorts(
      { selfId: () => ME },
      { agent: { id: ME, unlocked: true }, datasets: [{ id: 'ds-pm', name: 'PM' }] },
    );
    for (const shape of projectManagementShapes)
      ports.schemas.declare(shape.manifest as EntityManifest, { moduleId: 'project-management' });
    const dataset = (await ports.lifecycle.get('ds-pm'))!.handle;
    type Item = { owners?: string[] };
    const WorkItem = getEntityForDataset('WorkItem', dataset) as unknown as {
      create(d: unknown, data: Record<string, unknown>): Promise<{ id: string }>;
      findOne(d: unknown, q: { where: { id: string } }): Promise<Item | null>;
      addRelation(d: unknown, id: string, relation: string, target: string): Promise<unknown>;
    };
    const made = await WorkItem.create(dataset, { title: 'Ship it' });
    // The read finds nobody; the picker then puts Bob on before the add lands.
    const stale = {
      findOne: async (d: never, q: { where: { id: string } }) => {
        const before = await WorkItem.findOne(d, q);
        await WorkItem.addRelation(d, made.id, 'owners', BOB.did);
        return before as Record<string, unknown> | null;
      },
      addRelation: (...args: Parameters<typeof WorkItem.addRelation>) => WorkItem.addRelation(...args),
    };
    await addAgents(stale, dataset as never, made.id, 'owners', [ALICE.did, ALICE.did]);
    const owners = (await WorkItem.findOne(dataset, { where: { id: made.id } }))?.owners ?? [];
    expect([...owners].sort()).toEqual([ALICE.did, BOB.did].sort());
  });

  it('throws where the record is gone', async () => {
    const holder = { findOne: () => Promise.resolve(null), addRelation: vi.fn() };
    await expect(addAgents(holder, {} as never, 'w9', 'owners', [ALICE.did])).rejects.toThrow(/gone/);
    expect(holder.addRelation).not.toHaveBeenCalled();
  });
});
