/** Local operator hosting flow. Secrets stay in host memory, never in the template bag or storage. */
import type {
  HostingAdminPort,
  HostingHistory,
  HostingModel,
  HostingRate,
  HostingSnapshot,
  HostingUser,
} from '@we/backend-shared';
import type { ReactivityPort } from '@we/reactivity';

import type { Credential } from '../../credential';
import { type BetaTerms, HostingIndexClient, type HostSession } from '../../hosting/indexClient';
import type { RuntimeStore } from '../RuntimeStore';
import { summarizeEarnings } from './hostingEarnings';
import { formatHostingHistory, formatHostingWallet } from './hostingLedgerFormat';
import { meteredRateRows, parseRatePrice, ratesWith, ratesWithDefaults, unmeteredRates } from './hostingRates';
import { describeTransfer, reviewTransfer, TRANSFER_CONFIRMATION, type TransferReview } from './hostingTransfer';

export type HostingMembers = Pick<
  RuntimeStore,
  | 'canManageHosting'
  | 'hostingBusy'
  | 'hostingError'
  | 'hostingProgress'
  | 'hostingSnapshot'
  | 'hostingTerms'
  | 'hostingAccountEmail'
  | 'hostingAccountStage'
  | 'hostingFreeAccess'
  | 'hostingRates'
  | 'hostingUsers'
  | 'hostingWallet'
  | 'hostingHistory'
  | 'hostingLoad'
  | 'hostingSignup'
  | 'hostingLogin'
  | 'hostingVerify'
  | 'hostingResend'
  | 'hostingSignOut'
  | 'hostingDelete'
  | 'hostingJoin'
  | 'hostingSetFreeAccess'
  | 'hostingSetRate'
  | 'hostingLoadWallet'
  | 'hostingRateRows'
  | 'hostingUnmeteredRates'
  | 'hostingRatesUnsaved'
  | 'hostingSaveSuggestedRates'
  | 'hostingEarnings'
  | 'hostingTransferReview'
  | 'hostingReviewTransfer'
  | 'hostingCancelTransfer'
  | 'hostingConfirmTransfer'
>;

export interface HostingDeps {
  reactivity: ReactivityPort;
  port: () => HostingAdminPort | undefined;
  /** Separate UI gate: a web connection never acquires the desktop's operator area. */
  desktop: boolean;
  credential?: Credential;
  index?: HostingIndexClient;
}

