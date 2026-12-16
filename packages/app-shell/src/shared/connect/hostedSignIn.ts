/**
 * Signing in to a host by its address, with an email and a password.
 *
 * The steps: an address, a check that the host answers and takes email sign-in, an email, then a
 * password (to sign in) or a new one (to create the account), and a session. It is a plain state
 * machine over a port of four calls (`check`, `login`, `create`, `logout`); the backend that makes
 * them lives with the shell (`@we/backend-ad4m`'s `createHostedPort`), so this names none.
 *
 * Every refusal is a plain-word problem a person reads: the password is wrong, the host cannot be
 * reached, the address has no TLS. A password is held for the one call that sends it and is never kept.
 */
import { parseHostAddress } from './hostDirectory';
import type { HostedSession, SessionStore } from './sessionStore';

/** What a host answers of itself before anyone signs in. */
export interface HostCheck {
  /** It takes an email and a password. */
  emailSignIn: boolean;
}

/** The four calls signing in is made of. Each rejects with the error the call failed with. */
export interface HostedPort {
  check(address: string): Promise<HostCheck>;
  /** Resolves with the session token. */
  login(address: string, email: string, password: string): Promise<string>;
  create(address: string, email: string, password: string): Promise<void>;
  logout(address: string, token: string): Promise<void>;
  /** Whether a stored session still works on the host: true, false (it was refused), rejects (no answer). */
  accepts?(address: string, token: string): Promise<boolean>;
}

export type SignInProblem =
  | 'empty'
  | 'not-an-address'
  | 'no-tls'
  | 'unreachable'
  | 'no-email-sign-in'
  | 'bad-email'
  | 'wrong-password'
  | 'short-password'
  | 'taken'
  | 'refused';

export type SignInStep = 'address' | 'checking' | 'email' | 'password' | 'create' | 'working' | 'signed-in';

export interface SignInView {
  step: SignInStep;
  /** The host being signed in to: its address. */
  address: string;
  email: string;
  problem: SignInProblem | null;
  /** The host's own words for why it refused, when it gave any. */
  detail: string;
}

export const MIN_PASSWORD = 8;

/** What each problem says, with the host named where it helps. */
export function problemWords(problem: SignInProblem, host: string, detail = ''): string {
  switch (problem) {
    case 'empty':
      return 'Enter a host address.';
    case 'not-an-address':
      return "That doesn't look like an address.";
    case 'no-tls':
      return 'Use an address that starts with https://.';
    case 'unreachable':
      return `Can't reach ${host}.`;
    case 'no-email-sign-in':
      return `${host} doesn't take email sign-in.`;
    case 'bad-email':
      return 'Enter an email address.';
    case 'wrong-password':
      return 'Wrong password. Try again.';
    case 'short-password':
      return `Use at least ${MIN_PASSWORD} characters.`;
    case 'taken':
      return 'That email already has an account here. Sign in instead.';
    case 'refused':
      return detail || `${host} turned that down.`;
  }
}

const NO_ANSWER = [0, 408, 502, 503, 504];
const REFUSED = [400, 401, 403];

/** Whether a call failed for want of an answer, rather than by one. */
export function failedToAnswer(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status === 'number') return NO_ANSWER.includes(status);
  const message = error instanceof Error ? `${error.name}: ${error.message}` : typeof error === 'string' ? error : '';
  return /failed to fetch|networkerror|network request failed|load failed|err_|econnrefused|enotfound|etimedout|abort|socket|websocket|connection (?:closed|refused|reset|lost)|timed? ?out/i.test(
    message,
  );
}

function wrongPassword(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status === 'number') return REFUSED.includes(status);
  const message = error instanceof Error ? error.message : '';
  return /password|credentials|unauthori[sz]ed|invalid login|incorrect|forbidden/i.test(message);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What the host said of a refusal, without the transport's own prefix ("RPC error 500: "). */
export function hostWords(error: unknown): string {
  const said = error instanceof Error ? error.message : '';
  return said.replace(/^RPC error \d+:\s*/i, '').trim();
}

export interface HostedSignIn {
  view(): SignInView;
  subscribe(listener: () => void): () => void;
  /** Takes an address and checks the host; moves to the email step when it takes email sign-in. */
  start(address: string): Promise<void>;
  /** Takes the email; goes on to the password, or, asked to create, to the new password. */
  submitEmail(email: string, create?: boolean): void;
  signIn(password: string): Promise<HostedSession | null>;
  createAccount(password: string): Promise<HostedSession | null>;
  /** One step back. */
  back(): void;
  /** Back to the first step with nothing kept. */
  reset(): void;
  /** The stored session, if the host still takes it; ends it when the host turned it down. */
  resume(): Promise<HostedSession | null>;
  /** Ends the session on the host (best effort) and here. */
  signOut(): Promise<void>;
}

