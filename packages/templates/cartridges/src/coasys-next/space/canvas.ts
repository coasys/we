import type { RouteSchema, SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  kindGlyph,
  openRecordForm,
  peopleAtPath,
  SIGNAL_IN_FORCE,
  TREE_CARD_STYLE,
  TREE_ON,
  TREE_SPINE_OPTIONS,
  TREE_SPINE_SELECTOR,
  treeCardStyle,
  treeLayout,
} from '@we/template-kit';

import { viewBar } from '../../coasys/space/bar.ts';
import {
  ACTIVE,
  ACTIVE_EXPR,
  CANVAS_CRUMBS,
  CANVAS_EXPR,
  canvasPane,
  contentGraph,
  dnaMap,
  ON_DNA,
  ON_USER,
} from '../../coasys/space/canvas.ts';
import { editDna } from '../../coasys/space/dna.ts';
import { viewSlot } from '../../coasys/space/paths.ts';
import { CALLS } from '../../coasys/space/tree.ts';

/**
 * The space's canvas as the redesign draws it: the same canvas as Coasys's, read freeform or as a
 * tree from a switch in its bar, with an Outline beside it and the tools to add to it along its foot.
 *
 * Built from Coasys's canvas rather than beside it, so the two apps place, connect and open cards the
 * same way. What differs is the chrome and the cards: the bar carries the mode, the Outline, who is
 * here and a way to bring a call's cards in; the tree's reading is a strip under the bar rather than a
 * pill over the cards; and a card is the page's surface with its kind named in its colour, where the
 * old canvas filled the whole card with it.
 */

/** A card on the canvas, and one in the tree, at the mockup's sizes. */
const CARD = { width: 210, height: 93 };
const TREE_CARD = { width: 190, height: 90 };

/** Not over the Social DNA map, which has chrome of its own. */
const ON_CANVAS = `!(${ON_DNA})`;

/** The Outline is open: in the address, so a link keeps it. */
const OUTLINE_OPEN = 'local.outlineOpen';

/** Freeform | Tree, the reading's two modes, with the one on filled. */
const modeSwitch: SchemaNode = {
  type: 'Row',
  // pinned: the switch's own inset and the hair between its two halves, as the mockup draws them.
  props: { ay: 'center', bg: 'sunken', border: '1px solid border', r: 'control', p: '50', gap: 'lines' },
  children: (
    [
      ['hand-pointing', 'Freeform', `!${TREE_ON}`, false],
      ['tree-structure', 'Tree', TREE_ON, true],
    ] as const
  ).map(([icon, label, on, tree]): SchemaNode => ({
    type: 'we-button',
    props: {
      variant: 'segment',
      size: 'sm',
      label,
      pressed: { $: on },
      onClick: { $setLocal: 'treeMode', value: tree },
    },
    children: [{ type: 'we-icon', props: { name: icon } }, label],
  })),
};

/** The Outline, opened and put away. */
const outlineToggle: SchemaNode = {
  type: 'we-tooltip',
  props: { content: 'Outline', placement: 'bottom' },
  children: [
    {
      type: 'we-button',
      props: {
        variant: { $: `${OUTLINE_OPEN} ? 'soft' : 'ghost'` },
        size: 'sm',
        square: true,
        label: 'Outline',
        pressed: { $: OUTLINE_OPEN },
        onClick: { $toggleLocal: 'outlineOpen' },
      },
      children: [{ type: 'we-icon', props: { name: 'list-bullets' } }],
    },
  ],
};

/** Who else is on the canvas now. */
const faces: SchemaNode = peopleAtPath({
  path: { $: "navigation.spacePath + '/canvas'" },
  edge: 'var(--we-role-chrome)',
});

/**
 * A call's cards onto this canvas: the space's recent calls, and the one chosen places everything it
 * holds here, as the call's own canvas does with Link all.
 */
const fromCall: SchemaNode = {
  type: 'we-popover',
  props: { placement: 'bottom-end' },
  children: [
    {
      type: 'we-button',
      slot: 'trigger',
      props: { variant: 'bordered', size: 'sm' },
      children: [{ type: 'we-icon', props: { name: 'download-simple' } }, 'From a call'],
    },
    {
      type: 'we-menu',
      slot: 'content',
      children: [
        {
          type: '$if',
          props: {
            condition: { $: 'count(local.canvasCalls)' },
            else: {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-muted', p: 'item' },
              children: ['No calls in this space yet.'],
            },
            then: {
              type: '$each',
              props: { items: { $: 'local.canvasCalls' }, as: 'call' },
              children: [
                {
                  type: 'we-menu-item',
                  props: {
                    dismiss: true,
                    onSelect: {
                      $invoke: 'weApp.content.linkCallToSpaceCanvas',
                      args: [{ $: CANVAS_EXPR }, { $: 'call.id' }],
                    },
                  },
                  children: [
                    { type: 'we-icon', slot: 'start', props: { name: 'phone', size: 'sm' } },
                    { $: "call.title ? call.title : 'Call'" },
                  ],
                },
              ],
            },
          },
        },
      ],
    },
  ],
};

