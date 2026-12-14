/**
 * Layout: a spec and its data laid out to a {@link Scene} of positioned marks. Pure — no DOM, no
 * theme, no clock — so it can be tested with vectors and drawn by any renderer.
 *
 * Two coordinate systems. A spec whose layers use `theta` or `radius` (or draw arcs) is polar: every
 * layer shares one centre and radius, and each layer's theta scale is its own unless the channel
 * names a domain, so rings of different granularity (four seasons, twelve months) nest. Otherwise it
 * is cartesian, with `x` and `y` scales shared by every layer and axes drawn for them.
 */
import { EXAMPLE_CALENDARS } from '@we/calendar';

import { arcCentre, arcPath, areaPath, linePath, polarPoint } from './paths';
import {
  type BandScale,
  bandScale,
  calendarTicks,
  CATEGORY_COLOURS,
  formatNumber,
  gregorianTicks,
  type LinearScale,
  linearScale,
  niceDomain,
  niceTicks,
  ordinalScale,
  SEQUENTIAL_COLOURS,
} from './scales';
import {
  aggregateValues,
  applyTransforms,
  asText,
  evalOver,
  groupRows,
  readField,
  toNumber,
  toTime,
} from './transform';
import type {
  Channel,
  ChannelDef,
  Datum,
  Encoding,
  Length,
  MarkDef,
  PlacedSlot,
  Scene,
  SceneMark,
  SceneScale,
  SequenceDef,
  UnitSpec,
  VisSpec,
} from './types';

export interface LayoutOptions {
  /** The box to fill when the spec gives no size. */
  width?: number;
  height?: number;
  /** The data for the top of the spec, from the template; a layer with its own data keeps it. */
  data?: readonly Datum[];
  /** The time range in view (ms), from the clock `spec.time.clock` names. */
  view?: readonly [number, number];
  /** Turns a colour name (a theme role, a palette token, CSS) into what the renderer draws. */
  resolveColour?: (name: string) => string;
  /** The moment `now` reads as in the spec's expressions, ms. Default: the current time. */
  now?: number;
}

/** One drawable layer after inheritance: its rows, mark and encoding. */
export interface Leaf {
  name: string;
  rows: Datum[];
  mark: MarkDef;
  encoding: Encoding;
}

// ─── Flattening ───────────────────────────────────────────────────────────────

/** The most rows a `sequence` makes. */
export const SEQUENCE_LIMIT = 10_000;

function rowsOf(data: UnitSpec['data']): Datum[] | undefined {
  if (!data) return undefined;
  if (Array.isArray(data)) return data;
  if ('sequence' in data) return sequenceRows(data.sequence);
  return Array.isArray(data.values) ? data.values : undefined;
}

/** The rows a `sequence` stands for; none for one that does not read or would never end. */
export function sequenceRows(seq: SequenceDef | undefined): Datum[] {
  if (!seq) return [];
  const start = Number(seq.start);
  const stop = Number(seq.stop);
  const step = seq.step === undefined ? 1 : Number(seq.step);
  if (![start, stop, step].every(Number.isFinite) || step === 0 || (stop - start) / step < 0) return [];
  const as = seq.as ?? 'data';
  const rows: Datum[] = [];
  for (let n = start; step > 0 ? n < stop : n > stop; n += step) {
    if (rows.length >= SEQUENCE_LIMIT) break;
    rows.push({ [as]: +n.toFixed(10) });
  }
  return rows;
}

export function markDef(mark: UnitSpec['mark']): MarkDef | null {
  if (!mark) return null;
  return typeof mark === 'string' ? { type: mark } : mark;
}

/**
 * Channel aggregates (`{ field: 'n', aggregate: 'sum' }`) done as a group-by over the channels that
 * are not aggregated, so the layer that draws them sees one row per group with a plain field.
 */
function aggregateEncoding(rows: Datum[], encoding: Encoding): { rows: Datum[]; encoding: Encoding } {
  const entries = Object.entries(encoding) as [Channel, ChannelDef][];
  if (!entries.some(([, def]) => def?.aggregate)) return { rows, encoding };
  const groupby = [
    ...new Set(entries.filter(([, d]) => d && !d.aggregate && d.field).map(([, d]) => d.field as string)),
  ];
  const next: Encoding = {};
  const outputs: { name: string; op: NonNullable<ChannelDef['aggregate']>; field?: string }[] = [];
  for (const [channel, def] of entries) {
    if (def?.aggregate) {
      const name = `${def.aggregate}_${def.field ?? 'all'}`;
      outputs.push({ name, op: def.aggregate, field: def.field });
      next[channel] = {
        ...def,
        field: name,
        aggregate: undefined,
        type: 'quantitative',
        title: def.title ?? (def.field ? `${def.aggregate} of ${def.field}` : def.aggregate),
      };
    } else next[channel] = def;
  }
  const out = groupRows(rows, groupby).map(({ key, rows: members }) => {
    const row: Datum = { ...key };
    for (const o of outputs)
      row[o.name] = aggregateValues(o.op, o.field ? members.map((m) => readField(m, o.field as string)) : members);
    return row;
  });
  return { rows: out, encoding: next };
}

/** The spec's drawable layers, with data, transforms and encoding inherited down the layer tree. */
export function flatten(spec: VisSpec, data?: readonly Datum[], now?: number): Leaf[] {
  const leaves: Leaf[] = [];
  const walk = (unit: UnitSpec, inherited: { rows: Datum[]; encoding: Encoding }, isRoot: boolean) => {
    const base = (isRoot && data ? [...data] : undefined) ?? rowsOf(unit.data) ?? inherited.rows;
    const rows = applyTransforms(base, unit.transform, now);
    const encoding = { ...inherited.encoding, ...(unit.encoding ?? {}) };
    const mark = markDef(unit.mark);
    if (mark) {
      const shaped = aggregateEncoding(rows, encoding);
      leaves.push({ name: unit.name ?? `layer-${leaves.length}`, rows: shaped.rows, mark, encoding: shaped.encoding });
    }
    for (const child of unit.layer ?? []) walk(child, { rows, encoding }, false);
  };
  walk(spec, { rows: [], encoding: {} }, true);
  return leaves;
}

// ─── Channel reading ──────────────────────────────────────────────────────────

/** A channel's value for one datum: the condition's value where its test holds, the field, or the constant. */
export function channelValue(def: ChannelDef | undefined, datum: Datum, index = 0): unknown {
  if (!def) return undefined;
  if (def.condition && evalOver(def.condition.test, datum, index) === true) return def.condition.value;
  if (def.field) return readField(datum, def.field);
  return def.value;
}

