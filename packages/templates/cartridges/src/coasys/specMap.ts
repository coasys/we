import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { CARD_EXAMPLES, SPEC_EXAMPLES, type SpecExample } from './specExamples.ts';
import { SPEC_FAMILIES } from './specFamilies.ts';
import {
  CHANGES,
  PROPOSED_ARRANGEMENT,
  PROPOSED_CARDS,
  PROPOSED_LINES,
  type ProposedGroup,
  type ProposedLine,
} from './specProposal.ts';
import { type TopicBlock, TOPICS } from './specTopics.ts';

/**
 * The spec family, as a map of the structure we propose (`specProposal.ts`): a neutral core both WE and
 * AD4M implement, shared specs an implementation may claim, and each project's own ring down to the
 * contracts other code implements. Each spec a card, and a line from one to another where it builds on
 * or implements it. Pressing a card opens what it covers beside the map, with what would change to get
 * there, and what it builds on and implements, each a press away.
 *
 * A card that is a spec today takes its title, link and examples from its family's own `family.json`
 * (see `specFamilies.ts`), which tests hold to the specs' prose. Laid out here, not there: where a card
 * stands is this page's choice, not a fact about the spec.
 *
 * - Laid out as `PROPOSED_ARRANGEMENT` says: bands top down, a box per group, each card as near as its
 *   row allows to over what it leans on, so every line points up.
 * - The lines are faint until a card is pressed, when its own lines come forward and every card outside
 *   its neighbourhood fades. A line can be pressed too, and the panel says what it means.
 * - Above the map, a button for each topic (`specTopics.ts`): a question about the family as a whole,
 *   whose document opens in the same panel and keeps whole the cards it is about.
 */

export interface FamilySpec {
  id: string;
  title: string;
  layer: string;
  file: string;
  status?: string;
  summary: string;
  buildsOn: string[];
  /** What it takes from each spec it builds on, by id. */
  takes?: Partial<Record<string, string>>;
  reuses: string[];
  /** Specs of another family this one covers some of the same ground as, by `family:id`. */
  overlaps?: { spec: string; note: string }[];
}

export interface SpecFamily {
  /** Short, and part of every key the map makes: `we:records`. */
  id: string;
  label: string;
  /** What a spec's `file` is relative to, for a link a reader can follow. */
  href: string;
  description?: string;
  layers: { id: string; label: string; description: string }[];
  specs: FamilySpec[];
  standards: { id: string; title: string; urls: string[] }[];
}

interface Ref {
  key: string;
  title: string;
  note?: string;
}

/** What the panel shows about one card, line or topic. */
interface Entry {
  key: string;
  kind: 'spec' | 'link' | 'topic';
  title: string;
  /** The family and the layer, as a line above the title. */
  context: string;
  status: string;
  summary: string;
  url: string;
  buildsOn: Ref[];
  usedBy: Ref[];
  /** For a line: its two ends, the one that builds on first. */
  ends: Ref[];
  examples: SpecExample[];
  /** What would change, and why. */
  why: string;
  /** One of WE's own cards: what carries it out with each backend. */
  backends: string;
  /** What implements it, named rather than drawn. */
  instances: string;
  /** A contract's parts, named rather than drawn. */
  parts: string;
  implements: Ref[];
  implementedBy: Ref[];
  /** A topic's document: prose and code, in order. */
  blocks: TopicBlock[];
}

/** A card's size, and the room each takes in a row and a column. */
/**
 * One line of label (15px at 1.4) inside a card's padding and a draft's 1px border. Any shorter and the
 * line overflows by a pixel, which the renderer marks with its fade.
 */
const CARD = { width: 220, height: 48 };
const COLUMN = 260;
const ROW = 110;
/** Room at the top of a group's box for its name, above its first row of cards. */
const HEADING = { room: 56 };
/** How far a group's box reaches past its cards, at the sides and the bottom. */
const BOX_PAD = 20;
/** Cards to a row at most, in every box, so every box is as wide as the others. */
const PER_ROW = 3;
const COLUMN_WIDTH = PER_ROW * COLUMN - (COLUMN - CARD.width);
/** Room between two columns side by side. */
const COLUMN_GAP = 200;
/** Room between two bands, one under the other. */
const BAND_GAP = 60;

