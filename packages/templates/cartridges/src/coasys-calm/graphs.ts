import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { BRAIN_LAYOUT } from './brain-layout.ts';
import {
  BRAIN,
  BRAIN_LINES,
  HOLARCHY,
  HOLARCHY_JOINS,
  type Kind,
  KIND_LABEL,
  type Space,
  SPACE_INSIDE,
} from './data.ts';
import { drawing, link, type Mark, type Node, orbMarks } from './orbs.ts';
import { KIND_COLOURS } from './themes.ts';

export type Mode = 'light' | 'dark';

/**
 * The canvas, as the bottom layer of every screen.
 *
 * WE's GraphView is a feature module, and `we-render --bare` mounts no modules, so the canvas is
 * drawn here from WE's primitives instead: a dot grid, the lines as one `we-shape` over the window,
 * and each card or space as a positioned box. See the README's "Gaps". Everything is placed in window
 * pixels, so a screen says where its cards go and its panels leave them in the clear.
 */

const GRID = 'radial-gradient(circle at 1px 1px, var(--we-role-border) 1.2px, transparent 1.6px)';

const stage = (...children: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props: {
    position: 'absolute',
    top: '0',
    left: '0',
    width: '100%',
    height: '100%',
    styles: { backgroundImage: GRID, backgroundSize: '24px 24px' } as unknown as SchemaProp,
  },
  children,
});

const kindTag = (kind: Kind, mode: Mode, label: string): SchemaNode => ({
  type: 'Row',
  props: { gap: '100', ay: 'center' },
  children: [
    { type: 'Row', props: { width: '8px', height: '8px', r: 'full', bg: KIND_COLOURS[mode][kind], flexShrink: 0 } },
    { type: 'we-text', props: { variant: 'overline', color: KIND_COLOURS[mode][kind] }, children: [label] },
  ],
});

export interface BrainOptions {
  mode: Mode;
  /** The window rectangle the cluster is fitted into; the cluster is centred in it, never stretched. */
  box: { x: number; y: number; w: number; h: number };
  /** Kind whose cards stay lit; the others are dimmed. */
  lit?: Kind;
  /** The card that is selected. */
  selected?: string;
  /** Draw only these cards (and the space inside, when `space` is not false). */
  only?: string[];
  suggestion?: boolean;
  space?: boolean;
  /** No dot grid: a transparent layer, for a canvas drawn inside another shape. */
  layer?: boolean;
  /** A fixed scale instead of fitting the box: the cluster keeps its shape and is centred in the box. */
  scale?: number;
}

/**
 * The group brain: about twelve cards in three kinds, lines between them, one suggestion, one space
 * inside. Where a card sits comes from its links (`brain-layout.ts`): each topic is a hub with its
 * questions and action items round it, and the items two topics share are the bridges between them.
 * Lines are short and bowed slightly; topics are the larger cards, action items the most compact.
 */
