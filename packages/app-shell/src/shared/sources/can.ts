/**
 * Whether the viewer may take an action in the space on screen, and why not — for a template choosing
 * what to offer. The host judges: under the policy a template passes, or, with none, under the policy
 * of the space on screen (`FunctionHost.policy`). See `canFrom` / `whyFrom` in `shared/spacePolicy.ts`;
 * the write is checked again when it is made, so a template that offers too much is refused, not
 * obeyed. A record's author is read as the person it speaks for, through the host
 * (`FunctionHost.personOf`), since the viewer is a person.
 */
import { type FunctionHost, NO_FUNCTION_HOST } from '@we/module-shared';

import { canFrom, type SpacePolicyView, whyFrom } from '../spacePolicy';

type Options = { policy?: unknown; action?: unknown; record?: unknown };

const policyOf = (options: Options, host: FunctionHost) =>
  (options.policy ?? host.policy?.()) as SpacePolicyView | undefined;

export function can(options: Options, host: FunctionHost = NO_FUNCTION_HOST): boolean {
  if (!options || typeof options.action !== 'string') return false;
  return canFrom(policyOf(options, host), options.action, options.record, host.personOf);
}

export function why(options: Options, host: FunctionHost = NO_FUNCTION_HOST): { why: string; message: string } | null {
  if (!options || typeof options.action !== 'string')
    return { why: 'unknown-action', message: 'No action was named to judge.' };
  return whyFrom(policyOf(options, host), options.action, options.record, host.personOf);
}
