/**
 * The kinds of involvement and reaction a space names, and joining a record's roster. Part of
 * `SpaceStore` — see `../SpaceStore.ts`.
 *
 * The vocabulary is held here, for the reason task states are: a template can filter a list it was
 * handed and cannot substitute one it was not. The involvements and reactions themselves are not —
 * they change with every click anybody makes, so a template holds them in a live query, reads them
 * through the `involvement` host function and the record's own `signals`, and writes them straight
 * through `core.setOwnInvolvement`, `core.setInvolvement`, `core.respond`, `core.upsertSignal` and
 * `core.withdrawSignal`, which the host draws before they land. What is drawn is a promise about the space on screen, so it is
 * dropped when that changes.
 */
import { CollectionBlock, InvolvementType } from '@we/entities';

import { distinctSignal } from '../../distinctSignal';
import type { HostSteps } from '../../invokeOperation';
import type { InvolvementTypeView } from '../../involvements';
import { orderInvolvementKinds, parseAppliesTo } from '../../kernels/vocabularyOrder';
import { selfDids } from '../../personProfile';
import { perSpace } from '../../perSpace';
import type { SignalOrder } from '../../signalOrder';
import type { SpaceStore } from '../SpaceStore';
import type { SpaceContext } from './context';

export interface SpaceInvolvementsDeps extends SpaceContext {
  /** The order each record's reactions settled into — the app's one, forgotten with the space. */
  signalOrder: Pick<SignalOrder, 'reset'>;
}

export function createSpaceInvolvements(deps: SpaceInvolvementsDeps) {
  const { reactivity, toasts, sessionStore: session, datasetStore, signalOrder } = deps;
  const { memo, effect, untrack } = reactivity;

  const [ownInvolvementTypes, setOwnInvolvementTypes] = reactivity.signal<InvolvementType[]>([]);
  const [involvementTypesLoaded, setInvolvementTypesLoaded] = distinctSignal(reactivity, false);

  // The space's own kinds, for the space on screen, as stored. A failed read empties them, and answers.
  const ownKinds = perSpace(reactivity, {
    store: 'SpaceStore',
    what: 'involvement types',
    space: () => {
      const dataset = datasetStore.currentDataset();
      const schemas = session.backendPorts()?.schemas;
      return dataset?.handle && schemas && datasetStore.isWeSpace()
        ? { id: dataset.id, handle: { dataset: dataset.handle, schemas } }
        : undefined;
    },
    read: async ({ dataset, schemas }) => {
      // Every space predates the entity; `ensure` is the diff-first install the task states use.
      await schemas.ensure(dataset, InvolvementType);
      return await InvolvementType.findAll(dataset);
    },
    apply: (records) => setOwnInvolvementTypes([...records]),
    empty: () => setOwnInvolvementTypes([]),
    loaded: setInvolvementTypesLoaded,
    emptyOnFailure: true,
  });
  const loadInvolvementTypes = () => ownKinds.reload();

  /*
    Per space on screen. Followed on what the read itself asks of — the dataset, whether it is one of
    WE's spaces, the backend — so a backend reached afresh reads the kinds again.
  */
  effect(() => {
    void datasetStore.currentDataset()?.id;
    void datasetStore.isWeSpace();
    void session.backendPorts();
    untrack(() => {
      // A write drawn before it landed is a promise about the screen being left.
      deps.operations.predictions.clear();
      // The order a record's reactions settled into is a promise about the same screen. See
      // `signalOrder`.
      signalOrder.reset();
      void loadInvolvementTypes();
    });
  });

  /*
    The kinds this space uses, as screens read them — normalised and ordered by the vocabulary kernel
    (`kernels/vocabularyOrder.ts`): by what each means, then by slug and id.
  */
  const involvementTypes = memo<InvolvementTypeView[]>(
    () => orderInvolvementKinds({ kinds: ownInvolvementTypes() }).kinds,
  );
  const offeredInvolvementTypes = memo<InvolvementTypeView[]>(() => involvementTypes().filter((kind) => !kind.retired));

  /*
    The host's work around the operations that change the space's kinds of involvement, for every
    caller. Before: where a kind is offered, as the form's comma-separated text normalised to the list
    of entity names it stores. After: the kinds read again, since they are read on entering a space
    rather than followed — for the space on screen, which is the one this store holds them for.
  */
  const reread: NonNullable<HostSteps['landed']> = async (_args, _result, { dataset }) => {
    if (dataset === datasetStore.currentDataset()?.handle) await loadInvolvementTypes();
  };
  const appliesTo: NonNullable<HostSteps['prepare']> = (args) =>
    args && typeof args.appliesTo === 'string'
      ? { ...args, appliesTo: parseAppliesTo(args.appliesTo).join(',') }
      : args;
  const hostSteps: Record<string, HostSteps> = {
    'core.createInvolvementType': { prepare: appliesTo, landed: reread },
    'core.updateInvolvementType': { prepare: appliesTo, landed: reread },
    'core.setInvolvementTypeRetired': { landed: reread },
  };

  /**
   * Join or leave a node's participant roster — an event RSVP, a document's co-editor list.
   *
   * **Writes only this agent's own entry, ever.** That is not a convenience, it is what keeps
   * `participants` conflict-free: it is a relation with no way to refuse a duplicate, so it behaves
   * as a set exactly as long as each agent writes itself and nobody else. A caller that appended
   * every member it could see is what turned the transcribe module's roster into a multiset that
   * grew each session — see the note on `WeNode.participants`.
   *
   * No read-modify-write for the same reason: `addParticipants` and `removeParticipants` are single
   * relation writes, so two agents RSVPing at the same moment cannot drop each other.
   */
  async function setAttending(nodeId: string, attending: boolean): Promise<void> {
    const p = datasetStore.currentDataset()?.handle;
    const me = session.me()?.did;
    if (!p || !nodeId || !me) return;
    try {
      const node = await CollectionBlock.findOne(p, { where: { id: nodeId } });
      if (!node) return;
      if (attending) await node.addParticipants(me);
      // Leaving takes off the entry each of my devices made, or the one from my laptop keeps me going.
      else for (const did of selfDids(session.me()?.dids ?? me)) await node.removeParticipants(did);
    } catch (error) {
      console.error('SpaceStore: could not update attendance', error);
      toasts.error('Could not update your RSVP');
    }
  }

  const members: Pick<
    SpaceStore,
    'involvementTypes' | 'offeredInvolvementTypes' | 'involvementTypesLoaded' | 'setAttending'
  > = {
    involvementTypes,
    offeredInvolvementTypes,
    involvementTypesLoaded,
    setAttending,
  };

  return { members, hostSteps };
}

export type SpaceInvolvements = ReturnType<typeof createSpaceInvolvements>;
