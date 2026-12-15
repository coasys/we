/**
 * What WE's host lends `canAt()`, `can()` and `why()` beside the space's policy (`FunctionHost.standing`):
 * what it has already read of the space on screen, so a template names only the record.
 *
 * Every lookup reads state the stores already hold — the kinds of record, the workflows and their runs
 * (indexed by record once per change, `WorkflowStore.standing`), the agreement the space's states ask
 * for — so judging every card on a board reads nothing more from the backend. Each is reactive: a
 * template reading `canAt()` is drawn again when a vote lands, a grant changes or the rules do.
 */
import { classOfName } from '@we/backend-shared';

import type { CanAgreement, CanRecordType, CanWorkflow } from './canAt';
import type { DeclaredClass } from './kernels/recordCatalog';
import type { WorkflowStanding } from './stores/WorkflowStore';

/** The lookups the host lends, read by `canAt()` when a template passes none of its own. */
export interface CanStanding {
  /** A kind of record by name: its relations, and whether it is append-only. Undefined for one the space does not know. */
  recordType(entity: string): CanRecordType | undefined;
  /**
   * The workflows a record could be in, each with where it stands — undefined until the space's
   * workflows and each one's definition have been read. `row` is the record as the query returned it,
   * which says where a record not in a workflow entered by its first move would enter.
   */
  workflowsOn(
    record: string,
    entity: string | undefined,
    row: Record<string, unknown> | null,
  ): CanWorkflow[] | undefined;
  /** The agreement a record's state field is held to, or undefined for a kind with none. */
  agreement(entity: string, record: string): CanAgreement | undefined;
  /** Every DID that is the viewer, this device's first. */
  dids(): readonly string[];
}

export interface CanStandingDeps {
  memo: <T>(compute: () => T) => () => T;
  declared: () => readonly DeclaredClass[];
  appendOnly: (entity: string) => boolean;
  workflows: () => WorkflowStanding;
  agreement: (entity: string, record: string) => CanAgreement | undefined;
  dids: () => readonly string[];
}

export function createCanStanding(deps: CanStandingDeps): CanStanding {
  const types = deps.memo(() => new Map(deps.declared().map((declared) => [declared.name, declared])));
  return {
    recordType(entity) {
      const declared = types().get(entity);
      if (!declared) return undefined;
      const classIri = declared.source === 'core' ? classOfName(entity) : declared.targetClass;
      return {
        relations: Object.keys(declared.relations ?? {}),
        appendOnly: deps.appendOnly(entity),
        ...(classIri ? { classIri } : {}),
      };
    },
    workflowsOn(record, entity, row) {
      const standing = deps.workflows();
      if (!standing.listed) return undefined;
      const out: CanWorkflow[] = [];
      for (const workflow of standing.workflows) {
        const definition = workflow.definition;
        if (!definition) return undefined;
        // Entered by a first move, at the state the record's own field holds (as a move of a task passes it).
        const field = !workflow.startable && entity ? deps.agreement(entity, record)?.field : undefined;
        const held = field ? row?.[field] : undefined;
        const entersAt =
          typeof held === 'string' && definition.states.some((state) => state.name === held) ? held : undefined;
        out.push({
          definition,
          label: workflow.label,
          stateLabel: workflow.stateLabel,
          startable: workflow.startable,
          item: workflow.items ? (workflow.items.get(record) ?? null) : undefined,
          ...(workflow.opened?.get(record)?.length ? { runs: workflow.opened.get(record) } : {}),
          ...(entersAt ? { entersAt } : {}),
        });
      }
      return out;
    },
    agreement: deps.agreement,
    dids: deps.dids,
  };
}