/**
 * Each spec's icon, by key: a Phosphor name. This page's choice, like where a card stands, so it is
 * here rather than in a family's data.
 */
const ICONS: Record<string, string> = {
  'we:records': 'database',
  'we:query': 'magnifying-glass',
  'we:operations': 'lightning',
  'we:bridges': 'bridge',
  'we:workflows': 'flow-arrow',
  'we:policy': 'shield-check',
  'we:template': 'layout',
  'we:host-contracts': 'handshake',
  'we:host-functions': 'function',
  'coasys:01': 'identification-card',
  'coasys:02': 'package',
  'coasys:03': 'key',
  'coasys:04': 'lock-key',
  'coasys:05': 'fingerprint',
  'coasys:06': 'graph',
  'coasys:07': 'shapes',
  'coasys:08': 'link',
  'coasys:09': 'broadcast',
  'coasys:10': 'share-network',
  'coasys:11': 'signature',
};

const specKey = (family: string, id: string) => `${family}:${id}`;

/**
 * Every spec each spec of a family reaches by building on, directly or through others. A walk of its
 * own from each spec: a family's dependencies can form a cycle, and a shared memo would keep the half
 * answer a spec has while the walk is still inside that cycle. A family has a dozen specs.
 */
function reach(family: SpecFamily): Map<string, Set<string>> {
  const byId = new Map(family.specs.map((spec) => [spec.id, spec]));
  const out = new Map<string, Set<string>>();
  for (const spec of family.specs) {
    const all = new Set<string>();
    const next = [...spec.buildsOn];
    while (next.length) {
      const id = next.pop()!;
      if (all.has(id)) continue;
      all.add(id);
      next.push(...(byId.get(id)?.buildsOn ?? []));
    }
    out.set(spec.id, all);
  }
  return out;
}

/**
 * The lines a family's specs keep: each `buildsOn` but those another path already says.
 *
 * Tested one at a time against the lines still kept, not the family as written. Two lines can each
 * be implied only by a path through the other (a cycle whose members both build on `01`), and judged
 * against the whole family both would go, leaving the cycle no line to `01` at all.
 *
 * A path through another member of the same cycle as the line's end does not count. Every member of
 * a cycle reaches every other, so a spec built on the cycle would keep a line to only one of them.
 */
export function keptLines(family: Pick<SpecFamily, 'specs'>): Map<string, string[]> {
  const reached = reach(family as SpecFamily);
  const cyclic = (a: string, b: string) => !!reached.get(a)?.has(b) && !!reached.get(b)?.has(a);
  const kept = new Map(family.specs.map((spec) => [spec.id, [...spec.buildsOn]]));
  // Whether `to` is reached from `from` over the kept lines, leaving out `from`'s own line to `to`'s
  // owner being tested (`skip`).
  const reaches = (from: string, to: string, skip: [string, string]) => {
    const seen = new Set<string>();
    const next = [from];
    while (next.length) {
      const at = next.pop()!;
      if (at === to) return true;
      if (seen.has(at)) continue;
      seen.add(at);
      for (const id of kept.get(at) ?? []) if (!(at === skip[0] && id === skip[1])) next.push(id);
    }
    return false;
  };
  for (const spec of family.specs)
    for (const id of spec.buildsOn) {
      const own = kept.get(spec.id)!;
      const others = own.filter((other) => other !== id && !cyclic(other, id));
      if (others.some((other) => reaches(other, id, [spec.id, id])))
        kept.set(
          spec.id,
          own.filter((other) => other !== id),
        );
    }
  return kept;
}

/** An entry with nothing in it yet. */
const blank = (key: string, kind: Entry['kind']): Entry => ({
  key,
  kind,
  title: '',
  context: '',
  status: '',
  summary: '',
  url: '',
  buildsOn: [],
  usedBy: [],
  ends: [],
  examples: [],
  why: '',
  backends: '',
  instances: '',
  parts: '',
  implements: [],
  implementedBy: [],
  blocks: [],
});

