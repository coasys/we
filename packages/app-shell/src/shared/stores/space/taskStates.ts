/**
 * The host's work around a space's task states: what extraction is told about them, and what the
 * operations that name, change and retire them are handed. Part of `SpaceStore` — see
 * `../SpaceStore.ts`. The states themselves, read live and ordered, are the vocabulary part's
 * (`./vocabulary.ts`), and this reads them there; whether moving between them asks for agreement, and
 * the workflow that counts it, is the workflow store's part over the same list
 * (`../workflow/taskStateWorkflow.ts`).
 *
 * A new space's starter writes the first ones, once, at the create press — so they are the
 * community's own from the start, and editing "To do" is an edit like any other. There are no
 * defaults standing in for records: a space with no states has none, and its boards have no
 * columns, which is what a starter that seeds none asked for.
 */
import { evidenceSubjectOf } from '../../evidenceSubjects';
import type { HostSteps } from '../../invokeOperation';
import { approvalsOf, needsAgreement, readTaskStateEvidence, storeTaskStateEvidence } from '../../taskWorkflow';
import type { SpaceContext } from './context';
import type { SpaceVocabulary } from './vocabulary';

export interface SpaceTaskStatesDeps extends SpaceContext {
  vocabulary: Pick<SpaceVocabulary, 'taskStates' | 'offeredTaskStates'>;
}

export function createSpaceTaskStates(deps: SpaceTaskStatesDeps) {
  const { reactivity, sessionStore: session, datasetStore, vocabulary } = deps;
  const { untrack } = reactivity;
  const { taskStates, offeredTaskStates } = vocabulary;

  /**
   * Tell extraction which states this space actually uses.
   *
   * A model fills `TaskBlock.status` from the vocabulary it is shown, and what it is shown is the
   * hint on the *stored shape* — which the backend reads instead of the model class, so a space is
   * already the override point (see `interpretationHints.ts`). Without this, a community could add
   * "Blocked", get a Blocked column, and watch extraction keep writing the three defaults forever,
   * because nothing connected naming a state to telling the model it existed.
   *
   * Only for a space that has written a state of its own. One still on the defaults already matches
   * the declared hint, so writing it would customise every space to say what it already said — and a
   * customised hint stops receiving improvements from releases, which is a real cost to pay for a
   * no-op. Once a space has any state of its own the hint lists everything it offers, virtual
   * defaults included, since those are states too.
   *
   * Withdrawn states are left out: a state nobody may pick is not one a model should write.
   *
   * Known limitation, and it is the one `interpretationHints.ts` documents for every hint: a
   * *structural* shape refresh — the model gaining a property in a release — rewrites the stored
   * shape and drops customised hints with it. This is re-derived the next time a state changes
   * rather than watched for, because the alternative is a read on every space open to check whether
   * a hint the community may never have touched still says what we last wrote.
   */
  async function syncTaskStateHint(): Promise<void> {
    const dataset = datasetStore.currentDataset()?.handle;
    const ports = session.backendPorts()?.schemas;
    /*
      Only the states a task may simply be put in. A pass's writes are the backend's own, made past the
      write check, so a state that asks for agreement is not offered to it at all: work a conversation
      says is done is suggested in a state that asks for nothing, and somebody asks for the rest.
    */
    const offered = untrack(offeredTaskStates).filter(
      (state) =>
        !needsAgreement({
          slug: state.slug,
          approvals: state.approvals,
          approverKind: state.approverKind,
          evidence: readTaskStateEvidence(storeTaskStateEvidence(state.evidence)),
        }),
    );
    if (!dataset || !ports || !untrack(taskStates).length || !offered.length) return;
    const list = offered.map((state) => `"${state.slug}"`).join(', ');
    /*
      Where a task lands when the conversation does not say.

      **The community's first column**, not "the first state that counts as open" — which any
      second open state could take over.

      Reading it as the first column makes it something the community can *see* and change: the
      leftmost column of the board is where new work arrives. `offered` is already in their order.
      Blocked and cancelled are refused outright — whatever is at the front, an interpretation pass has no
      business declaring work stuck or dropped before anybody has looked at it.
    */
    const entry = offered.find((state) => state.semantic === 'open' || state.semantic === 'active');
    try {
      await ports.setInterpretationHints(dataset, 'TaskBlock', {
        propHints: {
          'we://status': `Exactly one of: ${list}.${
            entry ? ` Use "${entry.slug}" unless the speaker says work has begun.` : ''
          }`,
        },
      });
    } catch (error) {
      // A space whose shape predates the property, or a peer without write access. The states still
      // work; extraction just keeps using the vocabulary it already had.
      console.warn('SpaceStore: could not update the interpretation hint for task states', error);
    }
  }

  /*
    The host's work around the operations that change the space's states, for every caller — Settings,
    a template's key, an agent.

    **Before.** `core.updateTaskState` and `core.addTaskStateEvidence` are given what a form holds — approvals out
    of range, requirements named by the form's keys ("comment") — and are handed them as the state
    stores them. What moving into a state asks for is sent only where it changes: only whoever
    administers the space may change it, and a form sends every field it shows, so a member renaming a
    state would otherwise be refused for approvals they left as they were.

    **After.** Extraction told which states a task may be put in. The states on screen already show
    the change — the live read draws an operation's writes from the moment it is invoked — so the hint
    is worked out from them as they are. For the space on screen only: that is the list this screen
    holds.
  */
  const onScreenHandle = () => datasetStore.currentDataset()?.handle;
  const told: NonNullable<HostSteps['landed']> = async (_args, _result, { dataset }) => {
    if (dataset !== onScreenHandle()) return;
    await syncTaskStateHint();
  };
  const heldState = (dataset: unknown, slug: unknown) =>
    dataset === onScreenHandle() ? untrack(taskStates).find((state) => state.slug === slug) : undefined;
  const storedEvidence = (evidence: unknown) =>
    storeTaskStateEvidence(
      (evidence as { entity: string }[]).map((requirement) => ({
        ...requirement,
        ...evidenceSubjectOf(requirement.entity),
      })),
    );
  const hostSteps: Record<string, HostSteps> = {
    'core.createTaskState': { landed: told },
    'core.updateTaskState': {
      prepare: (args, { dataset }) => {
        if (!args) return args;
        const slug = args.slug as string;
        const held = heldState(dataset, slug);
        const next = { ...args };
        if (next.approvals !== undefined) next.approvals = approvalsOf({ slug, approvals: next.approvals as number });
        // None at all is stored as nothing, which is a clear.
        if (Array.isArray(next.evidence)) next.evidence = storedEvidence(next.evidence) ?? '';
        if (held) {
          if ((next.approverKind ?? '') === (held.approverKind ?? '')) delete next.approverKind;
          if (next.approvals === approvalsOf({ slug, approvals: held.approvals })) delete next.approvals;
          if (JSON.stringify(next.evidence) === JSON.stringify(storeTaskStateEvidence(held.evidence) ?? ''))
            delete next.evidence;
        }
        return next;
      },
      landed: told,
    },
    'core.addTaskStateEvidence': {
      prepare: (args) => {
        const requirement = args?.requirement as { entity?: string } | undefined;
        if (!args || !requirement?.entity) return args;
        const [stored] = storedEvidence([requirement]) ?? [];
        return stored ? { ...args, requirement: stored } : args;
      },
      landed: told,
    },
    'core.removeTaskStateEvidence': { landed: told },
    'core.setTaskStateRetired': { landed: told },
  };

  return { hostSteps };
}

export type SpaceTaskStates = ReturnType<typeof createSpaceTaskStates>;