/** The bar: the mode, the Outline, who is here, and a call's cards — or, over Social DNA, its editing. */
const bar: SchemaNode = viewBar(CANVAS_CRUMBS, { $: `(${ON_DNA}) ? 'dna' : 'graph'` }, [
  {
    type: '$if',
    props: {
      condition: { $: ON_DNA },
      then: editDna,
      else: {
        type: 'Row',
        props: { ay: 'center', gap: 'related' },
        children: [modeSwitch, outlineToggle, faces, fromCall],
      },
    },
  },
]);

/** A picker in the reading strip: a chip naming what is chosen, and a menu of the rest. */
const readingPicker = (opts: {
  icon: string;
  label: string;
  options: string;
  pick: (option: string) => SchemaProp;
  on?: boolean;
}): SchemaNode => ({
  type: 'we-popover',
  props: { placement: 'bottom-start' },
  children: [
    {
      type: 'we-button',
      slot: 'trigger',
      props: { variant: 'outline', size: 'sm', ...(opts.on ? { pressed: true } : {}) },
      children: [
        { type: 'we-icon', props: { name: { $: opts.icon } } },
        { $: opts.label },
        { type: 'we-icon', props: { name: 'caret-down' } },
      ],
    },
    {
      type: 'we-menu',
      slot: 'content',
      children: [
        {
          type: '$each',
          props: { items: { $: opts.options }, as: 'option' },
          children: [
            {
              type: 'we-menu-item',
              props: { dismiss: true, onSelect: opts.pick('option') },
              children: [
                { type: 'we-icon', slot: 'start', props: { name: { $: "option.icon ?? 'dot-outline'" }, size: 'sm' } },
                { $: 'option.label' },
              ],
            },
          ],
        },
      ],
    },
  ],
});

/** The orders a tree can be read in: by hand, by date, and by each of the space's reactions. */
const ORDERS =
  "concat([{ label: 'As arranged', value: 'manual', icon: 'hand-grabbing' }, { label: 'Oldest first', value: 'date', icon: 'clock-counter-clockwise' }, { label: 'Newest first', value: 'newest', icon: 'clock-clockwise' }], local.treeSignalTypes.map(t, { label: 'Most ' + lower(t.name), value: 'signal', by: t.id, icon: t.icon }))";

/** The order in force, as its option. */
const ORDER_NOW = `(local.order == 'signal' ? find(${ORDERS}, { by: ${SIGNAL_IN_FORCE} }) : find(${ORDERS}, { value: local.order }))`;

/** The spine in force, as its option: the kind of connection every card hangs from. */
const SPINE_NOW = `find(${TREE_SPINE_OPTIONS}, { value: local.spine })`;

/**
 * How the tree is read, under the bar while it is: which connection makes a parent, and the order
 * siblings stand in. The cards keep their places on the freeform canvas, which it says.
 */
const readingStrip: SchemaNode = {
  type: 'Row',
  props: { ay: 'center', gap: 'related', p: 'bar', borderBottom: '1px solid border', wrap: true },
  children: [
    { type: 'we-text', props: { color: 'text-faint', fontSize: '150' }, children: ['Reading'] },
    readingPicker({
      icon: "'arrow-bend-down-right'",
      label: `(${SPINE_NOW}).label ?? 'Any connection'`,
      options: `concat([{ label: 'Any connection', value: '', icon: 'graph' }], ${TREE_SPINE_OPTIONS})`,
      pick: (option) => ({ $setLocal: 'spine', value: { $: `${option}.value` } }),
      on: true,
    }),
    { type: 'we-text', props: { color: 'text-faint', fontSize: '150' }, children: ['ordered'] },
    readingPicker({
      icon: `(${ORDER_NOW}).icon ?? 'hand-grabbing'`,
      label: `(${ORDER_NOW}).label ?? 'As arranged'`,
      options: ORDERS,
      pick: (option) => [
        { $setLocal: 'order', value: { $: `${option}.value` } },
        { $setLocal: 'signalType', value: { $: `${option}.by ?? local.signalType` } },
      ],
    }),
    { type: 'Row', props: { flex: '1' } },
    {
      type: 'we-text',
      props: { variant: 'footnote', color: 'text-faint' },
      children: ['Cards keep their place on the freeform canvas'],
    },
  ],
};

