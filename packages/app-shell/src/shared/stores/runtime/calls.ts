/**
 * A store's call runner, shared by every part of it: the runtime store's, and the model-admin store's.
 *
 * One runner per store rather than one per part, on purpose: a store's settings show one error line
 * (`runtimeStore.error`, `modelAdminStore.error`), cleared when any of its calls starts, and a part with
 * an error slot of its own would leave a stale failure standing beside a newer success. One per store
 * rather than one for both, so an AI failure is not reported on the executor's line.
 */
import type { Accessor, ReactivityPort } from '@we/reactivity';

import { distinctSignal } from '../../distinctSignal';

/**
 * A call's outcome, reported apart from its value. Half the port's members return void, so
 * `undefined` cannot tell "it worked" from "it threw" — and the mutations reload their list
 * afterwards, which starts a second call and clears the error slot. Read that way, a failed
 * mutation always erased its own message before anyone could see it: the user got a control that
 * silently did nothing.
 */
export type RunResult<T> = { ok: true; value: T | undefined } | { ok: false };

/**
 * Every action's call runner: one error slot, a record of what is in flight, and a guarantee that a
 * rejected runtime call surfaces as text on the settings page rather than an unhandled rejection in
 * a console nobody has open.
 *
 * `key` names the action the call belongs to, so a control can spin for its own call and nothing
 * else. There used to be a single `loading` flag instead, and every spinner on the settings pages
 * read it: fetching peer records put a spinner on "Restart networking", which looked for all the
 * world like a restart that then failed with somebody else's timeout. It was also wrong on its own
 * terms — two overlapping calls cleared the flag when the first one finished.
 */
export interface RuntimeCalls {
  run: <T>(key: string, fn: () => Promise<T> | undefined) => Promise<RunResult<T>>;
  pending: Accessor<string[]>;
  loading: Accessor<boolean>;
  error: Accessor<string>;
  setError: (message: string) => void;
}

export function createRuntimeCalls(reactivity: ReactivityPort, store = 'RuntimeStore'): RuntimeCalls {
  const { memo, untrack } = reactivity;
  const [pending, setPending] = reactivity.signal<string[]>([]);
  const [error, setError] = distinctSignal(reactivity, '');
  const loading = memo(() => pending().length > 0);

  async function run<T>(key: string, fn: () => Promise<T> | undefined): Promise<RunResult<T>> {
    setPending([...untrack(pending), key]);
    setError('');
    try {
      return { ok: true, value: await fn() };
    } catch (err) {
      console.error(`${store}: call failed`, err);
      /*
        The backend's own words, deliberately — this is the one surface where they are the useful
        thing rather than the leak.

        Everywhere else a raw `error.message` went through `explain` (see `shared/userMessage.ts`),
        because an RPC failure from three layers down tells a member nothing they can act on.
        Here the reader is administering the node, and the messages *are* the answer: "Choose a port
        between 1024 and 65535", "languages is part of the running node and cannot be removed". A
        generic sentence would replace a fix with a shrug.
      */
      setError(err instanceof Error ? err.message : String(err));
      return { ok: false };
    } finally {
      // One occurrence, not every one: the same action can overlap itself (a double-clicked refresh),
      // and the second call is still running when the first returns.
      const keys = untrack(pending);
      const at = keys.indexOf(key);
      if (at !== -1) setPending([...keys.slice(0, at), ...keys.slice(at + 1)]);
    }
  }

  return { run, pending, loading, error, setError };
}
