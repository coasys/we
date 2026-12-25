/**
 * Style-rule evaluation — turning declarative rules into a drawing instruction per node.
 *
 * The match vocabulary is deliberately the one the schema system's `$filter` already uses, so an
 * author who can filter a list can style a graph without learning a second dialect. Rules are applied
 * in order and shallow-merged, last match winning per property, which makes a cascade read top to
 * bottom instead of as one nested condition.
 *
 * What is *not* here is anything computational. Sizing by centrality or colouring by community does
 * not grow this matcher; it goes through {@link MetricRef}, resolved against values a registered
 * metric computed earlier. That is the line that keeps the authoring surface data rather than a
 * language it is slowly becoming.
 */
import type {
  CardShape,
  EdgeCurve,
  EdgeStyle,
  FieldRef,
  GraphEdge,
  GraphNode,
  MetricRef,
  NodeStyle,
  NodeVisual,
  StyleRule,
  StyleRules,
  StyleValue,
} from '@we/graph-protocol';
import { matches, metricKey, morphOutline, readField } from '@we/graph-protocol';

// Here since the match vocabulary began here; it is the protocol's now, so a seed can match a card too.
export { matches, readField };

import { normaliseCurve, resampleBlend, sampledBlend } from './geometry';

/** Normalised metric output, by metric id then node id. Produced by the algorithms package. */
export type MetricValues = ReadonlyMap<string, ReadonlyMap<string, number>>;

/**
 * Flatten a rule list one level, so a group produced by a `$map` sits inline among hand-written rules.
 *
 * One level rather than deep, deliberately: the case is "a rule per row of data", and a rule list
 * nested twice is a template doing something nobody should have to read. Exported because the engine
 * also walks rules — to work out which metrics they reference — and two flattenings that disagreed
 * would mean a metric silently not computed for a rule that uses it.
 */
export function flattenRules<TStyle>(rules: StyleRules<TStyle> | undefined): StyleRule<TStyle>[] {
  if (!rules) return [];
  return rules.flatMap((rule) => (Array.isArray(rule) ? rule : [rule]));
}

/**
 * Merge every matching rule's style, in order.
 *
 * The rule list is read as `StyleRule<TStyle>[]` for inference's sake — a parameter typed as the
 * nested union infers `TStyle` as `object` and loses every property name downstream — and flattened
 * at the top. Callers pass `NodeStyleRules`/`EdgeStyleRules`, which are the nested form.
 */
export function resolveStyle<TStyle extends object>(
  subject: GraphNode | GraphEdge,
  rules: StyleRule<TStyle>[] | StyleRules<TStyle> | undefined,
  metrics?: MetricValues,
): TStyle {
  let result = {} as TStyle;
  for (const rule of flattenRules(rules)) {
    if (matches(subject, rule.when)) result = { ...result, ...contributed(subject, rule.style, metrics) };
  }
  return result;
}

/**
 * The properties a rule actually has something to say about this subject.
 *
 * A {@link FieldRef} the subject cannot answer is dropped here, at merge time, rather than resolved
 * to a fallback later — and the difference is the whole cascade. A canvas colours every card by its
 * type and then lets a card carry its own colour in front of that; if the second rule contributed
 * `undefined` for the cards that carry none, it would overwrite the type colour with the built-in
 * default and the first rule would be pointless. Deferring instead means "read this off the record,
 * and if it is not there, leave whatever was decided above".
 *
 * A {@link MetricRef} the metrics have no value for is dropped the same way, when the metrics are given.
 * A heat rule over a field some cards do not carry — a rating nobody has given — is the case: without
 * this the rule overwrote the colour an earlier rule chose with nothing, and those cards came out in
 * the built-in default rather than in whatever the rules before it said an unscored card is.
 */
function contributed<TStyle extends object>(
  subject: GraphNode | GraphEdge,
  style: TStyle,
  metrics?: MetricValues,
): Partial<TStyle> {
  let out: Partial<TStyle> | undefined;
  for (const [key, value] of Object.entries(style)) {
    const unanswered = isFieldRef(value)
      ? readField(subject, value.from) === undefined
      : !!metrics && isMetricRef(value) && metrics.get(metricKey(value))?.get(subject.id) === undefined;
    if (!unanswered) continue;
    // Copied once, on the first property that defers — the common rule has no field refs at all and
    // must not pay for a clone.
    out = out ?? { ...style };
    delete out[key as keyof TStyle];
  }
  return out ?? style;
}

