/**
 * A step's requirement in words: one a form holds and has not saved yet, named by the picker's word
 * ("comment"), or a saved one as a task state lists it, an entity name with its conditions. A saved
 * requirement carries no words of its own, so every screen says it the same way through this.
 */
import { evidenceSubjectOf } from '../evidenceSubjects';
import { evidenceLabel } from '../workflowViews';

export function requirementLabel(options: { entity?: unknown; where?: unknown; via?: unknown; min?: unknown }): string {
  const entity = typeof options?.entity === 'string' ? options.entity : '';
  if (!entity) return '';
  const where =
    options.where && typeof options.where === 'object' && !Array.isArray(options.where)
      ? (options.where as Record<string, string>)
      : undefined;
  const via = typeof options.via === 'string' && options.via ? { relation: options.via } : undefined;
  const min = typeof options.min === 'number' && options.min >= 1 ? Math.floor(options.min) : undefined;
  return evidenceLabel({
    kind: 'evidence',
    ...(where ? { entity, where } : evidenceSubjectOf(entity)),
    ...(via ? { via } : {}),
    ...(min ? { min } : {}),
  });
}
