/**
 * The Social DNA seed — a space's flows, models and templates as one graph.
 *
 * Where the vocabulary seed draws what a space has defined as trees that open, this draws how three of
 * those kinds depend on each other, all at once: a flow and the models whose records go through it, a
 * model and the models it refers to, a template and the models it draws.
 *
 * The three lists are given, not discovered — a flow is a store's read and a template is not in the
 * dataset at all — while a model's fields are read from `context.models`, as the schema expanders do.
 * Every line comes from something the data says: a flow's entities, a relation's target, what a
 * template declares it draws. Nothing is drawn for what is not declared.
 *
 * The models listed are drawn in full. A model that is only linked to — one a flow or a template names,
 * or a listed model's relation points at, without being listed itself — is drawn as a reference: its
 * name and icon, marked `data.builtIn`, with no fields and no lines of its own. A model nothing links
 * to is not drawn.
 *
 * Where the lists come from several bundles, a flow or model says its `bundle`: its card names it, and a line
 * between what two different bundles brought is marked `data.across`, so a style rule can draw it apart.
 *
 * Each node says its band (`data.band`, for the `bands` layout), its box (`data.width`, `data.height`)
 * and its rows (`data.rows`, JSON of {@link SocialDnaRow}), for the host's `definition` node content.
 */
import type { EntityShape, GraphEdge, GraphNode, SeedSource } from '@we/graph-protocol';
import { clusterAddress } from '@we/graph-protocol';

import { edgeId } from './nodes';

export const DNA_FLOW_TYPE = 'dna-flow';
export const DNA_MODEL_TYPE = 'dna-model';
export const DNA_TEMPLATE_TYPE = 'dna-template';
/** The card at the end of a band that stands for "make a new one". */
export const DNA_ADD_TYPE = 'dna-add';

export type SocialDnaBand = 'flows' | 'models' | 'templates';

interface FieldRow {
  field: string;
  badge?: string;
  driven?: boolean;
}
interface Step {
  label: string;
  final?: boolean;
  next?: boolean;
}

/** One line of a card: a model's field, how many fields it leaves out, or a flow's steps. */
export type SocialDnaRow = FieldRow | { more: number } | { steps: Step[] };

export interface SocialDnaSeedOptions {
  flows?: {
    name: string;
    label?: string;
    /** The models whose records go through it. */
    entities?: string[];
    steps?: { name: string; label: string; final?: boolean }[];
    moves?: { from: string; to: string }[];
    /** The field of those models its moves write, where they write one. */
    field?: string;
    /** The bundle it comes from, where the graph shows several: a line to a model of another is drawn across. */
    bundle?: string;
  }[];
  /** The models to draw in full. */
  models?: { name: string; label?: string; icon?: string; version?: number; bundle?: string }[];
  templates?: { id: string; name: string; icon?: string; renders?: string[] }[];
  /** What to call, and draw beside, a model that is here only because something links to it. */
  known?: { name: string; label?: string; icon?: string }[];
  /** Bands that end in an "add" card, and what each says. */
  add?: Partial<Record<SocialDnaBand, string>>;
  /** What a model's card says it is, in the app's own words: "record type" unless given. */
  modelNote?: string;
}

/** The model every model builds on, whose fields no card repeats. */
const BASE_MODEL = 'WeNode';

const CARD_WIDTH = 240;
const REFERENCE_WIDTH = 170;
const ADD_WIDTH = 140;
/** A card's padding and its icon, name and note. */
const HEADER = 68;
const ROW = 26;
const PADDING = 12;
/** How many fields a card lists before it says how many more there are. */
const MAX_ROWS = 8;

const FLOW_MIN_WIDTH = 240;
const FLOW_MAX_WIDTH = 480;
/**
 * A line of step pills, and what a pill takes: per character, its padding, and the arrow after it. Each is
 * a little over what is drawn, because a card sized short of its pills cuts the last line of them off.
 */
const PILL_ROW = 34;
const PILL_CHAR = 8.5;
const PILL_PADDING = 26;
const PILL_ARROW = 24;
const PILL_GAP = 6;
/** Room between a card's edges and its pills, both sides together. */
const PILL_INSET = 28;