export function brainGraph(o: BrainOptions): SchemaNode {
  const { mode, lit, selected, box } = o;
  const cards = BRAIN.filter((c) => (o.suggestion !== false || !c.suggested) && (!o.only || o.only.includes(c.id)));
  const withSpace = o.space !== false;
  const ids = [...cards.map((c) => c.id), ...(withSpace ? [SPACE_INSIDE.id] : [])];
  // Fit the cluster of what is drawn, not of everything: a screen with six cards fills its box.
  const bounds = ids.map((id) => BRAIN_LAYOUT[id]);
  const minX = Math.min(...bounds.map((p) => p.x - p.w / 2));
  const maxX = Math.max(...bounds.map((p) => p.x + p.w / 2));
  const minY = Math.min(...bounds.map((p) => p.y - p.h / 2));
  const maxY = Math.max(...bounds.map((p) => p.y + p.h / 2));
  const scale = o.scale ?? Math.min(box.w / (maxX - minX), box.h / (maxY - minY), 1.1);
  const place = (id: string) => {
    const p = BRAIN_LAYOUT[id];
    return {
      x: box.x + box.w / 2 + (p.x - (minX + maxX) / 2) * scale,
      y: box.y + box.h / 2 + (p.y - (minY + maxY) / 2) * scale,
      w: p.w,
      h: p.h,
    };
  };
  const kindOf = (id: string): Kind | 'space' =>
    id === SPACE_INSIDE.id ? 'space' : BRAIN.find((c) => c.id === id)!.kind;
  const dimmed = (kind: Kind | 'space') => lit !== undefined && kind !== lit;

  const marks: Mark[] = [];
  /** A line between two placed things, bowed a little to one side. */
  const bowed = (a: { x: number; y: number }, b: { x: number; y: number }, side: number): string => {
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const k = 0.1 * side;
    return `M${a.x} ${a.y} Q${mx - (b.y - a.y) * k} ${my + (b.x - a.x) * k} ${b.x} ${b.y}`;
  };
  let n = 0;
  for (const line of BRAIN_LINES) {
    if (!ids.includes(line.from) || !ids.includes(line.to)) continue;
    // With a kind lit, only the lines between lit cards stay: a line behind a dimmed card shows through it.
    if (dimmed(kindOf(line.from)) || dimmed(kindOf(line.to))) continue;
    marks.push({
      d: bowed(place(line.from), place(line.to), n++ % 2 ? -1 : 1),
      stroke: 'border-strong',
      strokeWidth: 1.6,
      cap: 'round',
      ...(line.to === 'annex' ? { dash: '6 5' } : {}),
    });
  }
  if (withSpace && ids.includes(SPACE_INSIDE.topic) && !dimmed('space')) {
    // The ribbon that means "inside": the space hangs from the topic it belongs to.
    const a = place(SPACE_INSIDE.topic);
    const b = place(SPACE_INSIDE.id);
    marks.push(...link(mode, { x: a.x, y: a.y, r: 0 }, { x: b.x, y: b.y, r: 34 }, 0.12));
  }

  const cardNode = (c: (typeof cards)[number]): SchemaNode => {
    const p = place(c.id);
    const chosen = c.id === selected;
    const hub = c.kind === 'topic';
    return {
      type: 'Column',
      props: {
        position: 'absolute',
        left: `${p.x - p.w / 2}px`,
        top: `${p.y - p.h / 2}px`,
        width: `${p.w}px`,
        minHeight: `${p.h}px`,
        px: hub ? '300' : '250',
        py: hub ? '250' : '200',
        gap: '100',
        bg: 'surface',
        r: 'surface',
        border: c.suggested
          ? `1.5px dashed ${KIND_COLOURS[mode][c.kind]}`
          : chosen
            ? '2px solid accent'
            : hub
              ? `1.5px solid ${KIND_COLOURS[mode].topic}`
              : '1px solid border',
        styles: {
          ...(scale < 1 ? { transform: `scale(${scale})`, transformOrigin: 'center' } : {}),
          ...(dimmed(c.kind) ? { opacity: 0.3 } : {}),
          ...(chosen ? { boxShadow: '0 0 0 4px color-mix(in oklab, var(--we-role-accent) 30%, transparent)' } : {}),
        } as unknown as SchemaProp,
      },
      children: [
        kindTag(c.kind, mode, KIND_LABEL[c.kind]),
        {
          type: 'we-text',
          props: { fontWeight: 'semibold', lineHeight: 'snug', ...(hub ? { variant: 'heading-sm' } : {}) },
          children: [c.title],
        },
        ...(c.state || c.suggested
          ? [
              {
                type: 'we-text',
                props: { variant: 'footnote', color: 'text-muted' },
                children: [c.suggested ? 'Suggested from the call' : c.state!],
              } as SchemaNode,
            ]
          : []),
        ...(c.suggested
          ? [
              {
                type: 'Row',
                props: { gap: '100', pt: '50' },
                children: [
                  { type: 'we-button', props: { size: 'xs' }, children: ['Keep'] },
                  { type: 'we-button', props: { size: 'xs', variant: 'outline' }, children: ['Skip'] },
                ],
              } as SchemaNode,
            ]
          : []),
      ],
    };
  };

  const spaceNode = (): SchemaNode => {
    const p = place(SPACE_INSIDE.id);
    return {
      type: 'Column',
      props: {
        position: 'absolute',
        left: `${p.x - 52}px`,
        top: `${p.y - 52}px`,
        width: '104px',
        height: '104px',
        r: 'full',
        bg: 'surface',
        border: '2px solid accent-text',
        ax: 'center',
        ay: 'center',
        p: '200',
        styles: {
          ...(scale < 1 ? { transform: `scale(${scale})` } : {}),
          ...(dimmed('space') ? { opacity: 0.3 } : {}),
        } as unknown as SchemaProp,
      },
      children: [
        { type: 'we-text', props: { variant: 'overline', fontSize: '50' }, children: ['Space'] },
        {
          type: 'we-text',
          props: { variant: 'footnote', fontWeight: 'semibold', textAlign: 'center', lineHeight: 'tight' },
          children: [SPACE_INSIDE.title],
        },
      ],
    };
  };

  // A dimmed card is see-through, so a line behind it would show; an opaque page-coloured backing hides that.
  const backing = (c: (typeof cards)[number]): SchemaNode => {
    const p = place(c.id);
    return {
      type: 'Column',
      props: {
        position: 'absolute',
        left: `${p.x - p.w / 2}px`,
        top: `${p.y - p.h / 2}px`,
        width: `${p.w}px`,
        height: `${p.h + 36}px`,
        bg: 'page',
        r: 'surface',
        styles: (scale < 1 ? { transform: `scale(${scale})` } : {}) as unknown as SchemaProp,
      },
    };
  };
  const kids = [
    drawing(marks),
    ...cards.filter((c) => dimmed(c.kind)).map(backing),
    ...cards.map(cardNode),
    ...(withSpace ? [spaceNode()] : []),
  ];
  return o.layer ? layer(...kids) : stage(...kids);
}