function inferType(def: ChannelDef | undefined, rows: Datum[]): ChannelDef['type'] | undefined {
  if (!def?.field) return def?.type;
  if (def.type) return def.type;
  const sample = rows.map((r) => readField(r, def.field as string)).find((v) => v !== undefined && v !== null);
  return typeof sample === 'number' ? 'quantitative' : sample instanceof Date ? 'temporal' : 'nominal';
}

const isDiscreteType = (t: ChannelDef['type'] | undefined) => t === 'nominal' || t === 'ordinal';

function length(l: Length | undefined, whole: number, fallback: number): number {
  if (l === undefined || l === null) return fallback;
  if (typeof l === 'number') return l;
  const n = parseFloat(l);
  return Number.isFinite(n) ? (whole * n) / 100 : fallback;
}

function calendarOf(calendar: unknown): unknown {
  return typeof calendar === 'string' ? EXAMPLE_CALENDARS[calendar] : calendar;
}

function display(value: unknown, def?: ChannelDef): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    if (def?.type === 'temporal') return new Date(value).toISOString().slice(0, 10);
    return formatNumber(value, def?.format);
  }
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return asText(value);
}

/** A short line naming what one datum shows: the tooltip field, or each encoded field. */
function titleOf(leaf: Leaf, datum: Datum, index: number): string {
  const tip = leaf.encoding.tooltip;
  if (tip) return display(channelValue(tip, datum, index), tip);
  const parts: string[] = [];
  const seen = new Set<string>();
  for (const [channel, def] of Object.entries(leaf.encoding) as [Channel, ChannelDef][]) {
    if (!def?.field || channel === 'key' || seen.has(def.field)) continue;
    seen.add(def.field);
    parts.push(`${def.title ?? def.field}: ${display(readField(datum, def.field), def)}`);
  }
  return parts.join(', ');
}

// ─── Positional scales ────────────────────────────────────────────────────────

type PosKind = 'linear' | 'band' | 'point' | 'time';

interface PosScale {
  kind: PosKind;
  /** The pixel for a value: a band's start for band scales. */
  at(value: unknown): number;
  bandwidth: number;
  ticks: { at: number; label: string; rest?: boolean; end?: number }[];
  scene: SceneScale;
  linear?: LinearScale;
  band?: BandScale;
}

interface Stacked {
  channel: 'x' | 'y';
  v0: number[];
  v1: number[];
}

const STACKABLE = new Set(['bar', 'area']);

function posKind(channel: 'x' | 'y', leaves: Leaf[], spec: VisSpec): PosKind | null {
  let kind: PosKind | null = null;
  for (const leaf of leaves) {
    const def = leaf.encoding[channel];
    if (!def?.field) continue;
    const explicit = def.scale?.type;
    if (explicit) return explicit === 'ordinal' ? 'band' : explicit;
    if (channel === 'x' && spec.time) return 'time';
    const type = inferType(def, leaf.rows);
    if (type === 'temporal') return 'time';
    if (isDiscreteType(type)) {
      if (leaf.mark.type === 'bar' || leaf.mark.type === 'rect') kind = 'band';
      else kind ??= 'point';
    } else kind ??= 'linear';
  }
  return kind;
}

function stackFor(leaf: Leaf, kinds: { x: PosKind | null; y: PosKind | null }): Stacked | undefined {
  if (!STACKABLE.has(leaf.mark.type)) return undefined;
  const discrete = (k: PosKind | null) => k === 'band' || k === 'point' || k === 'time';
  const channel: 'x' | 'y' | null =
    kinds.y === 'linear' && discrete(kinds.x) ? 'y' : kinds.x === 'linear' && discrete(kinds.y) ? 'x' : null;
  if (!channel) return undefined;
  const def = leaf.encoding[channel];
  if (!def?.field || leaf.encoding[`${channel}2` as Channel]) return undefined;
  const wanted =
    def.stack === undefined
      ? leaf.encoding.color?.field || leaf.encoding.fill?.field
        ? 'zero'
        : null
      : def.stack === true
        ? 'zero'
        : def.stack;
  if (!wanted) return undefined;
  const other = channel === 'y' ? 'x' : 'y';
  const otherDef = leaf.encoding[other];
  const v0: number[] = [];
  const v1: number[] = [];
  const totals = new Map<string, number>();
  const groupKey = (row: Datum) => JSON.stringify(otherDef?.field ? readField(row, otherDef.field) : '');
  leaf.rows.forEach((row) => {
    const k = groupKey(row);
    totals.set(k, (totals.get(k) ?? 0) + Math.max(0, toNumber(readField(row, def.field as string)) || 0));
  });
  const running = new Map<string, number>();
  leaf.rows.forEach((row, i) => {
    const k = groupKey(row);
    const v = Math.max(0, toNumber(readField(row, def.field as string)) || 0);
    const start = running.get(k) ?? 0;
    running.set(k, start + v);
    const total = wanted === 'normalize' ? totals.get(k) || 1 : 1;
    v0[i] = start / total;
    v1[i] = (start + v) / total;
  });
  return { channel, v0, v1 };
}