export function createHosting(deps: HostingDeps): HostingMembers {
  const { reactivity: r, credential } = deps;
  const index = deps.index ?? new HostingIndexClient();
  const [busy, setBusy] = r.signal(false);
  const [error, setError] = r.signal('');
  const [progress, setProgress] = r.signal('');
  const [snapshot, setSnapshot] = r.signal<HostingSnapshot | null>(null);
  const [terms, setTerms] = r.signal<BetaTerms | null>(null);
  const [email, setEmail] = r.signal('');
  const [stage, setStage] = r.signal<'signed-out' | 'verify' | 'ready'>('signed-out');
  const [free, setFree] = r.signal(false);
  const [rates, setRates] = r.signal<HostingRate[]>([]);
  const [users, setUsers] = r.signal<HostingUser[]>([]);
  const [wallet, setWallet] = r.signal('');
  const [history, setHistory] = r.signal('');
  const [models, setModels] = r.signal<HostingModel[]>([]);
  const [rawHistory, setRawHistory] = r.signal<HostingHistory | null>(null);
  const [transfer, setTransfer] = r.signal<TransferReview | null>(null);
  const rateRows = r.memo(() => meteredRateRows(rates(), models()));
  let session: HostSession | null = null;
  let generation = 0;
  let heldPort: HostingAdminPort | undefined;
  const allowed = r.memo(() => deps.desktop && !!deps.port());

  function signOut(): void {
    generation++;
    session = null;
    credential?.clear();
    setEmail('');
    setStage('signed-out');
    setProgress('');
  }
  // Reconnection or leaving the local session discards the index credential and stale node data.
  r.effect(() => {
    const port = deps.port();
    if (port === heldPort) return;
    heldPort = port;
    signOut();
    setSnapshot(null);
    setTerms(null);
    setRates([]);
    setUsers([]);
    setWallet('');
    setHistory('');
    setModels([]);
    setRawHistory(null);
    setTransfer(null);
    setError('');
  });
  r.onCleanup(() => {
    generation++;
    session = null;
    credential?.clear();
  });

  async function run(
    label: string,
    fn: (port: HostingAdminPort, current: () => boolean) => Promise<void>,
  ): Promise<void> {
    if (r.untrack(busy) || !allowed()) return;
    const port = deps.port();
    if (!port) return;
    const epoch = generation;
    const current = () => epoch === generation && deps.port() === port && allowed();
    setBusy(true);
    setError('');
    setProgress(label);
    try {
      await fn(port, current);
    } catch (e) {
      if (current()) {
        setError(e instanceof Error ? e.message : String(e));
        setProgress('');
      }
    } finally {
      setBusy(false);
    }
  }
  function account(): HostSession {
    if (!session) throw new Error('Sign in to the hosting index first.');
    return session;
  }
  async function refreshAccount(s: HostSession, current: () => boolean): Promise<void> {
    const status = await index.status(s);
    if (current()) setStage(status.emailVerified === true ? 'ready' : 'verify');
  }
  async function load(): Promise<void> {
    await run('Reading this node…', async (port, current) => {
      // Independent reads: an unjoined wallet must not hide host rates or the signup form.
      const answers = await Promise.allSettled([
        port.snapshot(),
        port.freeAccess(),
        port.rates(),
        port.users(),
        index.terms(),
        port.models(),
      ]);
      if (!current()) return;
      if (answers[0].status === 'fulfilled') setSnapshot(answers[0].value);
      if (answers[1].status === 'fulfilled') setFree(answers[1].value);
      if (answers[2].status === 'fulfilled') setRates(answers[2].value);
      if (answers[3].status === 'fulfilled') {
        setUsers(answers[3].value);
        // A hosted user's payout address may have changed since the review.
        setTransfer(null);
      }
      if (answers[4].status === 'fulfilled') setTerms(answers[4].value);
      else setTerms(null); // Cannot accept stale terms after a failed reload.
      if (answers[5].status === 'fulfilled') setModels(answers[5].value);
      const failures = answers.filter((a): a is PromiseRejectedResult => a.status === 'rejected');
      setError(failures.map((a) => (a.reason instanceof Error ? a.reason.message : String(a.reason))).join('\n'));
      setProgress('');
    });
  }
  async function authenticate(kind: 'signup' | 'login', rawEmail: string, accepted = false): Promise<void> {
    await run(kind === 'signup' ? 'Creating index account…' : 'Signing in…', async (_, current) => {
      const address = rawEmail.trim();
      if (!address || !credential?.entered()) throw new Error('Enter your email and password.');
      const shownTerms = terms();
      if (kind === 'signup' && (!accepted || !shownTerms)) throw new Error('Read and accept the beta terms first.');
      let s: HostSession;
      try {
        s =
          kind === 'signup'
            ? await index.signup(address, credential.read(), shownTerms!)
            : await index.login(address, credential.read());
      } finally {
        credential.clear();
      }
      if (!current()) return;
      session = s;
      setEmail(s.email);
      setStage('verify');
      await refreshAccount(s, current);
      if (current())
        setProgress(stage() === 'ready' ? 'Index account ready.' : 'Check your email for the verification code.');
    });
  }
  return {
    canManageHosting: allowed,
    hostingBusy: busy,
    hostingError: error,
    hostingProgress: progress,
    hostingSnapshot: snapshot,
    hostingTerms: r.memo(() => terms()?.text ?? ''),
    hostingAccountEmail: email,
    hostingAccountStage: stage,
    hostingFreeAccess: free,
    hostingRates: rates,
    hostingUsers: users,
    hostingWallet: wallet,
    hostingHistory: history,
    hostingLoad: load,
    hostingSignup: (address, accepted) => authenticate('signup', address, accepted),
    hostingLogin: (address) => authenticate('login', address),
    hostingSignOut: signOut,
    hostingVerify: (code) =>
      run('Verifying email…', async (_, current) => {
        const s = account();
        if (!code.trim()) throw new Error('Enter the verification code.');
        await index.verify(s, code);
        if (!current()) return;
        await refreshAccount(s, current);
        if (current()) setProgress('Email verified. You can now join HoloFuel.');
      }),
    hostingResend: () =>
      run('Sending a new code…', async (_, current) => {
        await index.resend(account());
        if (current()) setProgress('Verification email sent.');
      }),
    hostingDelete: (confirmation) =>
      run('Deleting index account…', async (_, current) => {
        if (confirmation !== 'DELETE') throw new Error('Type DELETE to remove your hosting-index account.');
        await index.delete(account());
        if (current()) {
          signOut();
          setProgress('Index account deleted. Local wallet and history were not changed.');
        }
      }),
    hostingJoin: (confirmation = '') =>
      run('Requesting HoloFuel proof…', async (port, current) => {
        if (stage() !== 'ready') throw new Error('Verify your index email first.');
        if (confirmation && confirmation !== 'REPLACE')
          throw new Error('Type REPLACE to replace the installed network.');
        const s = account();
        const key = await port.agentKey();
        if (!current()) return;
        if (!key) throw new Error('This executor did not return a Unyt agent key.');
        const provision = await index.requestProof(s, key);
        if (!current()) return;
        setProgress('Installing HoloFuel…');
        await port.join(provision, confirmation === 'REPLACE');
        if (!current()) return;
        const next = await port.snapshot();
        if (current()) setSnapshot(next);
        if (current())
          setProgress('Join accepted. Installation continues in the executor. Refresh to check its status.');
      }),
    hostingSetFreeAccess: (enabled) =>
      run('Saving free access…', async (port, current) => {
        await port.setFreeAccess(enabled);
        if (current()) {
          setFree(enabled);
          setProgress('Free access saved.');
        }
      }),
    hostingRateRows: rateRows,
    hostingUnmeteredRates: r.memo(() => unmeteredRates(rates(), rateRows())),
    hostingRatesUnsaved: r.memo(() => rateRows().some((row) => row.saved === null)),
    hostingSaveSuggestedRates: () =>
      run('Saving suggested rates…', async (port, current) => {
        await port.setRates(ratesWithDefaults(rates(), rateRows()));
        const saved = await port.rates();
        if (current()) {
          setRates(saved);
          setProgress('Suggested rates saved.');
        }
      }),
    hostingSetRate: (key, price) =>
      run('Saving rate…', async (port, current) => {
        if (!key) throw new Error('Choose an operation to price.');
        const amount = parseRatePrice(price);
        if (typeof amount === 'string') throw new Error(amount);
        await port.setRates(ratesWith(rates(), rateRows(), key, amount));
        const saved = await port.rates();
        if (current()) {
          setRates(saved);
          setProgress('Rate saved.');
        }
      }),
    hostingLoadWallet: () =>
      run('Reading wallet…', async (port, current) => {
        const results = await Promise.allSettled([port.wallet(), port.history()]);
        if (!current()) return;
        if (results[0].status === 'fulfilled') setWallet(formatHostingWallet(results[0].value));
        if (results[1].status === 'fulfilled') {
          setRawHistory(results[1].value);
          setHistory(formatHostingHistory(results[1].value));
        }
        const failure = results.find((result) => result.status === 'rejected');
        if (failure?.status === 'rejected') throw failure.reason;
        setProgress('Wallet refreshed.');
      }),
    hostingEarnings: r.memo(() => {
      const page = rawHistory();
      return page ? summarizeEarnings(page, users()) : null;
    }),
    hostingTransferReview: r.memo(() => {
      const t = transfer();
      return t ? describeTransfer(t) : '';
    }),
    hostingReviewTransfer: (recipient, amount) =>
      run('Checking transfer…', (_, current) => {
        // Local check only; a throw here lands in run's catch like any other refusal.
        const review = reviewTransfer(recipient, amount, users());
        if (typeof review === 'string') throw new Error(review);
        if (current()) {
          setTransfer(review);
          setProgress(`Type ${TRANSFER_CONFIRMATION} to confirm the transfer.`);
        }
        return Promise.resolve();
      }),
    hostingCancelTransfer: () => {
      setTransfer(null);
      setProgress('');
    },
    hostingConfirmTransfer: (confirmation) =>
      run('Sending HOT…', async (port, current) => {
        const review = transfer();
        if (!review) throw new Error('Review the transfer first.');
        if (confirmation !== TRANSFER_CONFIRMATION)
          throw new Error(`Type ${TRANSFER_CONFIRMATION} to send ${review.amount} HOT.`);
        // One send per review: a second click cannot repeat it.
        setTransfer(null);
        const proposal = await port.sendHot(review.recipient, review.amount);
        if (current())
          setProgress(
            `Transfer proposed (${proposal}). It completes when the recipient's node accepts it; refresh the wallet to see it.`,
          );
      }),
  };
}
