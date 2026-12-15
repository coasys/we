/**
 * The host's one way to run a declared operation: drawn before it lands, queued where it says, and
 * said when it fails. Templates (`ops.*`), stores and modules all come through here.
 *
 * ## Drawn before it lands
 *
 * One invocation id and time, minted here, serve two runs. The first is speculative
 * (`speculateOperation`): the same runner over the dataset as this host sees it — the committed rows
 * with this agent's pending predictions over them — recording every write instead of making it. The
 * writes go into the predictions every read draws (`@we/entities`' `predictions/`), so a pressed
 * reaction fills and a dropped card sits in its new column on every surface at once. The second run
 * is the real one, with the same id, so the records it makes have the ids the prediction drew, and
 * its rows replace the prediction exactly as they arrive. A real run that fails withdraws the
 * prediction; a speculation that fails draws nothing, so a write that will be refused is never shown
 * as having worked. The write check is told the speculation's writes are speculative
 * (`speculative: 'run'`), so a refusal is said once, when the real run is refused.
 *
 * The queues, the speculations and the predictions are one composition's (`createOperations`, made
 * once by `composeStores`), never the module's, so two compositions — two tests, or two hosts in one
 * process — neither wait on each other nor draw each other's writes.
 *
 * Speculations run one after another per dataset, so each reads the predictions of the ones before
 * it: a second press, made before the first has landed, is predicted from the first one's answer.
 * Their reads are answered from the rows the host's live reads hold where those are enough
 * (`@we/entities`' `predictions/held.ts`), so a gesture on something on screen is drawn without
 * waiting on the backend at all.
 *
 * ## Queued where it says
 *
 * An operation that reads before it writes declares a `serial` key, and invocations with the same
 * key in the same dataset run one after another (see `serialKey`). Two presses of one reaction both
 * reading before either wrote is how one person came to be listed twice under one type.
 *
 * ## Prepared once, in press order
 *
 * What a caller hands over is not always what the operation reads: a file control's token stands for
 * a file this composition holds, and the operation is given the file's `FileData`. The composition
 * says how in its adapter (`InvocationAdapter.prepareArgs`). `invoke` starts that preparation once,
 * as one shared promise, and enqueues the speculation and the real run straight away, in the order
 * the invocations were made; each queued work waits for the preparation as its first step. So a big
 * picture pressed before a small one on the same `serial` key still runs first, though the small one
 * was ready sooner. A preparation that fails fails the invocation, and its speculation draws nothing.
 *
 * The serial key is worked out from the args as the caller gave them, which is what lets the run be
 * queued before anything is prepared: a key is a few params naming what is written to, never a file.
 *
 * Once the real run has succeeded, the adapter's `landed` is told the args as they were given — the
 * file table lets go of the files the run carried. A run that failed tells it nothing, so the caller
 * can try again with the same tokens.
 *
 * ## The host's work around an operation, for every caller
 *
 * Some operations need work only the host can do, before or after them: what a space has while its
 * community has not decided, which only this build knows; the spaces list and the discovery listing
 * for a space nobody is looking at; a vocabulary nothing follows live read again; extraction told
 * the states a task may be put in. That work is not the caller's to remember, so it is registered
 * against the operation's name, once, by the composition (`hostSteps`, from `wireHost`), and runs
 * whoever invokes it — a template, chrome, a store, a module or an agent:
 *
 * - `prepare` turns the args as the caller gave them into the args the operation reads, after the
 *   adapter's own preparation and inside the same shared promise, so press order holds and the
 *   speculation draws what the real run will write. Failing, it fails the invocation, and nothing is
 *   drawn. It never changes a param a `serial` key reads: the key is worked out before it runs. It
 *   runs for a preview too (`preview: true` in its context), where nothing is written after it: a
 *   prepare that does more than work out args — installs a shape the write needs — skips that then,
 *   and one that only reads runs as for a real call, so the preview draws what the call would.
 * - `landed` runs once the real run has succeeded, with the prepared args and the result, and is
 *   awaited before the invocation answers, so a caller's next step sees what it did. What it throws
 *   is logged and never reaches the caller: the operation succeeded. Never after a failure, and never
 *   for a run that was not real.
 *
 * Several may be registered under one name; they run in the order they were, each `prepare` handed
 * the last one's args. Each registration comes with its own taking away.
 *
 * ## Previewed on the surface that asked
 *
 * A caller still choosing — a colour under the pointer, a card mid-drag — may ask what an invocation
 * would write without making it (`preview: { key }`). Only the speculation runs, over the args
 * prepared as for a real run (each `prepare` told it is a preview, so it skips any side effect): no
 * queue, no `before`, no real run, so no `landed` either and no file let go. Its writes are drawn
 * into the caller's own preview layer (`previews`, `@we/entities`' `predictions/previews.ts`), which
 * only that surface's reads lay over what they read — never into the predictions every read draws,
 * and never into what a speculation reads. It answers with what the operation would, or `undefined`
 * when it would fail; a refusal is not said to anybody, since nobody pressed anything (the write
 * check is told `speculative: 'preview'`).
 *
 * A later preview under the key replaces it, and `end` stops drawing it. A real call naming the key
 * (`replacesPreview`) is speculated from what is real — not from the preview — and its prediction
 * goes in as the preview comes out, in one change the surface's reads are told of once; a real call
 * whose speculation fails takes the preview away too, since the press will not happen.
 *
 * ## As whom
 *
 * Who an invocation runs as is the composition's to say, once (`self`, which `composeStores` reads
 * from the session): the key this device signs with as `invoker`, and every DID that is the person
 * speaking from it as `invokerDids` (`identity.ownDids`, this device first and the person last), for
 * the real run, its speculation and a preview alike. So an operation matching authorship or a grant
 * gets one answer whoever invoked it, and no caller can hand it a different one. A caller acting for
 * somebody other than the session may still name `invoker`; it then runs as that key alone unless it
 * names that key's DIDs too. No caller does today. With nobody signed in, an invocation fails, and a
 * preview draws nothing.
 *
 * ## Needing agreement
 *
 * An operation that declares `agreement` does not run when invoked. The args are prepared as for any
 * call, then `invokeWithAgreement` (`@we/entities`) opens a run of the one-step workflow the operation
 * is short for, with those args kept, through the composition's workflow port (`agreements`). Nothing
 * is speculated or drawn, since nothing is written. The invocation answers a `pending` outcome
 * (`approvals`, with the run's address, who has agreed and the rule still to hold) — or, when the
 * invoker's own ask meets the agreement, the operation's result, as for any call. Others agree through
 * the workflow actions on that run (`workflows.move`, `reject`, `abstain`), which `canAt()` lists on
 * the record the operation is on. A preview of such an operation draws nothing.
 *
 * ## Said when it fails
 *
 * With `notify`, a failure reaches the person once, as `operationFailureMessage` says it: an error
 * the operation declares in its own words, a refusal not at all (the write check said it), anything
 * else in the caller's `failure` words. The error still reaches the caller, for a template's
 * `onError` or a store's own handling.
 */
