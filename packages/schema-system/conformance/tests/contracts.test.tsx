/**
 * contracts.json against WE's stores: every vector run again from the file alone — its world, its
 * address, its action — and what WE produces now compared with what the file says. Here, in the
 * solid project, on the app's own host: Solid's port needs the browser build of solid-js, and the
 * browser platform needs jsdom. `contractsNeutral.test.ts` runs the same file with neither.
 *
 * A store action that stops telling its readers it changed, or changes the wrong thing, fails the
 * case naming it. So does a case edited in `src/cases/contracts.ts` without re-recording.
 */
import { HOST_CONTRACTS } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { runContractCase, worldEntities } from '../../../app-shell/tests/support/contractHost.ts';
import { solidContractHost } from '../../../app-shell/tests/support/contractHostSolid.ts';
import { CONTRACT_CASES, CONTRACT_WORLDS, contractWorldEntities } from '../src/cases/contracts';
import { contractRun, contractVectorInput, contractVectorOutcome, readContractVectors } from '../src/contracts';

const file = readContractVectors();

describe('contract vectors re-record to the committed content', () => {
  it('holds every case and world, each as written', () => {
    expect(file.cases.map(contractVectorInput)).toEqual(JSON.parse(JSON.stringify(CONTRACT_CASES)));
    expect(file.worlds).toEqual(JSON.parse(JSON.stringify(CONTRACT_WORLDS)));
  });

  it('names each contract at the version it defines, and the record types its worlds hold', () => {
    expect(file.contracts).toEqual(Object.fromEntries(HOST_CONTRACTS.map((p) => [p.id, p.version])));
    expect(file.entities).toEqual(worldEntities(contractWorldEntities()));
  });

  for (const vector of file.cases) {
    it(
      vector.id,
      async () => {
        expect(await runContractCase(contractRun(contractVectorInput(vector), file.worlds), solidContractHost)).toEqual(
          contractVectorOutcome(vector),
        );
      },
      30_000,
    );
  }
});
