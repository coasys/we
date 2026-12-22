/**
 * readHostRefusal: the code of a host's refusal, read from the message the executor sends, with the
 * limit a `too-large` names and the wait a `rate-limited` asks for.
 */
import { describe, expect, it } from 'vitest';

import { readHostRefusal } from './host';

/** An error as the SDK rejects with it: the status and the executor's message, and its data. */
const rpcError = (message: string, data?: unknown) => Object.assign(new Error(message), { data });

describe('readHostRefusal', () => {
  it('reads the code, and the limit a too-large names', () => {
    expect(readHostRefusal(rpcError('RPC error 400: too-large: 2000 bytes is over the limit of 1000'))).toEqual({
      code: 'too-large',
      limitBytes: 1000,
    });
  });

  it('reads the wait a rate-limited asks for from its data', () => {
    expect(readHostRefusal(rpcError('RPC error 429: rate-limited: retry in 30 s', { retryAfter: 30 }))).toEqual({
      code: 'rate-limited',
      retryAfterSecs: 30,
    });
  });

  it('reads a code with no status in front', () => {
    expect(readHostRefusal(new Error('busy: an export or import is open already'))?.code).toBe('busy');
  });

  it('is null for an error that carries no refusal', () => {
    expect(readHostRefusal(new Error('connect ECONNREFUSED'))).toBeNull();
    expect(readHostRefusal(new Error('The host session was closed.'))).toBeNull();
    expect(readHostRefusal('too-large: x')).toBeNull();
  });
});
