/**
 * Where the shell keeps the reader's arrangement on this device — placements, stacking, saved
 * layouts, home lanes, panel instances — and the reading of values stored by older versions.
 * Part of `LayoutStore`; the reasoning for each key is beside it.
 */
import { type FloatPlacement } from '@shared/kernels/dockLayout';
import { type PanelInstance } from '@shared/registries/panelInstances';

import { createPersisted, type Persisted, storedRecord } from '../../persisted';
import type { PlatformStorage } from '../../platform/port';

/**
 * Where panels are remembered, and why it is localStorage rather than the URL.
 *
 * Position and size are preferences about somebody's own window: sending a link should not impose
 * where the sender happened to park their video. The same reasoning `$localState`'s `persist` tier
 * carries, applied to state the host owns rather than a template.
 *
 * A read that fails is not worth a broken boot — a corrupt or foreign value simply means nobody has
 * moved anything yet, and every panel falls back to its module's bid.
 */
export const PLACEMENTS_KEY = 'we-local:layout.dockPlacements';

/**
 * Drop a stored `thickness`, which no longer means anything.
 *
 * It was one number for both axes, so a width solved for a side edge became a height on a top one,
 * and — until `fitPlacement` learned to decline — it could hold a value larger than any screen. Both
 * are fixed at the writing end, and neither fix reaches a number already in someone's browser: the
 * field is persisted, invisible while the panel floats, and applied the instant it docks again.
 *
 * Dropped rather than migrated onto an axis, because the two things a migration would have to know
 * are exactly the two that made it wrong. Which axis it was solved for is not recorded, and whether
 * the value is sane cannot be told from the number — the case that prompted this was 2378px, well
 * inside a 4K region and absurd on any edge. Falling back to the card is the documented behaviour and
 * the one people expect: a panel dragged to an edge keeps the width it had and gains the height.
 *
 * Costs a deliberately-resized dock its width, once. The field is a week old, one drag restores it,
 * and the alternative is carrying a number nothing can validate for as long as the browser keeps it.
 */
export function stripLegacyThickness(placements: Record<string, FloatPlacement>): Record<string, FloatPlacement> {
  return Object.fromEntries(
    Object.entries(placements).map(([id, placement]) => {
      if (!placement || typeof placement !== 'object' || !('thickness' in placement)) return [id, placement];
      const { thickness: _legacy, ...rest } = placement as FloatPlacement & { thickness?: number };
      return [id, rest];
    }),
  );
}

/**
 * Move a displacing panel's stored `order` onto `band`, which is what it always meant there.
 *
 * Before lanes, one number answered both of an edge's questions and `displace` chose which: a
 * displacing panel's `order` was *how far inboard*, a floating one's was *where along the edge*. Only
 * the first of those moved — `order` still means the second, everywhere — so a stored arrangement has
 * to be re-read in the coordinate that now owns it.
 *
 * Read as `order`, a strip somebody had arranged would come back as one lane of panels sharing the
 * edge's height: two full-height sidebars becoming two half-height ones, on next launch, with nothing
 * on screen explaining it. Migrated rather than dropped because unlike the legacy `thickness` this is
 * unambiguous — the number is a position, the flag beside it says which axis it was a position on,
 * and both are in the same record.
 *
 * Floating placements are untouched: their `order` already means what it still means.
 */
export function bandLegacyOrder(placements: Record<string, FloatPlacement>): Record<string, FloatPlacement> {
  return Object.fromEntries(
    Object.entries(placements).map(([id, placement]) => {
      if (!placement || typeof placement !== 'object') return [id, placement];
      if (!placement.displace || placement.band !== undefined || placement.order === undefined) return [id, placement];
      // `order: 0` afterwards, not absent: it is alone in the lane it just named, and leaving it
      // absent would sort it after any lane-mate it later gains.
      return [id, { ...placement, band: placement.order, order: 0 }];
    }),
  );
}

const decodePlacements = (stored: string | null): Record<string, FloatPlacement> =>
  bandLegacyOrder(stripLegacyThickness(storedRecord<FloatPlacement>(stored)));

/**
 * The write, deferred to the end of the frame.
 *
 * ## Why it cannot be synchronous
 *
 * `writePlacement` runs on every `pointermove` of a drag or a resize, which is once per frame — and
 * each call serialised the whole placement map and wrote it to storage. `setItem` is
 * synchronous and hits the disk, so a drag was doing blocking I/O at 60Hz, at the exact moment the
 * app is trying to track a cursor. Nothing about it needs to be immediate: the value being persisted
 * is where a panel *ended up*, and every frame but the last is a position nobody asked to keep.
 *
 * A microtask rather than a debounce, so a single write is still on disk before the next turn of the
 * event loop and nothing has to reason about how long the tail is. Coalescing means a drag of 300
 * frames writes once when it settles.
 */