/**
 * Each card's neighbourhood, as text the style rules can search: its own key, the cards its lines
 * reach, and those lines' keys, each between bars (`|we:query|we:records|builds-on:we:query>we:records|`).
 * A card stays at full strength while the selection is in it, so pressing a card keeps that card and
 * its neighbours, and pressing a line keeps its two ends. The rules match a field's text, not a list.
 */
function withNeighbourhoods<T extends { nodes: Record<string, unknown>[]; edges: Record<string, unknown>[] }>(
  map: T,
): T {
  const near = new Map<string, Set<string>>();
  const add = (id: string, key: string) => near.set(id, (near.get(id) ?? new Set([id])).add(key));
  for (const edge of map.edges) {
    const source = String(edge.source);
    const target = String(edge.target);
    const line = (edge.data as { key?: string } | undefined)?.key;
    add(source, target);
    add(target, source);
    if (line) {
      add(source, line);
      add(target, line);
    }
  }
  for (const node of map.nodes) {
    if (node.type === 'group') continue;
    const id = String(node.id);
    const keys = near.get(id) ?? new Set([id]);
    node.data = { ...(node.data as object), near: `|${[...keys].join('|')}|` };
  }
  return map;
}

/** Each spec of each family, by key (`we:records`): what a card that is that spec today takes from it. */
function specsByKey(families: SpecFamily[]) {
  const out = new Map<string, { title: string; url: string; examples: SpecExample[] }>();
  for (const family of families)
    for (const spec of family.specs) {
      const key = specKey(family.id, spec.id);
      out.set(key, { title: spec.title, url: family.href + spec.file, examples: SPEC_EXAMPLES[key] ?? [] });
    }
  return out;
}

/** How each kind of line reads, between its two ends, and as the line above a pressed one's title. */
const LINE_WORDS: Record<ProposedLine['kind'], { verb: string; context: string }> = {
  'builds-on': { verb: 'builds on', context: 'Builds on' },
  implements: { verb: 'implements', context: 'Implements' },
  uses: { verb: 'uses', context: 'Uses' },
};

/** Each box's cards' colour, by what the box holds. */
const TONE_FAMILY: Record<ProposedGroup['tone'], string> = {
  neutral: 'neutral',
  we: 'we',
  ad4m: 'coasys',
};

/**
 * The map, from `specProposal.ts`: bands top down, a box per group, each card as near as its row allows
 * to over what it leans on. A Coasys chapter the proposal does not name is drawn in AD4M's ring as it
 * is today, with its family's lines between chapters.
 */