function isMetricRef(value: unknown): value is MetricRef {
  return typeof value === 'object' && value !== null && 'metric' in value;
}

function isFieldRef(value: unknown): value is FieldRef<unknown> {
  return typeof value === 'object' && value !== null && 'from' in value;
}

/**
 * Resolve a value that may be a metric reference.
 *
 * A metric that has not been computed yields the fallback rather than an error: metrics run on user
 * action, so a rule referencing one is legitimately unresolved until it does, and a graph that
 * refused to draw until then would be worse than one that draws plainly.
 */
export function resolveNumber(
  value: StyleValue<number> | undefined,
  subject: GraphNode | GraphEdge,
  metrics: MetricValues,
  fallback: number,
): number {
  if (value === undefined) return fallback;
  if (typeof value === 'number') return value;
  if (isFieldRef(value)) {
    const read = readField(subject, value.from);
    // A number stored as a string is what a backend with no numeric column returns, and refusing it
    // would make a size that round-trips through storage silently stop working.
    const asNumber = typeof read === 'string' ? Number(read) : read;
    if (typeof asNumber === 'number' && Number.isFinite(asNumber)) return asNumber;
    return value.fallback ?? fallback;
  }
  if (!isMetricRef(value)) return fallback;
  const normalised = metrics.get(metricKey(value))?.get(subject.id);
  if (normalised === undefined) return fallback;
  const [min, max] = value.range ?? [fallback, fallback * 2];
  return min + normalised * (max - min);
}

/**
 * Resolve a value that is a plain string or read off the subject — a shape name, say.
 *
 * No metric branch: a metric produces a number, and mapping one onto a set of names would be a scale
 * nobody asked for. Anything computational still goes through {@link MetricRef} on a property that
 * takes numbers or colours.
 */
export function resolveText<T extends string>(
  value: StyleValue<T> | undefined,
  subject: GraphNode | GraphEdge,
  allowed: readonly T[],
  fallback: T,
): T {
  if (value === undefined) return fallback;
  if (typeof value === 'string') return value;
  if (!isFieldRef(value)) return fallback;
  const read = readField(subject, value.from);
  // Checked against the allowed set rather than cast: this reads a *stored* value, so a canvas
  // holding a name from a newer version of the app must fall back rather than reach the renderer.
  if (typeof read === 'string' && (allowed as readonly string[]).includes(read)) return read as T;
  return value.fallback ?? fallback;
}

/**
 * Colour scales, as data.
 *
 * Named rather than expression-based for the same reason everything else here is: a template must be
 * able to say "colour by community" without containing a function. Every value is a role, so a scale
 * answers to the active theme.
 *
 * `categorical` is the theme's palette — the ten hues `@we/tokens` lists as `PALETTE_HUES`, as their
 * fills — so a pastel theme draws pastel clusters and a dark one keeps them apart. Ordered so the
 * first few communities, which are the big ones, sit far apart on the wheel rather than red beside
 * orange. Written out rather than imported because this package depends on nothing but the protocol;
 * a test holds the list to the registry.
 *
 * The sequential scales are a family's fill mixed into the page, a little at the cold end and all of
 * it at the hot one. They were steps of a ramp, and a ramp turns over in a dark theme — `accent-100`
 * is the faint end in light and the strong one in dark — so the hottest card was drawn as the coldest.
 * "More of the colour" reads the same way round on either ground.
 */
const sequential = (role: string): string[] =>
  [15, 35, 55, 78]
    .map((share) => `color-mix(in oklch, var(--we-role-${role}) ${share}%, var(--we-role-page))`)
    .concat(role);

export const CATEGORICAL_SCALE = ['blue', 'orange', 'green', 'pink', 'yellow', 'purple', 'teal', 'red', 'lime', 'cyan'];

const SCALES: Record<string, string[]> = {
  categorical: CATEGORICAL_SCALE,
  heat: sequential('accent'),
  cool: sequential('blue'),
};

