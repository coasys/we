/**
 * The contract vectors on the app's own host, cut into `CONTRACT_PARTS` files. Vitest runs one file
 * in one worker, and each case renders in jsdom, so one file holding every case is the longest
 * single run of the package. Part `n` runs every case whose index leaves `n` over `CONTRACT_PARTS`.
 */
import { expect, it } from 'vitest';

import { runContractCase } from '../../../../app-shell/tests/support/contractHost.ts';
import { solidContractHost } from '../../../../app-shell/tests/support/contractHostSolid.ts';
import { contractRun, contractVectorInput, contractVectorOutcome, readContractVectors } from '../../src/contracts';

const CONTRACT_PARTS = 4;

export function itContractCases(part: number): void {
  const file = readContractVectors();
  file.cases.forEach((vector, index) => {
    if (index % CONTRACT_PARTS !== part) return;
    it(
      vector.id,
      async () => {
        expect(await runContractCase(contractRun(contractVectorInput(vector), file.worlds), solidContractHost)).toEqual(
          contractVectorOutcome(vector),
        );
      },
      30_000,
    );
  });
}
