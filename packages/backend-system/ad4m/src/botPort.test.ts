/**
 * The bot port reads what the executor's `bot.*` calls answer (the SDK's generated shapes), turns
 * `bot.setGrant`'s 409s into a neutral conflict, words the 403s `login-required` and `bot-limit` for
 * the person, and pages the activity log by `before`.
 */
import type { BotActivity, BotAgent, CreatedBot } from '@coasys/ad4m';
import { isBotGrantConflict } from '@we/backend-shared';
import { describe, expect, it, vi } from 'vitest';

import { type BotClientLike, createAd4mBotPort, readActivity } from './botPort';
import { createAd4mIdentityPort } from './identityPort';
import { missingExecutorMethods, resetMissingExecutorMethods } from './missingMethods';

const BOT = 'did:key:z6MkBot';

const agent: BotAgent = {
  did: BOT,
  name: 'Test bot',
  owner: 'did:scid:coasys:1:QmScid',
  offerId: 'o1',
  createdAt: 1_760_000_000,
  grant: {
    spaces: ['neighbourhood://QmSpaceA'],
    can: ['read', 'write'],
    expires: null,
    state: 'active',
    version: 2,
    updatedAt: 9,
  },
  key: { keyId: 'd3', verdict: 'notInLog', can: ['read', 'write'], expires: 1_790_000_000 },
};

/** An `RpcError` as the client throws it: a status and the server's body. */
function rpcError(status: number, body: string) {
  return Object.assign(new Error(`RPC error ${status}: ${body}`), { name: 'RpcError', status, body });
}

function botClient(overrides: Partial<BotClientLike> = {}): BotClientLike {
  return {
    createAgent: vi.fn(async () => ({}) as unknown),
    setGrant: vi.fn(async () => agent),
    grant: vi.fn(async () => agent),
    list: vi.fn(async () => [agent]),
    log: vi.fn(async () => []),
    ...overrides,
  };
}

