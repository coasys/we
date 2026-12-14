// The second part of the contract vectors on the app's own host; see `contracts.test.tsx`.
import { describe } from 'vitest';

import { itContractCases } from './support/contractParts';

describe('contract vectors re-record to the committed content, part 2', () => itContractCases(1));