function buildPosScale(
  channel: 'x' | 'y',
  kind: PosKind,
  leaves: Leaf[],
  stacks: Map<Leaf, Stacked | undefined>,
  range: [number, number],
  spec: VisSpec,
  options: LayoutOptions,
): PosScale {
  const defs = leaves.map((l) => l.encoding[channel]).filter((d): d is ChannelDef => !!d?.field);
  const first = defs[0] ?? {};
  const scaleDef = defs.find((d) => d.scale)?.scale ?? undefined;
  const axis = defs.find((d) => d.axis)?.axis ?? undefined;
  const tickCount =
    axis?.tickCount ?? Math.max(2, Math.round(Math.abs(range[1] - range[0]) / (channel === 'x' ? 80 : 40)));
  const r: [number, number] = scaleDef?.reverse ? [range[1], range[0]] : range;
  const channel2 = `${channel}2` as Channel;

  if (kind === 'band' || kind === 'point') {
    let domain: string[];
    if (scaleDef?.domain) domain = scaleDef.domain.map(String);
    else {
      const seen = new Set<string>();
      for (const leaf of leaves) {
        const def = leaf.encoding[channel];
        if (!def?.field) continue;
        leaf.rows.forEach((row) => {
          const v = readField(row, def.field as string);
          if (v !== undefined && v !== null) seen.add(asText(v));
        });
      }
      domain = [...seen];
      const sort = first.sort;
      if (sort === 'ascending' || sort === 'descending') {
        const numeric = domain.every((d) => Number.isFinite(Number(d)));
        domain.sort((a, b) => (numeric ? Number(a) - Number(b) : a.localeCompare(b)));
        if (sort === 'descending') domain.reverse();
      }
    }
    // A vertical band axis lists from the top down.
    const bandRange: [number, number] = channel === 'y' ? [Math.min(...r), Math.max(...r)] : r;
    const band = bandScale(
      domain,
      scaleDef?.reverse ? [bandRange[1], bandRange[0]] : bandRange,
      scaleDef?.padding ?? (kind === 'band' ? 0.1 : 0.5),
      kind,
    );
    const half = band.bandwidth / 2;
    return {
      kind,
      at: (v) => band(v),
      bandwidth: band.bandwidth,
      band,
      ticks: axis?.labels === false ? [] : domain.map((d) => ({ at: band(d) + half, label: d })),
      scene: { channel, type: kind, domain, range: bandRange },
    };
  }

  const isTime = kind === 'time';
  const read = isTime ? toTime : toNumber;
  let domain: [number, number] | undefined;
  if (isTime && channel === 'x' && spec.time?.clock && options.view) domain = [options.view[0], options.view[1]];
  else if (scaleDef?.domain && scaleDef.domain.length >= 2)
    domain = [read(scaleDef.domain[0]), read(scaleDef.domain[scaleDef.domain.length - 1])];
  if (!domain || !domain.every(Number.isFinite)) {
    let lo = Infinity;
    let hi = -Infinity;
    const take = (v: number) => {
      if (Number.isFinite(v)) {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    };
    let zero = false;
    for (const leaf of leaves) {
      const def = leaf.encoding[channel];
      const def2 = leaf.encoding[channel2];
      const stack = stacks.get(leaf);
      if (stack?.channel === channel) {
        stack.v0.forEach(take);
        stack.v1.forEach(take);
      } else {
        if (def?.field) leaf.rows.forEach((row, i) => take(read(channelValue(def, row, i))));
        if (def2?.field) leaf.rows.forEach((row, i) => take(read(channelValue(def2, row, i))));
      }
      if (!isTime && def?.field && STACKABLE.has(leaf.mark.type) && !def2) zero = true;
    }
    if (!Number.isFinite(lo)) [lo, hi] = isTime ? [Date.now() - 864e5 * 30, Date.now()] : [0, 1];
    if (!isTime && (scaleDef?.zero ?? zero)) {
      lo = Math.min(0, lo);
      hi = Math.max(0, hi);
    }
    if (lo === hi) {
      if (isTime) [lo, hi] = [lo - 864e5, hi + 864e5];
      else [lo, hi] = lo === 0 ? [0, 1] : [Math.min(0, lo), Math.max(0, hi)];
    } else if (isTime) [lo, hi] = padTime(lo, hi);
    domain = !isTime && (scaleDef?.nice ?? true) ? niceDomain(lo, hi, tickCount) : [lo, hi];
  }
  const linear = linearScale(domain, r, scaleDef?.clamp ?? false, isTime ? 'time' : 'linear');
  let ticks: PosScale['ticks'] = [];
  if (axis?.labels !== false) {
    if (isTime) {
      const cal = calendarOf(spec.time?.calendar);
      const raw = cal
        ? calendarTicks(cal, spec.time?.units, domain[0], domain[1], Math.max(4, tickCount * 2))
        : gregorianTicks(domain[0], domain[1], tickCount);
      ticks = raw.map((t) => ({
        at: linear(t.at),
        label: t.label,
        rest: t.rest,
        end: t.end === undefined ? undefined : linear(Math.min(t.end, domain[1])),
      }));
    } else {
      ticks = niceTicks(domain[0], domain[1], tickCount).map((v) => ({
        at: linear(v),
        label: formatNumber(v, axis?.format ?? first.format),
      }));
    }
  }
  return {
    kind,
    at: (v) => linear(read(v)),
    bandwidth: 0,
    linear,
    ticks,
    scene: { channel, type: kind, domain, range: r },
  };
}

/**
 * A time range from data, widened by a twentieth each side, so the first and last datum (a dot, a
 * bar centred on its day) are drawn whole rather than cut in half by the plot's edge.
 */
function padTime(lo: number, hi: number): [number, number] {
  const pad = (hi - lo) / 20;
  return [lo - pad, hi + pad];
}

// ─── Colour, opacity, size ────────────────────────────────────────────────────

type Paint = (leaf: Leaf, datum: Datum, index: number) => string | undefined;

function buildColour(leaves: Leaf[], resolve: (name: string) => string): Paint {
  const scales = new Map<string, (value: unknown) => string>();
  for (const channel of ['color', 'fill', 'stroke'] as const) {
    const fielded = leaves.filter((l) => l.encoding[channel]?.field);
    const byField = new Map<string, Leaf[]>();
    for (const l of fielded) {
      const f = l.encoding[channel]?.field as string;
      byField.set(f, [...(byField.get(f) ?? []), l]);
    }
    for (const [field, users] of byField) {
      const def = users[0].encoding[channel] as ChannelDef;
      const type = inferType(def, users[0].rows);
      const values = users.flatMap((l) => l.rows.map((r) => readField(r, field)));
      if (type === 'quantitative') {
        const nums = values.map(toNumber).filter(Number.isFinite);
        const d = def.scale?.domain?.map(toNumber) ?? [Math.min(...nums), Math.max(...nums)];
        const [a, b] = (def.scale?.range as string[] | undefined) ?? SEQUENTIAL_COLOURS;
        const [ra, rb] = [resolve(a), resolve(b)];
        scales.set(`${channel}:${field}`, (v) => {
          const t = Math.min(1, Math.max(0, (toNumber(v) - d[0]) / (d[1] - d[0] || 1)));
          return `color-mix(in oklab, ${rb} ${Math.round(t * 100)}%, ${ra})`;
        });
      } else {
        const domain = def.scale?.domain?.map(String) ?? [
          ...new Set(values.filter((v) => v !== undefined && v !== null).map(String)),
        ];
        const range = (def.scale?.range as string[] | undefined) ?? CATEGORY_COLOURS;
        const ord = ordinalScale(domain, range);
        scales.set(`${channel}:${field}`, (v) => resolve(String(ord(v))));
      }
    }
  }
  return (leaf, datum, index) => {
    for (const channel of ['fill', 'color', 'stroke'] as const) {
      const def = leaf.encoding[channel];
      if (!def) continue;
      if (def.condition && evalOver(def.condition.test, datum, index) === true)
        return resolve(String(def.condition.value));
      if (def.field) return scales.get(`${channel}:${def.field}`)?.(readField(datum, def.field));
      if (def.value !== undefined) return resolve(asText(def.value));
    }
    return undefined;
  };
}

function quantity(
  leaf: Leaf,
  channel: 'opacity' | 'size',
  range: [number, number],
): (datum: Datum, index: number) => number | undefined {
  const def = leaf.encoding[channel];
  if (!def) return () => undefined;
  if (!def.field)
    return (d, i) => {
      const v = toNumber(channelValue(def, d, i));
      return Number.isFinite(v) ? v : undefined;
    };
  const nums = leaf.rows.map((r) => toNumber(readField(r, def.field as string))).filter(Number.isFinite);
  const domain = def.scale?.domain?.map(toNumber) ?? [Math.min(0, ...nums), Math.max(...nums)];
  const r = (def.scale?.range as number[] | undefined) ?? range;
  const s = linearScale([domain[0], domain[1]], [r[0], r[1]], true);
  return (d, i) => {
    if (def.condition && evalOver(def.condition.test, d, i) === true) return toNumber(def.condition.value);
    const v = toNumber(readField(d, def.field as string));
    return Number.isFinite(v) ? s(v) : undefined;
  };
}

// ─── Layout ───────────────────────────────────────────────────────────────────

const DEFAULT_WIDTH = 400;
const DEFAULT_HEIGHT = 300;

function isPolar(leaves: Leaf[]): boolean {
  return leaves.some((l) => l.mark.type === 'arc' || l.encoding.theta || l.encoding.radius);
}

/**
 * Whether a spec is drawn in polar coordinates: some layer draws arcs or uses `theta` or `radius`.
 * Read from the marks and channels alone, before any data, so a renderer can size its box (a polar
 * chart wants a square) before it lays anything out.
 */
export function isPolarSpec(spec: VisSpec): boolean {
  const walk = (u: UnitSpec): boolean => {
    const m = markDef(u.mark);
    if (m?.type === 'arc' || u.encoding?.theta || u.encoding?.radius) return true;
    return (u.layer ?? []).some(walk);
  };
  return walk(spec);
}

function padding(spec: VisSpec, polar: boolean, axes: { x: boolean; y: boolean; yBand: boolean }) {
  const base = polar
    ? { top: 4, right: 4, bottom: 4, left: 4 }
    : { top: 8, right: 12, bottom: axes.x ? 26 : 8, left: axes.y ? (axes.yBand ? 96 : 44) : 8 };
  if (spec.title) base.top += 22;
  if (typeof spec.padding === 'number')
    return { top: spec.padding, right: spec.padding, bottom: spec.padding, left: spec.padding };
  return { ...base, ...(spec.padding ?? {}) };
}

export function layout(spec: VisSpec, options: LayoutOptions = {}): Scene {
  const resolve = options.resolveColour ?? ((name: string) => name);
  const width = spec.width ?? options.width ?? DEFAULT_WIDTH;
  const height = spec.height ?? options.height ?? DEFAULT_HEIGHT;
  const leaves = flatten(spec, options.data, options.now);
  const polar = isPolar(leaves);
  const kinds = polar ? { x: null, y: null } : { x: posKind('x', leaves, spec), y: posKind('y', leaves, spec) };
  const axisOn = (ch: 'x' | 'y') =>
    kinds[ch] !== null && !leaves.every((l) => !l.encoding[ch]?.field || l.encoding[ch]?.axis === null);
  const pad = padding(spec, polar, {
    x: axisOn('x'),
    y: axisOn('y'),
    yBand: kinds.y === 'band' || kinds.y === 'point',
  });
  const plot = {
    x: pad.left,
    y: pad.top,
    width: Math.max(1, width - pad.left - pad.right),
    height: Math.max(1, height - pad.top - pad.bottom),
  };
  const marks: SceneMark[] = [];
  const scene: Scene = { width, height, plot, marks, slots: [], scales: [] };
  const colour = buildColour(leaves, resolve);
  const muted = resolve('text-muted');
  const border = resolve('border');

  if (spec.title) {
    marks.push({
      kind: 'text',
      layer: 'title',
      index: -1,
      datum: null,
      role: 'label',
      x: pad.left,
      y: 16,
      text: spec.title,
      fontSize: 14,
      fontWeight: 600,
      anchor: 'start',
      baseline: 'middle',
      fill: resolve('text'),
      centre: { x: pad.left, y: 16 },
      selectable: false,
    });
  }

  if (polar) layoutPolar(scene, leaves, colour, resolve);
  else layoutCartesian(scene, leaves, kinds, spec, options, colour, resolve, { muted, border });

  placeSlots(scene, spec, leaves);
  return scene;
}

function baseMark(
  leaf: Leaf,
  datum: Datum,
  index: number,
): Pick<SceneMark, 'layer' | 'index' | 'datum' | 'role' | 'selectable' | 'title' | 'key'> {
  const key = leaf.encoding.key ? channelValue(leaf.encoding.key, datum, index) : undefined;
  return {
    layer: leaf.name,
    index,
    datum,
    role: 'data',
    selectable: leaf.mark.decorative ? false : (leaf.mark.selectable ?? true),
    title: leaf.mark.decorative ? undefined : titleOf(leaf, datum, index),
    key: key === undefined || key === null ? undefined : asText(key),
  };
}

function paintFor(
  leaf: Leaf,
  datum: Datum,
  index: number,
  colour: Paint,
  resolve: (n: string) => string,
): { fill?: string; stroke?: string } {
  const m = leaf.mark;
  const encoded = colour(leaf, datum, index);
  const filled = m.type !== 'line' && m.type !== 'rule';
  const main = encoded ?? (m.color ? resolve(m.color) : undefined);
  if (filled)
    return {
      fill: m.fill ? resolve(m.fill) : (main ?? resolve('accent')),
      stroke: m.stroke ? resolve(m.stroke) : undefined,
    };
  return {
    stroke: m.stroke ? resolve(m.stroke) : (main ?? resolve(m.type === 'rule' ? 'text-muted' : 'accent')),
    fill: undefined,
  };
}

/**
 * A rule from one point to another bent by `bend` of its length (see `MarkDef.bend`): a quadratic
 * curve whose control point sits off the chord's middle, toward the top of the chart (or its right,
 * for an upright rule) when `bend` is positive. No bend, or a rule of no length, is a straight line.
 */
export function bentRule(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  bend: number | undefined,
): { d: string; centre: { x: number; y: number } } | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (!bend || !Number.isFinite(bend) || len === 0) return null;
  // The chord's normal, turned to point up the screen (or right, when the chord is upright).
  let nx = dy / len;
  let ny = -dx / len;
  if (ny > 0 || (ny === 0 && nx < 0)) {
    nx = -nx;
    ny = -ny;
  }
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const cx = mx + nx * bend * len;
  const cy = my + ny * bend * len;
  const r = (n: number) => Math.round(n * 100) / 100;
  // A quadratic's middle is halfway between the chord's middle and the control point.
  return {
    d: `M${r(x1)},${r(y1)}Q${r(cx)},${r(cy)} ${r(x2)},${r(y2)}`,
    centre: { x: (mx + cx) / 2, y: (my + cy) / 2 },
  };
}