import { agreementWorkflowName, describeRefusal, type WorkflowPort } from '@we/backend-shared';
import {
  createPredictions,
  createPreviewLayer,
  datasetKey,
  type Inverse,
  invokeWithAgreement,
  needsAgreement,
  onSpeculationMiss,
  type Predictions,
  type PreviewLayer,
  revertInverse,
  type RevertResult,
  runOperation,
  type RunWithInverse,
  serialKey,
  speculateOperation,
  speculateRevert,
} from '@we/entities';
import { pending } from '@we/schema-shared';

import { operationFailureMessage } from './operationFailure';

/** Where an operation needing agreement opens its runs: the composition's workflow port, and who follows them. */
export interface AgreementHost {
  /** The workflow port of the dataset invoked in, or null where there is none. */
  port(): WorkflowPort | null;
  /** Told once a run has been opened in `workflow`, so what watches the space's workflows follows it. */
  opened?(workflow: string): void;
}

export interface InvokeOptions {
  /** The dataset the operation reads and writes. */
  dataset: unknown;
  /**
   * Who it runs as, for a caller acting for somebody other than the session. Absent — every caller
   * today — the session's own key, with its DIDs (see "As whom").
   */
  invoker?: string;
  /** Every DID that is `invoker`, when one is named. Absent with it: `[invoker]`. */
  invokerDids?: readonly string[];
  /** The caller's judgement of an entity chosen at call time — see `RunOperationOptions.admitChosen`. */
  admitChosen?: (entity: string) => boolean;
  /** How a failure reaches the person. Absent, nobody is told here: the caller says it. */
  notify?: (message: string) => void;
  /** The host's words for a failure the operation does not name. */
  failure?: string;
  /**
   * The invocation's id, for a caller that must know the ids of the records it makes before they are
   * made (a form planning its blocks). Fresh otherwise.
   */
  invocationId?: string;
  /**
   * Work that must be done before the real run and need not be before the prediction is drawn — a
   * staged suggestion settled so it cannot overwrite the write. Failing, it fails the invocation.
   */
  before?: () => Promise<unknown>;
  /**
   * Run as a preview under the caller's key — the speculation alone, drawn only into `previews` —
   * or, with `end`, stop drawing the one under it. See "Previewed on the surface that asked".
   */
  preview?: { key: string; end?: true };
  /**
   * On a real call: the previews it replaces, taken out of `previews` in the same change that draws
   * its own prediction.
   */
  replacesPreview?: string | readonly string[];
  /** The preview layer of the surface that asked — the one a preview draws into, and is replaced in. */
  previews?: PreviewLayer;
  /**
   * Record what undoes the real run, and hand it here once the run has landed (`RunWithInverse`):
   * the inverse, or null when the run cannot be undone, and whether it deleted something it cannot
   * put back. The run answers its result as ever.
   */
  recordUndo?: (run: Pick<RunWithInverse, 'inverse' | 'destroyed'>) => void;
}