/** How wide a flow's card is, and how many lines its pills wrap onto at that width. */
function pillBox(steps: Step[]): { width: number; lines: number } {
  const widths = steps.map((s) => s.label.length * PILL_CHAR + PILL_PADDING + (s.next ? PILL_ARROW : 0));
  const whole = widths.reduce((sum, wide) => sum + wide + PILL_GAP, PILL_INSET);
  const width = Math.ceil(Math.min(FLOW_MAX_WIDTH, Math.max(FLOW_MIN_WIDTH, whole)));
  let lines = 0;
  let used = Infinity;
  for (const wide of widths) {
    if (used + PILL_GAP + wide > width - PILL_INSET) {
      lines += 1;
      used = wide;
    } else used += PILL_GAP + wide;
  }
  return { width, lines };
}

/** A relation's target and how many, as a field's badge says it. */
function relationBadge(relation: EntityShape['relations'][number]): string {
  const target = relation.target || 'anything';
  return relation.cardinality === 'many' ? `[${target}]` : `→ ${target}`;
}

/** The fields a card lists: those with something to say about them first, in the order declared. */
function capped(rows: FieldRow[]): SocialDnaRow[] {
  if (rows.length <= MAX_ROWS) return rows;
  const kept = new Set([...rows.filter((r) => r.badge), ...rows.filter((r) => !r.badge)].slice(0, MAX_ROWS));
  return [...rows.filter((r) => kept.has(r)), { more: rows.length - MAX_ROWS }];
}

