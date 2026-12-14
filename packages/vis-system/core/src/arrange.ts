/**
 * Transforms that arrange rows rather than filter or summarise them — binning, quantiles, a waffle's
 * cells, a treemap's tiles — and the beeswarm's dodge, which places points once their x is known.
 *
 * Each is a small, deterministic algorithm written here rather than taken from a library, for the
 * reason the scales are: the engine stays free of dependencies, and the output of every one is
 * fixed by its input alone, so a chart draws the same on every machine and in every test.
 */
import { tickStep } from './scales';
import type {
  BinParams,
  Datum,
  QuantileTransform,
  TreemapTransform,
  TreeRowsTransform,
  WaffleTransform,
} from './types';

type Read = (row: Datum, field: string) => unknown;
type Num = (value: unknown) => number;

// ─── Bin ──────────────────────────────────────────────────────────────────────

/** The bins' start, step and count for a set of values. */
export function binEdges(values: number[], params: BinParams): { start: number; step: number; count: number } {
  const finite = values.filter(Number.isFinite);
  const lo = params.extent?.[0] ?? (finite.length ? Math.min(...finite) : 0);
  const hi = params.extent?.[1] ?? (finite.length ? Math.max(...finite) : 1);
  const step = params.step && params.step > 0 ? params.step : tickStep(lo, hi, params.maxbins ?? 10) || 1;
  const start = params.extent ? lo : Math.floor(lo / step) * step;
  const end = params.extent ? hi : Math.ceil(hi / step) * step;
  return { start, step, count: Math.max(1, Math.ceil((end - start) / step - 1e-9)) };
}

/** Each row with the start and end of its bin; rows outside the extent dropped, or folded when `clamp`. */
export function binRows(
  rows: Datum[],
  field: string,
  params: BinParams,
  as: [string, string],
  read: Read,
  num: Num,
): Datum[] {
  const values = rows.map((r) => num(read(r, field)));
  const { start, step, count } = binEdges(values, params);
  const out: Datum[] = [];
  rows.forEach((row, i) => {
    const v = values[i];
    if (!Number.isFinite(v)) return;
    let k = Math.floor((v - start) / step + 1e-9);
    if (k < 0 || k >= count) {
      // The last edge belongs to the last bin, as an axis reads it.
      if (k === count && Math.abs(v - (start + count * step)) < 1e-9) k = count - 1;
      else if (params.clamp) k = Math.min(count - 1, Math.max(0, k));
      else return;
    }
    out.push({ ...row, [as[0]]: start + k * step, [as[1]]: start + (k + 1) * step });
  });
  return out;
}

// ─── Quantile ─────────────────────────────────────────────────────────────────

