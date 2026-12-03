/**
 * The declared-operation runner a test's stores run on — one composition's queues, speculations and
 * predictions, as `composeStores` makes them — bound to the entity stand-ins as the composition binds
 * its own, so a store's reads through `@we/entities` draw what the runner predicted.
 *
 * It runs as whoever `runTestOperationsAs` last named, as a composition runs as its session; nobody,
 * until a test names somebody. A test passing `invoker` itself runs as that key.
 *
 * One per test file (vitest gives each file its own modules); a test clears the predictions between
 * cases with `testPredictions.clear()`. A test about two compositions makes its own with
 * `createOperations`.
 */
import { bindPredictions } from '@we/entities';

import { createOperations, type OperationsSelf } from '../../src/shared/invokeOperation';

let self: () => OperationsSelf = () => ({ did: undefined, dids: [] });

export const testOperations = createOperations(undefined, undefined, () => self());
export const testPredictions = testOperations.predictions;
bindPredictions(testPredictions);

/**
 * Run the test operations as this session from now on: its key, and every DID that is it (`ownDids`
 * where the session has it, else the key alone).
 */
export function runTestOperationsAs(session: {
  me: () => { did?: string } | undefined;
  ownDids?: () => readonly string[];
}): void {
  self = () => {
    const did = session.me()?.did;
    return { did, dids: session.ownDids?.() ?? (did ? [did] : []) };
  };
}