export function socialDnaSeed(): SeedSource {
  return {
    id: 'social-dna',
    description: "Draws a space's flows, models and templates, and how each depends on the others.",
    // eslint-disable-next-line @typescript-eslint/require-await -- A seed answers with a promise; everything here is given.
    async seed(rawOptions, context) {
      const options = (rawOptions ?? {}) as SocialDnaSeedOptions;
      const shapes = new Map(context.models(context.defaultDataset() ?? '').map((shape) => [shape.name, shape]));
      const base = shapes.get(BASE_MODEL);
      const inherited = new Set([...(base?.properties ?? []), ...(base?.relations ?? [])].map((f) => f.name));
      const flows = options.flows ?? [];
      const templates = options.templates ?? [];

      const own = new Map((options.models ?? []).map((model) => [model.name, model]));
      // A reverse relation reads a link the other model's card already shows.
      const relationsOf = (name: string) =>
        (shapes.get(name)?.relations ?? []).filter((r) => !r.reverse && !inherited.has(r.name));

      const references = new Map<string, { name: string; label?: string; icon?: string }>();
      const refer = (name: string): boolean => {
        if (own.has(name) || references.has(name)) return true;
        const known = options.known?.find((model) => model.name === name);
        if (!known && !shapes.has(name)) return false;
        references.set(name, known ?? { name });
        return true;
      };
      for (const name of [...flows.flatMap((f) => f.entities ?? []), ...templates.flatMap((t) => t.renders ?? [])]) {
        if (!refer(name)) context.warn(`no model named "${name}" in this space`);
      }
      // A relation that names no target, or one nothing knows, says so on its card and links to nothing.
      for (const name of own.keys()) for (const relation of relationsOf(name)) refer(relation.target);

      const drawn = (name: string) => own.get(name) ?? references.get(name);
      const labelOf = (name: string) => drawn(name)?.label ?? name;

      const nodes: GraphNode[] = [];
      const edges: GraphEdge[] = [];
      const idOf = (type: string, name: string) => clusterAddress(type, name);
      const addNode = (
        type: string,
        band: SocialDnaBand,
        name: string,
        label: string,
        data: {
          icon: string;
          note?: string;
          rows?: SocialDnaRow[];
          placeholder?: boolean;
          builtIn?: boolean;
          width: number;
          height: number;
        },
      ) => {
        const { rows, ...rest } = data;
        nodes.push({
          id: idOf(type, name),
          kind: 'cluster',
          type,
          label,
          data: { band, name, ...rest, ...(rows?.length ? { rows: JSON.stringify(rows) } : {}) },
          leaf: true,
          source: 'social-dna',
        });
      };
      // A line is `across` when it joins what two different bundles brought, drawn so the links between bundles show.
      const addEdge = (source: string, type: string, target: string, label?: string, across = false) => {
        edges.push({
          id: edgeId(source, type, target),
          source,
          target,
          type,
          ...(label ? { label } : {}),
          ...(across ? { data: { across: true } } : {}),
        });
      };
      const apart = (a?: string, b?: string) => !!a && !!b && a !== b;
      const noteWith = (note: string, bundle?: string) => (bundle ? `${note} · ${bundle}` : note);

      for (const flow of flows) {
        const moves = flow.moves ?? [];
        const declared = flow.steps ?? [];
        const steps: Step[] = declared.map((step, index) => ({
          label: step.label,
          ...(step.final ? { final: true } : {}),
          // An arrow only where there is a move to the step beside it: a branch is not a line.
          ...(moves.some((m) => m.from === step.name && m.to === declared[index + 1]?.name) ? { next: true } : {}),
        }));
        const box = pillBox(steps);
        addNode(DNA_FLOW_TYPE, 'flows', flow.name, flow.label ?? flow.name, {
          icon: 'flow-arrow',
          note: noteWith(`${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`, flow.bundle),
          rows: steps.length ? [{ steps }] : [],
          width: box.width,
          height: HEADER + (steps.length ? box.lines * PILL_ROW + PADDING : 0),
        });
        for (const entity of flow.entities ?? []) {
          if (!drawn(entity)) continue;
          addEdge(
            idOf(DNA_FLOW_TYPE, flow.name),
            flow.field ? 'changes' : 'applies',
            idOf(DNA_MODEL_TYPE, entity),
            flow.field ? `${labelOf(entity)}.${flow.field}` : undefined,
            apart(flow.bundle, own.get(entity)?.bundle),
          );
        }
      }

      for (const [name, model] of own) {
        const shape = shapes.get(name);
        const driven = new Set(flows.filter((f) => f.field && f.entities?.includes(name)).map((f) => f.field));
        const relations = relationsOf(name);
        const rows: FieldRow[] = [
          ...(shape?.properties ?? [])
            .filter((p) => !inherited.has(p.name))
            .map((p) => ({ field: p.name, ...(driven.has(p.name) ? { badge: 'flow', driven: true } : {}) })),
          ...relations.map((r) => ({ field: r.name, badge: relationBadge(r) })),
        ];
        const listed = capped(rows);
        addNode(DNA_MODEL_TYPE, 'models', name, labelOf(name), {
          icon: model.icon || 'cube',
          note: noteWith(options.modelNote || 'record type', model.bundle),
          rows: listed,
          width: CARD_WIDTH,
          height: HEADER + (listed.length ? listed.length * ROW + PADDING : 0),
        });

        // One line for each model referred to, named by the fields that refer to it.
        const targets = new Map<string, string[]>();
        for (const relation of relations) {
          // A model referring to itself is said on its card; a line from a card to itself draws as nothing.
          if (relation.target === name || !drawn(relation.target)) continue;
          targets.set(relation.target, [...(targets.get(relation.target) ?? []), relation.name]);
        }
        for (const [target, fields] of targets) {
          addEdge(
            idOf(DNA_MODEL_TYPE, name),
            'refers',
            idOf(DNA_MODEL_TYPE, target),
            fields.join(', '),
            apart(model.bundle, own.get(target)?.bundle),
          );
        }
      }

      for (const [name, model] of references) {
        addNode(DNA_MODEL_TYPE, 'models', name, labelOf(name), {
          icon: model.icon ?? 'cube',
          note: 'built-in',
          builtIn: true,
          width: REFERENCE_WIDTH,
          height: HEADER,
        });
      }

      for (const template of templates) {
        const renders = (template.renders ?? []).filter(drawn);
        addNode(DNA_TEMPLATE_TYPE, 'templates', template.id, template.name, {
          icon: template.icon || 'layout',
          ...(renders.length ? { note: `renders ${renders.map(labelOf).join(', ')}` } : {}),
          width: CARD_WIDTH,
          height: HEADER,
        });
        for (const name of renders)
          addEdge(idOf(DNA_TEMPLATE_TYPE, template.id), 'renders', idOf(DNA_MODEL_TYPE, name));
      }

      for (const [band, label] of Object.entries(options.add ?? {})) {
        addNode(DNA_ADD_TYPE, band as SocialDnaBand, band, label, {
          icon: 'plus',
          placeholder: true,
          width: ADD_WIDTH,
          height: HEADER,
        });
      }

      return { nodes, edges, total: nodes.length };
    },
  };
}
