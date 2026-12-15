/**
 * Whether the viewer may take an action in the space on screen — for a template choosing what to
 * offer. See `canFrom` in `shared/spacePolicy.ts`; the write is checked again when it is made, so a
 * template that offers too much is refused, not obeyed. A record's author is read as the person it
 * speaks for, through the host (`FunctionHost.personOf`), since the viewer is a person.
 */
import { type FunctionHost, NO_FUNCTION_HOST } from '@we/module-shared';

import { scopeCanNow } from '../scopeCan';
import { canFrom, type SpacePolicyView } from '../spacePolicy';

export function can(
  options: { policy?: unknown; action?: unknown; record?: unknown },
  host: FunctionHost = NO_FUNCTION_HOST,
): boolean {
  if (!options || typeof options.action !== 'string') return false;
  // An action the space's scope declares on this record is the scope's to judge (CAN).
  const scoped = scopeCanNow()?.answer(options.action, options.record);
  if (scoped !== undefined) return scoped;
  return canFrom(options.policy as SpacePolicyView | undefined, options.action, options.record, host.personOf);
}
