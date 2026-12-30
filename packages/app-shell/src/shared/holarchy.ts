/**
 * The holarchy: spaces inside spaces, as data and as a picture.
 *
 * "Inside" is one record: a space is inside another when the other's dataset holds a `Space` record
 * for it, beside the record it holds for itself. Every member of the parent reads that record, so
 * every member sees the space inside. A space may be inside any number of spaces, and a space with
 * nothing inside it is as whole as one with a great deal: there is no root and no tier, only the
 * lines. See `syncSpaceToParent` for how a record is copied into a dataset, and `docs/architecture`
 * for the holarchy.
 *
 * This file holds what needs no store: which records are "inside" links, whether a link would close
 * a loop, and the layout the holarchy is drawn in (a force layout, deterministic for a given graph so
 * the picture does not shuffle every time it is read).
 */
import type { SchemaPort } from '@we/backend-shared';
import { type DatasetProxy, Space } from '@we/entities';

import { isSpaceSelf, removeSpaceFromParent, type SpaceSyncOptions, syncSpaceToParent } from './spaceSync';
import { isSystemDataset } from './systemDatasets';

/** A space the person holds: its dataset, and its own record where it has been read. */
export interface HeldSpace {
  /** The dataset id, which is what the person's list of spaces keys a row by. */
  id: string;
  /** The shared address of the dataset, for a shared space. */
  sharedId?: string;
  /** The space's own record, once read. */
  self?: Pick<Space, 'uuid' | 'url'>;
}

/** "`child` is inside `parent`", both by dataset id. */
export interface InsideLink {
  parent: string;
  child: string;
}

/** Whether a record held in another space stands for this held space: by its address, or by its `uuid`. */
export function recordStandsFor(record: Pick<Space, 'uuid' | 'url'>, held: HeldSpace): boolean {
  if (!held.self) return false;
  if (record.url && held.self.url) return record.url === held.self.url;
  return Boolean(record.uuid) && record.uuid === held.self.uuid;
}

/**
 * The "inside" links among held spaces, from the `Space` records each held dataset holds: a record
 * that is not the dataset's own, and stands for another held space, is a link from that space to this
 * one. Records for spaces the person does not hold are no link here (they are not on the picture).
 */
