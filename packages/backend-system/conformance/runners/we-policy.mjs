// WE's judgement, bound to the policy vectors' contract: `judge(policy, request, who) → refusal | null`.
//
//   node policy.mjs --judge we-policy.mjs
//
// The one place WE's evaluator meets the contract. WE's own test runs the vectors through this
// function, and so does the command above, so the two runs are the same run. It reads the built
// `@we/backend-shared`: run `pnpm --filter @we/backend-shared build` first.

import { evaluate, readPolicy } from '@we/backend-shared';

/** Read the stored document leniently, then judge the request. */
export function judge(policy, request, who) {
  const read = readPolicy(policy);
  // The vector file holds only documents that read as a policy; one that does not is a broken file.
  if (!read) throw new Error('the policy document does not read as a policy');
  return evaluate(read, request, who);
}