function layoutCartesian(
  scene: Scene,
  leaves: Leaf[],
  kinds: { x: PosKind | null; y: PosKind | null },
  spec: VisSpec,
  options: LayoutOptions,
  colour: Paint,
  resolve: (n: string) => string,
  furniture: { muted: string; border: string },
) {
  const { plot, marks } = scene;
  const stacks = new Map(leaves.map((l) => [l, stackFor(l, kinds)] as const));
  const xs = kinds.x ? buildPosScale('x', kinds.x, leaves, stacks, [plot.x, plot.x + plot.width], spec, options) : null;
  const ys = kinds.y
    ? buildPosScale('y', kinds.y, leaves, stacks, [plot.y + plot.height, plot.y], spec, options)
    : null;
  if (xs) scene.scales.push(xs.scene);
  if (ys) scene.scales.push(ys.scene);
  if (xs?.kind === 'time') scene.timeDomain = xs.scene.domain as [number, number];

  // Axes and grid, behind the data.
  const axisDef = (ch: 'x' | 'y') => leaves.map((l) => l.encoding[ch]).find((d) => d?.field)?.axis;
  const furnitureMark = (m: Partial<SceneMark> & Pick<SceneMark, 'kind' | 'role'>): SceneMark => ({
    layer: `axis`,
    index: -1,
    datum: null,
    centre: { x: 0, y: 0 },
    selectable: false,
    ...m,
  });
  if (ys && axisDef('y') !== null) {
    const grid = axisDef('y')?.grid ?? ys.kind === 'linear';
    for (const t of ys.ticks) {
      if (grid)
        marks.push(
          furnitureMark({
            kind: 'line',
            role: 'grid',
            x1: plot.x,
            x2: plot.x + plot.width,
            y1: t.at,
            y2: t.at,
            stroke: furniture.border,
            strokeWidth: 1,
          }),
        );
      marks.push(
        furnitureMark({
          kind: 'text',
          role: 'axis',
          x: plot.x - 6,
          y: t.at,
          text: t.label,
          fontSize: 11,
          anchor: 'end',
          baseline: 'middle',
          fill: furniture.muted,
          centre: { x: plot.x - 6, y: t.at },
        }),
      );
    }
  }
  if (xs && axisDef('x') !== null) {
    const bottom = plot.y + plot.height;
    const grid = axisDef('x')?.grid ?? xs.kind === 'time';
    marks.push(
      furnitureMark({
        kind: 'line',
        role: 'axis',
        x1: plot.x,
        x2: plot.x + plot.width,
        y1: bottom,
        y2: bottom,
        stroke: furniture.border,
        strokeWidth: 1,
      }),
    );
    let lastEnd = -Infinity;
    for (const t of xs.ticks) {
      if (t.rest && t.end !== undefined) {
        marks.push(
          furnitureMark({
            kind: 'rect',
            role: 'grid',
            x: t.at,
            y: plot.y,
            width: Math.max(0, t.end - t.at),
            height: plot.height,
            fill: resolve('surface-sunken'),
            opacity: 0.5,
          }),
        );
      }
      if (grid && xs.kind !== 'band' && t.at > plot.x + 0.5)
        marks.push(
          furnitureMark({
            kind: 'line',
            role: 'grid',
            x1: t.at,
            x2: t.at,
            y1: plot.y,
            y2: bottom,
            stroke: furniture.border,
            strokeWidth: 1,
          }),
        );
      const time = xs.kind === 'time';
      const x = time ? t.at + 3 : t.at;
      const estimate = t.label.length * 6.2;
      // Labels that would overlap the previous one are skipped, so a dense axis stays legible.
      const start = time ? x : x - estimate / 2;
      if (start < lastEnd + 4 || x > plot.x + plot.width) continue;
      lastEnd = start + estimate;
      marks.push(
        furnitureMark({
          kind: 'text',
          role: 'axis',
          x,
          y: bottom + 6,
          text: t.label,
          fontSize: 11,
          anchor: time ? 'start' : 'middle',
          baseline: 'hanging',
          fill: furniture.muted,
          centre: { x, y: bottom + 6 },
        }),
      );
    }
  }

  // Where a datum sits along one channel: an interval (bars, rects, spans) or a point.
  const centreOf = (s: PosScale | null, leaf: Leaf, ch: 'x' | 'y', datum: Datum, i: number): number => {
    const def = leaf.encoding[ch];
    const whole = ch === 'x' ? [plot.x, plot.x + plot.width] : [plot.y, plot.y + plot.height];
    if (!def) return (whole[0] + whole[1]) / 2;
    if (!def.field && typeof def.value === 'number') return ch === 'x' ? plot.x + def.value : plot.y + def.value;
    if (!s) return (whole[0] + whole[1]) / 2;
    const stack = stacks.get(leaf);
    if (stack?.channel === ch) return s.at(stack.v1[i]);
    return s.at(channelValue(def, datum, i)) + s.bandwidth / 2;
  };
  const intervalOf = (
    s: PosScale | null,
    leaf: Leaf,
    ch: 'x' | 'y',
    datum: Datum,
    i: number,
    otherDiscrete: boolean,
  ): [number, number] => {
    const def = leaf.encoding[ch];
    const def2 = leaf.encoding[`${ch}2` as Channel];
    const whole: [number, number] = ch === 'x' ? [plot.x, plot.x + plot.width] : [plot.y + plot.height, plot.y];
    if (!def?.field || !s) return whole;
    if (s.kind === 'band' || s.kind === 'point') {
      const a = s.at(channelValue(def, datum, i));
      // A thickness narrower than the band is centred in it: a slim span in a tall lane.
      const th = leaf.mark.thickness ?? (s.bandwidth > 0 ? s.bandwidth : 8);
      if (s.bandwidth > 0) {
        const t = Math.min(th, s.bandwidth);
        return [a + (s.bandwidth - t) / 2, a + (s.bandwidth + t) / 2];
      }
      return [a - th / 2, a + th / 2];
    }
    const stack = stacks.get(leaf);
    if (stack?.channel === ch) return [s.at(stack.v0[i]), s.at(stack.v1[i])];
    const a = s.at(channelValue(def, datum, i));
    if (def2) return [a, s.at(channelValue(def2, datum, i))];
    if (otherDiscrete && s.kind === 'linear') return [s.at(Math.max(0, Math.min(...(s.scene.domain as number[])))), a];
    const th = leaf.mark.thickness ?? (s.kind === 'time' ? 3 : 4);
    return [a - th / 2, a + th / 2];
  };

  for (const leaf of leaves) {
    const m = leaf.mark;
    const opacityOf = quantity(leaf, 'opacity', [0.15, 1]);
    const sizeOf = quantity(leaf, 'size', [12, 320]);
    const discreteX = xs?.kind === 'band' || xs?.kind === 'point';
    const discreteY = ys?.kind === 'band' || ys?.kind === 'point';

    if (m.type === 'line' || m.type === 'area') {
      const series = new Map<string, { rows: { d: Datum; i: number }[] }>();
      const seriesDef = leaf.encoding.color?.field
        ? leaf.encoding.color
        : leaf.encoding.stroke?.field
          ? leaf.encoding.stroke
          : leaf.encoding.fill;
      leaf.rows.forEach((d, i) => {
        const k = seriesDef?.field ? String(readField(d, seriesDef.field)) : '';
        if (!series.has(k)) series.set(k, { rows: [] });
        series.get(k)?.rows.push({ d, i });
      });
      for (const { rows } of series.values()) {
        const along = discreteY && !discreteX && xs?.kind === 'linear' ? 'y' : 'x';
        const sorted = [...rows].sort(
          (a, b) =>
            centreOf(along === 'x' ? xs : ys, leaf, along, a.d, a.i) -
            centreOf(along === 'x' ? xs : ys, leaf, along, b.d, b.i),
        );
        const top: [number, number][] = sorted.map(({ d, i }) => [
          centreOf(xs, leaf, 'x', d, i),
          centreOf(ys, leaf, 'y', d, i),
        ]);
        const { d: d0, i: i0 } = sorted[0] ?? { d: {}, i: 0 };
        const paint = colour(leaf, d0, i0) ?? (m.color ? resolve(m.color) : resolve('accent'));
        const step = m.interpolate === 'step';
        const shared = {
          ...baseMark(leaf, d0, i0),
          title: leaf.mark.decorative ? undefined : `${leaf.name}: ${rows.length} points`,
        };
        const mid = top[Math.floor(top.length / 2)] ?? [0, 0];
        if (m.type === 'line') {
          marks.push({
            ...shared,
            kind: 'path',
            d: linePath(top, step),
            stroke: m.stroke ? resolve(m.stroke) : paint,
            strokeWidth: m.strokeWidth ?? 2,
            strokeDash: m.strokeDash,
            fill: 'none',
            opacity: m.opacity,
            centre: { x: mid[0], y: mid[1] },
          });
        } else {
          const bottom: [number, number][] = sorted.map(({ d, i }) => {
            const [b] = intervalOf(ys, leaf, 'y', d, i, true);
            return [
              centreOf(xs, leaf, 'x', d, i),
              leaf.encoding.y2 ? (ys?.at(channelValue(leaf.encoding.y2, d, i)) ?? b) : b,
            ];
          });
          marks.push({
            ...shared,
            kind: 'path',
            d: areaPath(top, bottom, step),
            fill: m.fill ? resolve(m.fill) : paint,
            stroke: m.stroke ? resolve(m.stroke) : undefined,
            strokeWidth: m.strokeWidth,
            opacity: m.opacity ?? 0.85,
            centre: { x: mid[0], y: mid[1] },
          });
        }
        // Each point of a line is still a datum: invisible hit targets let it be hovered and selected.
        if (!m.decorative) {
          sorted.forEach(({ d, i }, n) => {
            const [x, y] = top[n];
            if (Number.isFinite(x) && Number.isFinite(y))
              marks.push({
                ...baseMark(leaf, d, i),
                kind: 'circle',
                cx: x,
                cy: y,
                r: 5,
                fill: paint,
                opacity: 0,
                centre: { x, y },
              });
          });
        }
      }
      continue;
    }

    leaf.rows.forEach((d, i) => {
      const paint = paintFor(leaf, d, i, colour, resolve);
      const opacity = opacityOf(d, i) ?? m.opacity;
      const base = baseMark(leaf, d, i);
      if (m.type === 'bar' || m.type === 'rect') {
        const [xa, xb] = intervalOf(xs, leaf, 'x', d, i, discreteY);
        const [ya, yb] = intervalOf(ys, leaf, 'y', d, i, discreteX);
        if (![xa, xb, ya, yb].every(Number.isFinite)) return;
        const x = Math.min(xa, xb);
        const y = Math.min(ya, yb);
        const w = Math.abs(xb - xa);
        const h = Math.abs(yb - ya);
        marks.push({
          ...base,
          kind: 'rect',
          x,
          y,
          width: w,
          height: h,
          rx: m.cornerRadius,
          ...paint,
          strokeWidth: m.strokeWidth,
          opacity,
          centre: { x: x + w / 2, y: y + h / 2 },
        });
      } else if (m.type === 'point') {
        const cx = centreOf(xs, leaf, 'x', d, i);
        const cy = centreOf(ys, leaf, 'y', d, i);
        if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
        const area = sizeOf(d, i) ?? m.size ?? 48;
        const r = Math.sqrt(area / Math.PI);
        if (m.shape === 'square')
          marks.push({
            ...base,
            kind: 'rect',
            x: cx - r,
            y: cy - r,
            width: r * 2,
            height: r * 2,
            ...paint,
            opacity,
            centre: { x: cx, y: cy },
          });
        else
          marks.push({
            ...base,
            kind: 'circle',
            cx,
            cy,
            r,
            ...paint,
            strokeWidth: m.strokeWidth,
            opacity,
            centre: { x: cx, y: cy },
          });
      } else if (m.type === 'rule') {
        const hasX = !!leaf.encoding.x;
        const hasY = !!leaf.encoding.y;
        let x1: number, x2: number, y1: number, y2: number;
        if (hasX && (!hasY || leaf.encoding.y2)) {
          x1 = x2 = centreOf(xs, leaf, 'x', d, i);
          [y1, y2] = hasY ? intervalOf(ys, leaf, 'y', d, i, false) : [plot.y, plot.y + plot.height];
        } else {
          y1 = y2 = centreOf(ys, leaf, 'y', d, i);
          [x1, x2] = hasX && leaf.encoding.x2 ? intervalOf(xs, leaf, 'x', d, i, false) : [plot.x, plot.x + plot.width];
        }
        if (![x1, x2, y1, y2].every(Number.isFinite)) return;
        const bent = bentRule(x1, y1, x2, y2, m.bend);
        if (bent) {
          marks.push({
            ...base,
            kind: 'path',
            d: bent.d,
            fill: 'none',
            stroke: paint.stroke,
            strokeWidth: m.strokeWidth ?? 1.5,
            strokeDash: m.strokeDash,
            opacity,
            centre: bent.centre,
          });
          return;
        }
        marks.push({
          ...base,
          kind: 'line',
          x1,
          y1,
          x2,
          y2,
          stroke: paint.stroke,
          strokeWidth: m.strokeWidth ?? 1.5,
          strokeDash: m.strokeDash,
          opacity,
          centre: { x: (x1 + x2) / 2, y: (y1 + y2) / 2 },
        });
      } else if (m.type === 'text') {
        const x = centreOf(xs, leaf, 'x', d, i) + (m.dx ?? 0);
        const y = centreOf(ys, leaf, 'y', d, i) + (m.dy ?? 0);
        const text = leaf.encoding.text
          ? display(channelValue(leaf.encoding.text, d, i), leaf.encoding.text)
          : (m.text ?? '');
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        marks.push({
          ...base,
          kind: 'text',
          x,
          y,
          text,
          fontSize: m.fontSize ?? 11,
          fontWeight: m.fontWeight,
          anchor: anchorOf(m.align),
          baseline: baselineOf(m.baseline),
          fill: paint.fill === resolve('accent') && !m.color && !leaf.encoding.color ? resolve('text') : paint.fill,
          opacity,
          centre: { x, y },
        });
      }
    });
  }
}

