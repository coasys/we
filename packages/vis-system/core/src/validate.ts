/**
 * The validator: names what a spec uses that the engine does not draw, so a spec written from memory
 * of the full grammar (or copied from elsewhere) says what it lost instead of drawing something else
 * quietly. Each problem has a path into the spec and a sentence an author or a model can act on.
 */
import { parseCached } from '@we/expressions';

import { SEQUENCE_LIMIT } from './layout';
import type { VisSpec } from './types';

export interface VisProblem {
  path: string;
  message: string;
}

export const MARKS = ['arc', 'rect', 'bar', 'point', 'line', 'area', 'rule', 'text'] as const;
export const CHANNELS = [
  'x',
  'y',
  'x2',
  'y2',
  'theta',
  'theta2',
  'radius',
  'radius2',
  'color',
  'fill',
  'stroke',
  'opacity',
  'size',
  'text',
  'text2',
  'key',
  'detail',
  'tooltip',
] as const;
export const TRANSFORMS = [
  'filter',
  'calculate',
  'aggregate',
  'fold',
  'bin',
  'quantile',
  'waffle',
  'treemap',
  'tree',
] as const;
export const AGGREGATES = ['count', 'sum', 'mean', 'min', 'max', 'median', 'q1', 'q3', 'distinct'] as const;
export const FIELD_TYPES = ['quantitative', 'nominal', 'ordinal', 'temporal'] as const;
export const SCALE_TYPES = [
  'linear',
  'log',
  'sqrt',
  'band',
  'point',
  'ordinal',
  'time',
  'threshold',
  'identity',
] as const;

const SPEC_KEYS = new Set([
  'name',
  'data',
  'mark',
  'encoding',
  'transform',
  'layer',
  'width',
  'height',
  'padding',
  'description',
  'title',
  'slots',
  'time',
  '$schema',
]);
const UNIT_KEYS = new Set(['name', 'data', 'mark', 'encoding', 'transform', 'layer', 'description', 'title']);
const MARK_KEYS = new Set([
  'type',
  'color',
  'fill',
  'stroke',
  'strokeWidth',
  'strokeDash',
  'bend',
  'opacity',
  'innerRadius',
  'outerRadius',
  'padAngle',
  'cornerRadius',
  'cornerRadiusEnd',
  'gap',
  'dodge',
  'avoid',
  'halo',
  'fit',
  'contain',
  'sub',
  'background',
  'edge',
  'label',
  'clip',
  'size',
  'shape',
  'thickness',
  'interpolate',
  'fontSize',
  'fontWeight',
  'align',
  'baseline',
  'dx',
  'dy',
  'text',
  'radius',
  'selectable',
  'decorative',
  'tooltip',
]);
const CHANNEL_KEYS = new Set([
  'field',
  'type',
  'value',
  'aggregate',
  'scale',
  'stack',
  'stackOrder',
  'condition',
  'title',
  'axis',
  'sort',
  'group',
  'format',
  'legend',
]);
const SCALE_KEYS = new Set(['type', 'domain', 'range', 'zero', 'nice', 'padding', 'paddingOuter', 'clamp', 'reverse']);
const AXIS_KEYS = new Set([
  'title',
  'tickCount',
  'grid',
  'format',
  'labels',
  'labelOverrides',
  'labelAlign',
  'orient',
  'offset',
  'labelPadding',
]);
const TIME_KEYS = new Set(['clock', 'calendar', 'units', 'interactive', 'minSpan', 'maxSpan', 'view']);

