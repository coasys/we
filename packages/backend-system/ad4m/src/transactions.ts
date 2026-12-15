/**
 * The neutral write group, on AD4M: `Ad4mModel.transaction` over one perspective.
 *
 * The SDK opens a batch, hands its id to the callback, and commits the batch when the callback
 * resolves. When the callback throws it discards the batch and rethrows — so nothing the group
 * staged lands, and the batch does not stay open on the executor until it times out. That is what
 * `runEntityTransaction` promises, and `transactions.test.ts` holds this runner to it, so a pin of
 * the SDK that stopped discarding would fail there rather than leave batches open in the field.
 *
 * ## A declared operation is one transaction
 *
 * `runOperation` runs each operation in one group, and an operation it calls runs in the caller's
 * group, so on this backend a whole run, calls included, is one `Ad4mModel.transaction`. The SDK
 * holds the model writes made with the batch id and sends them as one `perspective.mutate` call
 * when the callback resolves, then commits the batch: the executor stages the call's links together,
 * and a refused op in it fails the whole call. A step that fails, a write check that refuses, or a
 * refused `mutate` or commit discards the batch, and nothing the operation wrote lands.
 * `operationTransactions.test.ts` holds the run to that over a stand-in perspective, and the
 * conformance cases in `operationAtomicity.ts` hold a live executor to it as a reader sees it.
 *
 * Where it falls short of "all or nothing" is the executor's commit, not this runner, and the live
 * conformance run says where. A write that goes to a language call rather than to the perspective
 * (a file field's content) runs outside any batch, so it is not undone either; no record points at
 * what it stored, so a reader does not see it.
 *
 * An operation's `expect` is degraded here. The runner re-reads each `expect` find before the commit,
 * and the commit takes no condition, so a write landing between that re-read and the commit is not
 * noticed. The executor can commit a batch conditionally (`commit_batch_if`), but only on a list of
 * links, and no client can call it (ad4m-issue:expect-conditional-commit). When `commitBatch` takes
 * an expectation over a query, the re-read moves into the commit and the window closes.
 */
import { Ad4mModel, type PerspectiveProxy } from '@coasys/ad4m';
import type { EntityTransactionRunner } from '@we/entities';

export const runAd4mTransaction: EntityTransactionRunner = (dataset, run) =>
  Ad4mModel.transaction(dataset as PerspectiveProxy, (tx) => run({ batchId: tx.batchId }));