function build(families: SpecFamily[]) {
  const nodes: Record<string, unknown>[] = [];
  const edges: Record<string, unknown>[] = [];
  const entries = new Map<string, Entry>();
  const specs = specsByKey(families);
  const cards = new Map(PROPOSED_CARDS.map((card) => [card.key, card]));
  const familyById = new Map(families.map((family) => [family.id, family]));
  const lines: ProposedLine[] = [...PROPOSED_LINES];
  const ref = (key: string): Ref => ({ key, title: entries.get(key)?.title ?? key });

  // A family's specs the proposal does not name, each a card as it is, and the family's own lines
  // between them. The group's rows say where each stands.
  for (const group of PROPOSED_ARRANGEMENT.flat()) {
    const family = familyById.get(group.family ?? '');
    if (!family) continue;
    const kept = keptLines(family);
    for (const spec of family.specs) {
      const key = `p:${specKey(family.id, spec.id)}`;
      if (!cards.has(key))
        cards.set(key, {
          key,
          today: specKey(family.id, spec.id),
          kind: 'spec',
          change: 'unchanged',
          role: spec.summary,
        });
      for (const id of spec.buildsOn) {
        if (!kept.get(spec.id)?.includes(id)) continue;
        lines.push({
          from: key,
          to: `p:${specKey(family.id, id)}`,
          kind: 'builds-on',
          note: spec.takes?.[id] ?? '',
        });
      }
    }
  }

  const leansOn = (key: string) => lines.filter((line) => line.from === key && line.kind !== 'uses').map((l) => l.to);
  const x = new Map<string, number>();
  const widest = Math.max(...PROPOSED_ARRANGEMENT.map((band) => band.length));
  const width = widest * COLUMN_WIDTH + (widest - 1) * COLUMN_GAP;
  let top = 0;
  for (const band of PROPOSED_ARRANGEMENT) {
    const bandWidth = band.length * COLUMN_WIDTH + (band.length - 1) * COLUMN_GAP;
    let bottom = top;
    band.forEach((group, c) => {
      const left = (width - bandWidth) / 2 + c * (COLUMN_WIDTH + COLUMN_GAP);
      const boxTop = top;
      let y = top + HEADING.room;
      for (const row of group.rows) {
        const want = (key: string) => {
          const above = leansOn(key)
            .map((k) => x.get(k))
            .filter((v): v is number => v !== undefined);
          return above.length ? above.reduce((a, b) => a + b, 0) / above.length : undefined;
        };
        const indent = ((PER_ROW - row.length) * COLUMN) / 2;
        row
          .map((key, index) => ({ key, index, want: want(key) }))
          .sort((a, b) => (a.want ?? Infinity) - (b.want ?? Infinity) || a.index - b.index)
          .forEach(({ key }, slot) => {
            const card = cards.get(key);
            if (!card) return;
            const was = card.today ? specs.get(card.today) : undefined;
            const at = left + indent + slot * COLUMN + CARD.width / 2;
            x.set(key, at);
            const title = card.title ?? was?.title ?? key;
            const icon = card.icon ?? (card.today ? ICONS[card.today] : undefined);
            nodes.push({
              id: key,
              type: card.kind,
              label: title,
              data: {
                key,
                group: group.id,
                family: TONE_FAMILY[group.tone],
                ...(icon ? { icon } : {}),
                changed: card.change !== 'unchanged',
                new: card.change === 'write' || card.change === 'drafting',
                x: at,
                y: y + CARD.height / 2,
              },
            });
            entries.set(key, {
              ...blank(key, card.kind),
              title,
              context: group.label.split(':')[0],
              status: CHANGES[card.change],
              summary: card.role,
              why: card.why ?? '',
              backends: card.backends ?? '',
              instances: card.instances ?? '',
              parts: card.parts ?? '',
              url: card.url ?? was?.url ?? '',
              examples:
                CARD_EXAMPLES[key] ??
                (card.examplesOf === null
                  ? []
                  : card.examplesOf
                    ? (specs.get(card.examplesOf)?.examples ?? [])
                    : (was?.examples ?? [])),
            });
          });
        y += ROW;
      }
      const boxBottom = y - ROW + CARD.height + BOX_PAD;
      nodes.push({
        id: `p:group:${group.id}`,
        type: 'group',
        label: group.label,
        data: {
          x: left + COLUMN_WIDTH / 2,
          y: (boxTop + boxBottom) / 2,
          w: COLUMN_WIDTH + 2 * BOX_PAD,
          h: boxBottom - boxTop,
        },
      });
      bottom = Math.max(bottom, boxBottom);
    });
    top = bottom + BAND_GAP;
  }

  for (const line of lines) {
    const from = entries.get(line.from);
    const to = entries.get(line.to);
    if (!from || !to) continue;
    const key = `${line.kind}:${line.from}>${line.to}`;
    const words = LINE_WORDS[line.kind];
    edges.push({
      source: line.from,
      target: line.to,
      type: line.kind,
      data: { key, from: line.from, to: line.to },
    });
    entries.set(key, {
      ...blank(key, 'link'),
      title: `${from.title} ${words.verb} ${to.title}`,
      context: words.context,
      summary: line.note || `${from.title} ${words.verb} ${to.title}.`,
      ends: [ref(line.from), ref(line.to)],
    });
    const noted = line.note ? { note: line.note } : {};
    if (line.kind === 'implements') {
      from.implements.push({ ...ref(line.to), ...noted });
      to.implementedBy.push({ ...ref(line.from), ...noted });
    } else {
      from.buildsOn.push({ ...ref(line.to), ...noted });
      to.usedBy.push({ ...ref(line.from), ...noted });
    }
  }

  return { nodes, edges, entries: [...entries.values()] };
}

/**
 * Each topic as an entry the panel opens, and as part of the neighbourhood of every card it is about, so
 * pressing it keeps those cards whole. A line between two of them is the topic's too (`data.topics`).
 */