/** What the full grammar has and this one does not, with what to do instead. */
const KNOWN_GAPS: Record<string, string> = {
  facet: 'small multiples are not drawn; place several charts in the template instead',
  repeat: 'repeated charts are not drawn; place several charts in the template instead',
  concat: 'concatenated views are not drawn; place several charts in the template instead',
  hconcat: 'concatenated views are not drawn; place several charts in a row instead',
  vconcat: 'concatenated views are not drawn; place several charts in a column instead',
  params: 'selections are not declared in the spec; the chart reports selections to the template through onSelect',
  selection: 'selections are not declared in the spec; the chart reports selections to the template through onSelect',
  projection: 'maps are drawn by the globe, not by charts',
  resolve: 'scales are shared across layers (and theta per layer); resolve is not configurable',
  config: 'styling comes from the theme; config is not read',
  usermeta: 'usermeta is not read',
  autosize: 'a chart fills the box it is given; autosize is not read',
  background: 'the background comes from the theme',
  view: 'the view box comes from the theme',
  encoding_shape: 'the shape channel is not drawn; set mark.shape for every point',
  encoding_strokeDash: 'the strokeDash channel is not drawn; set mark.strokeDash',
  encoding_detail: 'detail is not read; lines split into series by color',
  encoding_order: 'order is not read; marks draw in data order',
  encoding_row: 'faceting is not drawn',
  encoding_column: 'faceting is not drawn',
  encoding_facet: 'faceting is not drawn',
  encoding_latitude: 'maps are drawn by the globe, not by charts',
  encoding_longitude: 'maps are drawn by the globe, not by charts',
  encoding_href: 'links are not drawn; handle onSelect in the template',
  encoding_url: 'images are not drawn; place a template node with a slot',
  encoding_xOffset: 'grouped bars are not drawn; stack them or use one chart per group',
  encoding_yOffset: 'grouped bars are not drawn; stack them or use one chart per group',
  channel_bin: 'binning is a transform here: { bin: true, field, as }, then count or aggregate',
  channel_timeUnit: 'time units are not applied; use a calendar on spec.time, or a calculate transform',
  channel_impute: 'imputation is not done',
  transform_timeUnit: 'time units are not applied; use calculate, or a calendar on spec.time',
  transform_window: 'window transforms are not done',
  transform_joinaggregate: 'joinaggregate is not done; aggregate into a separate layer',
  transform_pivot: 'pivot is not done; reshape the data before it reaches the chart',
  transform_lookup: 'lookup is not done; join the data before it reaches the chart',
  transform_density: 'density estimates are not done',
  transform_regression: 'regression is not done',
  transform_loess: 'loess smoothing is not done',
  transform_sample: 'sampling is not done',
  transform_flatten: 'flatten is not done',
  transform_impute: 'imputation is not done',
  transform_stack:
    'stacking is set on the channel (stack: zero, normalize, center or wiggle; stackOrder), not as a transform',
  data_url: 'data is not fetched; the template hands it to the chart (data prop or data.values)',
  data_name: 'named data is not read; the template hands it to the chart',
  data_format: 'data formats are not parsed; hand the chart parsed values',
};

const UNSUPPORTED_MARKS: Record<string, string> = {
  boxplot: 'box plots are not drawn',
  errorbar: 'error bars are not drawn; use a rule with y and y2',
  errorband: 'error bands are not drawn; use an area with y and y2',
  geoshape: 'maps are drawn by the globe, not by charts',
  trail: 'trails are not drawn; use a line',
  tick: 'tick marks are not drawn; use a rule or a thin rect',
  image: 'images are not drawn; place a template node with a slot',
  circle: 'use mark point (circle is its default shape)',
  square: 'use mark point with shape square',
};

function expression(source: unknown, path: string, problems: VisProblem[]) {
  if (typeof source !== 'string') {
    problems.push({ path, message: 'should be a WE expression over datum, as a string' });
    return;
  }
  try {
    parseCached(source);
  } catch (error) {
    problems.push({
      path,
      message: `is not a WE expression (${error instanceof Error ? error.message : String(error)}); expressions read fields as datum.name`,
    });
  }
}

function keys(
  obj: Record<string, unknown>,
  allowed: Set<string>,
  path: string,
  problems: VisProblem[],
  gapPrefix = '',
) {
  for (const key of Object.keys(obj)) {
    if (allowed.has(key)) continue;
    const gap = KNOWN_GAPS[gapPrefix ? `${gapPrefix}_${key}` : key];
    problems.push({ path: `${path}.${key}`, message: gap ? `not supported: ${gap}` : 'not part of the chart grammar' });
  }
}

function sequence(seq: unknown, path: string, problems: VisProblem[]) {
  if (!seq || typeof seq !== 'object' || Array.isArray(seq)) {
    problems.push({ path, message: 'should be { start, stop, step?, as? }' });
    return;
  }
  const s = seq as Record<string, unknown>;
  keys(s, new Set(['start', 'stop', 'step', 'as']), path, problems);
  for (const k of ['start', 'stop', 'step'] as const) {
    if (s[k] !== undefined && typeof s[k] !== 'number')
      problems.push({ path: `${path}.${k}`, message: 'should be a number' });
  }
  if (typeof s.start !== 'number' || typeof s.stop !== 'number') return;
  const step = typeof s.step === 'number' ? s.step : 1;
  if (step === 0 || (s.stop - s.start) / step < 0)
    problems.push({ path, message: 'never reaches stop: step must be non-zero and point from start towards stop' });
  else if ((s.stop - s.start) / step > SEQUENCE_LIMIT)
    problems.push({
      path,
      message: `makes more than ${SEQUENCE_LIMIT} rows; only the first ${SEQUENCE_LIMIT} are drawn`,
    });
  if (s.as !== undefined && typeof s.as !== 'string')
    problems.push({ path: `${path}.as`, message: 'should be a field name' });
}

