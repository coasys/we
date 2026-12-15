// WE's consensus test, bound to the workflow vectors' contract for `consensus.json`:
// `holds(rule, grants, votes) → boolean`.
//
//   node workflows.mjs --implementation we-workflows.mjs
//
// The one place WE's rule meets the contract. It needs no backend, so the command above runs the
// consensus cases and skips the kinds that need an engine (`open`, `complete`), which WE's backend
// suite runs through the same runner. It reads the built `@we/backend-shared`: run
// `pnpm --filter @we/backend-shared build` first.

import { consensusHolds } from '@we/backend-shared';

/** Whether `rule` holds over `votes` (each voter's last), counting the holders `grants` name, less the revoked. */
export function holds(rule, grants, votes) {
  const holdersOf = (who) => {
    if (who === undefined || who === 'members') return null;
    if (typeof who === 'object' && 'role' in who)
      return new Set(grants.filter((g) => g.role === who.role && !g.revoked).map((g) => g.agent));
    throw new Error(`the vectors name roles only, not ${JSON.stringify(who)}`);
  };
  return consensusHolds(rule, new Map(Object.entries(votes)), holdersOf) === true;
}
