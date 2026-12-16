/**
 * Which of a space's roles and kinds of involvement fill each app's slots: the space on screen's
 * wirings, the wiring a set-up writes, and a rewiring. Part of `PolicyStore` — see `../PolicyStore.ts`.
 * What a wiring is and does is `shared/wiring.ts`.
 *
 * A wiring is a version of a `Wiring` record, written here rather than by a declared operation for the
 * roles' reason: what decides whose agreement counts is never an operation's to write. Every write is
 * the governance action `Wiring.edit`, judged by the write check like any write; the friendly refusal
 * comes first.
 */
import { isPolicyRefusal, type WorkflowDefinition } from '@we/backend-shared';
import { type DatasetProxy, InvolvementType, Role, Wiring } from '@we/entities';

import { followLive } from '../../followLive';
import { perSpace } from '../../perSpace';
import { ADMIN_ROLE } from '../../spaceRoles';
import {
  rewired,
  sameWiring,
  type SlotNeed,
  wiredWorkflow,
  type WiringEntry,
  wiringFor,
  type WiringRow,
  wiringsInForce,
} from '../../wiring';
import type { PolicyContext } from './context';

/** One app's wiring in the space on screen, as the People page lists it. */
export interface WiringView {
  bundle: string;
  slots: WiringEntry[];
}

/** An app as a set-up wires it: its id, the slots it declares and the workflows that count them. */
export interface AppToWire {
  id: string;
  slots: readonly SlotNeed[];
  workflows: readonly WorkflowDefinition[];
}

const rowsOf = (records: Wiring[]): WiringRow[] =>
  records.map((r) => ({
    id: r.id,
    bundle: r.bundle,
    slots: r.slots,
    createdAt: r.createdAt as WiringRow['createdAt'],
  }));

