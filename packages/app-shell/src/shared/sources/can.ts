/**
 * What the viewer may do in the space on screen: every action on a record, open or closed with the
 * reason (`canAt`), and one action's answer (`can`, `why`), which read one entry of it — for a template
 * choosing what to offer. The host judges: under the policy a template passes, or, with none, under
 * the policy of the space on screen (`FunctionHost.policy`), and from what it has read of the space
 * beside it (`FunctionHost.standing`: the kinds of record, where each record stands in each workflow,
 * the agreement the states ask for). See `canAtFrom` in `shared/canAt.ts`; the write is checked again
 * when it is made, so a template that offers too much is refused, not obeyed. A record's author is read
 * as the person it speaks for, through the host (`FunctionHost.personOf`), since the viewer is a person.
 */
import type { WorkflowDefinition, WorkflowItem } from '@we/backend-shared';
import { type FunctionHost, NO_FUNCTION_HOST } from '@we/module-shared';

import {
  type CanAgreement,
  type CanAnswer,
  canAtFrom,
  type CanFacts,
  type CanRecordType,
  type CanWorkflow,
} from '../canAt';
import type { CanStanding } from '../canStanding';
import type { SpacePolicyView } from '../spacePolicy';

type Row = Record<string, unknown>;

/** A workflow as a template may pass one: its definition, and where the record stands in it (absent or null: not in it). */
interface WorkflowOption {
  definition?: WorkflowDefinition;
  item?: WorkflowItem | null;
  startable?: boolean;
  label?: string;
  entersAt?: string;
  /** Runs opened apart from records that are about this one. */
  runs?: WorkflowItem[];
}

interface Options {
  record?: unknown;
  records?: unknown;
  entity?: unknown;
  actions?: unknown;
  policy?: unknown;
  recordType?: unknown;
  workflows?: unknown;
  agreement?: unknown;
  related?: unknown;
  dids?: unknown;
}

const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const strings = (value: unknown): string[] | undefined =>
  Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : undefined;

/** What `canAt` answers for input it cannot read: nothing to do, and nothing waiting. */
const NOTHING: CanAnswer = {
  at: null,
  status: { state: 'ready' },
  states: [],
  actions: [],
  closed: [],
  pending: [],
};

function workflowsOf(value: unknown): CanWorkflow[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return (value as WorkflowOption[])
    .filter((one) => isRow(one) && isRow(one.definition) && typeof one.definition.name === 'string')
    .map((one) => ({
      definition: one.definition!,
      startable: one.startable !== false,
      item: isRow(one.item) ? one.item : null,
      ...(typeof one.label === 'string' ? { label: one.label } : {}),
      ...(typeof one.entersAt === 'string' ? { entersAt: one.entersAt } : {}),
      ...(Array.isArray(one.runs) ? { runs: one.runs.filter(isRow) } : {}),
    }));
}

/** The answer for one record — or for the space, with none — from what the template passed, then what the host lends. */
function answerFor(options: Options, host: FunctionHost, record: Row | null): CanAnswer {
  const standing = host.standing?.() as CanStanding | undefined;
  const entity = typeof options.entity === 'string' && options.entity ? options.entity : undefined;
  const id = record && typeof record.id === 'string' ? record.id : null;
  const given = isRow(options.recordType) ? (options.recordType as unknown as CanRecordType) : undefined;
  const facts: CanFacts = {
    view: (options.policy ?? host.policy?.()) as SpacePolicyView | undefined,
    personOf: host.personOf,
    record,
    ...(entity ? { entity } : {}),
    typeOf: (kind) =>
      given && (!entity || kind === entity)
        ? { ...given, relations: strings(given.relations) ?? [] }
        : standing?.recordType(kind),
    workflows: workflowsOf(options.workflows) ?? (id ? standing?.workflowsOn(id, entity, record) : []) ?? undefined,
    related: isRow(options.related) ? (options.related as CanFacts['related']) : undefined,
    dids: strings(options.dids) ?? standing?.dids(),
    only: strings(options.actions),
  };
  const agreement = isRow(options.agreement)
    ? (options.agreement as unknown as CanAgreement)
    : entity && id
      ? standing?.agreement(entity, id)
      : undefined;
  if (agreement) facts.agreement = agreement;
  // With no host standing and nothing passed, a record is in no workflow anybody knows of.
  if (facts.workflows === undefined && !standing) facts.workflows = [];
  return canAtFrom(facts);
}

/**
 * Every action the viewer could take on a record, open or closed with why: `{ at, status, states,
 * actions, closed, pending }`. With `records`, the same for each, by id. With `actions`, only those,
 * judged by name. With neither a record nor `actions`, nothing.
 */
export function canAt(options: unknown, host: FunctionHost = NO_FUNCTION_HOST): CanAnswer | Record<string, CanAnswer> {
  if (!isRow(options)) return { ...NOTHING };
  const o = options as Options;
  if (Array.isArray(o.records)) {
    const out: Record<string, CanAnswer> = {};
    for (const record of o.records) {
      if (isRow(record) && typeof record.id === 'string') out[record.id] = answerFor(o, host, record);
    }
    return out;
  }
  const record = isRow(o.record) ? o.record : null;
  if (!record && !strings(o.actions)) return { ...NOTHING };
  return answerFor(o, host, record);
}

/** One action, as `canAt` judges it: open, or closed or pending with why. */
function one(options: { policy?: unknown; action?: unknown; record?: unknown }, host: FunctionHost): CanAnswer {
  return answerFor(
    { policy: options.policy, record: options.record, actions: [options.action] },
    host,
    isRow(options.record) ? options.record : null,
  );
}

export function can(options: unknown, host: FunctionHost = NO_FUNCTION_HOST): boolean {
  const o = options as { action?: unknown } | null | undefined;
  if (!o || typeof o.action !== 'string') return false;
  return one(o, host).actions.length > 0;
}

export function why(options: unknown, host: FunctionHost = NO_FUNCTION_HOST): { why: string; message: string } | null {
  const o = options as { action?: unknown } | null | undefined;
  if (!o || typeof o.action !== 'string') return { why: 'unknown-action', message: 'No action was named to judge.' };
  const answer = one(o, host);
  const not = answer.closed[0] ?? answer.pending[0];
  return not ? { why: not.why ?? 'pending', message: not.message ?? '' } : null;
}
