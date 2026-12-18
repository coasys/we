/**
 * The four calls signing in to a host is made of, over `@coasys/ad4m`'s client: the RPCs
 * `runtime.multiUserEnabled` (does the host take accounts), `user.create`, `user.login` and
 * `user.logout`, and `agent.status` for whether a kept session still works.
 *
 * Each call uses a client of its own and closes it: nothing here keeps a socket open between steps.
 */
import { Ad4mClient } from '@coasys/ad4m';
import type { HostCheck, HostedPort } from '@we/app-shell/shared';

/** What a host answers when a call fails at the network, for the sign-in's words. */
const unreachable = (error: unknown): Error => (error instanceof Error ? error : new TypeError('Failed to fetch'));

async function withClient<T>(
  address: string,
  token: string | undefined,
  run: (client: Ad4mClient) => Promise<T>,
): Promise<T> {
  const client = new Ad4mClient(address, token);
  try {
    return await run(client);
  } finally {
    client.close();
  }
}

export function createHostedPort(): HostedPort {
  return {
    async check(address): Promise<HostCheck> {
      try {
        return { emailSignIn: await withClient(address, undefined, (c) => c.runtime.multiUserEnabled()) };
      } catch (error) {
        throw unreachable(error);
      }
    },
    login: (address, email, password) => withClient(address, undefined, (c) => c.agent.loginUser(email, password)),
    async create(address, email, password) {
      const made = await withClient(address, undefined, (c) => c.agent.createUser(email, password));
      if (!made.success) throw new Error(made.error || 'The host did not make the account.');
    },
    logout: (address, token) => withClient(address, token, (c) => c.agent.logout()).then(() => undefined),
    async accepts(address, token) {
      try {
        await withClient(address, token, async (c) => {
          await c.agent.status();
        });
        return true;
      } catch (error) {
        const status = (error as { status?: unknown } | null)?.status;
        if (status === 401 || status === 403) return false;
        throw error;
      }
    },
  };
}