const anchorOf = (a: MarkDef['align']): SceneMark['anchor'] =>
  a === 'left' ? 'start' : a === 'right' ? 'end' : 'middle';
const baselineOf = (b: MarkDef['baseline']): SceneMark['baseline'] =>
  b === 'top' ? 'hanging' : b === 'bottom' ? 'alphabetic' : 'middle';

const TAU = Math.PI * 2;

/** Each datum's angular extent for one layer, in radians clockwise from the top. */
function thetaOf(leaf: Leaf): (datum: Datum, index: number) => [number, number] {
  const def = leaf.encoding.theta;
  const def2 = leaf.encoding.theta2;
  const range = (def?.scale?.range as number[] | undefined) ?? [0, TAU];
  const [r0, r1] = [Number(range[0]), Number(range[range.length - 1])];
  if (!def?.field) {
    if (typeof def?.value === 'number') return () => [def.value as number, def.value as number];
    return () => [r0, r1];
  }
  const type = inferType(def, leaf.rows);
  const explicit = def.scale?.domain;
  if (def.scale?.type === 'band' || def.scale?.type === 'ordinal' || isDiscreteType(type)) {
    const domain = explicit?.map(String) ?? [
      ...new Set(leaf.rows.map((r) => String(readField(r, def.field as string)))),
    ];
    const step = (r1 - r0) / (domain.length || 1);
    const index = new Map(domain.map((v, i) => [v, i]));
    return (d) => {
      const i = index.get(String(readField(d, def.field as string)));
      return i === undefined ? [Number.NaN, Number.NaN] : [r0 + i * step, r0 + (i + 1) * step];
    };
  }
  const read = type === 'temporal' ? toTime : toNumber;
  if (!def2 && !explicit) {
    // A pie: each datum's share of the whole, laid end to end.
    const values = leaf.rows.map((r) => Math.max(0, read(readField(r, def.field as string)) || 0));
    const total = values.reduce((a, b) => a + b, 0) || 1;
    const starts: number[] = [];
    values.reduce((acc, v, i) => ((starts[i] = acc), acc + v), 0);
    return (_d, i) => [r0 + (starts[i] / total) * (r1 - r0), r0 + ((starts[i] + values[i]) / total) * (r1 - r0)];
  }
  let lo: number;
  let hi: number;
  if (explicit && explicit.length >= 2) [lo, hi] = [read(explicit[0]), read(explicit[explicit.length - 1])];
  else {
    const all = leaf.rows
      .flatMap((r, i) => [read(channelValue(def, r, i)), def2 ? read(channelValue(def2, r, i)) : Number.NaN])
      .filter(Number.isFinite);
    [lo, hi] = [Math.min(...all), Math.max(...all)];
  }
  const s = linearScale([lo, hi], [r0, r1], def.scale?.clamp ?? false);
  return (d, i) => {
    const a = s(read(channelValue(def, d, i)));
    return [a, def2 ? s(read(channelValue(def2, d, i))) : a];
  };
}