function withTopics(map: ReturnType<typeof build>) {
  for (const topic of TOPICS) {
    map.entries.push({ ...blank(topic.key, 'topic'), title: topic.title, context: 'Topic', blocks: topic.blocks });
    const about = new Set(topic.about);
    for (const node of map.nodes) {
      const data = node.data as { key?: string; near?: string };
      if (data.key && about.has(data.key)) data.near = `${data.near ?? '|'}${topic.key}|`;
    }
    for (const edge of map.edges) {
      const data = edge.data as { topics?: string };
      if (about.has(String(edge.source)) && about.has(String(edge.target)))
        data.topics = `${data.topics ?? '|'}${topic.key}|`;
    }
  }
  return map;
}

/** What the page draws and shows, built once. Exported for its test. */
export const MAP = withTopics(withNeighbourhoods(build(SPEC_FAMILIES)));

/** The card the panel is about. */
const SEL = `local.entries.filter(e, e.key == local.selected)[0]`;

/** A heading over a list in the panel, and the list as buttons that move the panel to each. */
const refList = (label: string, list: string, withNote = false): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `count(${SEL}.${list}) > 0` },
    then: {
      type: 'Column',
      props: { gap: '200' },
      children: [
        { type: 'we-text', props: { variant: 'overline', color: 'text-muted' }, children: [label] },
        {
          type: withNote ? 'Column' : 'Row',
          props: withNote ? { gap: '200' } : { gap: '200', wrap: true },
          children: [
            {
              type: '$each',
              props: { items: { $: `${SEL}.${list}` }, as: 'ref' },
              children: [
                withNote
                  ? {
                      type: 'Column',
                      props: { gap: '100', ax: 'start' },
                      children: [
                        {
                          type: 'we-button',
                          props: {
                            variant: 'soft',
                            size: 'sm',
                            onClick: { $setLocal: 'selected', value: { $: 'ref.key' } },
                          },
                          children: [{ $: 'ref.title' }],
                        },
                        {
                          type: '$if',
                          props: {
                            condition: { $: 'ref.note' },
                            then: {
                              type: 'we-text',
                              props: { variant: 'footnote', color: 'text-muted' },
                              children: [{ $: 'ref.note' }],
                            },
                          },
                        },
                      ],
                    }
                  : {
                      type: 'we-button',
                      props: {
                        variant: 'soft',
                        size: 'sm',
                        onClick: { $setLocal: 'selected', value: { $: 'ref.key' } },
                      },
                      children: [{ $: 'ref.title' }],
                    },
              ],
            },
          ],
        },
      ],
    },
  },
});

/** The panel's width when it opens, and the narrowest and widest a drag leaves it. */
const PANEL = { width: 520, min: 320, max: 960 };

/**
 * Its left edge, which a drag moves. The handle reports how far it has travelled since the drag began,
 * so the width it started from is kept, and the new one is that less the travel: a drag to the left
 * widens the panel.
 */
const panelEdge: SchemaNode = {
  type: 'we-resize-handle',
  props: {
    orientation: 'vertical',
    /*
      As the dock's edges are: an 8px target laid over the panel's own border rather than beside it,
      so it takes no room from the map and a drag thickens the line already there.
    */
    align: 'start',
    styles: { '--we-resize-handle-thickness': '3px' },
    position: 'absolute',
    top: '0',
    bottom: '0',
    left: '0',
    width: '8px',
    zIndex: 'sticky',
    onResizestart: { $setLocal: 'panelFrom', value: { $: 'local.panelWidth' } },
    onResize: {
      $setLocal: 'panelWidth',
      value: { $: `max(${PANEL.min}, min(${PANEL.max}, local.panelFrom - event.detail.delta))` },
    },
  },
};