/** Who replays an inverse, and with whose grants. */
export interface ReplayOptions {
  dataset: unknown;
  /** Who the replay writes as, for a caller acting for somebody other than the session. Absent: the session. */
  invoker?: string;
  admitChosen?: (entity: string) => boolean;
}

/** Who the composition's session is: the key it signs with, absent while nobody is signed in, and every DID that is it. */
export interface OperationsSelf {
  did: string | undefined;
  /** This device first and the person last, as `identity.ownDids` lists them. */
  dids: readonly string[];
}

/** Nobody: what a composition with no session runs as, so every invocation fails. */
const NOBODY: OperationsSelf = { did: undefined, dids: [] };

/*
  In a development build, and outside tests, a read a speculation sends past the rows on screen is
  logged the first time and at each doubling, per operation, entity and query, with the count. A
  gesture listed here draws its prediction a round trip late. Production and tests stay silent.
*/
if (import.meta.env.DEV && import.meta.env.MODE !== 'test') {
  const seen = new Map<string, number>();
  onSpeculationMiss(({ operation, entity, query }) => {
    const key = `${operation} ${entity} ${JSON.stringify(query ?? {})}`;
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count === 1 || Number.isInteger(Math.log2(count)))
      console.info(`[speculation] ${operation} read ${entity} past the held rows (${count}×)`, query ?? {});
  });
}

/** `work`, once everything queued before it under `key` has finished, however that went. */
function after<K, T>(tails: Map<K, Promise<unknown>>, key: K, work: () => Promise<T>): Promise<T> {
  const previous = tails.get(key) ?? Promise.resolve();
  const run = previous.then(work, work);
  const tail = run.catch(() => undefined);
  tails.set(key, tail);
  // A queue that has drained is forgotten, so the map holds only what is waiting.
  void tail.then(() => {
    if (tails.get(key) === tail) tails.delete(key);
  });
  return run;
}

/**
 * What a composition does around every invocation, whoever made it. Both are optional, and absent
 * the args go to the runner as they came.
 */
export interface InvocationAdapter {
  /**
   * The args as the operation reads them, from the args as the caller gave them — a file token
   * replaced with the file. Run once per invocation, before both the speculation and the real run;
   * failing, it fails the invocation.
   */
  prepareArgs?(args: Record<string, unknown> | undefined): Promise<Record<string, unknown> | undefined>;
  /**
   * After the real run has succeeded, with the args as the caller gave them. Never after a failure,
   * and never for a run that was not real. Anything it throws is logged: the operation succeeded.
   */
  landed?(args: Record<string, unknown> | undefined): void;
}

/** Where an invocation runs, and as whom — what a host step needs to do its work in the right place. */
export interface HostStepContext {
  dataset: unknown;
  invoker: string;
}