function unit(u: unknown, path: string, problems: VisProblem[], root: boolean) {
  if (!u || typeof u !== 'object' || Array.isArray(u)) {
    problems.push({ path, message: 'should be an object' });
    return;
  }
  const spec = u as Record<string, unknown>;
  keys(spec, root ? SPEC_KEYS : UNIT_KEYS, path, problems);

  if (spec.data !== undefined && !Array.isArray(spec.data)) {
    const data = spec.data as Record<string, unknown>;
    if (!data || typeof data !== 'object')
      problems.push({ path: `${path}.data`, message: 'should be a list of rows or { values: [...] }' });
    else {
      keys(data, new Set(['values', 'sequence']), `${path}.data`, problems, 'data');
      if (data.sequence !== undefined) sequence(data.sequence, `${path}.data.sequence`, problems);
    }
  }

  const mark = spec.mark;
  if (mark !== undefined) {
    const type = typeof mark === 'string' ? mark : (mark as Record<string, unknown> | null)?.type;
    if (typeof type !== 'string' || !(MARKS as readonly string[]).includes(type)) {
      const why = typeof type === 'string' ? UNSUPPORTED_MARKS[type] : undefined;
      problems.push({
        path: `${path}.mark`,
        message: why ? `${String(type)} is not supported: ${why}` : `should be one of ${MARKS.join(', ')}`,
      });
    }
    if (mark && typeof mark === 'object')
      keys(mark as Record<string, unknown>, MARK_KEYS, `${path}.mark`, problems, 'mark');
  }

  const encoding = spec.encoding as Record<string, unknown> | undefined;
  if (encoding && typeof encoding === 'object') {
    keys(encoding, new Set(CHANNELS), `${path}.encoding`, problems, 'encoding');
    for (const channel of CHANNELS) {
      const def = encoding[channel] as Record<string, unknown> | undefined;
      if (def === undefined) continue;
      const at = `${path}.encoding.${channel}`;
      if (!def || typeof def !== 'object' || Array.isArray(def)) {
        problems.push({ path: at, message: 'should be an object with a field or a value' });
        continue;
      }
      keys(def, CHANNEL_KEYS, at, problems, 'channel');
      if (def.type !== undefined && !(FIELD_TYPES as readonly unknown[]).includes(def.type))
        problems.push({ path: `${at}.type`, message: `should be one of ${FIELD_TYPES.join(', ')}` });
      if (def.aggregate !== undefined && !(AGGREGATES as readonly unknown[]).includes(def.aggregate))
        problems.push({ path: `${at}.aggregate`, message: `should be one of ${AGGREGATES.join(', ')}` });
      if (def.scale && typeof def.scale === 'object') {
        const scale = def.scale as Record<string, unknown>;
        keys(scale, SCALE_KEYS, `${at}.scale`, problems);
        if (scale.type !== undefined && !(SCALE_TYPES as readonly unknown[]).includes(scale.type))
          problems.push({
            path: `${at}.scale.type`,
            message: `should be one of ${SCALE_TYPES.join(', ')} (pow and symlog scales are not drawn)`,
          });
      }
      if (def.axis && typeof def.axis === 'object')
        keys(def.axis as Record<string, unknown>, AXIS_KEYS, `${at}.axis`, problems);
      if (def.condition !== undefined) {
        const c = def.condition as Record<string, unknown>;
        if (!c || typeof c !== 'object' || Array.isArray(c))
          problems.push({ path: `${at}.condition`, message: 'should be { test, value }' });
        else {
          if ('param' in c || 'selection' in c)
            problems.push({
              path: `${at}.condition`,
              message: 'conditions test a WE expression over datum (test), not a selection',
            });
          else expression(c.test, `${at}.condition.test`, problems);
        }
      }
    }
  }

  const transforms = spec.transform;
  if (transforms !== undefined) {
    if (!Array.isArray(transforms)) problems.push({ path: `${path}.transform`, message: 'should be a list' });
    else
      transforms.forEach((t: unknown, i) => {
        const at = `${path}.transform[${i}]`;
        if (!t || typeof t !== 'object') return problems.push({ path: at, message: 'should be an object' });
        const tr = t as Record<string, unknown>;
        if ('filter' in tr) expression(tr.filter, `${at}.filter`, problems);
        else if ('calculate' in tr) {
          expression(tr.calculate, `${at}.calculate`, problems);
          if (typeof tr.as !== 'string')
            problems.push({ path: `${at}.as`, message: 'names the field the result goes in' });
        } else if ('aggregate' in tr) {
          if (!Array.isArray(tr.aggregate))
            problems.push({ path: `${at}.aggregate`, message: 'should be a list of { op, field, as }' });
          else
            tr.aggregate.forEach((a: Record<string, unknown>, j: number) => {
              if (!(AGGREGATES as readonly unknown[]).includes(a?.op))
                problems.push({
                  path: `${at}.aggregate[${j}].op`,
                  message: `should be one of ${AGGREGATES.join(', ')}`,
                });
              if (typeof a?.as !== 'string')
                problems.push({ path: `${at}.aggregate[${j}].as`, message: 'names the field the result goes in' });
            });
        } else if ('fold' in tr) {
          if (!Array.isArray(tr.fold))
            problems.push({ path: `${at}.fold`, message: 'lists the fields to fold into rows' });
        } else if ('bin' in tr) {
          if (typeof tr.field !== 'string') problems.push({ path: `${at}.field`, message: 'names the field to bin' });
          if (typeof tr.as !== 'string' && !Array.isArray(tr.as))
            problems.push({ path: `${at}.as`, message: 'names the bin start field, or [start, end]' });
        } else if ('quantile' in tr) {
          if (typeof tr.quantile !== 'string')
            problems.push({ path: `${at}.quantile`, message: 'names the field to take quantiles of' });
        } else if ('waffle' in tr) {
          if (typeof tr.waffle !== 'string')
            problems.push({ path: `${at}.waffle`, message: 'names the field the cells are shared out by' });
        } else if ('tree' in tr) {
          if (typeof tr.tree !== 'string')
            problems.push({ path: `${at}.tree`, message: "names the field holding each node's own amount" });
        } else if ('treemap' in tr) {
          if (typeof tr.treemap !== 'string')
            problems.push({ path: `${at}.treemap`, message: 'names the field that sizes each leaf' });
          if (!Array.isArray(tr.groupby))
            problems.push({ path: `${at}.groupby`, message: 'lists the grouping fields, outermost first' });
        } else {
          const kind = Object.keys(tr)[0] ?? '';
          const gap = KNOWN_GAPS[`transform_${kind}`];
          problems.push({
            path: at,
            message: gap ? `${kind} is not supported: ${gap}` : `should be one of ${TRANSFORMS.join(', ')}`,
          });
        }
      });
  }

  if (spec.layer !== undefined) {
    if (!Array.isArray(spec.layer)) problems.push({ path: `${path}.layer`, message: 'should be a list of layers' });
    else spec.layer.forEach((l, i) => unit(l, `${path}.layer[${i}]`, problems, false));
  }
}