export function createHostedSignIn(port: HostedPort, store: SessionStore): HostedSignIn {
  let state: SignInView = { step: 'address', address: '', email: '', problem: null, detail: '' };
  const listeners = new Set<() => void>();
  // Each call that was asked for is dropped when a newer step began, so a slow host cannot move a person back.
  let turn = 0;
  const set = (next: Partial<SignInView>) => {
    state = { ...state, ...next };
    for (const listener of [...listeners]) listener();
  };
  const fail = (problem: SignInProblem, step: SignInStep, detail = '') => set({ step, problem, detail });

  const finish = (address: string, email: string, token: string): HostedSession => {
    const session: HostedSession = { address, token, email };
    store.save(session);
    set({ step: 'signed-in', problem: null, detail: '' });
    return session;
  };

  const attempt = async (create: boolean, password: string): Promise<HostedSession | null> => {
    if (password.length < MIN_PASSWORD && create) {
      fail('short-password', 'create');
      return null;
    }
    const mine = ++turn;
    const { address, email } = state;
    const back: SignInStep = create ? 'create' : 'password';
    set({ step: 'working', problem: null, detail: '' });
    try {
      if (create) await port.create(address, email, password);
      const token = await port.login(address, email, password);
      if (mine !== turn) return null;
      return finish(address, email, token);
    } catch (error) {
      if (mine !== turn) return null;
      if (failedToAnswer(error)) fail('unreachable', back);
      else if (create) {
        const status = (error as { status?: unknown } | null)?.status;
        const said = hostWords(error);
        fail(/exist|already|taken|in use/i.test(said) || status === 409 ? 'taken' : 'refused', back, said);
      } else if (wrongPassword(error)) fail('wrong-password', back);
      else fail('refused', back, hostWords(error));
      return null;
    }
  };

  return {
    view: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async start(typed) {
      const parsed = parseHostAddress(typed);
      if (parsed.problem) {
        fail(parsed.problem, 'address');
        return;
      }
      const mine = ++turn;
      const address = parsed.address;
      set({ step: 'checking', address, problem: null, detail: '' });
      try {
        const check = await port.check(address);
        if (mine !== turn) return;
        if (!check.emailSignIn) fail('no-email-sign-in', 'address');
        else {
          store.remember(address);
          set({ step: 'email', problem: null });
        }
      } catch {
        if (mine === turn) fail('unreachable', 'address');
      }
    },
    submitEmail(typed, create = false) {
      const email = typed.trim();
      if (!EMAIL.test(email)) {
        fail('bad-email', 'email');
        return;
      }
      set({ email, step: create ? 'create' : 'password', problem: null, detail: '' });
    },
    signIn: (password) => attempt(false, password),
    createAccount: (password) => attempt(true, password),
    back() {
      turn += 1;
      const to: Partial<Record<SignInStep, SignInStep>> = {
        checking: 'address',
        email: 'address',
        password: 'email',
        create: 'email',
        working: 'email',
      };
      const step = to[state.step];
      if (step) set({ step, problem: null, detail: '' });
    },
    reset() {
      turn += 1;
      set({ step: 'address', address: '', email: '', problem: null, detail: '' });
    },
    async resume() {
      const { session } = store.read();
      if (!session) return null;
      const accepts = port.accepts ? (a: string, t: string) => port.accepts!(a, t) : undefined;
      if (accepts) {
        try {
          if (!(await accepts(session.address, session.token))) {
            store.clearSession();
            return null;
          }
        } catch {
          // No answer says nothing of the session: it stays, and the host is unreachable until it answers.
          throw new HostUnreachable(session.address);
        }
      }
      set({ step: 'signed-in', address: session.address, email: session.email, problem: null });
      return session;
    },
    async signOut() {
      const { session } = store.read();
      store.clearSession();
      turn += 1;
      set({ step: 'address', address: '', email: '', problem: null, detail: '' });
      if (!session) return;
      try {
        await port.logout(session.address, session.token);
      } catch {
        // The host is gone or already forgot it: this device is signed out all the same.
      }
    },
  };
}

/** The host did not answer while a stored session was checked. */
export class HostUnreachable extends Error {
  constructor(readonly address: string) {
    super(`Can't reach ${address}.`);
    this.name = 'HostUnreachable';
  }
}