/** One tool along the canvas's foot. */
const tool = (icon: string, label: string, onClick: SchemaProp, on?: string): SchemaNode => ({
  type: 'we-tooltip',
  props: { content: label, placement: 'top' },
  children: [
    {
      type: 'we-button',
      props: {
        variant: on ? { $: `(${on}) ? 'soft' : 'ghost'` } : 'ghost',
        size: 'sm',
        square: true,
        label,
        ...(on ? { pressed: { $: on } } : {}),
        onClick,
      },
      children: [{ type: 'we-icon', props: { name: icon } }],
    },
  ],
});

/** A record form on one kind, made where the canvas is looked at. */
const make = (entity: string): SchemaProp[] => openRecordForm({ entity, canvas: ACTIVE, at: { $: 'local.newAt' } });

/**
 * The tools: select and move (what a press does now), a note, a text, a line from a card, a picture,
 * and anything else the space can make. A line is drawn by dragging from a card's edge, which the tool
 * says; the rest make what they name.
 */
const tools: SchemaNode = {
  type: 'Row',
  props: { position: 'absolute', left: '0', right: '0', bottom: '400', ax: 'center', zIndex: 2, pointerEvents: 'none' },
  children: [
    {
      type: 'Row',
      props: {
        ay: 'center',
        gap: 'tight',
        // pinned: the strip's inset round its tools, as the mockup draws it.
        p: '100',
        bg: 'surface-raised',
        border: '1px solid border',
        r: 'control',
        shadow: 'lg',
        pointerEvents: 'auto',
      },
      children: [
        tool('hand-pointing', 'Select and move', [], 'true'),
        tool('note-pencil', 'Note', [
          { $setLocal: 'newAt', value: null },
          { $setLocal: 'newNoteOpen', value: true },
        ]),
        tool('text-aa', 'Text', [{ $setLocal: 'newAt', value: null }, ...make('TextBlock')]),
        tool('flow-arrow', 'Drag from a card’s edge to connect it', []),
        tool('image', 'Picture', [{ $setLocal: 'newAt', value: null }, ...make('ImageBlock')]),
        tool('plus', 'Add to the canvas', [
          { $setLocal: 'newAt', value: null },
          { $setLocal: 'chooserOpen', value: true },
        ]),
      ],
    },
  ],
};

/** A row's kind, as its glyph and colour. */
const ROW_ICON = "recordTypes.displays[row.recordType].icon ?? 'cube'";

/** The row of the card selected on the canvas. */
const ROW_ON = '!row.ref && row.id in local.canvasSelection';

/** Whether a row's cards are folded away. */
const FOLDED = 'indexOf(local.outlineFolded, row.id) >= 0';