/** What a `prepare` is told besides: whether the args are prepared for a preview, which writes nothing. */
export interface PrepareContext extends HostStepContext {
  /**
   * The args are for a preview's speculation: nothing is written after it, so a `prepare` that does
   * anything besides working out args — installs a shape, writes a record — skips that here. One that
   * only reads still runs, so the preview draws what the real call would.
   */
  preview: boolean;
}

/** The host's work around one operation, whoever invokes it — see the file's note. */
export interface HostSteps {
  /** The args the operation reads, from the args as the caller gave them (and the adapter prepared). */
  prepare?(
    args: Record<string, unknown> | undefined,
    context: PrepareContext,
  ): Record<string, unknown> | undefined | Promise<Record<string, unknown> | undefined>;
  /** After the real run has succeeded, with the prepared args and what the operation answered. */
  landed?(args: Record<string, unknown> | undefined, result: unknown, context: HostStepContext): void | Promise<void>;
}

/** How a composition runs declared operations, and the predictions they draw into. */
export interface Operations {
  /** Run a declared operation as the host runs every one — see the file's note. */
  invoke(name: string, args: Record<string, unknown> | undefined, options: InvokeOptions): Promise<unknown>;
  /** Register the host's work around the operation `name` (`core.updateSpaceMeta`), and answer its taking away. */
  hostSteps(name: string, steps: HostSteps): () => void;
  /** The predictions every invocation draws into, and every read of this composition draws from. */
  predictions: Predictions;
  /**
   * A preview layer for one surface, over these predictions: what that surface previews is drawn
   * into it, and only that surface's reads lay it over what they read.
   */
  previewLayer(): PreviewLayer;
  /**
   * Replay an inverse — an undo or a redo — drawn before it lands as an invocation is: predicted from
   * a speculative replay over what this host holds, then written, all or nothing (`revertInverse`).
   */
  replay(inverse: Inverse, options: ReplayOptions): Promise<RevertResult>;
}

/**
 * The operation runner for one composed store graph (`composeStores`), with its own queues and its
 * own speculations, over the predictions it is given — the composition's. Two compositions never
 * queue behind each other, and never draw each other's pending writes.
 */
