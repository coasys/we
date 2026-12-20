/**
 * Upgrading a dataset written before records said their type with `rdf:type`: what it finds, what it
 * writes, and what it leaves alone. The fixture is a model as that version stored it.
 */
import { SHACLShape } from '@coasys/ad4m';
import type { EntityManifest, ShapeInput } from '@we/backend-shared';
import { beforeEach, describe, expect, it } from 'vitest';

import * as entities from '../src/entities';
import { compileManifest } from '../src/manifestCompiler';
import { createAd4mShapeStore } from '../src/nativeShapes';
import { createAd4mRecordUpgradePort } from '../src/recordUpgrade';
import fixture from './fixtures/shapeBeforeRdfTypes.json';

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const SIGHTING = 'we://shape/test/Sighting';
type Data = { source: string; predicate?: string; target: string };
type Stored = { data: Data; author: string; timestamp: string; status: string };
type Shaped = { generateSHACL: () => { shape: SHACLShape } };

/** The core types a model relates to, resolved as the app resolves them. */
const entityNamed = (name: string) => (entities as Record<string, unknown>)[name] as never;

const pairOf = (l: Data) => `${l.source} ${l.predicate} ${l.target}`;

function setup() {
  let links: Stored[] = [];
  const registered = new Map<string, SHACLShape>();
  const writes: { size: number; status: string }[] = [];
  const put = (data: Data, author = 'did:key:ana', timestamp = '2026-11-01T10:00:00.000Z', status = 'shared') =>
    links.push({ data, author, timestamp, status });
  const perspective = {
    uuid: 'space',
    shapes: async () =>
      [...registered.values()].map((shape) => ({ name: '', shape: SHACLShape.fromJSON(shape.toJSON()), hash: '' })),
    get: async (q: { source?: string; predicate?: string }) =>
      links.filter(
        (l) => (!q.source || l.data.source === q.source) && (!q.predicate || l.data.predicate === q.predicate),
      ),
    /** The shape store's `VALUES ?s { <a> <b> } ?s ?p ?o` read: the (node, predicate) pairs on those nodes. */
    querySparql: async (query: string) => {
      const nodes = new Set([...query.matchAll(/<([^>]+)>/g)].map((m) => m[1]));
      const pairs = new Map(
        links
          .filter((l) => nodes.has(l.data.source))
          .map((l) => [`${l.data.source}\u0000${l.data.predicate}`, { s: l.data.source, p: l.data.predicate }]),
      );
      return [...pairs.values()];
    },
    addLinks: async (next: Data[], status = 'shared') => {
      writes.push({ size: next.length, status });
      for (const { source, predicate, target } of next)
        put({ source, predicate, target }, 'did:key:me', '2026-12-15T10:00:00.000Z', status);
    },
    removeLinks: async (gone: Stored[]) => {
      links = links.filter((l) => !gone.includes(l));
    },
  };
  const register = (shape: SHACLShape) => {
    const own = new Set((registered.get(shape.targetClass!)?.toLinks() ?? []).map((l) => pairOf(l as Data)));
    links = links.filter((l) => !own.has(pairOf(l.data)));
    for (const data of shape.toLinks()) put(data as Data);
    registered.set(shape.targetClass!, shape);
  };
  const deps = {
    declare: (_d: unknown, manifest: EntityManifest, opts: { moduleId: string; namespace?: string }) =>
      compileManifest(manifest, { ...opts, resolveExternal: entityNamed }),
    resolveExternal: (_d: unknown, name: string) => entityNamed(name),
    ensure: async (_d: unknown, cls: unknown) => register((cls as Shaped).generateSHACL().shape),
  };
  return {
    put,
    register,
    writes,
    all: () => links,
    dataset: perspective as never,
    store: createAd4mShapeStore(deps),
    upgrade: createAd4mRecordUpgradePort(deps),
    /** The model as the version before kept it. */
    holdOldModel() {
      const shape = SHACLShape.fromJSON(fixture.shacl as never);
      registered.set(shape.targetClass!, shape);
      for (const data of fixture.links) put(data);
    },
  };
}

const typesOf = (links: Stored[], source: string) =>
  links.filter((l) => l.data.source === source && l.data.predicate === RDF_TYPE).map((l) => l.data.target);

let t: ReturnType<typeof setup>;
beforeEach(() => {
  t = setup();
});
/** A record as the version before wrote it: its marker and one field. */
const record = (id: string, marker: string, at?: { author?: string; fieldAt?: string; status?: string }) => {
  t.put({ source: id, predicate: 'we://flag', target: marker }, undefined, undefined, at?.status);
  t.put({ source: id, predicate: 'we://title', target: 'literal:string:x' }, at?.author, at?.fieldAt, at?.status);
};

