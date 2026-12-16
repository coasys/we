/**
 * contracts.json again, on WE's stores with no framework under them: composed by the same
 * `composeStores` the app calls, on the test reactivity port (sibling effects shuffled, equal
 * writes waking) and the test platform, in the node project — no Solid, no jsdom, no window. Every
 * vector the app's own host passes (`contracts.test.tsx`) passes here, so what the file pins is the
 * stores' behaviour and not Solid's or the browser's. A picture is stored through the test
 * platform's image codec, which keeps the bytes as they came.
 */
import { describe, expect, it } from 'vitest';

import { neutralContractHost, runContractCase } from '../../../app-shell/tests/support/contractHost.ts';
import { contractRun, contractVectorInput, contractVectorOutcome, readContractVectors } from '../src/contracts';

const file = readContractVectors();

describe('contract vectors on the stores alone', () => {
  for (const vector of file.cases) {
    it(
      vector.id,
      async () => {
        expect(
          await runContractCase(contractRun(contractVectorInput(vector), file.worlds), neutralContractHost),
        ).toEqual(contractVectorOutcome(vector));
      },
      30_000,
    );
  }
});