export function createPolicyWiring(deps: PolicyContext) {
  const { reactivity, toasts, sessionStore: session, weSpaceOnScreen, datasetStore } = deps;
  const [rows, setRows] = reactivity.signal<WiringRow[]>([]);

  /** A space made before wirings existed has no `Wiring` installed: the diff-first install the roles use. */
  const installed = async (dataset: DatasetProxy) => {
    await session
      .backendPorts()
      ?.schemas?.ensure(dataset, Wiring)
      .catch(() => undefined);
  };

  const read = async (dataset: DatasetProxy): Promise<WiringRow[]> => {
    await installed(dataset);
    return rowsOf((await Wiring.findAll(dataset).catch(() => [])) as Wiring[]);
  };

  const here = perSpace(reactivity, {
    store: 'PolicyStore',
    what: 'which roles fill each app’s slots',
    space: weSpaceOnScreen,
    read,
    apply: setRows,
    empty: () => setRows([]),
    emptyOnFailure: true,
    quiet: true,
  });
  /*
    Followed, not read once: a wiring is written by whoever sets an app up in the space, and every
    member's People page draws the slots it fills. The first result is every version, which is what
    `read` gives; a version another member writes after is applied from the pushed rows. If the
    watch cannot open, the stored rows are read instead (nothing gating on an empty list here, so an
    empty answer is also taken).
  */
  here.each(({ handle: dataset }) => {
    followLive(
      reactivity,
      async (current) => {
        await installed(dataset);
        return current() ? Wiring.query(dataset, {}) : undefined;
      },
      {
        store: 'PolicyStore',
        what: 'which roles fill each app’s slots',
        map: (rows: Wiring[]) => rowsOf(rows),
        apply: setRows,
        stored: { read: () => read(dataset) },
      },
    );
  });

  const wirings = reactivity.memo<WiringView[]>(() =>
    [...wiringsInForce(rows())].map(([bundle, { entries }]) => ({ bundle, slots: entries })),
  );

  /** What the space has that can fill a slot: its roles' slugs (`admin` always) and its kinds of involvement'. */
  async function fillersOf(dataset: DatasetProxy) {
    const [roles, kinds] = await Promise.all([
      Role.findAll(dataset).catch(() => []) as Promise<Role[]>,
      InvolvementType.findAll(dataset).catch(() => []) as Promise<InvolvementType[]>,
    ]);
    return {
      roles: [ADMIN_ROLE, ...roles.map((r) => r.slug).filter((slug) => slug && slug !== ADMIN_ROLE)],
      kinds: kinds.map((k) => k.slug).filter(Boolean),
    };
  }

  /** A new version of an app's wiring in a space. Rejects with the policy's refusal when `Wiring.edit` is not this agent's. */
  async function writeWiring(dataset: DatasetProxy, bundle: string, entries: readonly WiringEntry[]) {
    await installed(dataset);
    await Wiring.create(dataset, { bundle, slots: entries });
  }

  /**
   * The wiring setting a space up for `app` leaves in force, written as a new version when it differs
   * from the one in force. What the space wired stays; a new slot is filled by the space's role or
   * kind of involvement of the slot's own name, where it has one (`wiringFor`). When this agent may not
   * change the wiring here, nothing is written: the slots stay as the space had them, and the new ones
   * unwired, with a sentence saying so.
   */
  async function wireApp(datasetId: string, app: AppToWire): Promise<{ entries: WiringEntry[]; problems: string[] }> {
    if (!app.slots.length) return { entries: [], problems: [] };
    const dataset = datasetStore.datasets().find((d) => d.id === datasetId)?.handle;
    if (!dataset) return { entries: [], problems: ['there is no space to wire its slots in'] };
    const previous = wiringsInForce(await read(dataset)).get(app.id)?.entries ?? [];
    const entries = wiringFor(app.slots, app.workflows, await fillersOf(dataset), previous);
    if (sameWiring(entries, previous)) return { entries, problems: [] };
    try {
      await writeWiring(dataset, app.id, entries);
    } catch (error) {
      if (!isPolicyRefusal(error)) throw error;
      // Without the right to wire, a set-up guesses nothing: what was wired stays, the rest waits.
      const kept = wiringFor(app.slots, app.workflows, { roles: [], kinds: [] }, previous);
      return {
        entries: kept,
        problems: ['you may not say which roles fill its slots here, so the new ones wait for somebody who may'],
      };
    } finally {
      if (datasetId === weSpaceOnScreen()?.id) await here.reload({ quiet: true });
    }
    return { entries, problems: [] };
  }

  /**
   * Fill one of an app's slots in the space on screen with `to` — a role's slug for a role slot, a kind
   * of involvement's for a part slot — or leave it unwired with `null`, as a new version of its wiring;
   * then install the app's workflows here again as the new wiring says, so the steps that count the slot
   * count what now fills it.
   */
  async function rewire(bundle: string, slot: string, to: string | null): Promise<void> {
    const space = weSpaceOnScreen();
    if (!space || !bundle || !slot) return;
    const current = wiringsInForce(await read(space.handle)).get(bundle)?.entries ?? [];
    if (!current.some((entry) => entry.slot === slot)) return;
    const entries = rewired(current, slot, to || null);
    if (sameWiring(entries, current)) return;
    try {
      await writeWiring(space.handle, bundle, entries);
    } catch (error) {
      if (isPolicyRefusal(error)) {
        toasts.error(error.message);
        return;
      }
      throw error;
    } finally {
      await here.reload({ quiet: true });
    }
    await rewireWorkflows(space.handle, entries);
  }

  /** Install again every workflow a slot of `entries` is counted in, as `entries` wire it. */
  async function rewireWorkflows(dataset: DatasetProxy, entries: readonly WiringEntry[]) {
    const port = session.backendPorts()?.workflows;
    if (!port) return;
    const names = new Set(entries.flatMap((entry) => entry.uses.map((use) => use.workflow)));
    for (const name of names) {
      const definition = await port.read(dataset, name).catch(() => null);
      if (!definition) continue;
      const next = wiredWorkflow(definition, entries);
      if (JSON.stringify(next) === JSON.stringify(definition)) continue;
      try {
        await port.install(dataset, next);
      } catch (error) {
        toasts.error(
          `The “${name}” workflow could not take the new wiring: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  return { wirings, wireApp, rewire };
}

export type PolicyWiring = ReturnType<typeof createPolicyWiring>;