describe('records', () => {
  it('gives each the type statement a record has now, and keeps all it had', async () => {
    record('a', 'we://task_block');
    record('b', 'we://root');
    const before = [...t.all()];
    expect(await t.upgrade.run(t.dataset)).toMatchObject({ records: 2, types: 0, unknown: 0, misdated: 0 });
    expect(typesOf(t.all(), 'a')).toEqual(['we://TaskBlock']);
    expect(typesOf(t.all(), 'b')).toEqual(['we://AgentSettings']);
    expect(t.all()).toEqual(expect.arrayContaining(before));
  });

  it('counts without writing', async () => {
    record('a', 'we://task_block');
    const before = [...t.all()];
    expect((await t.upgrade.check(t.dataset)).records).toBe(1);
    expect(t.all()).toEqual(before);
  });

  it('finds nothing the second time', async () => {
    record('a', 'we://task_block');
    await t.upgrade.run(t.dataset);
    const before = t.all().length;
    expect((await t.upgrade.run(t.dataset)).records).toBe(0);
    expect(t.all()).toHaveLength(before);
  });

  it('keeps a private record private', async () => {
    record('a', 'we://task_block', { status: 'local' });
    record('b', 'we://task_block');
    await t.upgrade.run(t.dataset);
    expect(t.all().find((l) => l.data.source === 'a' && l.data.predicate === RDF_TYPE)?.status).toBe('local');
    expect(t.all().find((l) => l.data.source === 'b' && l.data.predicate === RDF_TYPE)?.status).toBe('shared');
  });

  it('leaves a marker nothing declares, and says how many', async () => {
    record('a', 'other://thing');
    expect(await t.upgrade.run(t.dataset)).toMatchObject({ records: 0, unknown: 1 });
    expect(typesOf(t.all(), 'a')).toEqual([]);
  });

  it('counts those whose author or time will read differently', async () => {
    record('same', 'we://task_block');
    record('later', 'we://task_block', { fieldAt: '2026-11-03T10:00:00.000Z' });
    record('other', 'we://task_block', { author: 'did:key:ben' });
    expect(await t.upgrade.check(t.dataset)).toMatchObject({ records: 3, misdated: 2 });
  });

  it('writes many in small pieces', async () => {
    for (let i = 0; i < 600; i++) record(`r${i}`, 'we://task_block');
    await t.upgrade.run(t.dataset);
    expect(t.writes.map((w) => w.size)).toEqual([250, 250, 100]);
  });
});

describe('a model of the space’s own', () => {
  it('is not listed until it is upgraded', async () => {
    t.holdOldModel();
    expect(await t.store.list(t.dataset)).toEqual([]);
  });

  it('reads back as it was saved, editable, with nothing of the old form beside it', async () => {
    t.holdOldModel();
    expect(await t.upgrade.run(t.dataset)).toMatchObject({ types: 1, changedElsewhere: 0 });
    const [model] = await t.store.list(t.dataset);
    const { flag: _flag, ...entity } = fixture.shape.manifest.entities.Sighting;
    const { manifest: _manifest, ...about } = fixture.shape as unknown as ShapeInput;
    expect(model).toMatchObject({ ...about, editable: true });
    expect(model.manifest).toEqual({ version: '1', entities: { Sighting: entity } });
    const left = t
      .all()
      .filter((l) =>
        /^we:\/\/(icon|manifest_version|authoring|display|control|type|target)$/.test(l.data.predicate ?? ''),
      );
    expect(left).toEqual([]);
    expect((await t.upgrade.check(t.dataset)).types).toBe(0);
  });

  it('has its records upgraded with it, by the marker its shape names', async () => {
    t.holdOldModel();
    record('s', 'we://module/shape/x/sighting');
    expect((await t.upgrade.run(t.dataset)).records).toBe(1);
    expect(typesOf(t.all(), 's')).toEqual([SIGHTING]);
  });

  it('still has a record an older app writes afterwards upgraded', async () => {
    t.holdOldModel();
    await t.upgrade.run(t.dataset);
    record('late', SIGHTING);
    record('later', 'we://module/shape/test/sighting');
    expect((await t.upgrade.run(t.dataset)).records).toBe(2);
  });

  it('is left alone, and counted, when other software has changed its shape', async () => {
    t.holdOldModel();
    t.put({
      source: fixture.shacl.node_shape_uri,
      predicate: 'http://www.w3.org/ns/shacl#closed',
      target: 'literal:boolean:true',
    });
    const before = [...t.all()];
    expect(await t.upgrade.run(t.dataset)).toMatchObject({ types: 0, changedElsewhere: 1 });
    expect(t.all()).toEqual(before);
  });
});