export function placementWriter(
  placements: Persisted<Record<string, FloatPlacement>>,
): (placements: Record<string, FloatPlacement>) => void {
  // The composition's own: two shells in one process each keep their own pending write.
  let pending: Record<string, FloatPlacement> | null = null;
  const flush = () => {
    const next = pending;
    pending = null;
    // A full or disabled store costs the user their layout next boot, and nothing else.
    if (next) placements.write(next);
  };
  return (next) => {
    const first = pending === null;
    pending = next;
    if (first) queueMicrotask(flush);
  };
}

/**
 * How recently each panel was touched, by placement key — the whole of z-order.
 *
 * Beside the placements rather than inside them, because it is not a placement: a placement says
 * *where*, and `layoutPinned` reads the existence of one as "somebody moved this away from what the
 * template asked for". A click is not that. Held in a map of its own, raising a panel pins nothing.
 *
 * Persisted, so a reload keeps the stacking — and, once seats can hold several panels, which tab
 * was showing. Written straight through rather than coalesced: a click is one write, not a drag.
 */
export const ACTIVATION_KEY = 'we-local:layout.dockActivation';

/**
 * Named arrangements, by template scope and then by name — see `saveLayout`.
 *
 * A layout is a snapshot of everything the three-rung chain holds for one interface: its panels'
 * placements, which tab of each seat was showing, and which panels were closed. Keyed under the
 * scope the placements themselves are keyed under, so "Recording" for the Workshop is not offered
 * while the Timeline is on screen.
 */
export const LAYOUTS_KEY = 'we-local:layout.dockLayouts';

export interface SavedLayout {
  placements: Record<string, FloatPlacement>;
  activation: Record<string, number>;
  closed: Record<string, boolean>;
  /** Home lanes' widths and folds. Absent in a layout saved before lanes could be resized. */
  lanes?: Record<string, LaneState>;
}

/**
 * A home lane as the reader has left it: dragged to a width, or folded away. Keyed like placements,
 * `<template scope>::<lane>`, so one template's sidebar width is not another's.
 */
export interface LaneState {
  width?: number;
  collapsed?: boolean;
}

export const LANES_KEY = 'we-local:layout.lanes';

/** Every interface's open panel instances, by interface — see `PanelInstance`. */
export const INSTANCES_KEY = 'we-local:layout.panelInstances';

/*
 * Instances are kept under the agent's DID: an app-scope chat carries a dataset id, and a
 * logout that does not reload hands the screen to the next agent — unkeyed, they would see the
 * last one's. Read and written with the DID, which is provided once the session knows who is signed in.
 */
/** One agent's instances, out of everybody's. */
export function instancesOf(
  perAgent: Record<string, Record<string, Record<string, PanelInstance>>>,
  did: string,
): Record<string, Record<string, PanelInstance>> {
  const mine = perAgent[did];
  return mine && typeof mine === 'object' && !Array.isArray(mine) ? mine : {};
}

/** Everybody's instances with one agent's replaced — and that agent left out when they have none. */
export function withInstances(
  perAgent: Record<string, Record<string, Record<string, PanelInstance>>>,
  did: string,
  all: Record<string, Record<string, PanelInstance>>,
): Record<string, Record<string, Record<string, PanelInstance>>> {
  const next = { ...perAgent };
  if (Object.keys(all).length) next[did] = all;
  else delete next[did];
  return next;
}

export type SavedLayouts = Record<string, Record<string, SavedLayout>>;

/**
 * Every key the shell keeps on this device, over the composition's own storage. A value that cannot
 * be read is the same as none: nobody has moved anything yet, and every panel falls back to its
 * module's bid. A write the storage refuses costs that value on the next boot, and nothing else —
 * lost stacking, a lane back at its template's width, a named layout gone.
 */
export function layoutStorage(storage: PlatformStorage) {
  return {
    placements: createPersisted(storage, PLACEMENTS_KEY, decodePlacements),
    activation: createPersisted(storage, ACTIVATION_KEY, storedRecord<number>),
    layouts: createPersisted(storage, LAYOUTS_KEY, storedRecord<Record<string, SavedLayout>>),
    lanes: createPersisted(storage, LANES_KEY, storedRecord<LaneState>),
    instances: createPersisted(storage, INSTANCES_KEY, storedRecord<Record<string, Record<string, PanelInstance>>>),
  };
}