const panel: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `local.selected != '' && ${SEL} != null` },
    then: {
      type: 'Row',
      props: { height: '100%', flexShrink: '0', position: 'relative' },
      children: [
        panelEdge,
        {
          type: 'Column',
          props: {
            width: { $: "local.panelWidth + 'px'" },
            height: '100%',
            overflow: 'auto',
            gap: '400',
            p: '500',
            bg: 'surface',
            borderLeft: '1px solid border',
          },
          children: [
            {
              type: 'Row',
              props: { gap: '200', ay: 'start' },
              children: [
                {
                  type: 'Column',
                  props: { gap: '100', flex: '1' },
                  children: [
                    {
                      type: 'we-text',
                      props: { variant: 'overline', color: 'text-muted' },
                      children: [{ $: `${SEL}.context` }],
                    },
                    { type: 'we-text', props: { variant: 'heading-sm' }, children: [{ $: `${SEL}.title` }] },
                  ],
                },
                {
                  type: 'we-button',
                  props: {
                    variant: 'ghost',
                    size: 'sm',
                    square: true,
                    label: 'Close',
                    onClick: { $setLocal: 'selected', value: '' },
                  },
                  children: [{ type: 'we-icon', props: { name: 'x' } }],
                },
              ],
            },
            {
              type: '$if',
              props: {
                condition: { $: `${SEL}.status` },
                then: {
                  type: 'Row',
                  children: [{ type: 'we-badge', props: { variant: 'soft' }, children: [{ $: `${SEL}.status` }] }],
                },
              },
            },
            {
              type: '$if',
              props: {
                condition: { $: `${SEL}.summary` },
                then: { type: 'we-text', props: { variant: 'body' }, children: [{ $: `${SEL}.summary` }] },
              },
            },
            {
              type: '$each',
              props: { items: { $: `${SEL}.blocks` }, as: 'block' },
              children: [
                {
                  type: '$if',
                  props: {
                    condition: { $: "block.kind == 'code'" },
                    /*
                      In a column of its own, kept at its height: straight in the scrolling panel, the
                      viewer (which clips what it holds) shrinks to nothing.
                    */
                    then: {
                      type: 'Column',
                      props: { flexShrink: '0' },
                      children: [
                        {
                          type: 'CodeEditor',
                          props: {
                            code: { $: 'block.code' },
                            language: { $: "block.language == 'json' ? 'json' : ''" },
                            readOnly: true,
                            styles: { width: '100%' },
                          },
                        },
                      ],
                    },
                    // Set out as a document: wider gaps than a reply's, and headings that mark each section.
                    else: {
                      type: 'we-markdown',
                      props: { content: { $: 'block.markdown' }, markdownGap: '1em', headings: 'document' },
                    },
                  },
                },
              ],
            },
            {
              type: '$if',
              props: {
                condition: { $: `${SEL}.why` },
                then: {
                  type: 'Column',
                  props: { gap: '200' },
                  children: [
                    {
                      type: 'we-text',
                      props: { variant: 'overline', color: 'text-muted' },
                      children: ['What changes'],
                    },
                    { type: 'we-text', props: { variant: 'body' }, children: [{ $: `${SEL}.why` }] },
                  ],
                },
              },
            },
            {
              type: '$if',
              props: {
                condition: { $: `${SEL}.backends` },
                then: {
                  type: 'Column',
                  props: { gap: '200' },
                  children: [
                    {
                      type: 'we-text',
                      props: { variant: 'overline', color: 'text-muted' },
                      children: ['With each backend'],
                    },
                    { type: 'we-text', props: { variant: 'body' }, children: [{ $: `${SEL}.backends` }] },
                  ],
                },
              },
            },
            {
              type: '$if',
              props: {
                condition: { $: `${SEL}.parts` },
                then: {
                  type: 'Column',
                  props: { gap: '200' },
                  children: [
                    {
                      type: 'we-text',
                      props: { variant: 'overline', color: 'text-muted' },
                      children: ['Its parts'],
                    },
                    { type: 'we-text', props: { variant: 'body' }, children: [{ $: `${SEL}.parts` }] },
                  ],
                },
              },
            },
            {
              type: '$if',
              props: {
                condition: { $: `${SEL}.instances` },
                then: {
                  type: 'Column',
                  props: { gap: '200' },
                  children: [
                    {
                      type: 'we-text',
                      props: { variant: 'overline', color: 'text-muted' },
                      children: ['Implementations'],
                    },
                    { type: 'we-text', props: { variant: 'body' }, children: [{ $: `${SEL}.instances` }] },
                  ],
                },
              },
            },
            refList('Between', 'ends'),
            {
              type: '$if',
              props: {
                condition: { $: `count(${SEL}.examples) > 0` },
                then: {
                  type: 'Column',
                  props: { gap: '300' },
                  children: [
                    { type: 'we-text', props: { variant: 'overline', color: 'text-muted' }, children: ['Example'] },
                    {
                      type: '$each',
                      props: { items: { $: `${SEL}.examples` }, as: 'example' },
                      children: [
                        {
                          type: 'Column',
                          props: { gap: '100' },
                          children: [
                            {
                              type: 'we-text',
                              props: { variant: 'footnote', color: 'text-muted' },
                              children: [{ $: 'example.label' }],
                            },
                            {
                              type: 'CodeEditor',
                              props: {
                                code: { $: 'example.code' },
                                language: { $: "example.language == 'json' ? 'json' : ''" },
                                readOnly: true,
                                styles: { width: '100%' },
                              },
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              },
            },
            refList('Implements', 'implements', true),
            refList('Implemented by', 'implementedBy', true),
            refList('Builds on', 'buildsOn', true),
            refList('Used by', 'usedBy', true),
            {
              type: '$if',
              props: {
                condition: { $: `${SEL}.url` },
                then: {
                  type: 'we-link',
                  props: { href: { $: `${SEL}.url` }, target: '_blank', rel: 'noopener noreferrer' },
                  children: ['Read the spec'],
                },
              },
            },
          ],
        },
      ],
    },
  },
};

/**
 * How far things fade. A line with nothing pressed is texture: the map's shape at a glance, out of the
 * cards' way. With something pressed, a card outside its neighbourhood fades, and a line outside it all
 * but goes.
 */
const FADED = { line: 0.15, lineAside: 0.05, card: 0.3 };

const graph: SchemaNode = {
  type: 'GraphView',
  props: {
    width: '100%',
    height: '100%',
    seeds: {
      source: 'static',
      options: {
        nodes: { $: 'local.nodes' },
        edges: { $: 'local.edges' },
      },
    },
    layout: { type: 'manual' },
    nodeStyle: [
      { style: { shape: 'card', width: CARD.width, height: CARD.height, color: 'accent-soft', labelSize: 15 } },
      { when: { 'data.family': { not: 'we' } }, style: { color: 'teal-soft' } },
      /*
        A group's box, behind its cards: its name in the top corner where a card's label starts, no
        fill, so the lines crossing it stay whole, and passive, so a press inside it pans the map
        rather than landing on the box.
      */
      {
        when: { type: 'group' },
        style: {
          width: { from: 'data.w' },
          height: { from: 'data.h' },
          color: 'transparent',
          borderWidth: 1,
          borderColor: 'border',
          labelColor: 'text-muted',
          labelSize: 14,
          z: -1,
          passive: true,
        },
      },
      // The neutral specs in a colour neither project's.
      { when: { 'data.family': 'neutral' }, style: { color: 'purple-soft' } },
      // A card that would change is edged, and one still to write is edged in dashes.
      { when: { 'data.changed': true }, style: { borderColor: 'yellow', borderWidth: 2 } },
      { when: { 'data.new': true }, style: { borderStyle: 'dashed' } },
      { when: { type: 'spec' }, style: { icon: { from: 'data.icon' } } },
      // A card is a name: in the middle of its card, and never faded as if there were more.
      { when: { type: 'spec' }, style: { labelAlign: 'center', fade: false } },
      /*
        With a card or a line pressed, everything else steps back: the selection and its neighbourhood
        (see withNeighbourhoods) stay whole, and every other card fades.
      */
      {
        when: { type: 'spec' },
        style: { opacity: { $: `local.selected == '' ? 1 : ${FADED.card}` } },
      },
      { when: { 'data.near': { contains: { $: "'|' + local.selected + '|'" } } }, style: { opacity: 1 } },
    ],
    /*
      Faint until asked about: every line at once is a tangle, and what a reader wants is one spec's
      lines. A pressed card brings forward the lines it starts and ends, and a pressed line itself;
      every other line all but goes.
    */
    edgeStyle: [
      {
        style: {
          arrow: 'target',
          color: 'text-muted',
          curve: 'arc',
          opacity: { $: `local.selected == '' ? ${FADED.line} : ${FADED.lineAside}` },
        },
      },
      { when: { type: 'implements' }, style: { color: 'purple' } },
      { when: { 'data.from': { $: 'local.selected' } }, style: { opacity: 1, width: 2 } },
      { when: { 'data.to': { $: 'local.selected' } }, style: { opacity: 1, width: 2 } },
      { when: { 'data.key': { $: 'local.selected' } }, style: { opacity: 1, width: 3 } },
      // A topic pressed: the lines between the cards it is about.
      { when: { 'data.topics': { contains: { $: "'|' + local.selected + '|'" } } }, style: { opacity: 1 } },
    ],
    focus: { $: 'local.selected' },
    onNodeClick: { $setLocal: 'selected', value: { $: "event.data.key ?? ''" } },
    onEdgeClick: { $setLocal: 'selected', value: { $: "event.data.key ?? ''" } },
    // A click on nothing, the inside of a box included, puts the panel away.
    onCanvasClick: { $setLocal: 'selected', value: '' },
  },
};

/** What the cards and lines mean, under the title. No apostrophes: it sits in a quoted expression. */
const LEGEND =
  'The structure we propose: a neutral core both projects implement, shared specs an implementation may claim, and each project on its own side. A purple arrow points to what a card implements, a grey one to what it builds on. A card edged in yellow would change, in dashes is still to write. Press one to see what changes.';

const header: SchemaNode = {
  type: 'Row',
  props: { width: '100%', px: '500', py: '400', gap: '400', ay: 'center', borderBottom: '1px solid border' },
  children: [
    {
      type: 'Column',
      props: { gap: '100', flex: '1' },
      children: [
        { type: 'we-text', props: { variant: 'heading-md' }, children: ['The spec family'] },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-muted' },
          children: [LEGEND],
        },
      ],
    },
    // A button per topic, pressed while its document is open.
    {
      type: 'Row',
      props: { gap: '200', flexShrink: '0' },
      children: TOPICS.map((topic): SchemaNode => ({
        type: 'we-button',
        props: {
          variant: { $: `local.selected == '${topic.key}' ? 'solid' : 'soft'` },
          size: 'sm',
          onClick: { $setLocal: 'selected', value: topic.key },
        },
        children: [{ type: 'we-icon', props: { name: topic.icon } }, topic.label],
      })),
    },
  ],
};

export const specMapPage: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'specs',
  meta: {
    name: 'Spec family',
    description: 'A map of the specs WE and AD4M meet in: what each covers, builds on and implements',
    icon: 'graph',
    role: 'page',
  },
  type: 'Column',
  $localState: {
    selected: { type: 'string', initial: '' },
    panelWidth: { type: 'number', initial: PANEL.width },
    panelFrom: { type: 'number', initial: PANEL.width },
    nodes: { type: 'array', initial: MAP.nodes },
    edges: { type: 'array', initial: MAP.edges },
    entries: { type: 'array', initial: MAP.entries },
  },
  props: { width: '100%', height: '100%', bg: 'page' },
  children: [
    /*
      The same gate as the rail's entry, here as well: the rail only hides the way in, and a template
      can still open this page by its id. Checked as it draws, so an open map goes too when developer
      tools are turned off.
    */
    {
      type: '$if',
      props: {
        condition: { $: 'weApp.session.devTools' },
        then: {
          type: 'Column',
          props: { width: '100%', height: '100%' },
          children: [
            header,
            {
              type: 'Row',
              props: { width: '100%', flex: '1', minHeight: '0' },
              children: [
                { type: 'Column', props: { flex: '1', height: '100%', position: 'relative' }, children: [graph] },
                panel,
              ],
            },
          ],
        },
        else: {
          type: 'Column',
          props: { width: '100%', height: '100%', ax: 'center', ay: 'center', p: '500' },
          children: [
            {
              type: 'we-text',
              props: { color: 'text-muted' },
              children: ['The spec family map shows while developer tools are on, in Settings → Developer.'],
            },
          ],
        },
      },
    },
  ],
};
