/**
 * `consensusHolds` where the vectors cannot reach: a holder it is not told about. The recorded cases of
 * every rule form are the consensus vectors (`conformance/vectors/workflows/consensus.json`), run
 * through this function by `@we/backend-conformance`.
 */
import { describe, expect, it } from 'vitest';

import { consensusHolds } from './consensus';

const A = 'did:example:ann';
const lead = { role: 'lead' };

describe('consensusHolds', () => {
  it('says what it could not judge rather than guessing', () => {
    expect(consensusHolds({ atLeast: 1, of: lead }, new Map([[A, 'accept']]), () => undefined)).toBeNull();
    expect(
      consensusHolds({ anyOf: [{ atLeast: 1, of: lead }, { atLeast: 1 }] }, new Map([[A, 'accept']]), (w) =>
        w === undefined ? null : undefined,
      ),
    ).toBe(true);
  });
});