/**
 * A point between two colours, as CSS a renderer can paint — see `MetricRef.scale`.
 *
 * `color-mix` in OKLCH rather than a computed value, for two reasons: the stops may be tokens or roles
 * that only the renderer can turn into a colour, and they follow the theme, so the blend has to be
 * worked out where the theme is. The ends are the stops themselves rather than a 0% or 100% mix, so a
 * card at either end paints exactly the colour somebody picked.
 */
export function blendColors(from: string, to: string, t: number): string {
  const share = Math.round(Math.min(1, Math.max(0, t)) * 1000) / 10;
  if (share <= 0) return from;
  if (share >= 100) return to;
  return `color-mix(in oklch, ${to} ${share}%, ${from})`;
}

/**
 * A name, as written or read off the subject: an icon. Unlike {@link resolveText} the set is open (an
 * icon library is not a list this package keeps), and unlike {@link resolveColor} a metric means nothing.
 */
export function resolveName(value: StyleValue<string> | undefined, subject: GraphNode | GraphEdge): string | undefined {
  if (typeof value === 'string') return value || undefined;
  if (!isFieldRef(value)) return undefined;
  const read = readField(subject, value.from);
  return typeof read === 'string' && read ? read : value.fallback || undefined;
}

/** Like {@link resolveName}, but a number read from the field is text too — a count, a size. */
export function resolveCaption(
  value: StyleValue<string> | undefined,
  subject: GraphNode | GraphEdge,
): string | undefined {
  if (isFieldRef(value)) {
    const read = readField(subject, value.from);
    if (typeof read === 'number' && Number.isFinite(read)) return String(read);
  }
  return resolveName(value, subject);
}

export function resolveColor(
  value: StyleValue<string> | undefined,
  subject: GraphNode | GraphEdge,
  metrics: MetricValues,
  fallback: string,
): string {
  if (value === undefined) return fallback;
  if (typeof value === 'string') return value;
  if (isFieldRef(value)) {
    const read = readField(subject, value.from);
    if (typeof read === 'string' && read) return read;
    return value.fallback ?? fallback;
  }
  if (!isMetricRef(value)) return fallback;
  const normalised = metrics.get(metricKey(value))?.get(subject.id);
  if (normalised === undefined) return fallback;
  if (value.scale && typeof value.scale === 'object') return blendColors(value.scale.from, value.scale.to, normalised);
  const scale = SCALES[value.scale ?? 'heat'] ?? SCALES.heat;
  const index = Math.min(scale.length - 1, Math.floor(normalised * scale.length));
  return scale[index];
}

/**
 * Defaults chosen so a graph with no `nodeStyle` at all still reads clearly.
 *
 * No `labelColor`. It was `neutral-800`, and it was the one default here that a renderer could do
 * better without: a caption under a dot sits on the page and wants the page's ink, and a card's
 * text sits on the card and wants black or white by the fill's own lightness — both of which the
 * renderer answers from its stylesheet when nothing is set, and neither of which a fixed step on
 * the neutral ramp gets right in both polarities. A rule that names one still wins.
 */
const DEFAULT_NODE: Required<Pick<NodeVisual, 'shape' | 'size' | 'color' | 'labelSize'>> = {
  shape: 'circle',
  size: 14,
  color: 'accent-500',
  labelSize: 12,
};

/** A chip's measures: half its height, its label size, and the room either side of the label. */
const CHIP = { size: 11, labelSize: 11, pad: 10, dotPad: 19, markPad: 32 };
/** A chip's icon against its label: a glyph a line's height, or larger beside two lines. */
const CHIP_ICON = { line: 1.15, lines: 1.45 };

/**
 * Advance widths of a sans-serif face, in ems, by character class — enough to size a box to its text
 * without a page to measure in.
 *
 * Estimated rather than measured because a layout runs where there is no page (the engine is
 * framework-free, and a test or a server lays out too) and because every place that reads a chip's
 * box — the layout keeping chips apart, picking, the line that ends on its edge, the painter — must
 * read the same number. Generous by a few percent, since a box a little wide reads as padding and one
 * a little narrow cuts the last letter.
 */