/** A transparent layer the size of the window. */
function layer(...children: SchemaNode[]): SchemaNode {
  return {
    type: 'Column',
    props: { position: 'absolute', top: '0', left: '0', width: '100%', height: '100%' },
    children,
  };
}

/** The radius of a space's orb: it grows with its members; the one you were in is the largest. */
export const orbRadius = (s: Space): number => (s.current ? 74 : Math.round(30 + 2.1 * Math.sqrt(s.members)));

const HAZE: Record<Mode, string> = {
  dark: [
    'radial-gradient(520px 380px at 25% 8%, rgba(117, 255, 190, 0.10), transparent 70%)',
    'radial-gradient(620px 460px at 100% 105%, rgba(109, 38, 183, 0.26), transparent 70%)',
    'radial-gradient(520px 420px at 0% 100%, rgba(37, 40, 125, 0.30), transparent 70%)',
  ].join(', '),
  light: [
    'radial-gradient(520px 380px at 25% 8%, rgba(79, 214, 160, 0.18), transparent 70%)',
    'radial-gradient(620px 460px at 100% 105%, rgba(74, 91, 181, 0.10), transparent 70%)',
  ].join(', '),
};

/** A layer the size of the window under a screen's orbs: Glow's background haze, no grid. */
export const hazeLayer = (mode: Mode, ...children: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props: {
    position: 'absolute',
    top: '0',
    left: '0',
    width: '100%',
    height: '100%',
    styles: { backgroundImage: HAZE[mode] } as unknown as SchemaProp,
  },
  children,
});

const at = (x: number, y: number, extra: Record<string, SchemaProp> = {}): Record<string, SchemaProp> => ({
  position: 'absolute',
  left: `${x}px`,
  top: `${y}px`,
  ...extra,
});

