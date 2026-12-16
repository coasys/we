/**
 * Upgrading a space written before records said their type with `rdf:type`, against a real executor.
 *
 * The unit tests hold what is written. What they cannot hold is the executor's side: that a record
 * read by its type is found again once it has the statement, that its author and time are the ones it
 * had, and that a model saved in the new form is read back from the shape the executor then holds.
 */
import { Ad4mClient, Link, LinkQuery, type PerspectiveProxy, SHACLShape } from '@coasys/ad4m';
import type { BackendPorts } from '@we/backend-shared';
import { TaskBlock } from '@we/entities';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { createAd4mBackendPorts } from '../../src/backendPortsAdapter';
import fixture from '../fixtures/shapeBeforeRdfTypes.json';

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const FLAG = 'we://flag';

let client: Ad4mClient;
let ports: BackendPorts;
let space: string;
let dataset: PerspectiveProxy;

beforeAll(async () => {
  const { url, token } = inject('ad4mExecutor');
  client = new Ad4mClient(url, token);
  const me = (await client.agent.me()).did;
  ports = createAd4mBackendPorts(client, { selfId: () => me });
  const ref = await ports.lifecycle.create(`record-upgrade-${Date.now()}`);
  space = ref.id;
  dataset = ref.handle as PerspectiveProxy;
  await ports.schemas.installSpace(dataset, []);
}, 300_000);

afterAll(async () => {
  await ports?.lifecycle.remove(space).catch(() => {});
  client?.close();
});

/** Put a record back as the version before wrote it: its marker in place of its type statement. */
async function makeOld(id: string, marker: string) {
  await dataset.add(new Link({ source: id, predicate: FLAG, target: marker }));
  await dataset.removeLinks(await dataset.get(new LinkQuery({ source: id, predicate: RDF_TYPE })));
}

type Task = { id: string; title: string; author: string; createdAt: string | number };
const tasks = async () => (await TaskBlock.findAll(dataset as never)) as unknown as Task[];

describe('upgrading an earlier version’s space', () => {
  it('finds its records again, as whoever made them and when', { timeout: 300_000 }, async () => {
    for (const title of ['one', 'two', 'three']) await TaskBlock.create(dataset as never, { title } as never);
    const before = (await tasks()).sort((a, b) => a.title.localeCompare(b.title));
    expect(before).toHaveLength(3);
    for (const { id } of before) await makeOld(id, 'we://task_block');
    expect(await tasks()).toEqual([]);

    expect(await ports.recordUpgrade!.check(dataset)).toMatchObject({ records: 3, unknown: 0, misdated: 0 });
    await ports.recordUpgrade!.run(dataset);

    const after = (await tasks()).sort((a, b) => a.title.localeCompare(b.title));
    const about = ({ id, title, author }: Task) => ({ id, title, author });
    expect(after.map(about)).toEqual(before.map(about));
    // A record's marker was written a moment before its fields, so its time may move by that moment.
    after.forEach((task, i) =>
      expect(Math.abs(Number(task.createdAt) - Number(before[i].createdAt))).toBeLessThan(5_000),
    );
    expect(await ports.recordUpgrade!.check(dataset)).toMatchObject({ records: 0, types: 0 });
  });

  it('lists the space’s own model again, editable, with its records', { timeout: 300_000 }, async () => {
    const shape = SHACLShape.fromJSON(fixture.shacl as never);
    await dataset.registerShapes([shape]);
    const held = new Set(
      (
        await Promise.all(
          [...new Set(fixture.links.map((l) => l.source))].map((source) => dataset.get(new LinkQuery({ source }))),
        )
      )
        .flat()
        .map(({ data }) => `${data.source} ${data.predicate} ${data.target}`),
    );
    await dataset.addLinks(
      fixture.links.filter((l) => !held.has(`${l.source} ${l.predicate} ${l.target}`)).map((l) => new Link(l)),
    );
    const id = 'we://sighting-before';
    await dataset.add(new Link({ source: id, predicate: FLAG, target: 'we://module/shape/x/sighting' }));
    await dataset.add(
      new Link({ source: id, predicate: 'we://module/shape/x/species', target: 'literal:string:Wren' }),
    );
    expect(await ports.schemas.shapes!.list(dataset)).toEqual([]);

    expect(await ports.recordUpgrade!.run(dataset)).toMatchObject({ records: 1, types: 1, changedElsewhere: 0 });

    const [model] = await ports.schemas.shapes!.list(dataset);
    expect(model).toMatchObject({ name: 'Sighting', shapeId: fixture.shape.shapeId, version: 3, editable: true });
    const types = await dataset.get(new LinkQuery({ source: id, predicate: RDF_TYPE }));
    expect(types.map((l) => l.data.target)).toEqual([fixture.shacl.target_class]);
    expect(await ports.recordUpgrade!.check(dataset)).toMatchObject({ records: 0, types: 0, changedElsewhere: 0 });
  });
});