const NARROW = new Set([..."iljtfrI.,:;!|' "]);
const WIDE = new Set([...'mwMW@%']);
export function textWidth(text: string, size: number, weight = 400): number {
  let ems = 0;
  for (const ch of text) {
    if (NARROW.has(ch)) ems += ch === ' ' ? 0.27 : 0.3;
    else if (WIDE.has(ch)) ems += 0.86;
    else if (ch >= '0' && ch <= '9') ems += 0.57;
    else if (ch >= 'A' && ch <= 'Z') ems += 0.66;
    else if (ch.charCodeAt(0) > 0x2000) ems += 0.6;
    else ems += 0.55;
  }
  return ems * size * (weight >= 600 ? 1.17 : 1.1);
}

/**
 * Two letters for a name, as an avatar draws them: the first letters of its first two words ("Maya
 * Okafor" → "MO"), or a one-word name's first two ("Mara" → "MA").
 */
export function initialsOf(label: string): string {
  const words = label.split(/\s+/).filter(Boolean);
  if (words.length === 1) return [...words[0]].slice(0, 2).join('').toUpperCase();
  return words
    .slice(0, 2)
    .map((word) => [...word][0].toUpperCase())
    .join('');
}

/** Turn a node plus its resolved style into a drawing instruction. */
/** A card readable at one glance without dominating the canvas. */
const DEFAULT_CARD = { width: 160, height: 120 };

/** Below this a card is a speck with no content visible and no corner big enough to grab. */
const MIN_CARD = 40;

