/**
 * An app's slots, and how a space fills them: what a `Wiring` record holds, and what it does to the
 * app's workflows.
 *
 * An app's workflows name who counts toward a move by a **slot** the app declares — a role slot
 * (`needsRoles`: "reviewer") or a part slot (`needsParts`: the people "reviewing" the record) — never by
 * the space's own slugs, which the app cannot know. A space wires each slot to one of its roles or
 * kinds of involvement, in one `Wiring` record per app, versioned: the newest for an app is in force.
 *
 * The workflow a space holds is the app's with every wired slot filled in by the query its wiring
 * says ({@link wiredWorkflow}): the people holding the role, or the people holding the part in the
 * record being moved. A slot left unwired stays a slot (`{ slot }`), which every engine reads as
 * nobody, and refuses an ask into its state as `unwired`. So the backend never has to know what a
 * slot is, and rewiring is installing the workflow again with the new filling.
 *
 * Pure over what it is given; the policy store reads and writes the records.
 */
import {
  type AgentQuery,
  isSlotRef,
  mapWho,
  roleHolders,
  type SlotRef,
  whosOf,
  type WorkflowDefinition,
  type WorkflowState,
} from '@we/backend-shared';

import { involvementRole } from './workflowViews';

/** A role slot is filled by one of the space's roles; a part slot by one of its kinds of involvement. */
export type SlotKind = 'role' | 'part';

/** One slot an app declares: its name, which kind of thing fills it, and what it is for, in a line. */
export interface SlotNeed {
  slot: string;
  kind: SlotKind;
  hint: string;
}

/** A step of one of the app's workflows that counts a slot. */
export interface SlotUse {
  workflow: string;
  state: string;
}

/** One slot as a space has wired it: `to` the slug filling it, absent while it is unwired. */
export interface WiringEntry extends SlotNeed {
  to?: string;
  /** The steps that count it, so a rewiring reaches them without the app being on the device. */
  uses: SlotUse[];
}

/** What a bundle declares of its slots, in the shape the bundle format has. */
export interface SlotDeclarations {
  needsRoles?: readonly { slot: string; hint: string }[];
  needsParts?: readonly { slot: string; hint: string }[];
}

/** Every slot an app declares, its role slots first, each in the order it gives them. */
export function slotNeedsOf(app: SlotDeclarations): SlotNeed[] {
  return [
    ...(app.needsRoles ?? []).map(({ slot, hint }) => ({ slot, kind: 'role' as const, hint })),
    ...(app.needsParts ?? []).map(({ slot, hint }) => ({ slot, kind: 'part' as const, hint })),
  ];
}

const approvalsOf = (state: WorkflowState) => state.requires?.find((r) => r.kind === 'approvals');

/** The slots a state's approvals count: in `from`, or anywhere in its rule. */
function slotsAt(state: WorkflowState): string[] {
  const approvals = approvalsOf(state);
  if (!approvals) return [];
  if (approvals.rule)
    return whosOf(approvals.rule).flatMap((who) => (typeof who === 'object' && 'slot' in who ? [who.slot] : []));
  return isSlotRef(approvals.from) ? [approvals.from.slot] : [];
}

/** Where each slot is counted in an app's workflows, by slot. */
export function slotUsesOf(workflows: readonly WorkflowDefinition[]): Map<string, SlotUse[]> {
  const uses = new Map<string, SlotUse[]>();
  for (const workflow of workflows) {
    for (const state of workflow.states) {
      for (const slot of new Set(slotsAt(state)))
        uses.set(slot, [...(uses.get(slot) ?? []), { workflow: workflow.name, state: state.name }]);
    }
  }
  return uses;
}

/** What the space has that can fill a slot: its roles' slugs and its kinds of involvement's. */
export interface SpaceFillers {
  roles: readonly string[];
  kinds: readonly string[];
}

const fills = (kind: SlotKind, slug: string, space: SpaceFillers) =>
  (kind === 'role' ? space.roles : space.kinds).includes(slug);

/**
 * The wiring a set-up writes for an app in a space.
 *
 * What the space already wired stays wired, as it was — a later version of the app, or setting the
 * space up again, asks nothing about a slot it has seen. A new slot is filled by the space's role (or
 * kind of involvement) with the slot's own name, where it has one: the one guess an install screen says
 * it makes before anybody confirms. Anything else is left unwired for the people who may change the
 * wiring. No role is ever made for a slot.
 */
export function wiringFor(
  needs: readonly SlotNeed[],
  workflows: readonly WorkflowDefinition[],
  space: SpaceFillers,
  previous: readonly WiringEntry[] = [],
): WiringEntry[] {
  const uses = slotUsesOf(workflows);
  return needs.map((need) => {
    const before = previous.find((entry) => entry.slot === need.slot && entry.kind === need.kind);
    const to = before ? before.to : fills(need.kind, need.slot, space) ? need.slot : undefined;
    return { ...need, ...(to ? { to } : {}), uses: uses.get(need.slot) ?? [] };
  });
}