/** What sits on an orb that a drawing cannot hold: its name, a few faces, a live mark, and for the chosen one an Open pill. */
export function orbOverlay(
  s: Space,
  selected: boolean,
  faded = false,
  radius?: number,
  labelAbove = false,
  liveBeside = labelAbove,
): SchemaNode[] {
  const r = radius ?? orbRadius(s);
  const out: SchemaNode[] = [];
  const opacity = faded ? 0.45 : 1;
  const fade = faded ? ({ styles: { opacity } } as unknown as Record<string, SchemaProp>) : {};
  out.push({
    type: 'Row',
    props: at(s.x - 100, labelAbove ? s.y - r - 44 : s.y + r + (selected ? 30 : 22), {
      width: '200px',
      ax: 'center',
      ...fade,
    }),
    children: [
      {
        type: 'we-text',
        props: {
          fontWeight: selected ? 'semibold' : 'regular',
          textAlign: 'center',
          px: '150',
          r: 'full',
          bg: 'color-mix(in oklab, var(--we-role-page) 82%, transparent)',
        },
        children: [s.title],
      },
    ],
  });
  // Faces on the ring, lower right, a little over each other.
  s.faces.forEach((initials, i) => {
    const angle = ((28 + i * 26) * Math.PI) / 180;
    const x = s.x + (r + 13) * Math.cos(angle);
    const y = s.y + (r + 13) * Math.sin(angle);
    out.push({
      type: 'Row',
      props: at(x - 13, y - 13, {
        width: '26px',
        height: '26px',
        r: 'full',
        bg: 'surface',
        border: '2px solid page',
        ax: 'center',
        ay: 'center',
        overflow: 'hidden',
        ...fade,
      }),
      children: [{ type: 'we-avatar', props: { initials, size: 'xs' } }],
    });
  });
  if (s.live) {
    out.push({
      type: 'Row',
      props: at(liveBeside ? s.x + r + 22 : s.x + r * 0.45, liveBeside ? s.y - 14 : s.y - r - 34, {
        px: '200',
        py: '50',
        gap: '100',
        ay: 'center',
        r: 'full',
        bg: 'surface',
        border: '1px solid accent',
        ...fade,
      }),
      children: [
        { type: 'we-animated-icon', props: { name: 'live' } },
        {
          type: 'we-text',
          props: { variant: 'footnote', fontWeight: 'semibold', color: 'accent-text' },
          children: ['Live'],
        },
      ],
    });
  }
  if (selected) {
    out.push({
      type: 'Row',
      props: at(s.x - 150, s.y + r + 62, { width: '300px', ax: 'center', gap: '150' }),
      children: [
        {
          type: 'we-button',
          props: { variant: 'solid', size: 'sm' },
          children: [{ type: 'we-icon', props: { name: 'arrows-out' } }, 'Open'],
        },
        { type: 'we-button', props: { variant: 'outline', size: 'sm' }, children: ['Spaces inside: 1'] },
      ],
    });
  }
  return out;
}

export interface HolarchyOptions {
  mode: Mode;
}

/**
 * The holarchy: every space you are in, as a network. A space can sit inside more than one (a ribbon
 * of three stripes from each), and two can be joined (two thin stripes). October pilot, the one you
 * were in, is the chosen one, with its canvas showing in its orb and an Open pill under it.
 */
export function holarchyGraph({ mode }: HolarchyOptions): SchemaNode {
  const node = (id: string): Node => {
    const s = HOLARCHY.find((h) => h.id === id)!;
    return { x: s.x, y: s.y, r: orbRadius(s) + (s.current ? 8 : 0) };
  };
  const marks: Mark[] = [];
  let n = 0;
  for (const s of HOLARCHY)
    for (const parent of s.parents ?? []) {
      marks.push(...link(mode, node(parent), node(s.id), (n++ % 2 ? -1 : 1) * 0.13));
    }
  for (const [a, b] of HOLARCHY_JOINS) marks.push(...link(mode, node(a), node(b), (n++ % 2 ? -1 : 1) * 0.1, 'joined'));

  const add = { x: 850, y: 790, r: 30 };
  marks.push(
    ...link(mode, node('october'), add, -0.12, 'joined')
      .slice(0, 1)
      .map((m) => ({ ...m, stroke: 'text-muted', dash: '5 5', opacity: 0.7 })),
  );

  for (const s of HOLARCHY)
    marks.push(
      ...orbMarks({
        cx: s.x,
        cy: s.y,
        r: orbRadius(s),
        mode,
        preview: s.preview,
        selected: s.current,
        openable: !s.current,
      }),
    );
  marks.push(...orbMarks({ cx: add.x, cy: add.y, r: add.r, mode, empty: true }));

  return hazeLayer(
    mode,
    drawing(marks),
    ...HOLARCHY.flatMap((s) => orbOverlay(s, !!s.current)),
    {
      type: 'Row',
      props: at(add.x - 90, add.y + add.r + 14, { width: '180px', ax: 'center' }),
      children: [{ type: 'we-text', props: { color: 'text-muted' }, children: ['+ new or join'] }],
    },
    {
      type: 'we-text',
      props: at(0, 0, {
        right: '24px',
        bottom: '20px',
        left: 'auto',
        top: 'auto',
        variant: 'footnote',
        color: 'text-muted',
      }),
      children: ['Press a space to open it.'],
    },
  );
}

/** An empty canvas: the dot grid and nothing on it. */
export function emptyGraph(): SchemaNode {
  return stage();
}
