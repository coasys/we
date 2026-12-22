import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { checkChain, fingerprint, makeChain } from './chain';

const TEXTS = ['0 · creates', '1 · adds a laptop', '2 · changes the lock', '3 · removes the phone'];

describe('the example chain', () => {
  it('uses real SHA-256 fingerprints', async () => {
    const line = { text: 'a line', before: null };
    const expected = createHash('sha256').update('{"line":"a line","before":null}').digest('hex');
    expect(await fingerprint(line)).toBe(expected);
  });

  it('fits when nothing was changed', async () => {
    const { brokenAt, fingerprints } = await checkChain(await makeChain(TEXTS));
    expect(brokenAt).toBe(-1);
    expect(new Set(fingerprints).size).toBe(TEXTS.length);
  });

  it('breaks at the line after the changed one', async () => {
    const honest = await makeChain(TEXTS);
    for (const changed of [0, 1, 2]) {
      const chain = honest.map((line, i) => (i === changed ? { ...line, text: 'something else' } : line));
      expect((await checkChain(chain)).brokenAt).toBe(changed + 1);
    }
  });
});