/** Each datum's inner and outer radius for one layer. */
function radiusOf(leaf: Leaf, R: number): (datum: Datum, index: number) => [number, number] {
  const m = leaf.mark;
  const inner = length(m.innerRadius, R, 0);
  const outer = length(m.outerRadius, R, R);
  const def = leaf.encoding.radius;
  const def2 = leaf.encoding.radius2;
  if (!def?.field) return () => [inner, outer];
  const type = inferType(def, leaf.rows);
  if (isDiscreteType(type) || def.scale?.type === 'band') {
    // Each category a ring of its own, from the inside out.
    const domain = def.scale?.domain?.map(String) ?? [
      ...new Set(leaf.rows.map((r) => String(readField(r, def.field as string)))),
    ];
    const step = (outer - inner) / (domain.length || 1);
    const index = new Map(domain.map((v, i) => [v, i]));
    return (d) => {
      const i = index.get(String(readField(d, def.field as string)));
      return i === undefined ? [Number.NaN, Number.NaN] : [inner + i * step, inner + (i + 1) * step];
    };
  }
  const nums = leaf.rows
    .flatMap((r, i) => [toNumber(channelValue(def, r, i)), def2 ? toNumber(channelValue(def2, r, i)) : 0])
    .filter(Number.isFinite);
  const domain = def.scale?.domain?.map(toNumber) ?? [0, Math.max(...nums)];
  const s = linearScale([domain[0], domain[1]], [inner, outer], true);
  return (d, i) => [def2 ? s(toNumber(channelValue(def2, d, i))) : inner, s(toNumber(channelValue(def, d, i)))];
}

