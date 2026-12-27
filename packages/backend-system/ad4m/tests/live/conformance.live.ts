/**
 * The AD4M backend against the shared conformance suite, on a real executor.
 *
 * Run with `pnpm --filter @we/backend-ad4m test:live`; `executor.ts` starts the executor. Each case
 * gets a perspective of its own and loses it afterwards. It holds the space SDNA and the root SDNA
 * both, so every record type WE has is there: the operations suite seeds per-agent records
 * (`core.markRead`'s `ReadMarker`), which only the root holds, and the in-memory backend, having no
 * schemas to install, would never say a case needed them. The format's operation vectors run over
 * neutral entities WE does not have, which the suite installs into each perspective as a module's
 * entities are installed.
 *
 * Writes come back over the executor's subscription socket rather than synchronously, so a case
 * waits seconds for them. The known gaps are the executor's, and each one says what is wrong.
 */
import { Ad4mClient } from '@coasys/ad4m';
import { describeBackendConformance } from '@we/backend-conformance';
import type { BackendPorts } from '@we/backend-shared';
import { afterAll, inject } from 'vitest';

import { createAd4mBackendPorts } from '../../src/backendPortsAdapter';
import { QUERY_VECTOR_GAPS } from './queryVectorGaps';

let backend: Promise<{ client: Ad4mClient; ports: BackendPorts; agent: string; person?: string }> | undefined;

/** One client and one ports bundle for the whole file, built on first use. */
function connect() {
  backend ??= (async () => {
    const { url, token } = inject('ad4mExecutor');
    const client = new Ad4mClient(url, token);
    const agent = (await client.agent.me()).did;
    // A key tenant speaks for an identity, and the executor names a voter by it.
    const person = (await client.agent.status()).identity ?? undefined;
    return { client, ports: createAd4mBackendPorts(client, { selfId: () => agent }), agent, person };
  })();
  return backend;
}

// An open socket keeps the run alive after the last test, and then outlives the executor.
afterAll(async () => (await backend)?.client.close());

const datasetIds = new WeakMap<object, string>();

describeBackendConformance('AD4M', {
  async setup() {
    const { ports, agent, person } = await connect();
    const ref = await ports.lifecycle.create(`conformance-${Date.now()}`);
    await ports.schemas.installSpace(ref.handle, []);
    await ports.schemas.installRoot(ref.handle);
    datasetIds.set(ref.handle as object, ref.id);
    return { ports, dataset: ref.handle, agent, person };
  },
  async teardown(subject) {
    const id = datasetIds.get(subject.dataset as object);
    if (id) await subject.ports.lifecycle.remove(id);
  },
  timing: { settle: 10_000, quiet: 2_000 },
  knownGaps: {
    ...QUERY_VECTOR_GAPS,
    // The engine's role query (`fromRole`) has no "unless another record names this one", so the
    // adapter cannot write `revokedBy`, and a revoked role grant still counts toward a move.
    'workflows.revoked-holder':
      'the flow engine counts every grant of a role, revoked or not: its role query cannot exclude records a revocation names',
    // `queries.reply-total-leaves-calls-out` passes through the adapter's own answer to a count's
    // `where` over an untyped relation; `untypedProjectionWhere.live.ts` holds the executor's gap.
    'queries.newest-in-a-channel':
      "a projection's `order` honours only `id`/`base` and drops any other key, so `createdAt` is ignored and the member returned is whichever SPARQL yields first (build_projection_order_clause; coasys/ad4m#1417)",
    'queries.newest-reply-under-a-post':
      "a projection's `order` honours only `id`/`base` and drops any other key, so `createdAt` is ignored and the member returned is whichever SPARQL yields first (build_projection_order_clause; coasys/ad4m#1417)",
    // Not WE's: the live executor cannot store a file-format field. Without its bootstrap languages it
    // has no file-storage language ("Language not found"); with the one CI installs, that language's
    // own script throws on the write ("Runtime error in language … ERR_INVALID_ARG_TYPE … Received
    // undefined"). A node with its bootstrap languages stores the picture. Delete these once the live
    // executor writes a file-format field.
    'operations.core-set-space-image':
      'the live executor cannot write a file-format field (Space.avatar): no file-storage language, or one whose script throws on the write',
    'operations.core-clear-space-image':
      'the live executor cannot write the picture the case starts from (Space.coverImage): no file-storage language, or one whose script throws on the write',
    // The same gap read back: with no file-storage language the document is stored as the quoted
    // text it was handed, so the stored copy the operation compares never equals the one loaded.
    'operations.core-update-post-unchanged-meanwhile':
      'the live executor cannot store a file-format field (CollectionBlock.editorState): the document reads back as the quoted text it was handed, never as the one the author loaded',
  },
  // Each of these still runs with its lists compared as sets, and must pass that way; only the
  // order is inverted.
  knownOrderGaps: {
    'operations.find-scope-levels':
      'a `levels` walk answers breadth-first, sorting each depth by `order` on its own, so a grandchild comes after every child whatever its title (ad4m-issue:levels-walk-order)',
    // Four links onto `contents` in one transaction, written in the reverse of code-point order.
    // `link` writes no order entry, so they read back by link timestamp; links made in one
    // transaction share a millisecond, and a tie falls to the store's order. Not once read back in
    // the order written, over 20 local runs. Delete this once a pin includes coasys/ad4m#1936.
    'operations.relation-order':
      'a link onto an ordered relation writes no order entry, so four children linked in one transaction read back in store order, not the order written (coasys/ad4m#1304, fixed by coasys/ad4m#1936)',
    // The same gap, where the members are added in one transaction and their links share a
    // millisecond only in some runs, so the order is wrong only in some runs: these are listed in
    // `knownIntermittent` too, and their run in order is skipped. Measured on the executor this pin
    // names, a run of five attempts still failed all five. Delete these once a pin includes
    // coasys/ad4m#1936.
    'operations.core-create-record-relations':
      'an inline entry linked between two existing ones in one transaction reads back in code-point order, not the order written, whenever their links share a millisecond (coasys/ad4m#1304, fixed by coasys/ad4m#1936)',
    'operations.core-create-post-in-container':
      "a post's blocks, made under it in one transaction, read back in code-point order, not document order, whenever their links share a millisecond (coasys/ad4m#1304, fixed by coasys/ad4m#1936)",
  },
  knownIntermittent: {
    // Seen in 3 of 10 runs, only ever on the first post in a fresh perspective: the first two
    // children read back swapped. coasys/ad4m#1936 records a position for every member added; delete
    // this once a pin includes it.
    'relations.ordered-read':
      'the first ordered write after the space SDNA is installed sometimes reads back with its first two members swapped (coasys/ad4m#1304, fixed by coasys/ad4m#1936)',
    // Their order gaps (`knownOrderGaps`) show only in some runs: see there.
    'operations.core-create-record-relations':
      'the order its members read back in is wrong in some runs only (coasys/ad4m#1304)',
    'operations.core-create-post-in-container':
      'the order its blocks read back in is wrong in some runs only (coasys/ad4m#1304)',
  },
});