const CARD_SHAPES: readonly CardShape[] = ['note', 'square', 'round', 'triangle', 'diamond', 'pentagon', 'hexagon'];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function nodeVisual(node: GraphNode, style: NodeStyle, metrics: MetricValues): NodeVisual {
  const visual: NodeVisual = {
    shape: style.shape ?? DEFAULT_NODE.shape,
    size: resolveNumber(style.size, node, metrics, DEFAULT_NODE.size),
    color: resolveColor(style.color, node, metrics, DEFAULT_NODE.color),
    label: node.label ?? node.type,
    // Only where a rule chose one — see `DEFAULT_NODE`.
    ...(style.labelColor !== undefined ? { labelColor: style.labelColor } : {}),
    labelSize: style.labelSize ?? DEFAULT_NODE.labelSize,
    // Scaling by default: the intuition people arrive with is a canvas, where zooming magnifies the
    // whole drawing. Constant-size text is the specialist choice, so it is the one you ask for.
    scaleLabelWithZoom: style.scaleLabelWithZoom ?? true,
  };
  if (visual.shape === 'card') {
    visual.width = Math.max(MIN_CARD, resolveNumber(style.width, node, metrics, DEFAULT_CARD.width));
    // Proportional rather than fixed, so widening a card keeps its shape instead of turning it into
    // a letterbox.
    visual.height = Math.max(MIN_CARD, resolveNumber(style.height, node, metrics, Math.round(visual.width * 0.75)));
    visual.cardShape = resolveText(style.cardShape, node, CARD_SHAPES, 'note');
    // Clamped rather than trusted: this comes off a record, and a zero or a negative would render a
    // card whose content is invisible or inside out, with nothing on screen to undo it by.
    visual.contentScale = clamp(resolveNumber(style.contentScale, node, metrics, 1), 0.25, 4);
    // `size` is the hit radius everywhere else in the system; for a card it is half the box, so
    // picking covers the card rather than a dot in the middle of it.
    visual.size = Math.max(visual.width, visual.height) / 2;
    // Only on a card — a dot has nowhere to put content, and passing the name through anyway would
    // have a renderer looking up a component it has no room to draw.
    if (style.content !== undefined) visual.content = style.content;
    if (style.contentMinZoom !== undefined) visual.contentMinZoom = style.contentMinZoom;
    if (style.badge) visual.badge = style.badge;
  }
  if (visual.shape === 'chip') {
    // A chip's `size` is half its height, as a box's is; its width is its label's.
    const size = resolveNumber(style.size, node, metrics, CHIP.size);
    const labelSize = style.labelSize ?? CHIP.labelSize;
    visual.size = size;
    visual.labelSize = labelSize;
    const height = size * 2;
    const label = visual.label ?? '';
    if (style.lead) visual.lead = style.lead;
    if (style.lead === 'initials') visual.initials = resolveName(style.initials, node) ?? initialsOf(label);
    if (style.lead === 'mark') visual.mark = resolveName(style.mark, node) ?? 'ring';
    if (style.fill === 'solid' || style.fill === 'surface') visual.fill = style.fill;
    const weight = style.labelWeight ?? (style.fill === 'solid' ? 600 : 400);
    if (style.labelWeight) visual.labelWeight = style.labelWeight;
    if (style.accent === 'edge') visual.accent = 'edge';
    if (style.radius !== undefined) visual.radius = style.radius;
    const people = isFieldRef(style.avatars) ? readField(node, style.avatars.from) : style.avatars;
    const avatars = (Array.isArray(people) ? people : typeof people === 'string' && people ? [people] : [])
      .filter((p): p is string => typeof p === 'string' && p.length > 0)
      .map((p) => p.trim().charAt(0).toUpperCase());
    if (avatars.length) visual.avatars = avatars;
    const lead =
      style.lead === 'initials'
        ? height + 2
        : style.lead === 'dot'
          ? CHIP.dotPad
          : style.lead === 'mark'
            ? CHIP.markPad
            : style.lead === 'icon'
              ? // The padding, the glyph, and the room after it.
                CHIP.pad +
                (style.detail === undefined ? labelSize * CHIP_ICON.line + 5 : labelSize * CHIP_ICON.lines + 10)
              : CHIP.pad;
    const detail = resolveName(style.detail, node);
    if (detail) visual.detail = detail;
    const meta = resolveCaption(style.meta, node);
    if (meta) visual.meta = meta;
    const trailing = resolveCaption(style.trailing, node);
    if (trailing) visual.trailing = trailing;
    const line = textWidth(label, labelSize, weight) + (meta ? 5 + textWidth(meta, labelSize - 1) : 0);
    // Discs 14 across, each overlapping the last by 4, then a gap before the text.
    const discs = avatars.length ? avatars.length * 10 + 4 + 5 : 0;
    const text = Math.max(line, detail || discs ? discs + textWidth(detail ?? '', labelSize - 1) : 0);
    const edge = style.accent === 'edge' ? 3 : 0;
    // `width` is a least width for a chip: cards in one column read as a set when they match.
    const least = style.width === undefined ? 0 : resolveNumber(style.width, node, metrics, 0);
    visual.width = Math.max(least, Math.ceil(edge + lead + text + CHIP.pad + (trailing ? 20 : 0)));
    visual.height = height;
  }
  if (style.z !== undefined) {
    // Only when it says something: an absent `z` and a zero are the same order, and leaving the field
    // off keeps every graph that never stacks anything drawing exactly as it did.
    const z = Math.round(resolveNumber(style.z, node, metrics, 0));
    if (z) visual.z = z;
  }
  if (style.borderColor !== undefined) visual.borderColor = style.borderColor;
  if (style.borderWidth !== undefined) visual.borderWidth = style.borderWidth;
  if (style.ring !== undefined && visual.shape === 'circle') {
    visual.ring = style.ring;
    visual.ringWidth = style.ringWidth ?? 2;
  }
  if (style.borderStyle !== undefined) visual.borderStyle = style.borderStyle;
  if (style.opacity !== undefined) visual.opacity = style.opacity;
  if (style.icon !== undefined) {
    const icon = resolveName(style.icon, node);
    if (icon) visual.icon = icon;
  }
  if (style.iconColor !== undefined) visual.iconColor = style.iconColor;
  if (style.image !== undefined) visual.image = style.image;
  if (style.passive) visual.passive = true;
  if (style.labelAlign === 'center') visual.labelAlign = 'center';
  if (style.fade === false) visual.fade = false;

  // A placeholder must look like one. Without this an unsynced relation target is indistinguishable
  // from a real node with a short name, which is the difference between "not here yet" and "empty".
  if (node.unresolved) {
    visual.opacity = visual.opacity ?? 0.45;
    visual.borderWidth = visual.borderWidth ?? 1;
    visual.borderColor = visual.borderColor ?? 'border-strong';
  }
  return visual;
}

const DEFAULT_EDGE = { width: 1.5, color: 'neutral-300' };

export interface EdgeVisual {
  width: number;
  color: string;
  opacity?: number;
  curve: EdgeCurve;
  arrow: 'none' | 'target' | 'both';
  dashed?: boolean;
  /** See `EdgeStyle.dotted`. */
  dotted?: boolean;
  /** False keeps stroke width constant on screen. See `EdgeStyle.scaleWithZoom`. */
  scaleWithZoom: boolean;
  label?: string;
  labelColor?: string;
  /** See `EdgeStyle.labelPlate`. */
  labelPlate?: boolean;
}

