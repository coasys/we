/**
 * An unlock whose reply timed out is not a refused unlock.
 *
 * The client abandons an RPC after 30s, but the executor goes on starting Holochain and loading
 * languages, and says so with an `agent-status-changed` event when it is done. A cold start — or a
 * handler held up on a remote server — outlasts that, and the shell used to report the 408 as
 * "Incorrect password" about a password that had been accepted.
 */
import { RpcError } from '@coasys/ad4m';
import { isAgentExists, isCredentialsRefused, isSessionTimeout } from '@we/backend-shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAd4mAgentSession } from '../src/lifecycleAdapter';

type StatusListener = (status: unknown) => void;

/** A client whose unlock does what the test says, and whose status events the test can fire. */
function fakeClient(unlock: () => Promise<unknown>) {
  let listener: StatusListener = () => {};
  const client = {
    agent: { unlock },
    on: (type: string, l: (event: { agent: unknown }) => void) => {
      if (type === 'agent-status-changed') listener = (status) => l({ agent: status });
      return () => {};
    },
  };
  return { client, emitStatus: (status: unknown) => listener(status) };
}

const timedOut = () => Promise.reject(new RpcError(408, "RPC call 'agent.unlock' timed out after 30000ms"));

describe('AD4M agent session — unlock that outlasts the RPC timeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // The file-storage install after a successful unlock is best-effort and warns against a fake.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('waits for the executor to announce the unlock, and resolves', async () => {
    const { client, emitStatus } = fakeClient(timedOut);
    const unlocking = createAd4mAgentSession(client).signIn({ kind: 'password', password: 'pw' });

    await vi.advanceTimersByTimeAsync(60_000);
    emitStatus({ isUnlocked: true, did: 'did:key:zAgent' });

    await expect(unlocking).resolves.toBeUndefined();
  });

  it('does not count a status event that is still locked', async () => {
    const { client, emitStatus } = fakeClient(timedOut);
    const unlocking = createAd4mAgentSession(client).signIn({ kind: 'password', password: 'pw' });
    const outcome = unlocking.then(
      () => 'resolved',
      () => 'rejected',
    );

    emitStatus({ isUnlocked: false });
    await vi.advanceTimersByTimeAsync(1_000);

    expect(await Promise.race([outcome, Promise.resolve('pending')])).toBe('pending');
    emitStatus({ isUnlocked: true });
    await expect(unlocking).resolves.toBeUndefined();
  });

  it('gives up with a SessionTimeoutError when the executor never announces it', async () => {
    const { client } = fakeClient(timedOut);
    const unlocking = createAd4mAgentSession(client).signIn({ kind: 'password', password: 'pw' });
    const settled = unlocking.catch((err: unknown) => err);

    await vi.advanceTimersByTimeAsync(150_000);

    expect(isSessionTimeout(await settled)).toBe(true);
  });

  it('waits out a timeout thrown by another copy of the SDK', async () => {
    // A client built from another copy of the SDK (`@coasys/connect` bundles its own) throws that
    // copy's `RpcError`, a different class from the one `@coasys/ad4m` exports — this stands in for
    // it, with the same shape.
    class BundledRpcError extends Error {
      constructor(
        public status: number,
        body: string,
      ) {
        super(`RPC error ${status}: ${body}`);
      }
    }
    const { client, emitStatus } = fakeClient(() =>
      Promise.reject(new BundledRpcError(408, "RPC call 'agent.unlock' timed out after 30000ms")),
    );
    const unlocking = createAd4mAgentSession(client).signIn({ kind: 'password', password: 'pw' });

    await vi.advanceTimersByTimeAsync(60_000);
    emitStatus({ isUnlocked: true, did: 'did:key:zAgent' });

    await expect(unlocking).resolves.toBeUndefined();
  });

  it("answers the executor's wrong passphrase with a CredentialsRefusedError, without waiting", async () => {
    // `wallet.rs` words, sent as a 500 like any internal fault.
    const { client } = fakeClient(() => Promise.reject(new RpcError(500, 'wrong passphrase or corrupt keystore')));

    const err = await createAd4mAgentSession(client)
      .signIn({ kind: 'password', password: 'wrong' })
      .catch((e: unknown) => e);
    expect(isCredentialsRefused(err)).toBe(true);
  });

  it.each([
    ['a dropped connection', new RpcError(503, 'WebSocket connection closed')],
    ['a poisoned agent service', new RpcError(500, 'Agent service unavailable')],
    ['an agent that is not ready', new RpcError(500, 'Agent not initialized')],
    ['a keystore of a format it cannot read', new RpcError(500, 'unsupported keystore format: version 3, KDF x')],
  ])('rethrows %s as it came, never as refused credentials', async (_what, failure) => {
    const { client } = fakeClient(() => Promise.reject(failure));

    const err = await createAd4mAgentSession(client)
      .signIn({ kind: 'password', password: 'right' })
      .catch((e: unknown) => e);
    expect(err).toBe(failure);
    expect(isCredentialsRefused(err)).toBe(false);
  });
});

describe('AD4M agent session — signing out', () => {
  function lockingClient() {
    const locks: string[] = [];
    const client = {
      agent: { unlock: async () => ({}), lock: async (passphrase: string) => void locks.push(passphrase) },
      on: () => () => {},
    };
    return { client, locks };
  }

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('locks with the passphrase it was signed in with', async () => {
    const { client, locks } = lockingClient();
    const session = createAd4mAgentSession(client);
    await session.signIn({ kind: 'password', password: 'right' });

    await expect(session.signOut()).resolves.toBe(true);
    expect(locks).toEqual(['right']);
  });

  it('answers false, and locks nothing, for a session it did not begin', async () => {
    // A wrong passphrase would re-key the running agent, so there is no guess to send.
    const { client, locks } = lockingClient();
    await expect(createAd4mAgentSession(client).signOut()).resolves.toBe(false);
    expect(locks).toEqual([]);
  });
});

describe('AD4M agent session — signing up where an agent exists', () => {
  function generatingClient(generate: () => Promise<unknown>) {
    return { agent: { generate }, on: () => () => {} };
  }

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("answers the executor's 409 with an AgentExistsError, so the shell can ask for sign-in", async () => {
    const refusal = new RpcError(409, 'the agent is already initialised; unlock it with agent.unlock instead');
    const session = createAd4mAgentSession(generatingClient(() => Promise.reject(refusal)));

    const err = await session.signUp({ kind: 'password', password: 'pw' }).catch((e: unknown) => e);
    expect(isAgentExists(err)).toBe(true);
    // Nothing was signed in, so there is nothing to sign out.
    await expect(session.signOut()).resolves.toBe(false);
  });

  it("reads the 409 from the shape of the bundled SDK's error too", async () => {
    const bundled = Object.assign(new Error('RPC error 409: already initialised'), { status: 409 });
    const session = createAd4mAgentSession(generatingClient(() => Promise.reject(bundled)));
    expect(isAgentExists(await session.signUp({ kind: 'password', password: 'pw' }).catch((e: unknown) => e))).toBe(
      true,
    );
  });

  it('rethrows any other refusal as it came', async () => {
    const refusal = new RpcError(500, 'Failed to start Holochain');
    const session = createAd4mAgentSession(generatingClient(() => Promise.reject(refusal)));
    await expect(session.signUp({ kind: 'password', password: 'pw' })).rejects.toBe(refusal);
  });
});