describe('the AD4M bot port', () => {
  it('reads a bot, its grant and its key in neutral terms', async () => {
    const [bot] = await createAd4mBotPort(botClient()).list();
    expect(bot).toEqual({
      did: BOT,
      name: 'Test bot',
      owner: 'did:scid:coasys:1:QmScid',
      createdAt: 1_760_000_000,
      // A grant names a space by its neighbourhood URL; the port by the space's shared id.
      grant: { spaces: ['QmSpaceA'], can: ['read', 'write'], expires: null, state: 'active', version: 2, updatedAt: 9 },
      key: { keyId: 'd3', verdict: 'not-in-log', can: ['read', 'write'], expires: 1_790_000_000 },
    });
  });

  it('reads a bot whose key the holder has not confirmed yet as having none', async () => {
    const port = createAd4mBotPort(botClient({ grant: async () => ({ ...agent, key: null }) }));
    expect((await port.grant(BOT)).key).toBeNull();
  });

  it('makes a bot from the offer, trimmed, and answers its match code and credential', async () => {
    const made: CreatedBot = {
      did: BOT,
      key: 'z6MkKey',
      owner: 'did:scid:coasys:1:QmScid',
      offerId: 'o1',
      matchCode: 'R7K Q2M',
      expires: 1_760_000_300,
      token: 'throwaway-token',
    };
    const client = botClient({ createAgent: vi.fn(async () => made) });
    const created = await createAd4mBotPort(client).create('  coasys:offer:1:x \n', ' Test bot ');
    expect(client.createAgent).toHaveBeenCalledWith('coasys:offer:1:x', 'Test bot');
    expect(created).toEqual({
      did: BOT,
      owner: 'did:scid:coasys:1:QmScid',
      matchCode: 'R7K Q2M',
      expires: 1_760_000_300,
      token: 'throwaway-token',
    });
  });

  it('sends the whole grant with the version it replaces, naming each space by its neighbourhood URL', async () => {
    const client = botClient();
    const grant = {
      spaces: ['QmSpaceA', 'QmSpaceB'],
      can: ['read' as const],
      expires: 1_800_000_000,
      state: 'paused' as const,
      version: 2,
    };
    await createAd4mBotPort(client).setGrant(BOT, grant);
    expect(client.setGrant).toHaveBeenCalledWith(BOT, {
      ...grant,
      spaces: ['neighbourhood://QmSpaceA', 'neighbourhood://QmSpaceB'],
    });
  });

  it('turns a stale version into a conflict that names the version now', async () => {
    const port = createAd4mBotPort(
      botClient({
        setGrant: async () => {
          throw rpcError(409, 'version: the grant changed, its version is now 5');
        },
      }),
    );
    const refused = await port.setGrant(BOT, { ...agent.grant, version: 2 }).catch((e: unknown) => e);
    expect(isBotGrantConflict(refused)).toBe(true);
    expect(refused).toMatchObject({ reason: 'version', version: 5 });
  });

  it('turns a change to a revoked grant into a conflict for good', async () => {
    const port = createAd4mBotPort(
      botClient({
        setGrant: async () => {
          throw rpcError(409, 'bot-revoked: a revoked grant never changes');
        },
      }),
    );
    const refused = await port.setGrant(BOT, { ...agent.grant, state: 'active' }).catch((e: unknown) => e);
    expect(refused).toMatchObject({ reason: 'revoked' });
    expect(String((refused as Error).message)).toContain('removed');
  });

  it('says in plain words that an app session cannot revoke, resume or widen', async () => {
    const port = createAd4mBotPort(
      botClient({
        setGrant: async () => {
          throw rpcError(
            403,
            "login-required: only the operator or a user's login widens or revokes a bot's grant, not an app",
          );
        },
      }),
    );
    const refused = await port.setGrant(BOT, { ...agent.grant, state: 'revoked' }).catch((e: unknown) => e);
    expect(isBotGrantConflict(refused)).toBe(false);
    expect((refused as Error).message).toContain('sign in on the computer that runs it');
    expect((refused as Error).message).not.toContain('login-required');
  });

  it('says in plain words that there is no room for another bot', async () => {
    const port = createAd4mBotPort(
      botClient({
        createAgent: async () => {
          throw rpcError(403, 'bot-limit: at most 16 bots per owner');
        },
      }),
    );
    await expect(port.create('coasys:offer:1:x', 'Test bot')).rejects.toThrow('no room for another');
  });

  it('passes any other refusal to make a bot on as it came', async () => {
    const spent = rpcError(400, 'offer: this offer is already claimed');
    const port = createAd4mBotPort(
      botClient({
        createAgent: async () => {
          throw spent;
        },
      }),
    );
    await expect(port.create('coasys:offer:1:x', 'Test bot')).rejects.toBe(spent);
  });

  it('passes any other refusal on as it came', async () => {
    const outside = rpcError(400, 'not-in-can: the key may not write');
    const port = createAd4mBotPort(
      botClient({
        setGrant: async () => {
          throw outside;
        },
      }),
    );
    await expect(port.setGrant(BOT, { ...agent.grant, can: ['write'] })).rejects.toBe(outside);
  });

  it('pages the activity log by the entry it is older than', async () => {
    const entries: BotActivity[] = [
      {
        id: 7,
        at: 30,
        method: 'perspective.addLink',
        action: 'write',
        space: 'neighbourhood://QmSpaceA',
        reason: 'Summarise the call',
        outcome: 'allowed',
      },
      {
        id: 6,
        at: 20,
        method: 'perspective.addLink',
        action: 'write',
        space: 'perspective-uuid',
        reason: 'Tidy up',
        outcome: 'bot-grant',
      },
      { id: 5, at: 10, method: 'agent.status', action: null, space: null, reason: null, outcome: 'not-in-can' },
    ];
    const client = botClient({ log: vi.fn(async () => entries) });
    const port = createAd4mBotPort(client);
    const page = await port.log(BOT, { before: 8, limit: 3 });
    expect(client.log).toHaveBeenCalledWith(BOT, { before: 8, limit: 3 });
    expect(page.map((e) => [e.id, e.allowed, e.refusal])).toEqual([
      [7, true, null],
      [6, false, 'bot-grant'],
      [5, false, 'not-in-can'],
    ]);
    expect(page[0].reason).toBe('Summarise the call');
    // A shared space by its shared id; one with no neighbourhood by the id the executor gave.
    expect(page.map((e) => e.space)).toEqual(['QmSpaceA', 'perspective-uuid', null]);
    await port.log(BOT);
    expect(client.log).toHaveBeenLastCalledWith(BOT, { before: undefined, limit: undefined });
  });

  it('never reads an outcome it does not know as allowed', () => {
    expect(readActivity({ id: 1, outcome: '' })).toMatchObject({ allowed: false, refusal: 'refused' });
    expect(readActivity({ id: 1, outcome: 'Allowed' })).toMatchObject({ allowed: false });
  });
});

describe('bots on the AD4M identity port', () => {
  const identity = { status: async () => ({ did: null }), log: async () => ({}), devices: async () => [] };

  it('turns bots on, and offers the port, on an executor that answers bot.list', async () => {
    const port = createAd4mIdentityPort({ identity, bot: botClient() });
    expect((await port.capabilities()).bots).toBe(true);
    expect(port.bots).toBeDefined();
  });

  it('leaves bots off on an executor that predates them, and records why', async () => {
    resetMissingExecutorMethods();
    const bot = botClient({
      list: async () => {
        throw rpcError(404, 'Unknown type: bot.list');
      },
    });
    const port = createAd4mIdentityPort({ identity, bot });
    expect((await port.capabilities()).bots).toBe(false);
    expect(missingExecutorMethods().map((m) => m.method)).toContain('bot.list');
  });

  it('offers no bots on an SDK without them', async () => {
    const port = createAd4mIdentityPort({ identity });
    expect((await port.capabilities()).bots).toBe(false);
    expect(port.bots).toBeUndefined();
  });
});
