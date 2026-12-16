import type { Ad4mClient } from '@coasys/ad4m';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { readLocalAgent } from './localExecutor';

const connection = async () => ({ port: 12000, token: 'test-credential' });

function client(status: () => Promise<unknown>) {
  return { agent: { status: vi.fn(status) }, close: vi.fn() } as unknown as Pick<Ad4mClient, 'agent' | 'close'>;
}

describe('readLocalAgent', () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    ['none made', { isInitialized: false, isUnlocked: false }, { hasAgent: false, unlocked: false }],
    ['locked', { isInitialized: true, isUnlocked: false }, { hasAgent: true, unlocked: false }],
    ['unlocked', { isInitialized: true, isUnlocked: true }, { hasAgent: true, unlocked: true }],
  ])("reads this computer's agent with no session: %s", async (_, answer, read) => {
    const made = client(async () => answer);
    const connect = vi.fn(() => made);
    expect(await readLocalAgent(connection, connect)).toEqual(read);
    expect(connect).toHaveBeenCalledWith('http://localhost:12000', 'test-credential');
    expect(made.close).toHaveBeenCalledTimes(1);
  });

  it('waits for an executor still starting', async () => {
    vi.useFakeTimers();
    let asked = 0;
    const made = client(async () => {
      asked += 1;
      if (asked < 3) throw new Error('not up yet');
      return { isInitialized: true, isUnlocked: false };
    });
    const read = readLocalAgent(connection, () => made);
    await vi.runAllTimersAsync();
    expect(await read).toEqual({ hasAgent: true, unlocked: false });
  });

  it('gives up on one that never answers, and closes its client', async () => {
    vi.useFakeTimers();
    const made = client(async () => Promise.reject(new Error('not up yet')));
    const refused = expect(readLocalAgent(connection, () => made)).rejects.toThrow('did not become ready');
    await vi.runAllTimersAsync();
    await refused;
    expect(made.close).toHaveBeenCalledTimes(1);
  });
});
