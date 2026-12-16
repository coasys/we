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

import { dodge } from './arrange';
import { arcCentre, arcPath, areaPath, barPath, curvePath, polarPoint } from './paths';
import {
  type BandScale,
  bandScale,
  calendarTicks,
  CATEGORY_COLOURS,
  formatNumber,
  gregorianTicks,
  groupedBandScale,
  type LinearScale,
  linearScale,
  logTicks,
  niceDomain,
  niceTicks,
  ordinalScale,
  SEQUENTIAL_COLOURS,
  transformedScale,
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
  AxisDef,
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
export function flatten(spec: VisSpec, data?: readonly Datum[], now?: number, size?: [number, number]): Leaf[] {
  const leaves: Leaf[] = [];
  const walk = (unit: UnitSpec, inherited: { rows: Datum[]; encoding: Encoding }, isRoot: boolean) => {
    const base = (isRoot && data ? [...data] : undefined) ?? rowsOf(unit.data) ?? inherited.rows;
    const rows = applyTransforms(base, unit.transform, now, size);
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

type PosKind = 'linear' | 'log' | 'sqrt' | 'band' | 'point' | 'time' | 'identity';

interface PosScale {
  kind: PosKind;
  /** The pixel for a value: a band's start for band scales. */
  at(value: unknown): number;
  bandwidth: number;
  ticks: { at: number; label: string; rest?: boolean; end?: number; header?: boolean }[];
  scene: SceneScale;
  linear?: LinearScale;
  band?: BandScale;
}

interface Stacked {
  channel: 'x' | 'y';
  v0: number[];
  v1: number[];
  /** Whether the datum is the last of its stack, the one whose end a `cornerRadiusEnd` rounds. */
  top: boolean[];
}

const STACKABLE = new Set(['bar', 'area']);

function posKind(channel: 'x' | 'y', leaves: Leaf[], spec: VisSpec): PosKind | null {
  let kind: PosKind | null = null;
  for (const leaf of leaves) {
    const def = leaf.encoding[channel];
    if (!def?.field) continue;
    const explicit = def.scale?.type;
    if (explicit && explicit !== 'threshold') return explicit === 'ordinal' ? 'band' : explicit;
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
  const seriesDef = leaf.encoding.color?.field ? leaf.encoding.color : leaf.encoding.fill;
  const wanted = def.stack === undefined ? (seriesDef?.field ? 'zero' : null) : def.stack === true ? 'zero' : def.stack;
  if (!wanted) return undefined;
  const other = channel === 'y' ? 'x' : 'y';
  const otherDef = leaf.encoding[other];
  const value = (row: Datum) => Math.max(0, toNumber(readField(row, def.field as string)) || 0);
  // A matrix of groups (along the other axis) by series (the colour field, or place in the group).
  const groupIds: string[] = [];
  const groupAt = new Map<string, number>();
  const seriesIds: string[] = [];
  const seriesAt = new Map<string, number>();
  const cell: { g: number; s: number }[] = [];
  const seen = new Map<number, number>();
  leaf.rows.forEach((row, i) => {
    const gk = JSON.stringify(otherDef?.field ? readField(row, otherDef.field) : '');
    if (!groupAt.has(gk)) groupAt.set(gk, groupIds.push(gk) - 1);
    const g = groupAt.get(gk) as number;
    const n = seen.get(g) ?? 0;
    seen.set(g, n + 1);
    const sk = seriesDef?.field ? JSON.stringify(readField(row, seriesDef.field)) : String(n);
    if (!seriesAt.has(sk)) seriesAt.set(sk, seriesIds.push(sk) - 1);
    cell[i] = { g, s: seriesAt.get(sk) as number };
  });
  const G = groupIds.length;
  const S = seriesIds.length;
  const v: number[][] = Array.from({ length: G }, () => new Array<number>(S).fill(0));
  leaf.rows.forEach((row, i) => (v[cell[i].g][cell[i].s] += value(row)));
  // Groups in axis order, so a moving baseline (wiggle) follows the axis rather than the data's order.
  const along = groupIds.map((id, g) => ({ g, k: toNumber(JSON.parse(id)) }));
  const sortable = along.every((a) => Number.isFinite(a.k));
  const groupOrder = sortable ? [...along].sort((a, b) => a.k - b.k).map((a) => a.g) : along.map((a) => a.g);
  // Series order.
  let order = seriesIds.map((_, s) => s);
  if (def.stackOrder === 'insideOut') {
    const peak = order.map((s) => {
      let best = 0;
      groupOrder.forEach((g, j) => {
        if (v[g][s] > v[groupOrder[best]][s]) best = j;
      });
      return best;
    });
    const sums = order.map((s) => v.reduce((a, row) => a + row[s], 0));
    const byPeak = [...order].sort((a, b) => peak[a] - peak[b] || a - b);
    const tops: number[] = [];
    const bottoms: number[] = [];
    let topSum = 0;
    let bottomSum = 0;
    for (const s of byPeak) {
      if (topSum < bottomSum) {
        tops.push(s);
        topSum += sums[s];
      } else {
        bottoms.push(s);
        bottomSum += sums[s];
      }
    }
    order = [...bottoms.reverse(), ...tops];
  }
  // Baselines per group.
  const totals = v.map((row) => row.reduce((a, b) => a + b, 0));
  const base = new Array<number>(G).fill(0);
  if (wanted === 'center') groupOrder.forEach((g) => (base[g] = -totals[g] / 2));
  else if (wanted === 'wiggle' && groupOrder.length > 1) {
    // Byron and Wattenberg's baseline: each step moves it by the weighted mean of the layers' slopes.
    let y = 0;
    for (let j = 1; j < groupOrder.length; j++) {
      const [g0, g1] = [groupOrder[j - 1], groupOrder[j]];
      let s1 = 0;
      let s2 = 0;
      order.forEach((s, i) => {
        let s3 = (v[g1][s] - v[g0][s]) / 2;
        for (let k = 0; k < i; k++) s3 += v[g1][order[k]] - v[g0][order[k]];
        s1 += v[g1][s];
        s2 += s3 * v[g1][s];
      });
      if (s1) y -= s2 / s1;
      base[g1] = y;
    }
  }
  const start: number[][] = v.map((row, g) => {
    const out = new Array<number>(S).fill(0);
    let run = base[g];
    for (const s of order) {
      out[s] = run;
      run += row[s];
    }
    return out;
  });
  const lastSeries = v.map((row) => {
    let last = -1;
    for (const s of order) if (row[s] > 0) last = s;
    return last;
  });
  const v0: number[] = [];
  const v1: number[] = [];
  const top: boolean[] = [];
  leaf.rows.forEach((row, i) => {
    const { g, s } = cell[i];
    const total = wanted === 'normalize' ? totals[g] || 1 : 1;
    v0[i] = start[g][s] / total;
    v1[i] = (start[g][s] + value(row)) / total;
    top[i] = lastSeries[g] === s;
  });
  return { channel, v0, v1, top };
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
    const group = typeof first.group === 'string' ? { field: first.group } : first.group;
    if (group && kind === 'band') {
      // Categories under their groups' headers, groups in order of first appearance.
      const groupOf = new Map<string, string>();
      for (const leaf of leaves) {
        const def = leaf.encoding[channel];
        if (!def?.field) continue;
        for (const row of leaf.rows) {
          const cat = readField(row, def.field);
          const g = readField(row, group.field);
          if (cat !== undefined && cat !== null && g !== undefined && g !== null && !groupOf.has(asText(cat)))
            groupOf.set(asText(cat), asText(g));
        }
      }
      const groups: { name: string; members: string[] }[] = [];
      for (const d of domain) {
        const name = groupOf.get(d) ?? '';
        let g = groups.find((x) => x.name === name);
        if (!g) groups.push((g = { name, members: [] }));
        g.members.push(d);
      }
      const band = groupedBandScale(
        groups,
        scaleDef?.reverse ? [bandRange[1], bandRange[0]] : bandRange,
        scaleDef?.padding ?? 0.1,
        group.header ?? 20,
        group.gap ?? 4,
      );
      const half = band.bandwidth / 2;
      const ticks: PosScale['ticks'] =
        axis?.labels === false
          ? []
          : [
              ...band.headers.map((h) => ({ at: h.at + h.size / 2, label: h.name, header: true })),
              ...band.domain.map((d) => ({ at: band(d) + half, label: d })),
            ];
      return {
        kind,
        at: (v) => band(v),
        bandwidth: band.bandwidth,
        band,
        ticks: overridden(ticks, axis),
        scene: { channel, type: kind, domain: band.domain, range: bandRange },
      };
    }
    const band = bandScale(
      domain,
      scaleDef?.reverse ? [bandRange[1], bandRange[0]] : bandRange,
      scaleDef?.padding ?? (kind === 'band' ? 0.1 : 0.5),
      kind,
      scaleDef?.paddingOuter,
    );
    const half = band.bandwidth / 2;
    return {
      kind,
      at: (v) => band(v),
      bandwidth: band.bandwidth,
      band,
      ticks: overridden(axis?.labels === false ? [] : domain.map((d) => ({ at: band(d) + half, label: d })), axis),
      scene: { channel, type: kind, domain, range: bandRange },
    };
  }

  if (kind === 'identity') {
    // Pixels from the plot's origin, as a layout transform (a treemap) placed them.
    const origin = Math.min(range[0], range[1]);
    return {
      kind,
      at: (v) => origin + toNumber(v),
      bandwidth: 0,
      ticks: [],
      scene: { channel, type: 'identity', domain: [0, Math.abs(range[1] - range[0])], range: r },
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
      // Bars and areas rise from zero — unless stacked round a moving centre, which zero would squash.
      const offset = stack?.channel === channel ? def?.stack : undefined;
      if (
        kind === 'linear' &&
        def?.field &&
        STACKABLE.has(leaf.mark.type) &&
        !def2 &&
        offset !== 'center' &&
        offset !== 'wiggle'
      )
        zero = true;
    }
    if (!Number.isFinite(lo)) [lo, hi] = isTime ? [Date.now() - 864e5 * 30, Date.now()] : [0, 1];
    if (kind === 'log') {
      // A log scale cannot reach zero: the domain is the data's, or widened to whole decades when nice.
      lo = lo > 0 ? lo : 1;
      hi = hi > lo ? hi : lo * 10;
      domain = scaleDef?.nice === true ? [10 ** Math.floor(Math.log10(lo)), 10 ** Math.ceil(Math.log10(hi))] : [lo, hi];
    } else {
      if (!isTime && (scaleDef?.zero ?? zero)) {
        lo = Math.min(0, lo);
        hi = Math.max(0, hi);
      }
      if (lo === hi) {
        if (isTime) [lo, hi] = [lo - 864e5, hi + 864e5];
        else [lo, hi] = lo === 0 ? [0, 1] : [Math.min(0, lo), Math.max(0, hi)];
      } else if (
        isTime &&
        leaves.some((l) => l.encoding[channel]?.field && l.mark.type !== 'line' && l.mark.type !== 'area')
      )
        // Dots and bars are padded in so the first and last are drawn whole; lines and areas run edge to edge.
        [lo, hi] = padTime(lo, hi);
      domain = !isTime && (scaleDef?.nice ?? true) ? niceDomain(lo, hi, tickCount) : [lo, hi];
    }
  }
  const linear =
    kind === 'log' || kind === 'sqrt'
      ? transformedScale(kind, domain, r, scaleDef?.clamp ?? false)
      : linearScale(domain, r, scaleDef?.clamp ?? false, isTime ? 'time' : 'linear');
  let ticks: PosScale['ticks'] = [];
  if (axis?.labels !== false) {
    if (isTime) {
      const cal = calendarOf(spec.time?.calendar);
      const raw = cal
        ? calendarTicks(cal, spec.time?.units, domain[0], domain[1], Math.max(4, tickCount * 2))
        : gregorianTicks(domain[0], domain[1], tickCount, axis?.format);
      ticks = raw.map((t) => ({
        at: linear(t.at),
        label: t.label,
        rest: t.rest,
        end: t.end === undefined ? undefined : linear(Math.min(t.end, domain[1])),
      }));
    } else {
      ticks = (
        kind === 'log' ? logTicks(domain[0], domain[1], tickCount) : niceTicks(domain[0], domain[1], tickCount)
      ).map((v) => ({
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
    ticks: overridden(ticks, axis),
    scene: { channel, type: kind, domain, range: r },
  };
}

/** An axis's ticks with the labels it overrides (`labelOverrides`) swapped in. */
function overridden(ticks: PosScale['ticks'], axis: AxisDef | undefined): PosScale['ticks'] {
  const o = axis?.labelOverrides;
  return o ? ticks.map((t) => (t.label in o ? { ...t, label: o[t.label] } : t)) : ticks;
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
      if (def.scale?.type === 'threshold') {
        // Steps: below the first break the first colour, from the last break on the last.
        const breaks = (def.scale.domain ?? []).map(toNumber);
        const range = (def.scale.range as string[] | undefined) ?? SEQUENTIAL_COLOURS;
        scales.set(`${channel}:${field}`, (v) => {
          const n = toNumber(v);
          const i = breaks.filter((b) => n >= b).length;
          return resolve(String(range[Math.min(i, range.length - 1)]));
        });
      } else if (type === 'quantitative') {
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
  let leaves = flatten(spec, options.data, options.now, [width, height]);
  const polar = isPolar(leaves);
  const kinds = polar ? { x: null, y: null } : { x: posKind('x', leaves, spec), y: posKind('y', leaves, spec) };
  const axisOn = (ch: 'x' | 'y') =>
    kinds[ch] !== null &&
    kinds[ch] !== 'identity' &&
    !leaves.every((l) => !l.encoding[ch]?.field || l.encoding[ch]?.axis === null);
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
  // A layout transform (a treemap) fills the plot, which is known only now: lay the rows out again.
  if (hasLayoutTransform(spec)) leaves = flatten(spec, options.data, options.now, [plot.width, plot.height]);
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

function hasLayoutTransform(unit: UnitSpec): boolean {
  return (unit.transform ?? []).some((t) => 'treemap' in t && !t.size) || (unit.layer ?? []).some(hasLayoutTransform);
}

function baseMark(
  leaf: Leaf,
  datum: Datum,
  index: number,
): Pick<SceneMark, 'layer' | 'index' | 'datum' | 'role' | 'selectable' | 'title' | 'key' | 'unclipped'> {
  const key = leaf.encoding.key ? channelValue(leaf.encoding.key, datum, index) : undefined;
  return {
    layer: leaf.name,
    index,
    datum,
    role: 'data',
    selectable: leaf.mark.decorative ? false : (leaf.mark.selectable ?? true),
    title: leaf.mark.decorative ? undefined : titleOf(leaf, datum, index),
    key: key === undefined || key === null ? undefined : asText(key),
    ...(leaf.mark.clip === false ? { unclipped: true } : {}),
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
  // The axis as the first layer to say anything about it says it; else as the first to place the channel.
  const axisDef = (ch: 'x' | 'y') => {
    const defs = leaves.map((l) => l.encoding[ch]).filter((d) => d?.field);
    return (defs.find((d) => d?.axis !== undefined) ?? defs[0])?.axis;
  };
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
    const left = axisDef('y')?.labelAlign === 'left';
    for (const t of ys.ticks) {
      if (t.header) {
        // A group's header row: its name in small capitals, against the margin's left edge.
        marks.push(
          furnitureMark({
            kind: 'text',
            role: 'axis',
            x: left ? 0 : plot.x - 6,
            y: t.at,
            text: t.label.toUpperCase(),
            fontSize: 10.5,
            fontWeight: 600,
            anchor: left ? 'start' : 'end',
            baseline: 'middle',
            fill: furniture.muted,
            centre: { x: left ? 0 : plot.x - 6, y: t.at },
          }),
        );
        continue;
      }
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
          x: left ? 0 : plot.x - 6,
          y: t.at,
          text: t.label,
          fontSize: ys.kind === 'band' && left ? 12 : 11,
          anchor: left ? 'start' : 'end',
          baseline: 'middle',
          fill: ys.kind === 'band' && left ? resolve('text') : furniture.muted,
          centre: { x: left ? 0 : plot.x - 6, y: t.at },
        }),
      );
    }
    const title = axisDef('y')?.title;
    if (title)
      // Over the top of the axis, inside the plot, reading across: no rotated text to tilt a head for.
      marks.push(
        furnitureMark({
          kind: 'text',
          role: 'axis',
          x: plot.x + 2,
          y: plot.y + 2,
          text: `↑ ${title}`,
          fontSize: 11,
          anchor: 'start',
          baseline: 'hanging',
          fill: furniture.muted,
          halo: resolve('surface'),
          haloWidth: 4,
          centre: { x: plot.x + 2, y: plot.y + 2 },
        }),
      );
  }
  if (xs && axisDef('x') !== null) {
    // The axis line: under the plot (default) or over it, moved out by `offset` (negative moves it in).
    const top = axisDef('x')?.orient === 'top';
    const offset = axisDef('x')?.offset ?? 0;
    const bottom = top ? plot.y - offset : plot.y + plot.height + offset;
    const gapToLabels = axisDef('x')?.labelPadding ?? 6;
    const labelY = top ? bottom - gapToLabels : bottom + gapToLabels;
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
            y2: plot.y + plot.height,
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
          y: labelY,
          text: t.label,
          fontSize: 11,
          anchor: time ? 'start' : 'middle',
          baseline: top ? 'alphabetic' : 'hanging',
          fill: furniture.muted,
          centre: { x, y: labelY },
        }),
      );
    }
    const title = axisDef('x')?.title;
    if (title)
      // Under the tick labels at the axis's far end, pointing the way the values grow.
      marks.push(
        furnitureMark({
          kind: 'text',
          role: 'axis',
          x: plot.x + plot.width,
          y: top ? bottom - 24 : bottom + 24,
          text: `${title} →`,
          fontSize: 11,
          anchor: 'end',
          baseline: top ? 'alphabetic' : 'hanging',
          fill: furniture.muted,
          centre: { x: plot.x + plot.width, y: top ? bottom - 24 : bottom + 24 },
        }),
      );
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
    const origin = ch === 'x' ? plot.x : plot.y;
    // Constants are pixels from the plot's origin: a tick from 3px to 19px down a bullet.
    if (!def?.field && typeof def?.value === 'number')
      return [origin + def.value, typeof def2?.value === 'number' ? origin + def2.value : origin + def.value];
    if (!def?.field || !s) {
      // No scale across this axis: a bar's thickness is centred in the plot, else it fills it.
      const th = leaf.mark.thickness;
      if (th === undefined || (leaf.mark.type !== 'bar' && leaf.mark.type !== 'rect')) return whole;
      const mid = (whole[0] + whole[1]) / 2;
      return [mid - th / 2, mid + th / 2];
    }
    if ((s.kind === 'band' || s.kind === 'point') && def2?.field) {
      // From one band to another: a stem from an axis lane to a label's lane, a bar across lanes.
      const half = s.bandwidth / 2;
      return [s.at(channelValue(def, datum, i)) + half, s.at(channelValue(def2, datum, i)) + half];
    }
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
      // Labels inside areas are drawn after every area of the layer, so no later fill covers one.
      const areaLabels: SceneMark[] = [];
      const series = new Map<string, { rows: { d: Datum; i: number }[] }>();
      // One line per value of `detail`, or of the colour field: a slope per topic, a line per series.
      const seriesDef = leaf.encoding.detail?.field
        ? leaf.encoding.detail
        : leaf.encoding.color?.field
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
        const curve = m.interpolate ?? 'linear';
        const shared = {
          ...baseMark(leaf, d0, i0),
          title: leaf.mark.decorative ? undefined : `${leaf.name}: ${rows.length} points`,
        };
        const mid = top[Math.floor(top.length / 2)] ?? [0, 0];
        if (m.type === 'line') {
          marks.push({
            ...shared,
            kind: 'path',
            d: curvePath(top, curve),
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
            d: areaPath(top, bottom, curve),
            fill: m.fill ? resolve(m.fill) : paint,
            // A gap between touching areas is the surface drawn along their edge.
            stroke: m.stroke ? resolve(m.stroke) : m.gap ? resolve('surface') : undefined,
            strokeWidth: m.strokeWidth ?? m.gap,
            opacity: m.opacity ?? 0.85,
            centre: { x: mid[0], y: mid[1] },
          });
          if (m.label) {
            const name = seriesDef?.field ? display(readField(d0, seriesDef.field)) : leaf.name;
            const label = thickestLabel(top, bottom, name, m, plot, resolve);
            if (label)
              areaLabels.push({ ...label, layer: leaf.name, index: -1, datum: null, role: 'label', selectable: false });
          }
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
      marks.push(...areaLabels);
      continue;
    }

    const dodged = m.type === 'point' && m.dodge ? dodgeLeaf(leaf, xs, ys, centreOf, sizeOf) : null;
    // Text marks are gathered first: placing them (tiers, pushing apart) needs all of a layer's labels.
    const labels: Label[] = [];
    leaf.rows.forEach((d, i) => {
      const paint = paintFor(leaf, d, i, colour, resolve);
      const opacity = opacityOf(d, i) ?? m.opacity;
      const base = baseMark(leaf, d, i);
      if (m.type === 'bar' || m.type === 'rect') {
        // A bar spanning an interval along one axis (a bin, a span) rises from zero along the other.
        const [xa, xb] = intervalOf(xs, leaf, 'x', d, i, discreteY || !!leaf.encoding.y2);
        const [ya, yb] = intervalOf(ys, leaf, 'y', d, i, discreteX || !!leaf.encoding.x2);
        if (![xa, xb, ya, yb].every(Number.isFinite)) return;
        let x = Math.min(xa, xb);
        let y = Math.min(ya, yb);
        let w = Math.abs(xb - xa);
        let h = Math.abs(yb - ya);
        const stack = stacks.get(leaf);
        // Which way the bar grows: its end away from the baseline.
        const vertical = stack
          ? stack.channel === 'y'
          : discreteX || (!discreteY && !!leaf.encoding.y && !leaf.encoding.x2);
        const end: 'top' | 'bottom' | 'left' | 'right' = vertical
          ? yb <= ya
            ? 'top'
            : 'bottom'
          : xb >= xa
            ? 'right'
            : 'left';
        const last = !stack || stack.top[i];
        if (m.gap && stack && !last) {
          // The gap is cut from this segment's data end, so the one above sits clear of it.
          const g = Math.min(m.gap, vertical ? h : w);
          if (end === 'top') {
            y += g;
            h -= g;
          } else if (end === 'bottom') h -= g;
          else if (end === 'right') w -= g;
          else {
            x += g;
            w -= g;
          }
        }
        // A gap between neighbouring bars on a continuous axis (a histogram's bins), cut from each side.
        if (m.gap && !stack && (leaf.encoding.x2 || leaf.encoding.y2) && !(discreteX || discreteY)) {
          if (vertical) {
            x += m.gap / 2;
            w = Math.max(0, w - m.gap);
          } else {
            y += m.gap / 2;
            h = Math.max(0, h - m.gap);
          }
        }
        const rounded = m.cornerRadiusEnd !== undefined && last;
        marks.push({
          ...base,
          ...(rounded
            ? { kind: 'path' as const, d: barPath(x, y, w, h, end, m.cornerRadiusEnd as number) }
            : { kind: 'rect' as const, x, y, width: w, height: h, rx: m.cornerRadius }),
          ...paint,
          strokeWidth: m.strokeWidth,
          opacity,
          centre: { x: x + w / 2, y: y + h / 2 },
        });
        if (m.edge) {
          // A solid strip along one side, at full strength whatever the bar's own opacity.
          const side = m.edge.side ?? 'left';
          const ew = Math.min(m.edge.width ?? 3, side === 'left' || side === 'right' ? w : h);
          marks.push({
            ...base,
            selectable: false,
            title: undefined,
            kind: 'rect',
            x: side === 'right' ? x + w - ew : x,
            y: side === 'bottom' ? y + h - ew : y,
            width: side === 'left' || side === 'right' ? ew : w,
            height: side === 'top' || side === 'bottom' ? ew : h,
            rx: Math.min(m.cornerRadius ?? 0, ew / 2),
            fill: m.edge.color ? resolve(m.edge.color) : paint.fill,
            centre: { x: x + w / 2, y: y + h / 2 },
          });
        }
      } else if (m.type === 'point') {
        const cx = centreOf(xs, leaf, 'x', d, i);
        const cy = centreOf(ys, leaf, 'y', d, i) + (dodged?.[i] ?? 0);
        if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
        const area = sizeOf(d, i) ?? m.size ?? 48;
        const r = Math.sqrt(area / Math.PI);
        if (m.shape === 'diamond') {
          const k = r * 1.25;
          marks.push({
            ...base,
            kind: 'path',
            d: `M${cx},${cy - k}L${cx + k},${cy}L${cx},${cy + k}L${cx - k},${cy}Z`,
            ...paint,
            strokeWidth: m.strokeWidth,
            opacity,
            centre: { x: cx, y: cy },
          });
        } else if (m.shape === 'square')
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
        // Upright when only x is placed, when it runs to a y2, or across a band of y (a median tick in a row).
        if (hasX && (!hasY || leaf.encoding.y2 || discreteY)) {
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
        if (m.fit && !fitsBox(leaf, xs, ys, d, i, text, m, x, y, intervalOf)) return;
        const sub = leaf.encoding.text2 ? display(channelValue(leaf.encoding.text2, d, i), leaf.encoding.text2) : '';
        const label: Label = {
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
          ...haloOf(m, resolve),
          centre: { x, y },
        };
        if (sub) label.sub = sub;
        if (m.contain) contain(label, m, plot);
        labels.push(label);
      }
    });
    if (m.type === 'text') {
      if (m.avoid?.tiers?.length) placeOnTiers(labels, m, plot, resolve, marks);
      else if (m.avoid) avoidOverlap(labels, m, resolve, marks);
      for (const label of labels) marks.push(...withParts(label, m, resolve));
    }
  }
}

/** Text: the halo a mark asks for, resolved. */
function haloOf(m: MarkDef, resolve: (n: string) => string): Pick<SceneMark, 'halo' | 'haloWidth'> {
  if (!m.halo) return {};
  return { halo: resolve(typeof m.halo === 'string' ? m.halo : 'surface'), haloWidth: 4 };
}

/** About how wide a run of text is drawn: an average glyph is a little over half the font size. */
export const textWidth = (text: string, fontSize: number, weight?: number | string): number =>
  text.length * fontSize * (Number(weight) >= 600 || weight === 'bold' ? 0.6 : 0.55);

type IntervalOf = (
  s: PosScale | null,
  leaf: Leaf,
  ch: 'x' | 'y',
  datum: Datum,
  i: number,
  otherDiscrete: boolean,
) => [number, number];

/** Whether a label fits inside the box its `x`–`x2` and `y`–`y2` give (a tile, a bar). */
function fitsBox(
  leaf: Leaf,
  xs: PosScale | null,
  ys: PosScale | null,
  d: Datum,
  i: number,
  text: string,
  m: MarkDef,
  x: number,
  y: number,
  intervalOf: IntervalOf,
): boolean {
  const fs = m.fontSize ?? 11;
  const w = textWidth(text, fs, m.fontWeight);
  if (leaf.encoding.x2) {
    const [a, b] = intervalOf(xs, leaf, 'x', d, i, false);
    const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
    const left = m.align === 'left' ? x : m.align === 'right' ? x - w : x - w / 2;
    if (left < lo + 2 || left + w > hi - 2) return false;
  }
  if (leaf.encoding.y2) {
    const [a, b] = intervalOf(ys, leaf, 'y', d, i, false);
    const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
    if (y - fs / 2 < lo || y + fs / 2 > hi) return false;
  }
  return true;
}

/**
 * Push a layer's labels apart along one axis, keeping their order, until neighbours are `gap` apart:
 * sweep down then up, so a crowd spreads around where it was rather than only one way.
 */
function avoidOverlap(labels: SceneMark[], m: MarkDef, resolve: (n: string) => string, marks: SceneMark[]) {
  const axis = m.avoid?.axis ?? 'y';
  const gap = m.avoid?.gap ?? (m.fontSize ?? 11) + 3;
  const key = (k: SceneMark) => (axis === 'y' ? (k.y as number) : (k.x as number));
  const sorted = [...labels].sort((a, b) => key(a) - key(b));
  const was = sorted.map(key);
  const pos = [...was];
  for (let pass = 0; pass < 20; pass++) {
    let moved = false;
    for (let j = 1; j < pos.length; j++) {
      const overlap = gap - (pos[j] - pos[j - 1]);
      if (overlap > 0.01) {
        pos[j - 1] -= overlap / 2;
        pos[j] += overlap / 2;
        moved = true;
      }
    }
    if (!moved) break;
  }
  sorted.forEach((k, j) => {
    if (axis === 'y') k.y = pos[j];
    else k.x = pos[j];
    k.centre = { x: k.x as number, y: k.y as number };
    if (m.avoid?.leader && Math.abs(pos[j] - was[j]) > 2) {
      const dir = k.anchor === 'end' ? 1 : k.anchor === 'start' ? -1 : 0;
      const x0 = (k.x as number) + dir * 3;
      marks.push({
        layer: k.layer,
        index: -1,
        datum: null,
        role: 'label',
        kind: 'line',
        x1: x0,
        y1: axis === 'y' ? pos[j] : k.y,
        x2: x0 + dir * 8,
        y2: axis === 'y' ? was[j] : k.y,
        stroke: resolve('border-strong'),
        strokeWidth: 1,
        centre: k.centre,
        selectable: false,
      });
    }
  });
}

/**
 * A label inside an area at its thickest point (skipping `inset` points at each end), kept inside
 * the plot, or nothing when even that point is thinner than `minSize`.
 */
function thickestLabel(
  top: [number, number][],
  bottom: [number, number][],
  name: string,
  m: MarkDef,
  plot: Scene['plot'],
  resolve: (n: string) => string,
): Omit<SceneMark, 'layer' | 'index' | 'datum' | 'role' | 'selectable'> | null {
  const opts = typeof m.label === 'object' ? m.label : {};
  const inset = opts.inset ?? 3;
  let best = -1;
  let thick = 0;
  for (let j = inset; j < top.length - inset; j++) {
    const t = Math.abs(bottom[j][1] - top[j][1]);
    if (Number.isFinite(t) && t > thick) {
      thick = t;
      best = j;
    }
  }
  if (best < 0 || thick < (opts.minSize ?? 16)) return null;
  const fontSize = opts.fontSize ?? 11;
  const fontWeight = opts.fontWeight ?? 600;
  const half = textWidth(name, fontSize, fontWeight) / 2 + 6;
  const x = Math.min(plot.x + plot.width - half, Math.max(plot.x + half, top[best][0]));
  const y = (top[best][1] + bottom[best][1]) / 2;
  const ink = typeof opts.color === 'object' ? (opts.color[name] ?? 'on-accent') : (opts.color ?? 'on-accent');
  return {
    kind: 'text',
    x,
    y,
    text: name,
    fontSize,
    fontWeight,
    anchor: 'middle',
    baseline: 'middle',
    fill: resolve(ink),
    centre: { x, y },
  };
}

/** A text mark while its layer's labels are placed: with its second line, laid out as its own mark after. */
type Label = SceneMark & { sub?: string };

/** How wide and tall a label is drawn, its second line included. */
function labelBox(k: Label): { left: number; right: number; top: number; bottom: number } {
  const fs = k.fontSize ?? 11;
  const w = Math.max(textWidth(k.text ?? '', fs, k.fontWeight), k.sub ? textWidth(k.sub, fs - 1) : 0);
  const h = fs * 1.2 + (k.sub ? (fs - 1) * 1.25 : 0);
  const x = k.x as number;
  const y = k.y as number;
  const left = k.anchor === 'end' ? x - w : k.anchor === 'middle' ? x - w / 2 : x;
  const top = k.baseline === 'hanging' ? y : k.baseline === 'alphabetic' ? y - fs : y - fs * 0.6;
  return { left, right: left + w, top, bottom: top + h };
}

/**
 * Keep a label inside the plot: past the right edge it moves to the left of its anchor (its `dx`
 * mirrored, its alignment flipped), past the left edge to the right; still out, it is shifted in.
 */
function contain(k: Label, m: MarkDef, plot: Scene['plot']) {
  const dx = m.dx ?? 0;
  const right = plot.x + plot.width;
  let box = labelBox(k);
  if (box.right > right && k.anchor !== 'end') {
    k.x = (k.x as number) - 2 * dx;
    k.anchor = 'end';
  } else if (box.left < plot.x && k.anchor !== 'start') {
    k.x = (k.x as number) - 2 * dx;
    k.anchor = 'start';
  }
  box = labelBox(k);
  if (box.right > right) k.x = (k.x as number) - (box.right - right);
  else if (box.left < plot.x) k.x = (k.x as number) + (plot.x - box.left);
  k.centre = { x: k.x as number, y: k.y as number };
}

/**
 * Labels on tiers below (or above) their anchors: taken left to right, each drops to the first tier
 * where its box clears every label already there — the next tier down when it would hit its
 * neighbour — and a leader draws the stem from the anchor to it. Past the last tier it takes the
 * one where it overlaps least.
 */
function placeOnTiers(
  labels: Label[],
  m: MarkDef,
  plot: Scene['plot'],
  resolve: (n: string) => string,
  marks: SceneMark[],
) {
  const tiers = m.avoid?.tiers ?? [];
  const pad = m.avoid?.gap ?? 4;
  const placed: { left: number; right: number; top: number; bottom: number }[][] = tiers.map(() => []);
  const order = [...labels].sort((a, b) => (a.x as number) - (b.x as number));
  for (const k of order) {
    const anchor = { x: (k.x as number) - (m.dx ?? 0), y: (k.y as number) - (m.dy ?? 0) };
    let best = 0;
    let bestOverlap = Infinity;
    for (let t = 0; t < tiers.length; t++) {
      k.y = anchor.y + tiers[t] + (m.dy ?? 0);
      if (m.contain) contain(k, m, plot);
      const box = labelBox(k);
      const overlap = placed[t].reduce(
        (sum, b) => sum + Math.max(0, Math.min(box.right + pad, b.right) - Math.max(box.left - pad, b.left)),
        0,
      );
      if (overlap === 0) {
        best = t;
        bestOverlap = 0;
        break;
      }
      if (overlap < bestOverlap) {
        best = t;
        bestOverlap = overlap;
      }
    }
    k.y = anchor.y + tiers[best] + (m.dy ?? 0);
    if (m.contain) contain(k, m, plot);
    placed[best].push(labelBox(k));
    k.centre = { x: k.x as number, y: k.y };
    if (m.avoid?.leader)
      marks.push({
        layer: k.layer,
        index: -1,
        datum: null,
        role: 'label',
        kind: 'line',
        x1: anchor.x,
        y1: anchor.y,
        x2: anchor.x,
        // Down to the label's first line, or up to its foot when it sits above.
        y2: tiers[best] >= 0 ? labelBox(k).top + (k.fontSize ?? 11) * 0.9 : labelBox(k).bottom,
        stroke: resolve('border-strong'),
        strokeWidth: 1,
        centre: { x: anchor.x, y: anchor.y },
        selectable: false,
        ...(k.unclipped ? { unclipped: true } : {}),
      });
  }
}

/**
 * A label as drawn: a badge's pill behind it, the text, and its second line in smaller, muted type
 * under the first.
 */
function withParts(k: Label, m: MarkDef, resolve: (n: string) => string): SceneMark[] {
  const out: SceneMark[] = [];
  const bg = typeof m.background === 'string' ? { color: m.background } : m.background;
  if (bg) {
    const box = labelBox(k);
    const pad = bg.padding ?? 6;
    const h = box.bottom - box.top + 4;
    out.push({
      layer: k.layer,
      index: k.index,
      datum: k.datum,
      role: 'label',
      kind: 'rect',
      x: box.left - pad,
      y: box.top - 2,
      width: box.right - box.left + pad * 2,
      height: h,
      rx: bg.radius ?? h / 2,
      fill: resolve(bg.color),
      centre: k.centre,
      selectable: false,
      ...(k.unclipped ? { unclipped: true } : {}),
    });
  }
  const { sub, ...main } = k;
  out.push(main);
  if (sub) {
    const fs = (k.fontSize ?? 11) - 1;
    const box = labelBox(k);
    if (m.sub === 'after') {
      // On the label's own line, a little after its end — read off the same width estimate the box is.
      const x = k.anchor === 'end' ? (k.x as number) : box.right + fs * 0.45;
      out.push({
        ...main,
        role: 'label',
        selectable: false,
        title: undefined,
        text: sub,
        fontSize: fs,
        fontWeight: undefined,
        anchor: 'start',
        x,
        fill: resolve('text-muted'),
        centre: { x, y: k.y as number },
      });
      return out;
    }
    const y = box.top + (k.fontSize ?? 11) * 1.2;
    out.push({
      ...main,
      role: 'label',
      selectable: false,
      title: undefined,
      text: sub,
      fontSize: fs,
      fontWeight: undefined,
      baseline: 'hanging',
      y,
      fill: resolve('text-muted'),
      centre: { x: k.x as number, y },
    });
  }
  return out;
}

/**
 * A beeswarm: per row of the y axis (or all, with no y), each point's offset off the row's line,
 * from its pixel x and radius. See {@link dodge}.
 */
function dodgeLeaf(
  leaf: Leaf,
  xs: PosScale | null,
  ys: PosScale | null,
  centreOf: (s: PosScale | null, leaf: Leaf, ch: 'x' | 'y', datum: Datum, i: number) => number,
  sizeOf: (datum: Datum, index: number) => number | undefined,
): number[] {
  const opts = typeof leaf.mark.dodge === 'object' ? leaf.mark.dodge : {};
  const rows = new Map<number, number[]>();
  leaf.rows.forEach((d, i) => {
    const y = Math.round(centreOf(ys, leaf, 'y', d, i));
    rows.set(y, [...(rows.get(y) ?? []), i]);
  });
  const out = new Array<number>(leaf.rows.length).fill(0);
  for (const members of rows.values()) {
    const xsPx = members.map((i) => centreOf(xs, leaf, 'x', leaf.rows[i], i));
    const rs = members.map((i) => Math.sqrt((sizeOf(leaf.rows[i], i) ?? leaf.mark.size ?? 48) / Math.PI));
    const ys2 = dodge(xsPx, rs, opts.padding ?? 1, opts.side ?? 'both');
    members.forEach((i, k) => (out[i] = ys2[k]));
  }
  return out;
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
  // `sqrt` reads by area, as a radial bar should: the radius squared is what grows with the value.
  const s =
    def.scale?.type === 'sqrt'
      ? (v: number) => {
          const t = Math.min(1, Math.max(0, (v - domain[0]) / (domain[1] - domain[0] || 1)));
          return Math.sqrt(inner * inner + t * (outer * outer - inner * inner));
        }
      : linearScale([domain[0], domain[1]], [inner, outer], true);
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
          d: arcPath(cx, cy, ri, ro, a0, a1, m.padAngle ?? 0, m.cornerRadius ?? 0),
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
            ...haloOf(m, resolve),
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
