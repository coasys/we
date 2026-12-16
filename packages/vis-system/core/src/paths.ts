/**
 * SVG path data for the marks that are not plain boxes or circles: arcs (rings and pies), lines and
 * areas. Angles are radians clockwise from twelve o'clock, as a clock face and a Vega-Lite arc both
 * read them.
 */

const r2 = (n: number) => Math.round(n * 100) / 100;

const point = (cx: number, cy: number, r: number, a: number): [number, number] => [
  cx + r * Math.sin(a),
  cy - r * Math.cos(a),
];

/**
 * A ring segment (or a pie slice when `inner` is 0) from angle `a0` to `a1`, with an optional gap
 * `pad` (radians) taken from each side.
 */
export function arcPath(
  cx: number,
  cy: number,
  inner: number,
  outer: number,
  a0: number,
  a1: number,
  pad = 0,
  corner = 0,
): string {
  let start = Math.min(a0, a1);
  let end = Math.max(a0, a1);
  if (pad > 0 && end - start > pad) {
    start += pad / 2;
    end -= pad / 2;
  }
  const sweep = end - start;
  if (!(outer > 0) || !(sweep > 0)) return '';
  // A whole ring is drawn as two halves: an arc command cannot go all the way round.
  if (sweep >= Math.PI * 2 - 1e-9) {
    const ring = (r: number, dir: 0 | 1) => {
      const [x0, y0] = point(cx, cy, r, 0);
      const [x1, y1] = point(cx, cy, r, Math.PI);
      return `M${r2(x0)},${r2(y0)}A${r2(r)},${r2(r)} 0 1 ${dir} ${r2(x1)},${r2(y1)}A${r2(r)},${r2(r)} 0 1 ${dir} ${r2(x0)},${r2(y0)}Z`;
    };
    return inner > 0 ? `${ring(outer, 1)}${ring(inner, 0)}` : ring(outer, 1);
  }
  const large = sweep > Math.PI ? 1 : 0;
  // Rounded corners: each corner cut back along both its edges and joined by a curve through it.
  const rc = Math.min(corner, (outer - inner) / 2, (sweep * outer) / 2);
  if (rc > 0.5) return roundedArc(cx, cy, inner, outer, start, end, rc);
  const [ox0, oy0] = point(cx, cy, outer, start);
  const [ox1, oy1] = point(cx, cy, outer, end);
  let d = `M${r2(ox0)},${r2(oy0)}A${r2(outer)},${r2(outer)} 0 ${large} 1 ${r2(ox1)},${r2(oy1)}`;
  if (inner > 0) {
    const [ix1, iy1] = point(cx, cy, inner, end);
    const [ix0, iy0] = point(cx, cy, inner, start);
    d += `L${r2(ix1)},${r2(iy1)}A${r2(inner)},${r2(inner)} 0 ${large} 0 ${r2(ix0)},${r2(iy0)}Z`;
  } else {
    d += `L${r2(cx)},${r2(cy)}Z`;
  }
  return d;
}

function roundedArc(cx: number, cy: number, inner: number, outer: number, start: number, end: number, rc: number) {
  const P = (r: number, a: number) => point(cx, cy, r, a).map(r2).join(',');
  const oa = rc / outer;
  const large = end - start - 2 * oa > Math.PI ? 1 : 0;
  let d = `M${P(outer - rc, start)}Q${P(outer, start)} ${P(outer, start + oa)}`;
  d += `A${r2(outer)},${r2(outer)} 0 ${large} 1 ${P(outer, end - oa)}Q${P(outer, end)} ${P(outer - rc, end)}`;
  const ir = Math.min(rc, ((end - start) * inner) / 2);
  if (inner > 0 && ir > 0.5) {
    const ia = ir / inner;
    const small = end - start - 2 * ia > Math.PI ? 1 : 0;
    d += `L${P(inner + ir, end)}Q${P(inner, end)} ${P(inner, end - ia)}`;
    d += `A${r2(inner)},${r2(inner)} 0 ${small} 0 ${P(inner, start + ia)}Q${P(inner, start)} ${P(inner + ir, start)}Z`;
  } else if (inner > 0) {
    d += `L${P(inner, end)}A${r2(inner)},${r2(inner)} 0 ${large} 0 ${P(inner, start)}Z`;
  } else d += `L${r2(cx)},${r2(cy)}Z`;
  return d;
}

/** The middle of a ring segment, where its label or slot goes. */
export function arcCentre(
  cx: number,
  cy: number,
  inner: number,
  outer: number,
  a0: number,
  a1: number,
): { x: number; y: number } {
  const [x, y] = point(cx, cy, (inner + outer) / 2, (a0 + a1) / 2);
  return { x, y };
}

export function polarPoint(cx: number, cy: number, r: number, a: number): { x: number; y: number } {
  const [x, y] = point(cx, cy, r, a);
  return { x, y };
}

/** A polyline through points, or a staircase when `step`. Gaps (non-finite points) break the line. */
export function linePath(points: [number, number][], step = false): string {
  let d = '';
  let open = false;
  let prev: [number, number] | null = null;
  for (const p of points) {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
      open = false;
      prev = null;
      continue;
    }
    if (!open) {
      d += `M${r2(p[0])},${r2(p[1])}`;
      open = true;
    } else if (step && prev) {
      d += `H${r2(p[0])}V${r2(p[1])}`;
    } else {
      d += `L${r2(p[0])},${r2(p[1])}`;
    }
    prev = p;
  }
  return d;
}