function layoutPolar(scene: Scene, leaves: Leaf[], colour: Paint, resolve: (n: string) => string) {
  const { plot, marks } = scene;
  const cx = plot.x + plot.width / 2;
  const cy = plot.y + plot.height / 2;
  const R = Math.min(plot.width, plot.height) / 2;
  let free = R;
  for (const leaf of leaves) {
    const m = leaf.mark;
    const theta = thetaOf(leaf);
    const radius = radiusOf(leaf, R);
    const opacityOf = quantity(leaf, 'opacity', [0.15, 1]);
    const sizeOf = quantity(leaf, 'size', [12, 320]);
    leaf.rows.forEach((d, i) => {
      const [a0, a1] = theta(d, i);
      const [ri, ro] = radius(d, i);
      if (![a0, a1, ri, ro].every(Number.isFinite)) return;
      const paint = paintFor(leaf, d, i, colour, resolve);
      const opacity = opacityOf(d, i) ?? m.opacity;
      const base = baseMark(leaf, d, i);
      if (m.type === 'arc') {
        if (!m.decorative) free = Math.min(free, ri);
        marks.push({
          ...base,
          kind: 'path',
          d: arcPath(cx, cy, ri, ro, a0, a1, m.padAngle ?? 0),
          ...paint,
          strokeWidth: m.strokeWidth,
          opacity,
          centre: arcCentre(cx, cy, ri, ro, a0, a1),
        });
      } else if (m.type === 'rule') {
        const p = polarPoint(cx, cy, ri, a0);
        const q = polarPoint(cx, cy, ro, a0);
        marks.push({
          ...base,
          kind: 'line',
          x1: p.x,
          y1: p.y,
          x2: q.x,
          y2: q.y,
          stroke: paint.stroke,
          strokeWidth: m.strokeWidth ?? 1.5,
          strokeDash: m.strokeDash,
          opacity,
          centre: polarPoint(cx, cy, (ri + ro) / 2, a0),
        });
      } else if (m.type === 'text' || m.type === 'point') {
        const r =
          m.radius !== undefined ? length(m.radius, R, (ri + ro) / 2) : leaf.encoding.radius ? ro : (ri + ro) / 2;
        const p = polarPoint(cx, cy, r, (a0 + a1) / 2);
        const x = p.x + (m.dx ?? 0);
        const y = p.y + (m.dy ?? 0);
        if (m.type === 'text') {
          const text = leaf.encoding.text
            ? display(channelValue(leaf.encoding.text, d, i), leaf.encoding.text)
            : (m.text ?? '');
          marks.push({
            ...base,
            kind: 'text',
            x,
            y,
            text,
            fontSize: m.fontSize ?? 11,
            fontWeight: m.fontWeight,
            anchor: anchorOf(m.align),
            baseline: baselineOf(m.baseline),
            fill: m.color || leaf.encoding.color ? paint.fill : resolve('text'),
            opacity,
            centre: { x, y },
          });
        } else {
          const rr = Math.sqrt((sizeOf(d, i) ?? m.size ?? 48) / Math.PI);
          marks.push({ ...base, kind: 'circle', cx: x, cy: y, r: rr, ...paint, opacity, centre: { x, y } });
        }
      }
      // Lines, areas and bars have no polar form here: the validator says so.
    });
  }
  scene.polar = { cx, cy, radius: R, free };
}