/** One card in the Outline: a fold for what is under it, its kind's glyph and its name. */
const outlineRow: SchemaNode = {
  type: 'Row',
  props: {
    width: '100%',
    height: '32px',
    ay: 'center',
    gap: 'related',
    r: 'item',
    pr: 'item',
    // Each level in by the width of a fold and the gap after it, so a card's glyph sits under its parent's name.
    pl: { $: "'calc(var(--we-space-150) + ' + row.depth + ' * (var(--we-space-300) + var(--we-space-150)))'" },
    bg: { $: `(${ROW_ON}) ? 'surface-raised' : 'transparent'` },
    hoverProps: { bg: 'surface-hover' },
  },
  children: [
    // A card with cards under it has a fold; the rest keep its room, so the glyphs line up.
    {
      type: 'we-button',
      props: {
        variant: 'bare',
        flexShrink: 0,
        label: { $: `(${FOLDED}) ? 'Show what is under it' : 'Fold what is under it'` },
        visibility: { $: "row.children ? 'visible' : 'hidden'" },
        onClick: {
          $setLocal: 'outlineFolded',
          value: {
            $: `(${FOLDED}) ? without(local.outlineFolded, row.id) : concat(local.outlineFolded, [row.id])`,
          },
        },
      },
      children: [
        {
          type: 'we-icon',
          props: { name: { $: `(${FOLDED}) ? 'caret-right' : 'caret-down'` }, size: 'xxs', color: 'text-faint' },
        },
      ],
    },
    {
      type: 'we-button',
      props: {
        variant: 'bare',
        flex: '1',
        minWidth: '0',
        // A press finds the card on the canvas; a reference finds the card it refers to.
        onClick: { $invoke: 'navigation.setParam', args: ['card', { $: 'row.recordId' }] },
      },
      children: [
        {
          type: 'Row',
          props: { width: '100%', ay: 'center', gap: 'related', minWidth: '0' },
          children: [
            {
              type: 'we-icon',
              props: {
                name: { $: ROW_ICON },
                size: 'xs',
                color: { $: `(${ROW_ON}) ? 'accent' : ${kindGlyph('row.recordType')}` },
                flexShrink: 0,
                opacity: { $: "row.ref ? 'var(--we-opacity-muted, 0.55)' : '1'" },
              },
            },
            {
              type: 'we-text',
              props: {
                flex: '1',
                truncate: true,
                fontSize: '150',
                fontWeight: { $: `(${ROW_ON}) ? 'semibold' : 'normal'` },
                fontStyle: { $: "row.ref ? 'italic' : 'normal'" },
                color: { $: `(${ROW_ON}) ? 'text' : row.ref ? 'text-faint' : 'text-muted'` },
              },
              children: [{ $: 'row.label' }],
            },
            {
              type: '$if',
              props: {
                condition: { $: 'row.ref' },
                then: {
                  type: 'we-text',
                  props: { variant: 'caption', color: 'text-faint', fontStyle: 'italic' },
                  children: ['also above'],
                },
              },
            },
          ],
        },
      ],
    },
  ],
};

/** The cards the Outline lists, narrowed to what is typed in its find. */
const OUTLINE_ROWS =
  'local.outlineFind ? local.outlineRows.filter(r, contains(r.label, local.outlineFind)) : local.outlineRows.filter(r, !count(r.within.filter(p, indexOf(local.outlineFolded, p) >= 0)))';

/**
 * The canvas as an outline, beside it: every card under the one that led to it, as the Tree reads
 * the canvas. A card led to from two places is listed under the first and referred to under the rest.
 */
const outlinePane: SchemaNode = {
  type: 'Column',
  props: { width: '320px', flexShrink: 0, minHeight: '0', bg: 'chrome', borderLeft: '1px solid border' },
  children: [
    {
      type: 'Row',
      // pinned: the mockup's inset, the same down the whole pane
      props: { ay: 'center', gap: 'related', px: '350', height: '48px', borderBottom: '1px solid border' },
      children: [
        { type: 'we-icon', props: { name: 'list-bullets', size: 'xs', color: 'text-muted' } },
        { type: 'we-text', props: { fontWeight: 'semibold', fontSize: '200' }, children: ['Outline'] },
        { type: 'Row', props: { flex: '1' } },
        {
          type: 'we-text',
          props: { variant: 'caption', color: 'text-faint' },
          children: [
            {
              $: "count(local.outlineRows.filter(r, !r.ref)) + ' ' + plural(count(local.outlineRows.filter(r, !r.ref)), 'card', 'cards')",
            },
          ],
        },
        {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'xs',
            square: true,
            label: 'Close the outline',
            onClick: { $setLocal: 'outlineOpen', value: false },
          },
          children: [{ type: 'we-icon', props: { name: 'x' } }],
        },
      ],
    },
    {
      type: 'Column',
      // pinned: the mockup's inset, the same down the whole pane
      props: { flex: '1', minHeight: '0', overflowY: 'auto', p: '350', gap: 'peers' },
      children: [
        {
          type: 'we-input',
          props: {
            size: 'sm',
            icon: 'magnifying-glass',
            placeholder: 'Find on this canvas',
            value: { $: 'local.outlineFind' },
            onInput: { $setLocal: 'outlineFind', value: { $: 'event.detail' } },
          },
        },
        {
          type: 'Column',
          props: { gap: '0' },
          children: [{ type: '$each', props: { items: { $: OUTLINE_ROWS }, as: 'row' }, children: [outlineRow] }],
        },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-faint', px: 'item' },
          children: [
            {
              $:
                "'Nested by “' + lower((" +
                SPINE_NOW +
                ").label ?? 'any connection') + '”, as the Tree reads it. Press a row to find its card; drag to move it under another.'",
            },
          ],
        },
      ],
    },
  ],
};

/**
 * The canvas itself: Coasys's, opened at actual size on its origin, its cards on the page's surface
 * with their kind in its colour, and messages left to the Feed unless somebody placed one.
 */