/** A filled band between a top line and a bottom line given point by point. */
export function areaPath(top: [number, number][], bottom: [number, number][], step: boolean | Curve = false): string {
  const t = top.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  const b = bottom.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (!t.length) return '';
  const curve = curveOf(step);
  if (curve === 'monotone' || curve === 'basis') {
    const upper = curvePath(t, curve);
    const lower = curvePath([...b].reverse(), curve).replace(/^M/, 'L');
    return `${upper}${lower}Z`;
  }
  const upper = linePath(t, curve === 'step');
  const lower = linePath([...b].reverse(), curve === 'step').replace(/^M/, 'L');
  return `${upper}${lower}Z`;
}

/** How a line passes through its points. */
export type Curve = 'linear' | 'step' | 'monotone' | 'basis';

const curveOf = (c: boolean | Curve | undefined): Curve => (c === true ? 'step' : c ? c : 'linear');

/** A line through points by the named curve; `linear` and `step` as {@link linePath}. */
export function curvePath(points: [number, number][], curve: boolean | Curve = 'linear'): string {
  const kind = curveOf(curve);
  if (kind === 'linear' || kind === 'step') return linePath(points, kind === 'step');
  const runs: [number, number][][] = [[]];
  for (const p of points) {
    if (Number.isFinite(p[0]) && Number.isFinite(p[1])) runs[runs.length - 1].push(p);
    else if (runs[runs.length - 1].length) runs.push([]);
  }
  return runs
    .filter((r) => r.length)
    .map((r) => (r.length < 3 ? linePath(r) : kind === 'monotone' ? monotone(r) : basis(r)))
    .join('');
}

/**
 * A monotone cubic in x (Fritsch–Carlson, as Steffen's method): smooth, and never above or below
 * the data between two points, so a peak drawn is a peak measured.
 */
function monotone(p: [number, number][]): string {
  const n = p.length;
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = p[i + 1][0] - p[i][0];
    slope.push(dx ? (p[i + 1][1] - p[i][1]) / dx : 0);
  }
  const t: number[] = new Array<number>(n);
  t[0] = slope[0];
  t[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) {
    const s0 = slope[i - 1];
    const s1 = slope[i];
    const h0 = p[i][0] - p[i - 1][0];
    const h1 = p[i + 1][0] - p[i][0];
    if (s0 * s1 <= 0) t[i] = 0;
    else {
      const pm = (s0 * h1 + s1 * h0) / (h0 + h1);
      t[i] = (Math.sign(s0) + Math.sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(pm));
    }
  }
  // The end tangents: a one-sided estimate, bounded the same way.
  t[0] = n > 2 ? endTangent(p[0], p[1], t[1]) : slope[0];
  t[n - 1] = n > 2 ? endTangent(p[n - 1], p[n - 2], t[n - 2]) : slope[n - 2];
  let d = `M${r2(p[0][0])},${r2(p[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const h = (p[i + 1][0] - p[i][0]) / 3;
    d += `C${r2(p[i][0] + h)},${r2(p[i][1] + h * t[i])} ${r2(p[i + 1][0] - h)},${r2(p[i + 1][1] - h * t[i + 1])} ${r2(p[i + 1][0])},${r2(p[i + 1][1])}`;
  }
  return d;
}

function endTangent(a: [number, number], b: [number, number], t: number): number {
  const h = b[0] - a[0];
  return h ? (3 * (b[1] - a[1])) / h / 2 - t / 2 : t;
}

/** A uniform cubic B-spline through the points' hull, pinned at both ends. */
function basis(p: [number, number][]): string {
  const at = (i: number) => p[Math.max(0, Math.min(p.length - 1, i))];
  let d = `M${r2(p[0][0])},${r2(p[0][1])}`;
  d += `L${r2((5 * p[0][0] + p[1][0]) / 6)},${r2((5 * p[0][1] + p[1][1]) / 6)}`;
  for (let i = 1; i < p.length; i++) {
    const [a, b, c] = [at(i - 1), at(i), at(i + 1)];
    d += `C${r2((2 * a[0] + b[0]) / 3)},${r2((2 * a[1] + b[1]) / 3)} ${r2((a[0] + 2 * b[0]) / 3)},${r2((a[1] + 2 * b[1]) / 3)} ${r2((a[0] + 4 * b[0] + c[0]) / 6)},${r2((a[1] + 4 * b[1] + c[1]) / 6)}`;
  }
  const last = p[p.length - 1];
  return `${d}L${r2(last[0])},${r2(last[1])}`;
}

/**
 * A bar with only its data end rounded: `x, y, w, h` the box, `end` the side away from the
 * baseline (`top`, `bottom`, `left` or `right`), `r` the radius.
 */
export function barPath(
  x: number,
  y: number,
  w: number,
  h: number,
  end: 'top' | 'bottom' | 'left' | 'right',
  r: number,
): string {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  const [X, Y, R, B] = [r2(x), r2(y), r2(x + w), r2(y + h)];
  if (!k) return `M${X},${Y}H${R}V${B}H${X}Z`;
  switch (end) {
    case 'top':
      return `M${X},${B}V${r2(y + k)}Q${X},${Y} ${r2(x + k)},${Y}H${r2(x + w - k)}Q${R},${Y} ${R},${r2(y + k)}V${B}Z`;
    case 'bottom':
      return `M${X},${Y}H${R}V${r2(y + h - k)}Q${R},${B} ${r2(x + w - k)},${B}H${r2(x + k)}Q${X},${B} ${X},${r2(y + h - k)}Z`;
    case 'right':
      return `M${X},${Y}H${r2(x + w - k)}Q${R},${Y} ${R},${r2(y + k)}V${r2(y + h - k)}Q${R},${B} ${r2(x + w - k)},${B}H${X}Z`;
    default:
      return `M${R},${Y}V${B}H${r2(x + k)}Q${X},${B} ${X},${r2(y + h - k)}V${r2(y + k)}Q${X},${Y} ${r2(x + k)},${Y}Z`;
  }
}