// ─── Slots ────────────────────────────────────────────────────────────────────

function placeSlots(scene: Scene, spec: VisSpec, leaves: Leaf[]) {
  const slots = spec.slots ?? [];
  let child = 0;
  for (const slot of slots) {
    const at = slot.at;
    if (at === 'center') {
      if (scene.polar) {
        const size = scene.polar.free * 2 * 0.92;
        scene.slots.push({
          child: child++,
          x: scene.polar.cx,
          y: scene.polar.cy,
          width: slot.width ?? size,
          height: slot.height ?? size,
          centred: true,
        });
      } else {
        const { plot } = scene;
        scene.slots.push({
          child: child++,
          x: plot.x + plot.width / 2,
          y: plot.y + plot.height / 2,
          width: slot.width,
          height: slot.height,
          centred: true,
        });
      }
    } else if ('each' in at) {
      const seen = new Set<number>();
      for (const m of scene.marks) {
        if (m.layer !== at.each || m.role !== 'data' || seen.has(m.index)) continue;
        seen.add(m.index);
        scene.slots.push({
          child: child++,
          x: m.centre.x,
          y: m.centre.y,
          width: slot.width,
          height: slot.height,
          centred: true,
        });
      }
    } else if ('mark' in at) {
      const m = scene.marks.find((mk) => mk.layer === at.mark && mk.role === 'data' && mk.index === at.index);
      if (m)
        scene.slots.push({
          child,
          x: m.centre.x,
          y: m.centre.y,
          width: slot.width,
          height: slot.height,
          centred: true,
        });
      child++;
    } else {
      const p = slotPoint(scene, at, leaves);
      if (p) scene.slots.push({ child, x: p.x, y: p.y, width: slot.width, height: slot.height, centred: true });
      child++;
    }
  }
}

function slotPoint(
  scene: Scene,
  at: { x?: unknown; y?: unknown; theta?: unknown; radius?: unknown },
  leaves: Leaf[],
): { x: number; y: number } | null {
  if (scene.polar) {
    const { cx, cy, radius } = scene.polar;
    const leaf =
      leaves.find((l) => l.encoding.theta?.field && l.encoding.theta.scale?.domain) ??
      leaves.find((l) => l.encoding.theta?.field);
    let angle = 0;
    if (leaf && at.theta !== undefined) {
      const theta = thetaOf(leaf);
      const field = leaf.encoding.theta?.field as string;
      angle = theta({ [field]: at.theta }, -1)[0];
    }
    const r = length(at.radius as Length | undefined, radius, radius / 2);
    return Number.isFinite(angle) ? polarPoint(cx, cy, r, angle) : null;
  }
  const pick = (ch: 'x' | 'y', value: unknown): number => {
    const s = scene.scales.find((sc) => sc.channel === ch);
    const { plot } = scene;
    const mid = ch === 'x' ? plot.x + plot.width / 2 : plot.y + plot.height / 2;
    if (value === undefined || !s) return mid;
    if (s.type === 'band' || s.type === 'point') {
      const band = bandScale(s.domain.map(String), s.range, 0.1, s.type);
      return band(value) + band.bandwidth / 2;
    }
    const read = s.type === 'time' ? toTime : toNumber;
    return linearScale(s.domain as [number, number], s.range)(read(value));
  };
  const x = pick('x', at.x);
  const y = pick('y', at.y);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

export type { PlacedSlot };

/**
 * The span the spec's time data covers, in ms: what a chart contributes to its clock's range so the
 * clock (and a scrubber on it) reaches every datum. Decorative layers — a lived band that runs from a
 * birth date, say — are left out, so they do not stretch the range.
 */
export function timeExtent(spec: VisSpec, data?: readonly Datum[], now?: number): [number, number] | null {
  if (!spec.time) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const leaf of flatten(spec, data, now)) {
    if (leaf.mark.decorative) continue;
    for (const channel of ['x', 'x2'] as const) {
      const def = leaf.encoding[channel];
      if (!def?.field) continue;
      leaf.rows.forEach((row, i) => {
        const t = toTime(channelValue(def, row, i));
        if (Number.isFinite(t)) {
          lo = Math.min(lo, t);
          hi = Math.max(hi, t);
        }
      });
    }
  }
  return Number.isFinite(lo) ? padTime(lo, hi) : null;
}