const graphOf = (made: boolean): SchemaNode => {
  const graph = contentGraph(made);
  const props = graph.props as Record<string, unknown>;
  const seeds = props.seeds as { source: string; options: Record<string, unknown> };
  const hideWhere = seeds.options.hideWhere as { $: string };
  return {
    ...graph,
    props: {
      ...props,
      seeds: {
        ...seeds,
        options: {
          ...seeds.options,
          // What is said in the Feed is not a card until somebody places it.
          hideWhere: {
            $: `concat(${hideWhere.$}, [{ type: 'CollectionBlock', 'data.kind': { in: ['message', 'reply'] }, 'data.x': { exists: false } }])`,
          },
        },
      },
      // Both modes open at actual size from the top left, as the mockup's canvas and tree do.
      layout: treeLayout({ card: CARD, frame: 'origin', treeCard: TREE_CARD, treeFrame: 'start' }),
      nodeStyle: (props.nodeStyle as SchemaProp[]).flatMap((rule): SchemaProp[] => {
        const style = rule && typeof rule === 'object' && 'style' in rule ? (rule as { style: object }).style : null;
        // A card at the mockup's size, with where it stands in its flows under its name.
        if (style && (style as { shape?: string }).shape === 'card')
          return [{ style: { ...style, ...CARD, content: 'record-states' } }];
        if (style === TREE_CARD_STYLE) return [{ style: treeCardStyle(TREE_CARD) }];
        // The kind on the card's glyph and words rather than its fill: every card is the surface, and
        // a note is tinted, as a note on paper is.
        if (rule && typeof rule === 'object' && '$' in rule)
          return [
            {
              $: `recordTypes.kinds.map(k, { when: { type: k.value }, style: { color: 'surface', borderColor: 'border', borderWidth: 1, iconColor: ${kindGlyph('k.value')} } })`,
            },
            { when: { type: 'CollectionBlock' }, style: { color: 'orange-soft' } },
          ];
        return [rule];
      }),
      // The lines between cards carry no heads.
      edgeStyle: [{ style: { arrow: 'none' } }, ...(props.edgeStyle as SchemaProp[])],
      // Zoomed with the wheel and the keys; the canvas carries no zoom buttons of its own.
      showControls: false,
      // The cards as an outline, for the Outline beside the canvas.
      outline: { $: `{ spine: ${TREE_SPINE_SELECTOR}, sortBy: 'data.canvasRank' }` },
      onOutline: { $setLocal: 'outlineRows', value: { $: 'event.rows' } },
      onSelectionChange: { $setLocal: 'canvasSelection', value: { $: 'event' } },
    },
  };
};

export const canvasRoute: RouteSchema = {
  path: '/canvas',
  type: 'Column',
  props: { width: '100%', height: '100%' },
  $localState: {
    ...canvasPane.$localState,
    outlineOpen: { type: 'boolean', initial: false, syncParam: { name: 'outline', push: true } },
    outlineRows: { type: 'array', initial: [] },
    outlineFind: { type: 'string', initial: '' },
    outlineFolded: { type: 'array', initial: [] },
    canvasSelection: { type: 'array', initial: [] },
  },
  $queries: {
    ...canvasPane.$queries,
    canvasCalls: { ...CALLS, limit: 8 },
  },
  children: [
    bar,
    { type: '$if', props: { condition: { $: `${ON_CANVAS} && ${TREE_ON}` }, then: readingStrip } },
    viewSlot(
      'canvas',
      'Canvas',
      { subject: 'record', entity: 'CollectionBlock', kind: 'canvas' },
      `{ type: 'record', entity: 'CollectionBlock', kind: 'canvas', id: ${ACTIVE_EXPR} }`,
      {
        type: 'Row',
        props: { flex: '1', minHeight: '0' },
        children: [
          {
            type: 'Column',
            props: { flex: '1', minWidth: '0', minHeight: '0', position: 'relative' },
            children: [
              { type: '$if', props: { condition: { $: ON_USER }, then: graphOf(true), else: graphOf(false) } },
              { type: '$if', props: { condition: { $: ON_DNA }, then: dnaMap } },
              { type: '$if', props: { condition: { $: `${ON_CANVAS} && !${TREE_ON}` }, then: tools } },
            ],
          },
          { type: '$if', props: { condition: { $: `${ON_CANVAS} && ${OUTLINE_OPEN}` }, then: outlinePane } },
        ],
      },
    ),
    // The record form, the chooser and the note composer, as Coasys's canvas has them.
    ...(canvasPane.children as SchemaNode[]).slice(2),
  ],
};