export function createOperations(
  predictions: Predictions = createPredictions(),
  adapter: InvocationAdapter = {},
  self: () => OperationsSelf = () => NOBODY,
  agreements: AgreementHost = { port: () => null },
  /** The errors whose checks are passed over, asked at each run — see `RunOperationOptions.waive`. */
  waived: () => readonly string[] = () => [],
): Operations {
  /** The tail of each queue, by dataset and key. */
  const queues = new Map<string, Promise<unknown>>();
  /** The tail of each dataset's speculations. */
  const speculations = new Map<unknown, Promise<unknown>>();
  /** The host's work around each operation, by name, in the order it was registered. */
  const registered = new Map<string, HostSteps[]>();

  /** Who an invocation runs as — see "As whom" — or null with nobody signed in. */
  function asWhom(options: {
    invoker?: string;
    invokerDids?: readonly string[];
  }): { invoker: string; invokerDids: readonly string[] } | null {
    const me = self();
    if (options.invoker === undefined || options.invoker === me.did) {
      if (!me.did) return null;
      return { invoker: me.did, invokerDids: me.dids.length ? me.dids : [me.did] };
    }
    return { invoker: options.invoker, invokerDids: options.invokerDids ?? [options.invoker] };
  }

  function hostSteps(name: string, steps: HostSteps): () => void {
    registered.set(name, [...(registered.get(name) ?? []), steps]);
    return () => {
      const left = (registered.get(name) ?? []).filter((each) => each !== steps);
      if (left.length) registered.set(name, left);
      else registered.delete(name);
    };
  }

  async function invoke(
    name: string,
    args: Record<string, unknown> | undefined,
    options: InvokeOptions,
  ): Promise<unknown> {
    if (needsAgreement(name)) {
      // Nothing would be written by the call, so a preview draws nothing.
      if (options.preview) return undefined;
      return agree(name, args, options);
    }
    if (options.preview) return preview(name, args, options, options.preview);
    const { dataset, admitChosen, notify, failure } = options;
    const who = asWhom(options);
    // Nobody to run it as: the caller says so, as for any failure before a run.
    if (!who) throw new Error('Sign in to do this.');
    const { invoker, invokerDids } = who;
    // What this call replaces, and the layer it is replaced in; a pending preview under it is stale now.
    const previews = options.previews;
    const replaces = previews && options.replacesPreview !== undefined ? keysOf(options.replacesPreview) : [];
    for (const key of replaces) previews!.claim(key);
    const invocation = {
      dataset,
      invoker,
      invokerDids,
      invocationId: options.invocationId ?? crypto.randomUUID(),
      invokedAt: new Date().toISOString(),
      waive: waived(),
      ...(admitChosen ? { admitChosen } : {}),
    };
    const recordUndo = options.recordUndo;
    let settled = false;
    /*
      Started here, once, and awaited inside each queued work rather than before queueing it: what is
      queued is queued in the order the invocations were made, however long each one's preparation
      takes. The rejection is handled where each work awaits it; this keeps an unawaited one quiet.
    */
    const context: HostStepContext = { dataset, invoker };
    // As registered when the invocation was made, so a step taken away meanwhile still finishes its half.
    const steps = registered.get(name) ?? [];
    const prepared = prepare(args, steps, { ...context, preview: false });
    prepared.catch(() => undefined);

    // Drawn as soon as it is predicted, which does not wait for any queue the real run joins.
    void after(speculations, datasetKey(dataset), async () => {
      try {
        const { writes } = await speculateOperation(name, await prepared, { ...invocation, predictions });
        if (!settled) {
          if (replaces.length) previews!.replace(dataset, replaces, invocation.invocationId, writes);
          else predictions.predict(dataset, invocation.invocationId, writes);
          return;
        }
      } catch {
        // A run that would fail draws nothing; the real run says why.
      }
      // Nothing of this call is drawn, so nor is what it was to replace: the press will not happen.
      if (replaces.length) previews!.end(replaces);
    });

    const real = async () => {
      const ready = await prepared;
      await options.before?.();
      if (!recordUndo) return runOperation(name, ready, invocation);
      const run = await runOperation(name, ready, { ...invocation, inverse: true });
      recordUndo({ inverse: run.inverse, destroyed: run.destroyed });
      return run.result;
    };
    const key = serialKey(name, args);
    try {
      const result = await (key === undefined
        ? real()
        : after(queues, `${String(datasetKey(dataset))}\u0000${key}`, real));
      settled = true;
      predictions.landed(invocation.invocationId);
      try {
        adapter.landed?.(args);
      } catch (error) {
        console.error(`${name}: the host's work after it landed failed`, error);
      }
      // The real run succeeded, so the args were prepared: this settles at once.
      const ready = await prepared;
      for (const step of steps) {
        if (!step.landed) continue;
        try {
          await step.landed(ready, result, context);
        } catch (error) {
          console.error(`${name}: the host's work after it landed failed`, error);
        }
      }
      return result;
    } catch (error) {
      settled = true;
      predictions.withdraw(invocation.invocationId);
      const message = notify ? operationFailureMessage(error, failure) : null;
      if (message) {
        console.error(`${name} failed`, error);
        notify!(message);
      }
      throw error;
    }
  }

  /** An operation needing agreement: its run opened, nothing written — see "Needing agreement". */
  async function agree(name: string, args: Record<string, unknown> | undefined, options: InvokeOptions) {
    const { dataset, notify, failure } = options;
    const who = asWhom(options);
    if (!who) throw new Error('Sign in to do this.');
    const context: HostStepContext = { dataset, invoker: who.invoker };
    const steps = registered.get(name) ?? [];
    try {
      const port = agreements.port();
      if (!port) throw Object.assign(new Error('This space cannot ask its members to agree.'), { code: 'failed' });
      const ready = await prepare(args, steps, { ...context, preview: false });
      await options.before?.();
      const answer = await invokeWithAgreement({ port, dataset, name, args: ready });
      if (answer.status === 'refused') {
        const message = answer.refusal ? describeRefusal(answer.refusal) : `Not now: ${answer.why}.`;
        throw Object.assign(new Error(message), {
          code: answer.why,
          ...(answer.refusal ? { refusal: answer.refusal } : {}),
        });
      }
      agreements.opened?.(agreementWorkflowName(name));
      if (answer.status === 'pending') {
        const { status: _status, why, ...detail } = answer;
        return pending(why, detail);
      }
      try {
        adapter.landed?.(args);
      } catch (error) {
        console.error(`${name}: the host's work after it landed failed`, error);
      }
      for (const step of steps) {
        if (!step.landed) continue;
        try {
          await step.landed(ready, answer.value, context);
        } catch (error) {
          console.error(`${name}: the host's work after it landed failed`, error);
        }
      }
      return answer.value;
    } catch (error) {
      const message = notify ? operationFailureMessage(error, failure) : null;
      if (message) {
        console.error(`${name} failed`, error);
        notify!(message);
      }
      throw error;
    }
  }

  /** The args as the operation reads them: the adapter's preparation, then each host step's. */
  function prepare(
    args: Record<string, unknown> | undefined,
    steps: readonly HostSteps[],
    context: PrepareContext,
  ): Promise<Record<string, unknown> | undefined> {
    return (adapter.prepareArgs ? adapter.prepareArgs(args) : Promise.resolve(args)).then(async (given) => {
      let ready = given;
      for (const step of steps) if (step.prepare) ready = await step.prepare(ready, context);
      return ready;
    });
  }

  /** A preview: the speculation alone, drawn into the caller's layer — see the file's note. */
  async function preview(
    name: string,
    args: Record<string, unknown> | undefined,
    options: InvokeOptions,
    { key, end }: { key: string; end?: true },
  ): Promise<unknown> {
    const { dataset, admitChosen, previews } = options;
    if (!previews || !key) return undefined;
    if (end) {
      previews.end(key);
      return undefined;
    }
    const who = asWhom(options);
    // Nobody signed in has nothing to preview: the call itself would be refused.
    if (!who) {
      previews.end(key);
      return undefined;
    }
    const { invoker, invokerDids } = who;
    const current = previews.claim(key);
    const invocation = {
      dataset,
      invoker,
      invokerDids,
      invocationId: crypto.randomUUID(),
      invokedAt: new Date().toISOString(),
      waive: waived(),
      ...(admitChosen ? { admitChosen } : {}),
    };
    try {
      const ready = await prepare(args, registered.get(name) ?? [], { dataset, invoker, preview: true });
      return await after(speculations, datasetKey(dataset), async () => {
        const { result, writes } = await speculateOperation(name, ready, { ...invocation, predictions, preview: true });
        // A later preview, an end or a real call under the key came meanwhile: theirs is what is drawn.
        if (current()) previews.preview(dataset, key, writes);
        return result;
      });
    } catch {
      // What would fail is not drawn, and nor is the last preview under the key, which it replaces.
      if (current()) previews.end(key);
      return undefined;
    }
  }

  async function replay(inverse: Inverse, options: ReplayOptions): Promise<RevertResult> {
    const { dataset, admitChosen } = options;
    const who = asWhom(options);
    if (!who) throw new Error('Sign in to do this.');
    const { invoker } = who;
    const invocationId = crypto.randomUUID();
    const replaying = { dataset, invoker, invocationId, ...(admitChosen ? { admitChosen } : {}) };
    let settled = false;
    // Drawn as soon as it is predicted, as an invocation is; a replay its guards refuse draws nothing.
    void after(speculations, datasetKey(dataset), async () => {
      try {
        const { writes } = await speculateRevert(inverse, {
          ...replaying,
          invokedAt: new Date().toISOString(),
          predictions,
        });
        if (!settled && writes.length) predictions.predict(dataset, invocationId, writes);
      } catch {
        // The real replay says why.
      }
    });
    try {
      const result = await revertInverse(inverse, replaying);
      settled = true;
      if (result.applied) predictions.landed(invocationId);
      else predictions.withdraw(invocationId);
      return result;
    } catch (error) {
      settled = true;
      predictions.withdraw(invocationId);
      throw error;
    }
  }

  return { invoke, hostSteps, predictions, previewLayer: () => createPreviewLayer(predictions), replay };
}

const keysOf = (keys: string | readonly string[]): string[] =>
  (typeof keys === 'string' ? [keys] : [...keys]).filter((key) => typeof key === 'string' && key !== '');
