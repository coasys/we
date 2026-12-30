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
    // A create under a `parent` writes a raw link under the relation's predicate, and AD4M records a
    // position only for a member that `add*` or `set*` writes (coasys/ad4m#1936, coasys/ad4m#1304).
    // The blocks' links share one transaction, so a tied millisecond leaves their order to the store.
    // Listed in `knownIntermittent` too: it reads back wrong in some runs only, so its run in order
    // is skipped. Delete it once live runs on a pin with coasys/ad4m#1936 read it back in order.
    'operations.core-create-post-in-container':
      "a post's blocks, each created under it in one transaction, read back in store order, not document order, whenever their links share a millisecond: a create under a `parent` records no position",
  },
  knownIntermittent: {
    'operations.core-create-post-in-container':
      'the order its blocks read back in is wrong in some runs only: a create under a `parent` records no position',
  },
});