function polarProblems(spec: VisSpec, problems: VisProblem[]) {
  const walk = (u: VisSpec | undefined, path: string, inherited: Record<string, unknown>) => {
    if (!u || typeof u !== 'object') return;
    const encoding = { ...inherited, ...(u.encoding ?? {}) } as Record<string, unknown>;
    const type = typeof u.mark === 'string' ? u.mark : u.mark?.type;
    if (type) {
      const polar = type === 'arc' || 'theta' in encoding || 'radius' in encoding;
      if (polar && (type === 'line' || type === 'area' || type === 'bar' || type === 'rect')) {
        problems.push({
          path: `${path}.mark`,
          message: `${type} has no polar form; in a polar chart use arc, rule, point or text`,
        });
      }
    }
    (u.layer ?? []).forEach((l, i) => walk(l, `${path}.layer[${i}]`, encoding));
  };
  walk(spec, 'spec', {});
}

/** Everything in a spec the engine would not draw as written. Empty means it is drawn as written. */
export function validateSpec(spec: unknown): VisProblem[] {
  const problems: VisProblem[] = [];
  unit(spec, 'spec', problems, true);
  if (!spec || typeof spec !== 'object') return problems;
  const s = spec as VisSpec & Record<string, unknown>;
  if (s.time && typeof s.time === 'object') {
    keys(s.time as Record<string, unknown>, TIME_KEYS, 'spec.time', problems);
    const view = (s.time as Record<string, unknown>).view;
    if (view !== undefined && view !== null) {
      const v = view as Record<string, unknown>;
      if (typeof view !== 'object' || Array.isArray(view) || !('from' in v) || !('to' in v))
        problems.push({ path: 'spec.time.view', message: 'should be { from, to }, in ms or ISO dates' });
      else keys(v, new Set(['from', 'to']), 'spec.time.view', problems);
    }
  }
  if (Array.isArray(s.slots)) {
    s.slots.forEach((slot, i) => {
      const at = slot?.at as unknown;
      const ok =
        at === 'center' ||
        (at &&
          typeof at === 'object' &&
          ('each' in at || 'mark' in at || 'x' in at || 'y' in at || 'theta' in at || 'radius' in at));
      if (!ok)
        problems.push({
          path: `spec.slots[${i}].at`,
          message: "should be 'center', { each: layer }, { mark: layer, index } or a data point { x, y }",
        });
    });
  } else if (s.slots !== undefined) problems.push({ path: 'spec.slots', message: 'should be a list' });
  const hasMark = (u: VisSpec): boolean => !!u.mark || (u.layer ?? []).some((l) => hasMark(l));
  if (!hasMark(s)) problems.push({ path: 'spec', message: 'draws nothing: give it a mark, or layers with marks' });
  polarProblems(s, problems);
  return problems;
}
