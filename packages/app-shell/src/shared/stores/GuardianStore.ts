/**
 * GuardianStore — the people who can restore this identity, and the changes that wait out a delay.
 *
 * Reads `IdentityPort.guardians` (`GuardianPort`): the guardians in force, the pending changes and
 * recoveries, and the requests that wait for this person as a guardian. Choosing guardians, approving a
 * recovery and recovering take the 12 words or a master key, so they run in the identity window;
 * this store only opens that window (`openGuardians`, `openApproveRecovery`, `openRecover`, and
 * `openKeepShare` where the host takes a guardian's code typed in) and learns how it ended. It never
 * holds a word, an ask or a code. Cancelling a pending change is the one step it makes itself.
 *
 * The changes that wait come from the executor (`identity.status`). The steps that need the vault
 * answer from `guardianFlows.notConnected.ts` in `@we/backend-ad4m` until a host runs them; this store
 * does not know which one answers. A change that the backend cannot cancel shows no cancel button.
 *
 * Chrome tier only (`guardians` in `templateSurface.ts`).
 */
import type { ApprovalRequestView, GuardiansView, PendingChangeView } from '@we/backend-shared';
import { latest } from '@we/module-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import { meetDate } from '../peopleRows';
import type { IdentitySession } from './IdentityStore';

/** A guardian, worded for a row. */
export interface GuardianRow {
  id: string;
  name: string;
}

/** A change that waits, worded for a row. */
export interface PendingRow {
  id: string;
  /** "New guardians" or "Recovery". */
  title: string;
  /** "Takes effect on 31 December 2026 unless you cancel it." */
  line: string;
  canCancel: boolean;
}

/** A request for this person to approve, worded for a row. */
export interface ApprovalRow {
  id: string;
  /** The code to read out to the person, to be sure it is them. */
  nonce: string;
}

export interface GuardianStore {
  available: Accessor<boolean>;
  loaded: Accessor<boolean>;
  guardians: Accessor<GuardianRow[]>;
  /** "2 of 3 guardians must agree", or empty while none are set. */
  summary: Accessor<string>;
  pending: Accessor<PendingRow[]>;
  requests: Accessor<ApprovalRow[]>;
  busy: Accessor<boolean>;
  error: Accessor<string>;
  refresh: () => Promise<void>;
  /** Opens the identity window to choose guardians. */
  choose: () => Promise<'done' | 'cancelled' | 'failed'>;
  approve: (id: string) => Promise<'done' | 'cancelled' | 'failed'>;
  /** This host takes a guardian's code typed in the identity window, not a request that waits in an inbox. */
  canGuard: Accessor<boolean>;
  /** Opens the identity window for a guardian to type in the ask a person recovering shows. */
  approveRecovery: () => Promise<'done' | 'cancelled' | 'failed'>;
  /** Opens the identity window for a guardian to keep the code a person handed over. */
  keepShare: () => Promise<'done' | 'cancelled' | 'failed'>;
  recover: () => Promise<'done' | 'cancelled' | 'failed'>;
  cancel: (id: string) => Promise<void>;
}

const NAMES = ['Guardian 1', 'Guardian 2', 'Guardian 3', 'Guardian 4', 'Guardian 5'];

export function pendingRows(changes: PendingChangeView[]): PendingRow[] {
  return changes
    .filter((change) => change.state === 'pending')
    .map((change) => ({
      id: change.id,
      title: change.kind === 'guard' ? 'New guardians' : 'Recovery',
      line: `Takes effect on ${meetDate(change.dueAtMs)} unless you cancel it.`,
      canCancel: change.canCancel,
    }));
}

export function guardianRows(view: GuardiansView | null): GuardianRow[] {
  return (view?.guardians ?? []).map((id, index) => ({ id, name: NAMES[index] ?? `Guardian ${index + 1}` }));
}

export function guardianSummary(view: GuardiansView | null): string {
  if (!view || view.guardians.length === 0) return '';
  return `${view.threshold} of ${view.guardians.length} guardians must agree.`;
}

export function createGuardianStore({
  reactivity,
  sessionStore: session,
}: {
  reactivity: ReactivityPort;
  sessionStore: IdentitySession;
}): GuardianStore {
  const { signal, memo, effect, untrack, batch } = reactivity;
  const port = () => session.backendPorts()?.identity?.guardians ?? null;

  const [view, setView] = signal<GuardiansView | null>(null);
  const [changes, setChanges] = signal<PendingChangeView[]>([]);
  const [asked, setAsked] = signal<ApprovalRequestView[]>([]);
  const [loaded, setLoaded] = signal(false);
  const [busy, setBusy] = signal(false);
  const [error, setError] = signal('');
  const reads = latest();

  async function refresh(): Promise<void> {
    const p = port();
    if (!p) return;
    const isLatest = reads.begin();
    try {
      const [nextView, nextChanges, nextAsked] = await Promise.all([
        p.guardians(),
        p.pendingChanges(),
        p.approvalRequests(),
      ]);
      if (!isLatest() || port() !== p) return;
      batch(() => {
        setView(nextView);
        setChanges(nextChanges);
        setAsked(nextAsked);
        setLoaded(true);
        setError('');
      });
    } catch (e) {
      if (isLatest()) setError(e instanceof Error ? e.message : String(e));
    }
  }

  let seen: ReturnType<typeof port> | undefined;
  effect(() => {
    const p = port();
    if (p !== seen) {
      seen = p;
      untrack(() => {
        reads.cancel();
        batch(() => {
          setView(null);
          setChanges([]);
          setAsked([]);
          setLoaded(false);
        });
      });
    }
    if (p) void refresh();
  });

  /** One window at a time; the lists are read again when it ends. */
  async function through(run: (p: NonNullable<ReturnType<typeof port>>) => Promise<'done' | 'cancelled' | 'failed'>) {
    const p = port();
    if (!p || busy()) return 'cancelled' as const;
    setBusy(true);
    try {
      const outcome = await run(p);
      await refresh();
      return outcome;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return 'failed' as const;
    } finally {
      setBusy(false);
    }
  }

  return {
    available: memo(() => !!port()),
    loaded,
    guardians: memo(() => guardianRows(view())),
    summary: memo(() => guardianSummary(view())),
    pending: memo(() => pendingRows(changes())),
    requests: memo(() => asked().map((request) => ({ id: request.id, nonce: request.nonce }))),
    busy,
    error,
    refresh,
    choose: () => through((p) => p.openGuardians()),
    approve: (id) =>
      through((p) => {
        const request = asked().find((r) => r.id === id);
        return request ? p.openApproveRecovery(request) : Promise.resolve('cancelled' as const);
      }),
    canGuard: memo(() => !!port()?.openKeepShare),
    approveRecovery: () => through((p) => p.openApproveRecovery()),
    keepShare: () => through((p) => (p.openKeepShare ? p.openKeepShare() : Promise.resolve('cancelled' as const))),
    recover: () => through((p) => p.openRecover()),
    async cancel(id) {
      const p = port();
      if (!p) return;
      try {
        await p.cancelPending(id);
        await refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    },
  };
}
