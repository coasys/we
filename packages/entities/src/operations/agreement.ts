/**
 * Invoking an operation that needs agreement: open a run of the one-step workflow it is short for,
 * with the args kept, and answer what that came to.
 *
 * Nothing is written by the invocation itself. The workflow (`agreementWorkflow` in
 * `@we/backend-shared`) is derived from the declaration alone and installed on the first invocation
 * in a dataset — installing is diff-first, so later ones write nothing, and whoever installs it
 * installs what anybody else would. The invoker's call is the first ask into `agreed`; with an
 * agreement their ask alone meets, the operation runs at once, and the answer is `done`.
 *
 * The host's `invoke` and the conformance harness both come through here, so a template invoking an
 * operation and a vector replaying one are answered the same way.
 */
import {
  AGREED,
  agreementRule,
  agreementWorkflow,
  type ConsensusRule,
  type DatasetHandle,
  type MoveResult,
  type Refusal,
  type WorkflowPort,
} from '@we/backend-shared';

import { staticError } from './errors';
import { getOperation } from './registry';
import { checkArgs } from './run';

/** What invoking an operation needing agreement came to. */
export type AgreementAnswer =
  /** Agreed at once — the invoker's own ask met it — and the operation ran: `value` is what it answered. */
  | { status: 'done'; value: unknown }
  /**
   * The run is open, waiting: for more agreement (`approvals`), or, agreed, for an ask that can
   * complete it (`held`: the person whose ask agreed it may not complete it, or the operation failed).
   */
  | {
      status: 'pending';
      why: 'approvals' | 'held';
      /** The run's address: what a vote, a vote against or a withdrawal on it names. */
      run: string;
      workflow: string;
      /** Who has agreed so far, the invoker first. */
      approvers: string[];
      /** What the agreement still has to come to. */
      rule: ConsensusRule;
      held?: Extract<MoveResult, { outcome: 'waiting' }>['held'];
    }
  /** Nothing was opened: `why` is the policy's reason, or the workflow's (`not-allowed`, `unwired`, `unmet`). */
  | { status: 'refused'; why: string; refusal?: Refusal; slot?: string };

export interface AgreementInvocation {
  port: WorkflowPort;
  dataset: DatasetHandle;
  /** The operation, `<namespace>.<name>`. */
  name: string;
  args: Record<string, unknown> | undefined;
  /** What the invoker says about it, kept with the run as the first ask's note. */
  note?: string;
}

/** Whether a registered operation needs agreement before it runs. */
export function needsAgreement(name: string): boolean {
  return Boolean(getOperation(name)?.agreement);
}

/**
 * Open a run for one invocation of an operation needing agreement. Rejects with a static error for an
 * operation that is not registered or needs no agreement, for args the operation would refuse
 * (`badArgs`), and when the dataset holds another operation's workflow under the derived name.
 */
export async function invokeWithAgreement(invocation: AgreementInvocation): Promise<AgreementAnswer> {
  const { port, dataset, name } = invocation;
  const op = getOperation(name);
  if (!op) throw staticError('unknownOperation', `No operation "${name}" is registered`);
  const definition = agreementWorkflow(name, op);
  if (!definition || !op.agreement) throw staticError('malformed', `${name} does not ask for agreement`);
  // The args are checked now, as a call would check them: a run is never opened on args that would fail.
  const args = checkArgs(name, op, invocation.args ?? {}, 'args');
  const kept = Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined));
  const on = op.agreement.on;
  const record = on ? kept[on.param] : undefined;
  if (on && typeof record !== 'string')
    throw staticError('badArgs', `${name} is on the record "${on.param}" names, which must be an id`, 'args');

  const installed = await port.read(dataset, definition.name);
  if (installed && installed.operation !== name)
    throw staticError(
      'malformed',
      `${name}'s workflow would be "${definition.name}", which this dataset already holds for ${installed.operation ?? 'something else'}`,
    );
  if (!installed || JSON.stringify(installed) !== JSON.stringify(definition)) await port.install(dataset, definition);

  const { run, result } = await port.open(dataset, definition.name, {
    to: AGREED,
    ...(typeof record === 'string' ? { record } : {}),
    params: kept,
    ...(invocation.note ? { note: invocation.note } : {}),
  });
  return answerOf(result, run, definition.name, agreementRule(op.agreement));
}

/** An engine's answer to an ask on a run of an operation needing agreement, as an invocation's answer. */
export function answerOf(
  result: MoveResult,
  run: string | null,
  workflow: string,
  rule: ConsensusRule,
): AgreementAnswer {
  switch (result.outcome) {
    case 'moved':
      return { status: 'done', value: result.completed?.result };
    case 'waiting':
      return {
        status: 'pending',
        why: result.held ? 'held' : 'approvals',
        run: run ?? '',
        workflow,
        approvers: result.approvers,
        rule,
        ...(result.held ? { held: result.held } : {}),
      };
    case 'refused':
      return {
        status: 'refused',
        why: result.reason,
        ...('refusal' in result ? { refusal: result.refusal } : {}),
        ...('slot' in result ? { slot: result.slot } : {}),
      };
    case 'stalled':
      return { status: 'refused', why: 'stalled' };
    case 'pending':
      return { status: 'pending', why: 'approvals', run: run ?? '', workflow, approvers: [], rule };
  }
}