export function insideLinks(
  held: readonly HeldSpace[],
  records: Readonly<Record<string, readonly Pick<Space, 'uuid' | 'url'>[]>>,
): InsideLink[] {
  const links: InsideLink[] = [];
  const seen = new Set<string>();
  for (const parent of held) {
    for (const record of records[parent.id] ?? []) {
      if (isSpaceSelf(record, parent)) continue;
      const child = held.find((other) => other.id !== parent.id && recordStandsFor(record, other));
      if (!child) continue;
      const key = `${parent.id}\n${child.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push({ parent: parent.id, child: child.id });
    }
  }
  return links;
}

/** The spaces inside `id`, directly. */
export const spacesInside = (links: readonly InsideLink[], id: string): string[] =>
  links.filter((l) => l.parent === id).map((l) => l.child);

/** The spaces `id` is inside, directly. */
export const spacesInsideOf = (links: readonly InsideLink[], id: string): string[] =>
  links.filter((l) => l.child === id).map((l) => l.parent);

/** Whether `ancestor` is `id`, or is reached from it by going inside, any number of times. */
export function isWithin(links: readonly InsideLink[], id: string, ancestor: string): boolean {
  const seen = new Set<string>();
  const stack = [ancestor];
  while (stack.length) {
    const at = stack.pop()!;
    if (at === id) return true;
    if (seen.has(at)) continue;
    seen.add(at);
    stack.push(...spacesInside(links, at));
  }
  return false;
}

/** Why `child` cannot be put inside `parent`, or '' where it can. A loop of spaces inside each other has no outside. */
export function whyNotInside(links: readonly InsideLink[], child: string, parent: string): string {
  if (child === parent) return 'A space cannot be inside itself.';
  if (links.some((l) => l.parent === parent && l.child === child)) return 'It is already inside.';
  if (isWithin(links, parent, child)) return 'That space is inside this one already; it cannot hold it too.';
  return '';
}

/** Put a space inside another: its record is written into the parent's dataset, where every member reads it. */
export async function putInside(
  child: Space,
  parent: DatasetProxy,
  schemas: Pick<SchemaPort, 'ensure'>,
): Promise<void> {
  // The picker says name, picture, description and join address: no place goes with them.
  await syncSpaceToParent(child, parent, schemas, { withLocation: false });
}

/** Take a space out of another: its record in the parent's dataset goes. The space itself is untouched. */
export async function takeOutOf(child: Pick<Space, 'uuid'>, parent: DatasetProxy): Promise<void> {
  await removeSpaceFromParent(child.uuid, parent);
}

/**
 * The datasets that hold a copy of a space as an "inside" record: each of `datasets` that holds a
 * `Space` record, not its own, standing for `child` (see `recordStandsFor`). The space's own dataset
 * (`ownId`), the global listing (`globalId`) and the host's system datasets are not parents and are
 * skipped. Each is read once and nothing is followed, so this is for a write path that keeps the
 * copies current when the space's own record changes or the space goes. A dataset that cannot be read
 * holds nothing here.
 */
export async function datasetsHoldingSpace<
  D extends { id: string; name?: string; sharedId?: string; handle: DatasetProxy },
>(
  child: Pick<Space, 'uuid' | 'url'>,
  datasets: readonly D[],
  ownId: string,
  globalId: string | undefined,
): Promise<D[]> {
  const stands: HeldSpace = { id: ownId, self: child };
  const candidates = datasets.filter((ds) => ds.id !== ownId && ds.id !== globalId && !isSystemDataset(ds.name));
  const holds = await Promise.all(
    candidates.map(async (ds) => {
      const records = await Space.findAll(ds.handle).catch(() => [] as Space[]);
      return records.some((record) => !isSpaceSelf(record, ds) && recordStandsFor(record, stands));
    }),
  );
  return candidates.filter((_ds, i) => holds[i]);
}

/**
 * Write a space's record again into every space it is inside, so the copy those spaces' members read
 * follows the space's own. A failed write is logged and the rest go on: a parent the person cannot
 * write to keeps its older copy. Only a copy still there when the write happens is updated, so a space
 * taken out while this was reading is not put back; and no place is written, as `putInside` writes none.
 */
export async function followInParents<D extends { id: string; name?: string; sharedId?: string; handle: DatasetProxy }>(
  record: Space,
  datasets: readonly D[],
  ownId: string,
  globalId: string | undefined,
  schemas: Pick<SchemaPort, 'ensure'>,
  options?: SpaceSyncOptions,
): Promise<void> {
  const parents = await datasetsHoldingSpace(record, datasets, ownId, globalId);
  for (const parent of parents)
    await syncSpaceToParent(record, parent.handle, schemas, {
      ...options,
      locationData: undefined,
      withLocation: false,
      createIfMissing: false,
    }).catch((error: unknown) => console.error('SpaceStore: could not update the space inside', parent.id, error));
}

// ─── The picture ───────────────────────────────────────────────────────────────────────────────

/** The stage the holarchy is laid out on, in px: wider than tall, drawn to fit whatever window it is in. */
export const STAGE = { width: 1000, height: 640 } as const;

export interface PlacedSpace {
  id: string;
  x: number;
  y: number;
  /** The orb's radius, on the stage. */
  r: number;
}

export interface PlacedLink extends InsideLink {
  /** Three stripes along one curve, as SVG path data on the stage: the "inside" ribbon. */
  paths: [string, string, string];
}

export interface HolarchyLayout {
  nodes: PlacedSpace[];
  links: PlacedLink[];
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** A stable number from a string, so a space always starts in the same place. */
function hashOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/** The orb's radius: a little larger for a space with more spaces around it. */
const radiusFor = (degree: number): number => 38 + Math.min(degree, 4) * 4;

/**
 * Where each space sits: a force layout, with spaces pushing each other apart, "inside" lines
 * holding the two ends at a distance, and a light pull to the middle so spaces with no line stay in
 * view. No space is the root and none is on a tier. Deterministic: the same spaces and lines give the
 * same picture, and the order of `ids` does not matter.
 */
export function layoutHolarchy(ids: readonly string[], links: readonly InsideLink[]): HolarchyLayout {
  const sorted = [...ids].sort();
  const known = new Set(sorted);
  const lines = links.filter((l) => known.has(l.parent) && known.has(l.child) && l.parent !== l.child);
  const degree = new Map(sorted.map((id) => [id, 0]));
  for (const l of lines) {
    degree.set(l.parent, degree.get(l.parent)! + 1);
    degree.set(l.child, degree.get(l.child)! + 1);
  }

  const { width, height } = STAGE;
  const px = new Map<string, number>();
  const py = new Map<string, number>();
  sorted.forEach((id, i) => {
    const angle = i * GOLDEN + hashOf(id) * 0.5;
    const radius = 60 + 46 * Math.sqrt(i + 1);
    px.set(id, width / 2 + Math.cos(angle) * radius * 1.4);
    py.set(id, height / 2 + Math.sin(angle) * radius);
  });

  const rest = 190;
  let heat = 40;
  for (let step = 0; step < 320; step++) {
    const dx = new Map(sorted.map((id) => [id, 0]));
    const dy = new Map(sorted.map((id) => [id, 0]));
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i];
        const b = sorted[j];
        let vx = px.get(a)! - px.get(b)!;
        let vy = py.get(a)! - py.get(b)!;
        let d = Math.hypot(vx, vy);
        if (d < 0.01) {
          vx = hashOf(a) - 0.5;
          vy = hashOf(b) - 0.5;
          d = Math.hypot(vx, vy) || 1;
        }
        const push = (rest * rest * 0.9) / (d * d);
        dx.set(a, dx.get(a)! + (vx / d) * push);
        dy.set(a, dy.get(a)! + (vy / d) * push);
        dx.set(b, dx.get(b)! - (vx / d) * push);
        dy.set(b, dy.get(b)! - (vy / d) * push);
      }
    }
    for (const l of lines) {
      const vx = px.get(l.child)! - px.get(l.parent)!;
      const vy = py.get(l.child)! - py.get(l.parent)!;
      const d = Math.hypot(vx, vy) || 1;
      const pull = ((d - rest) / d) * 0.25;
      dx.set(l.parent, dx.get(l.parent)! + vx * pull);
      dy.set(l.parent, dy.get(l.parent)! + vy * pull);
      dx.set(l.child, dx.get(l.child)! - vx * pull);
      dy.set(l.child, dy.get(l.child)! - vy * pull);
    }
    for (const id of sorted) {
      dx.set(id, dx.get(id)! + (width / 2 - px.get(id)!) * 0.02);
      dy.set(id, dy.get(id)! + (height / 2 - py.get(id)!) * 0.03);
      const move = Math.hypot(dx.get(id)!, dy.get(id)!) || 1;
      const limited = Math.min(move, heat) / move;
      px.set(id, px.get(id)! + dx.get(id)! * limited);
      py.set(id, py.get(id)! + dy.get(id)! * limited);
    }
    heat = Math.max(1.5, heat * 0.985);
  }

  // Fit the picture to the stage, leaving room for the orb, its rings and its name.
  const marginX = 110;
  const marginY = 100;
  // The picture sits above the centre: the foot of the stage holds the "+ new or join" circle.
  const centreY = height * 0.45;
  const xs = sorted.map((id) => px.get(id)!);
  const ys = sorted.map((id) => py.get(id)!);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const fit = (value: number, lo: number, hi: number, from: number, to: number) =>
    hi - lo < 1 ? (from + to) / 2 : from + ((value - lo) / (hi - lo)) * (to - from);
  // Never stretch a small picture past what it needs: one or two spaces stay near the middle.
  const spanX = Math.min(width - 2 * marginX, Math.max(240, (maxX - minX) * 1.15));
  const spanY = Math.min(height - 2 * marginY - 40, Math.max(160, (maxY - minY) * 1.15));
  const nodes: PlacedSpace[] = sorted.map((id) => ({
    id,
    x: Math.round(fit(px.get(id)!, minX, maxX, width / 2 - spanX / 2, width / 2 + spanX / 2)),
    y: Math.round(fit(py.get(id)!, minY, maxY, centreY - spanY / 2, centreY + spanY / 2)),
    r: radiusFor(degree.get(id)!),
  }));
  const at = new Map(nodes.map((n) => [n.id, n]));
  const placed = lines.map((l, i) => ({
    ...l,
    paths: ribbon(at.get(l.parent)!, at.get(l.child)!, i % 2 ? 0.1 : -0.1),
  }));
  return { nodes, links: placed };
}

const num = (n: number) => Math.round(n * 10) / 10;

/**
 * The "inside" line between two orbs: three thin stripes along one curve, leaving and entering along
 * the line between their centres and bowed to one side, so lines curve in every direction.
 */
export function ribbon(a: PlacedSpace, b: PlacedSpace, bow: number): [string, string, string] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  // The ribbon runs to the edge of each orb's ring (`r`), not short of it; a lit orb, drawn larger, covers the end.
  const gap = 0;
  const sx = a.x + ux * (a.r + gap);
  const sy = a.y + uy * (a.r + gap);
  const ex = b.x - ux * (b.r + gap);
  const ey = b.y - uy * (b.r + gap);
  const span = Math.max(0, Math.hypot(ex - sx, ey - sy));
  const stripe = (offset: number) => {
    const x1 = sx + nx * offset;
    const y1 = sy + ny * offset;
    const x2 = ex + nx * offset;
    const y2 = ey + ny * offset;
    const k = bow * span;
    const c1x = x1 + ux * span * 0.33 + nx * k;
    const c1y = y1 + uy * span * 0.33 + ny * k;
    const c2x = x2 - ux * span * 0.33 + nx * k;
    const c2y = y2 - uy * span * 0.33 + ny * k;
    return `M${num(x1)} ${num(y1)} C${num(c1x)} ${num(c1y)} ${num(c2x)} ${num(c2y)} ${num(x2)} ${num(y2)}`;
  };
  return [stripe(-6), stripe(0), stripe(6)];
}