export function edgeVisual(edge: GraphEdge, style: EdgeStyle, metrics: MetricValues): EdgeVisual {
  // A bundle stands for many edges, so it says so in its weight rather than pretending to be one
  // relationship — the honesty a collapsed view depends on.
  const weightBoost = edge.weight && edge.weight > 1 ? Math.min(4, 1 + Math.log2(edge.weight)) : 1;
  const visual: EdgeVisual = {
    width: resolveNumber(style.width, edge, metrics, DEFAULT_EDGE.width) * weightBoost,
    color: resolveColor(style.color, edge, metrics, DEFAULT_EDGE.color),
    curve: normaliseCurve(style.curve),
    arrow: style.arrow ?? 'target',
    scaleWithZoom: style.scaleWithZoom ?? true,
  };
  if (style.opacity !== undefined) visual.opacity = style.opacity;
  if (style.dashed !== undefined) visual.dashed = style.dashed;
  if (style.dotted) visual.dotted = true;
  if (style.showLabel) visual.label = edge.label ?? edge.type;
  if (style.labelColor !== undefined) visual.labelColor = style.labelColor;
  if (style.labelPlate) visual.labelPlate = true;
  return visual;
}

/**
 * One node's geometry part-way between two resolutions of the style rules.
 *
 * This is the whole of shape morphing, and it is here rather than in the renderer for the reason
 * {@link nodeVisual} exists at all: a card's silhouette is read by six things — the clip, the content
 * inset, the two text-flow floats, the selection ring and the edge attach point — and three of those
 * live on the picking side rather than the painting side. A blend done in CSS would move the drawing and
 * leave the geometry behind, which is the drift this file's one-function rule was written to prevent.
 *
 * What is blended is what a reader can see changing continuously: the box, the silhouette, the content's
 * scale, a mark's radius. What is not is everything discrete — the colour, the label, the content
 * component, the stacking order — which takes the destination's answer immediately. A colour crossfade
 * would be a second animation nobody asked for, and a half-resolved content component is not a thing.
 *
 * Shapes only morph within `card`. A card becoming a dot is a change of *kind* — a box against a radius,
 * content against a caption — and there is no half-way house worth drawing, so it switches.
 */
export function blendVisual(from: NodeVisual, to: NodeVisual, t: number): NodeVisual {
  const at = Math.min(1, Math.max(0, t));
  if (at >= 1 || from.shape !== to.shape) return to;
  const lerp = (a: number | undefined, b: number | undefined, fallback: number): number =>
    (a ?? fallback) + ((b ?? fallback) - (a ?? fallback)) * at;

  const blended: NodeVisual = { ...to, size: lerp(from.size, to.size, to.size) };
  if (to.shape !== 'card') return blended;

  blended.width = lerp(from.width, to.width, to.width ?? DEFAULT_CARD.width);
  blended.height = lerp(from.height, to.height, to.height ?? DEFAULT_CARD.height);
  blended.contentScale = lerp(from.contentScale, to.contentScale, 1);

  /*
    The silhouette, and only where the two shapes differ.

    Same shape, different size is the ordinary case — every card on the workshop's canvas becomes a note
    in the tree, and most of them already were one — and it must not pay for a polygon it does not need,
    nor hand the renderer a `morph` that would switch a note off its own corner radius for no reason.
  */
  const fromShape = from.cardShape ?? 'note';
  const toShape = to.cardShape ?? 'note';
  /*
    A card caught mid-morph is neither of its two shapes: it starts from the outline on screen, not the one
    its name says (a blended visual takes the destination's `cardShape`). Which is also why equal names are
    not enough to skip — a switch reversed half-way has both names equal and a card still half of another.
  */
  if (!from.morph && fromShape === toShape) return blended;
  const carried = from.morph?.samples;
  const blend = carried
    ? resampleBlend(carried, morphOutline(toShape), at)
    : sampledBlend(morphOutline(fromShape), morphOutline(toShape), at);

  blended.morph = { outline: blend.outline, samples: blend.samples, from: fromShape, at };
  return blended;
}
