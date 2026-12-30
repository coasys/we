/**
 * The platform signer is the executor's session statement, with the platform's origin as audience.
 * Written over a fake of the one SDK call it makes.
 */
import { describe, expect, it, vi } from 'vitest';

import { createAd4mPlatformSignerPort } from './platformSignerPort';

describe('createAd4mPlatformSignerPort', () => {
  it('asks the executor to sign a login statement for the platform origin and the challenge', async () => {
    const signed = { statement: 'abc', signature: 'def' };
    const signSessionStatement = vi.fn().mockResolvedValue(signed);
    const port = createAd4mPlatformSignerPort({ signSessionStatement } as never);

    const proof = await port.sign({
      executor: 'did:key:exec',
      url: 'https://api.example.org/v1/x',
      challenge: 'nonce-1',
    });

    expect(proof).toBe(signed);
    expect(signSessionStatement).toHaveBeenCalledTimes(1);
    expect(signSessionStatement.mock.calls[0]![0]).toMatchObject({
      v: 1,
      purpose: 'login',
      executor: 'did:key:exec',
      audience: 'https://api.example.org',
      challenge: 'nonce-1',
      client: { kind: 'native' },
    });
    expect(typeof signSessionStatement.mock.calls[0]![0].issuedAt).toBe('number');
  });

  it('lets the executor’s refusal through', async () => {
    const signSessionStatement = vi.fn().mockRejectedValue(new Error('operator only'));
    const port = createAd4mPlatformSignerPort({ signSessionStatement } as never);
    await expect(port.sign({ executor: 'e', url: 'https://api.example.org', challenge: 'n' })).rejects.toThrow(
      'operator only',
    );
  });
});
