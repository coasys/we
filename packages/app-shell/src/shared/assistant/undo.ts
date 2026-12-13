/**
 * Undoing one of the assistant's replies: putting back what it changed, newest change first.
 *
 * A reply's changes are what its tools said they wrote (`RecordChange`), each change to a record
 * that already existed carrying the values it replaced, plus the space's look where the reply gave it
 * one. Kept in memory by the store for the session, never written to the space: a template's previous
 * design can be most of a template, and every member would replicate it for a button only the person
 * who asked can press.
 *
 * Each change is put back the way it was made — a record's fields through the app's own edit
 * (`core.editRecord`), so the space's rules judge the undo as they judged the change; a template or a
 * theme through its record, its version moved on rather than back, since the template and theme tools
 * refuse a write against a version that has moved, and a version going backwards would read as stale.
 *
 * What cannot be put back is said, not hidden: a deleted record is gone, and a change whose earlier
 * values were not kept stays.
 */
import type { RecordChange } from '@we/agent-tools';
import type { Policy, WorkflowDefinition } from '@we/backend-shared';
import { type DatasetProxy, getEntityForDataset, isOperationError } from '@we/entities';

import type { Operations } from '../invokeOperation';

/**
 * One change a reply made: a record's; the space's look; the space's rules, as they were before; or
 * a flow, as it was before (`null` for one the reply made).
 */
export type ReplyChange =
  | RecordChange
  | { spaceTheme: string | undefined }
  | { policy: Policy }
  | { flow: string; before: WorkflowDefinition | null };

export interface UndoDeps {
  space: DatasetProxy;
  /** The person's own dataset, where a record made "for me" went. */
  library: DatasetProxy | null;
  invoker: string;
  operations: Pick<Operations, 'invoke'>;
  /** Make a theme the space's look again — or none, for the look it had before it had its own. */
  setSpaceTheme?: (themeId: string | undefined) => Promise<void>;
  /** Put rules in place as a new version — the ones a change replaced. */
  setPolicy?: (policy: Policy) => Promise<void>;
  /** Save a flow as it was, or take away one the reply made. */
  flows?: { save(definition: WorkflowDefinition): Promise<unknown>; remove(name: string): Promise<void> };
}

export interface UndoResult {
  /** How many changes were put back. */
  undone: number;
  /** What could not be, a sentence each. */
  kept: string[];
}

type EntityModel = {
  findOne(dataset: unknown, query: Record<string, unknown>): Promise<(Record<string, unknown> & { id: string }) | null>;
  update(dataset: unknown, id: string, data: Record<string, unknown>): Promise<unknown>;
  delete(dataset: unknown, id: string): Promise<unknown>;
};

/** Records whose tools write them whole, by their record rather than as fields. */
const WRITTEN_WHOLE = new Set(['Template', 'Theme']);

export async function undoChanges(changes: ReplyChange[], deps: UndoDeps): Promise<UndoResult> {
  const result: UndoResult = { undone: 0, kept: [] };
  for (const change of [...changes].reverse()) {
    try {
      if ('spaceTheme' in change) {
        if (!deps.setSpaceTheme) {
          result.kept.push('The space’s look could not be set back.');
          continue;
        }
        await deps.setSpaceTheme(change.spaceTheme);
        result.undone++;
        continue;
      }
      if ('policy' in change) {
        if (!deps.setPolicy) {
          result.kept.push('The space’s rules could not be set back.');
          continue;
        }
        // Forward, as a new version holding the old rules: the rules' history keeps both.
        await deps.setPolicy(change.policy);
        result.undone++;
        continue;
      }
      if ('flow' in change) {
        if (!deps.flows) {
          result.kept.push(`The flow ${change.flow} could not be set back.`);
          continue;
        }
        if (change.before) await deps.flows.save(change.before);
        else await deps.flows.remove(change.flow);
        result.undone++;
        continue;
      }
      const dataset = change.place === 'library' ? deps.library : deps.space;
      // Through the dataset, since the record may be of one of the space's own models.
      const Model = dataset
        ? (getEntityForDataset(change.entity, dataset) as unknown as EntityModel | undefined)
        : undefined;
      if (!Model || !dataset) {
        result.kept.push(`A ${change.entity} could not be reached.`);
        continue;
      }
      if (change.change === 'deleted') {
        result.kept.push(`A deleted ${change.entity} cannot be brought back.`);
        continue;
      }
      const current = await Model.findOne(dataset, { where: { id: change.id } });
      if (change.change === 'created') {
        if (current) await Model.delete(dataset, change.id);
        result.undone++;
        continue;
      }
      if (!change.before || !current) {
        result.kept.push(`A change to a ${change.entity} could not be put back.`);
        continue;
      }
      if (WRITTEN_WHOLE.has(change.entity)) {
        const version = Number(current.version) || 0;
        await Model.update(dataset, change.id, {
          ...change.before,
          ...('version' in change.before ? { version: version + 1 } : {}),
        });
      } else {
        await deps.operations.invoke(
          'core.editRecord',
          { entity: change.entity, id: change.id, fields: change.before },
          { dataset, invoker: deps.invoker },
        );
      }
      result.undone++;
    } catch (error) {
      const why = isOperationError(error) ? error.message : error instanceof Error ? error.message : String(error);
      const what =
        'entity' in change
          ? `a ${change.entity}`
          : 'flow' in change
            ? `the flow ${change.flow}`
            : 'policy' in change
              ? 'the rules'
              : 'the look';
      result.kept.push(`A change to ${what} was not put back: ${why}`);
    }
  }
  return result;
}

/** The result as the person and the assistant read it. */
export function describeUndo(result: UndoResult): string {
  if (!result.undone && !result.kept.length) return 'That reply changed nothing that needed putting back.';
  const put = result.undone ? `Put back ${result.undone} change${result.undone === 1 ? '' : 's'}.` : '';
  return [put, ...result.kept].filter(Boolean).join(' ');
}
