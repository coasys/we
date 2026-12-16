/**
 * A space that is already open hears of a model or a workflow written into it afterwards, against
 * the real executor.
 *
 * Another member's install reaches a perspective as links; the executor answers a live SPARQL
 * question again when such links land, whoever wrote them. Here the links are written through a
 * second client on the same executor, which is as far as one executor goes towards a second member:
 * the watch must answer to links it did not write itself. (A synced-in link is announced by the same
 * path; two executors in one neighbourhood are not set up by this suite.)
 */
import { Ad4mClient, type PerspectiveProxy } from '@coasys/ad4m';
import type { WorkflowDefinition } from '@we/backend-shared';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';

import { installSpaceSdna } from '../../src/index';
import { SH_PROPERTY } from '../../src/iris';
import { watchSchemaLinks } from '../../src/schemaWatch';
import { createAd4mWorkflowPort } from '../../src/workflowPort';

const FLOW: WorkflowDefinition = {
  name: 'Arrives',
  entities: [],
  states: [{ name: 'todo' }, { name: 'done' }],
  transitions: [{ from: 'todo', to: 'done' }],
};

const port = createAd4mWorkflowPort();
let watcher: Ad4mClient;
let writer: Ad4mClient;
let watched: PerspectiveProxy;
let written: PerspectiveProxy;

beforeAll(async () => {
  const { url, token } = inject('ad4mExecutor');
  watcher = new Ad4mClient(url, token);
  writer = new Ad4mClient(url, token);
  watched = await watcher.perspective.add(`we-live-reads-${Date.now()}`);
  await installSpaceSdna(watched);
  written = (await writer.perspective.byUUID(watched.uuid))!;
}, 180_000);

afterAll(async () => {
  if (watched) await watcher.perspective.remove(watched.uuid).catch(() => undefined);
  watcher?.close();
  writer?.close();
});

describe('what is written into an open space, against the real executor', () => {
  it('a workflow installed afterwards is announced to the watch', { timeout: 60_000 }, async () => {
    const onChange = vi.fn();
    const stop = await port.watchDefinitions!(watched, onChange);
    expect(onChange).not.toHaveBeenCalled();

    await port.install(written, FLOW);

    await vi.waitFor(() => expect(onChange).toHaveBeenCalled(), { timeout: 30_000 });
    stop();
  });

  it('a shape written afterwards is announced to the schema watch', { timeout: 60_000 }, async () => {
    const onChange = vi.fn();
    const stop = await watchSchemaLinks(watched, onChange);
    expect(onChange).not.toHaveBeenCalled();

    await written.add({ source: 'literal://arrives-shape', predicate: SH_PROPERTY, target: 'literal://arrives-prop' });

    await vi.waitFor(() => expect(onChange).toHaveBeenCalled(), { timeout: 30_000 });
    stop();
  });
});