/** The p-quantile of sorted numbers, interpolated between neighbours (R-7, as spreadsheets do). */
export function quantileSorted(sorted: number[], p: number): number {
  if (!sorted.length) return Number.NaN;
  const h = (sorted.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(h);
  return sorted[lo] + (h - lo) * ((sorted[lo + 1] ?? sorted[lo]) - sorted[lo]);
}

export function quantileRows(
  groups: { key: Datum; rows: Datum[] }[],
  t: QuantileTransform,
  read: Read,
  num: Num,
): Datum[] {
  const probs = t.probs ?? [0.25, 0.5, 0.75];
  const [asProb, asValue] = t.as ?? ['prob', 'value'];
  return groups.flatMap(({ key, rows }) => {
    const sorted = rows
      .map((r) => num(read(r, t.quantile)))
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    return probs.map((p) => ({ ...key, [asProb]: p, [asValue]: quantileSorted(sorted, p) }));
  });
}

// ─── Waffle ───────────────────────────────────────────────────────────────────

/** Shares of `cells` by largest remainder: whole numbers summing to exactly `cells`. */
export function largestRemainder(values: number[], cells: number): number[] {
  const total = values.reduce((a, b) => a + Math.max(0, b), 0);
  if (!total) return values.map(() => 0);
  const exact = values.map((v) => (Math.max(0, v) / total) * cells);
  const whole = exact.map(Math.floor);
  let left = cells - whole.reduce((a, b) => a + b, 0);
  const order = exact.map((e, i) => ({ i, r: e - Math.floor(e) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    whole[i] += 1;
    left -= 1;
  }
  return whole;
}

export function waffleRows(rows: Datum[], t: WaffleTransform, read: Read, num: Num): Datum[] {
  const cells = Math.max(1, Math.min(10_000, Math.round(t.cells ?? 100)));
  const columns = Math.max(1, Math.round(t.columns ?? Math.round(Math.sqrt(cells))));
  const perColumn = Math.ceil(cells / columns);
  const [asCol, asRow] = t.as ?? ['col', 'row'];
  const counts = largestRemainder(
    rows.map((r) => num(read(r, t.waffle))),
    cells,
  );
  const out: Datum[] = [];
  let n = 0;
  rows.forEach((row, g) => {
    for (let k = 0; k < counts[g]; k++, n++) {
      const [col, r] =
        t.order === 'row' ? [n % columns, Math.floor(n / columns)] : [Math.floor(n / perColumn), n % perColumn];
      out.push({ ...row, [asCol]: col, [asRow]: r, cell: n });
    }
  });
  return out;
}

// ─── Treemap ──────────────────────────────────────────────────────────────────

interface Node {
  key: Datum;
  depth: number;
  value: number;
  row?: Datum;
  children: Node[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const at = (v: number | number[] | undefined, depth: number): number =>
  Array.isArray(v) ? (v[Math.min(depth, v.length - 1)] ?? 0) : (v ?? 0);

/**
 * Lay `nodes` (sorted largest first) into a rectangle by the squarified algorithm (Bruls, Huizing
 * and van Wijk): fill rows along the shorter side, adding a node to the row while doing so brings
 * the row's worst aspect ratio closer to `ratio`.
 */
function squarify(nodes: Node[], x0: number, y0: number, x1: number, y1: number, ratio: number) {
  let total = nodes.reduce((a, n) => a + n.value, 0);
  let i = 0;
  while (i < nodes.length) {
    const w = x1 - x0;
    const h = y1 - y0;
    if (w <= 0 || h <= 0 || total <= 0) {
      for (; i < nodes.length; i++) Object.assign(nodes[i], { x0, y0, x1: x0, y1: y0 });
      return;
    }
    const scale = (w * h) / total;
    const side = Math.min(w, h);
    // The row's worst aspect ratio, in value units: alpha folds in the rectangle's shape and `ratio`.
    const alpha = Math.max(h / w, w / h) / (total * ratio);
    let rowSum = nodes[i].value;
    let rowMin = rowSum;
    let rowMax = rowSum;
    let best = Math.max(rowMax / (rowSum * rowSum * alpha), (rowSum * rowSum * alpha) / rowMin);
    let j = i + 1;
    for (; j < nodes.length; j++) {
      const v = nodes[j].value;
      const sum = rowSum + v;
      const min = Math.min(rowMin, v);
      const max = Math.max(rowMax, v);
      const beta = sum * sum * alpha;
      const worst = Math.max(max / beta, beta / min);
      if (worst > best) break;
      best = worst;
      rowSum = sum;
      rowMin = min;
      rowMax = max;
    }
    const thick = (rowSum * scale) / side;
    let pos = w >= h ? y0 : x0;
    for (let k = i; k < j; k++) {
      const len = (nodes[k].value * scale) / thick;
      if (w >= h) Object.assign(nodes[k], { x0, y0: pos, x1: x0 + thick, y1: pos + len });
      else Object.assign(nodes[k], { x0: pos, y0, x1: pos + len, y1: y0 + thick });
      pos += len;
    }
    if (w >= h) x0 += thick;
    else y0 += thick;
    total -= nodes.slice(i, j).reduce((a, n) => a + n.value, 0);
    i = j;
  }
}

export function treemapRows(rows: Datum[], t: TreemapTransform, size: [number, number], read: Read, num: Num): Datum[] {
  const groupby = t.groupby ?? [];
  const root: Node = { key: {}, depth: 0, value: 0, children: [], x0: 0, y0: 0, x1: size[0], y1: size[1] };
  for (const row of rows) {
    const value = Math.max(0, num(read(row, t.treemap)) || 0);
    let node = root;
    const key: Datum = {};
    groupby.forEach((field, d) => {
      key[field] = read(row, field);
      const id = JSON.stringify(key[field]);
      let child = node.children.find((c) => JSON.stringify(c.key[field]) === id && !c.row);
      if (!child) {
        child = { key: { ...key }, depth: d + 1, value: 0, children: [], x0: 0, y0: 0, x1: 0, y1: 0 };
        node.children.push(child);
      }
      node = child;
    });
    node.children.push({
      key: { ...key },
      depth: groupby.length + 1,
      value,
      row,
      children: [],
      x0: 0,
      y0: 0,
      x1: 0,
      y1: 0,
    });
  }
  const sum = (n: Node): number => (n.row ? n.value : (n.value = n.children.reduce((a, c) => a + sum(c), 0)));
  sum(root);
  const ratio = t.ratio ?? (1 + Math.sqrt(5)) / 2;
  const lay = (n: Node) => {
    if (!n.children.length) return;
    const top = n.depth === 0 ? 0 : at(t.paddingTop, n.depth);
    const gap = at(t.paddingInner, n.depth);
    const kids = n.children.filter((c) => c.value > 0).sort((a, b) => b.value - a.value);
    // The gap is cut from each tile (half on each inner side), so siblings sit `gap` apart and the
    // outer edges stay flush with the parent.
    squarify(kids, n.x0 - gap / 2, n.y0 + top - gap / 2, n.x1 + gap / 2, n.y1 + gap / 2, ratio);
    for (const c of kids) {
      c.x0 = Math.max(n.x0, c.x0 + gap / 2);
      c.y0 = Math.max(n.y0 + top, c.y0 + gap / 2);
      c.x1 = Math.min(n.x1, c.x1 - gap / 2);
      c.y1 = Math.min(n.y1, c.y1 - gap / 2);
      if (t.round) for (const k of ['x0', 'y0', 'x1', 'y1'] as const) c[k] = Math.round(c[k]);
      lay(c);
    }
    n.children = kids;
  };
  lay(root);
  const out: Datum[] = [];
  const walk = (n: Node, rank: number) => {
    if (n.depth > 0)
      out.push({
        ...(n.row ?? {}),
        ...n.key,
        x0: n.x0,
        y0: n.y0,
        x1: n.x1,
        y1: n.y1,
        depth: n.depth,
        value: n.value,
        rank,
        leaf: !!n.row,
      });
    n.children.forEach((c, i) => walk(c, i));
  };
  walk(root, 0);
  return out;
}

// ─── Dodge (beeswarm) ─────────────────────────────────────────────────────────

/**
 * Offsets off a centre line for circles at `xs` with radii `rs`, placed in order of x: each takes the
 * offset nearest the line — the line itself, or touching a placed neighbour above or below — at
 * which it overlaps no circle placed before it. Deterministic: no simulation, no randomness.
 */
export function dodge(xs: number[], rs: number[], padding = 1, side: 'both' | 'up' | 'down' = 'both'): number[] {
  const order = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b] || a - b);
  const placed: { x: number; y: number; r: number }[] = [];
  const out = new Array<number>(xs.length).fill(0);
  for (const i of order) {
    const x = xs[i];
    const r = rs[i];
    if (!Number.isFinite(x)) continue;
    const near = placed.filter((p) => Math.abs(p.x - x) < p.r + r + padding);
    const candidates = [0];
    for (const p of near) {
      const d = p.r + r + padding;
      const dy = Math.sqrt(Math.max(0, d * d - (p.x - x) ** 2));
      candidates.push(p.y + dy, p.y - dy);
    }
    const allowed = candidates.filter((y) => (side === 'up' ? y <= 1e-9 : side === 'down' ? y >= -1e-9 : true));
    allowed.sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
    const fits = (y: number) => near.every((p) => (p.x - x) ** 2 + (p.y - y) ** 2 >= (p.r + r + padding) ** 2 - 1e-6);
    const y = allowed.find(fits) ?? 0;
    placed.push({ x, y, r });
    out[i] = y;
  }
  return out;
}

/** An indented list of a hierarchy — see `TreeRowsTransform`. */
export function treeRows(rows: Datum[], t: TreeRowsTransform, read: Read, num: Num): Datum[] {
  const idField = t.id ?? 'id';
  const parentField = t.parent ?? 'parent';
  const pitch = t.rowHeight ?? 20;
  const indent = t.indent ?? 20;
  const ids = rows.map((row) => String(read(row, idField)));
  const known = new Set(ids);
  const kids = new Map<string | null, number[]>();
  rows.forEach((row, i) => {
    const raw = read(row, parentField);
    // An id is a string or a number; anything else, or one not in the data, makes a root.
    const key = typeof raw === 'string' || typeof raw === 'number' ? String(raw) : null;
    const parent = key !== null && known.has(key) ? key : null;
    kids.set(parent, [...(kids.get(parent) ?? []), i]);
  });
  const total = new Map<number, number>();
  const sum = (i: number, seen: Set<number>): number => {
    if (seen.has(i)) return 0; // a cycle: counted once
    seen.add(i);
    const own = Math.max(0, num(read(rows[i], t.tree)) || 0);
    const value = own + (kids.get(ids[i]) ?? []).reduce((a, c) => a + sum(c, seen), 0);
    total.set(i, value);
    return value;
  };
  for (const root of kids.get(null) ?? []) sum(root, new Set());
  const roots = kids.get(null) ?? [];
  const firstLevel = roots.length === 1 ? (kids.get(ids[roots[0]]) ?? []) : roots;
  const largest = Math.max(1, ...firstLevel.map((i) => total.get(i) ?? 0));
  const out: Datum[] = [];
  const visit = (
    i: number,
    depth: number,
    branch: string,
    parentAt: { x: number; y: number } | null,
    seen: Set<number>,
  ) => {
    if (seen.has(i)) return;
    seen.add(i);
    const children = kids.get(ids[i]) ?? [];
    const at = { x: depth * indent, y: out.length * pitch + pitch / 2 };
    out.push({
      ...rows[i],
      depth,
      row: out.length,
      x: at.x,
      y: at.y,
      parentX: parentAt?.x ?? null,
      parentY: parentAt?.y ?? null,
      children: children.length,
      total: total.get(i) ?? 0,
      share: (total.get(i) ?? 0) / largest,
      ownShare: Math.max(0, num(read(rows[i], t.tree)) || 0) / largest,
      odd: out.length % 2 === 1,
      branch,
    });
    for (const child of children)
      visit(child, depth + 1, depth === 0 && roots.length === 1 ? ids[child] : branch, at, seen);
  };
  for (const root of roots) visit(root, 0, ids[root], null, new Set());
  return out;
}