/**
 * Who counts for one slot as wired: the people holding the role — every grant of it that no revocation
 * names — or holding the part in the record moved.
 */
export function whoCounts(entry: Pick<WiringEntry, 'slot' | 'kind' | 'to'>): AgentQuery | SlotRef {
  if (!entry.to) return { slot: entry.slot };
  return entry.kind === 'role' ? roleHolders(entry.to) : involvementRole(entry.to);
}

/**
 * A workflow as the space holds it under `entries`: each step counting a slot — named in the app's
 * definition, or listed among a slot's `uses` for a definition installed before — counts what the slot
 * is wired to, or stays the slot while it is unwired. Every other step is left exactly as it is.
 */
export function wiredWorkflow(definition: WorkflowDefinition, entries: readonly WiringEntry[]): WorkflowDefinition {
  const entryAt = (state: WorkflowState): WiringEntry | undefined => {
    const from = approvalsOf(state)?.from;
    if (isSlotRef(from)) return entries.find((entry) => entry.slot === from.slot);
    return entries.find((entry) =>
      entry.uses.some((use) => use.workflow === definition.name && use.state === state.name),
    );
  };
  return {
    ...definition,
    states: definition.states.map((state) => {
      const approvals = approvalsOf(state);
      if (!approvals) return state;
      // A rule names its slots where they are; each is filled in place, or stays a slot while unwired.
      if (approvals.rule) {
        const rule = mapWho(approvals.rule, (who) => {
          if (typeof who !== 'object' || !('slot' in who)) return who;
          const entry = entries.find((e) => e.slot === who.slot);
          return entry ? whoCounts(entry) : who;
        });
        return { ...state, requires: state.requires!.map((r) => (r.kind === 'approvals' ? { ...r, rule } : r)) };
      }
      const entry = entryAt(state);
      if (!entry) return state;
      return {
        ...state,
        requires: state.requires!.map((r) => (r.kind === 'approvals' ? { ...r, from: whoCounts(entry) } : r)),
      };
    }),
  };
}

/** The slots no role or kind of involvement fills yet. */
export const unwiredOf = (entries: readonly WiringEntry[]): string[] =>
  entries.filter((entry) => !entry.to).map((entry) => entry.slot);

/** Whether two wirings say the same: the same slots, filled the same way, counted at the same steps. */
export const sameWiring = (a: readonly WiringEntry[], b: readonly WiringEntry[]): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A stored `Wiring.slots`, read leniently: an entry that does not parse is dropped. */
export function readWiringEntries(value: unknown): WiringEntry[] {
  const list = typeof value === 'string' ? safeParse(value) : value;
  if (!Array.isArray(list)) return [];
  return list.flatMap((raw): WiringEntry[] => {
    if (!isObject(raw) || typeof raw.slot !== 'string' || (raw.kind !== 'role' && raw.kind !== 'part')) return [];
    const uses = Array.isArray(raw.uses)
      ? raw.uses.filter(
          (use): use is SlotUse => isObject(use) && typeof use.workflow === 'string' && typeof use.state === 'string',
        )
      : [];
    return [
      {
        slot: raw.slot,
        kind: raw.kind,
        hint: typeof raw.hint === 'string' ? raw.hint : '',
        ...(typeof raw.to === 'string' && raw.to ? { to: raw.to } : {}),
        uses: uses.map(({ workflow, state }) => ({ workflow, state })),
      },
    ];
  });
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** A `Wiring` record as a reader has it. */
export interface WiringRow {
  id: string;
  bundle: string;
  slots: unknown;
  createdAt?: string | number | Date;
}

const timeOf = (at: WiringRow['createdAt']) => (at === undefined ? 0 : new Date(at).getTime() || 0);

/** The wiring in force for each app: its newest version. Versions are ordered by when they were written. */
export function wiringsInForce(rows: readonly WiringRow[]): Map<string, { id: string; entries: WiringEntry[] }> {
  const newest = new Map<string, WiringRow>();
  for (const row of rows) {
    if (!row.bundle) continue;
    const held = newest.get(row.bundle);
    if (!held || timeOf(row.createdAt) > timeOf(held.createdAt)) newest.set(row.bundle, row);
  }
  return new Map([...newest].map(([bundle, row]) => [bundle, { id: row.id, entries: readWiringEntries(row.slots) }]));
}

/** `entries` with one slot filled by `to`, or unwired with none. */
export const rewired = (entries: readonly WiringEntry[], slot: string, to: string | null): WiringEntry[] =>
  entries.map((entry) => {
    if (entry.slot !== slot) return entry;
    const { to: _old, ...rest } = entry;
    return to ? { ...rest, to } : rest;
  });
