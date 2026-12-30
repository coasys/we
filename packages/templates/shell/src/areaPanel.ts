/**
 * A panel of areas beside the space: the arrangement the space's panel and WE's settings share.
 *
 * Docked at its usual width it is a hub: what the panel is about at the top, then a tile for each
 * area. Choosing one opens it in the panel, under a Back that names it. Widened (or dragged wide
 * enough), the areas run down the side as a list and the open one is drawn beside them, under its
 * name, so nothing has to be opened twice.
 *
 * What each panel brings is its areas, how one is opened (the space's panel keeps it in a local, the
 * settings panel in its router) and what each draws. The top, the list, the tiles and the two
 * arrangements are this file's, so the two panels cannot drift apart.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { when } from './appSettings/parts.ts';

export interface PanelArea {
  key: string;
  label: string;
  /** Its name as an expression, where the app in use may call it something else. Absent, `label`. */
  named?: string;
  icon: string;
  /** What is in it: the line under it in the list, and under its tile where there is nothing live to say. */
  sum: string;
  /** What it holds now, as an expression: the line under its tile and its entry. Absent, `sum`. */
  live?: string;
  /** Only shown when this holds. */
  when?: string;
  /** A line above it in the list: the start of a group. */
  ruleAbove?: boolean;
}

/** How a panel's areas are opened and told apart. */
export interface AreaNav {
  /** True while `area` is the one open, as an expression. */
  isOpen: (area: PanelArea) => string;
  /** The press that opens the area `key`; `''` is the hub. */
  goTo: (key: string) => SchemaProp;
}

export interface AreaPanelOptions extends AreaNav {
  /** The panel's dock, for its own widen. */
  dock: string;
  /** What its close does. */
  close: SchemaProp;
  /** What the panel is about, at its top while the hub or the list is showing. */
  identity: SchemaNode;
  /** The panel's name above the open area's, in the Back of a docked panel: an expression. */
  backContext: string;
  /** What Back is called to a screen reader: where it goes. */
  backLabel: string;
  /** Every area, the first being the one the hub stands for (the overview). */
  areas: PanelArea[];
  /** True while no area is open, so the hub is showing: an expression. */
  atHub: string;
  /** Docked, with no area open. Absent, `body` draws the hub as well. */
  hub?: SchemaNode;
  /** The open area, docked. */
  body: SchemaNode;
  /** The open area, widened. Absent, `body`. */
  wideBody?: SchemaNode;
  /** The open area's column, widened: a sentence's measure, or what the area asks for. */
  measure?: SchemaProp;
  /**
   * True while the open area is a picture to explore rather than something to read (a graph, a map):
   * an expression. It then takes the whole panel, wide and high, rather than a sentence's measure,
   * and its body is handed the height to fill (`flex: 1`) instead of growing to its content.
   */
  fill?: string;
  /**
   * Whether the open area's name heads it, widened: an expression. False while the area says where it
   * is itself (a trail down to one thing in it). Absent, always.
   */
  titled?: string;
  /** Where the panel has nothing to open: under its top, `node` in place of the hub and the list. */
  unavailable?: { when: string; node: SchemaNode };
}

/**
 * Wide enough for the areas down the side and the open one beside them: a panel dragged wide or
 * widened. Docked at its usual width it is the hub.
 */
export const WIDE = 'surface.width >= 760';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

/** An area's glyph on a soft accent square: what every tile and every entry in the list leads with. */
export const areaChip = (icon: string, size: string, glyph = '450', r = '30%'): SchemaNode => ({
  type: 'Column',
  props: {
    width: size,
    height: size,
    r,
    ax: 'center',
    ay: 'center',
    flexShrink: '0',
    bg: 'accent-soft',
    color: 'accent-text',
  },
  children: [{ type: 'we-icon', props: { name: icon, size: glyph } }],
});

/** An area's name as an expression. */
const nameOf = (area: PanelArea): string => area.named ?? `'${area.label}'`;

/** An area's words: its name, and what it holds. */
const areaWords = (area: PanelArea): SchemaNode => ({
  type: 'Column',
  props: { gap: '0', flex: '1', minWidth: '0', width: '100%' },
  children: [
    text([area.named ? { $: area.named } : area.label], { fontSize: '200', fontWeight: 'medium', truncate: true }),
    text([area.live ? { $: area.live } : area.sum], { fontSize: '100', color: 'text-muted', truncate: true }),
  ],
});

/** The press that opens an area, on a tile or an entry. */
const pressable = (area: PanelArea, nav: AreaNav): Record<string, SchemaProp> => ({
  role: 'button',
  tabindex: 0,
  'aria-current': { $: `(${nav.isOpen(area)}) ? 'page' : 'false'` },
  cursor: 'pointer',
  minWidth: '0',
  onClick: nav.goTo(area.key),
});

/**
 * An area as a tile on the hub: its glyph above its name and what it holds now. The name in the
 * theme's title type (the name of a card, tile or row), the line under it quieter, as a card's meta
 * line is; the tile on the theme's surface corners.
 */
export function areaTile(area: PanelArea, nav: AreaNav): SchemaNode {
  return when(area.when, {
    type: 'Column',
    props: {
      ...pressable(area, nav),
      /* pinned: no family: a tile's name close under its glyph */ gap: '100',
      /* pinned: no family: a tile's inset, taller than it is wide */ py: '300',
      px: '350',
      r: 'surface',
      bg: 'surface',
      border: '1px solid border',
      hoverProps: { borderColor: 'border-hover' },
      transition: 'border-color 150',
    },
    children: [
      { type: 'Column', props: { mb: '100' }, children: [areaChip(area.icon, '2rem', '400', '450')] },
      text([area.named ? { $: area.named } : area.label], { variant: 'title', fontSize: '200', truncate: true }),
      text([area.live ? { $: area.live } : area.sum], { fontSize: '100', color: 'text-faint', truncate: true }),
    ],
  });
}

/** An area as an entry in the list down the side of a widened panel. */
function areaEntry(area: PanelArea, nav: AreaNav): SchemaNode {
  const on = nav.isOpen(area);
  return when(area.when, {
    type: 'Row',
    props: {
      ...pressable(area, nav),
      gap: '250',
      ay: 'center',
      px: '250',
      py: 'item',
      r: 'item',
      bg: { $: `(${on}) ? 'selected' : 'transparent'` },
      hoverProps: { bg: { $: `(${on}) ? 'selected' : 'item-hover'` } },
      transition: 'background-color 150',
    },
    children: [areaChip(area.icon, '1.875rem'), areaWords(area)],
  });
}

/** A line between groups of the list. */
const listRule: SchemaNode = {
  type: 'Column',
  props: { height: '1px', bg: 'border', flexShrink: '0', mx: '250', my: '200' },
};

/** A square control in the panel's top, named by its tooltip. */
const windowButton = (icon: SchemaProp, label: SchemaProp, onClick: SchemaProp): SchemaNode => ({
  type: 'we-tooltip',
  props: { content: label, placement: 'bottom' },
  children: [
    {
      type: 'we-button',
      props: { variant: 'ghost', size: 'sm', square: true, label, color: 'text-muted', onClick },
      children: [{ type: 'we-icon', props: { name: icon } }],
    },
  ],
});

/** The open area's name, as an expression; the first area's while none is. */
const openLabel = (opts: AreaPanelOptions): string =>
  opts.areas
    .slice(1)
    .reduceRight((rest, area) => `(${opts.isOpen(area)}) ? (${nameOf(area)}) : (${rest})`, nameOf(opts.areas[0]));

/** The measure as an expression, to choose between it and the whole panel. */
const measureOf = (opts: AreaPanelOptions): string => {
  const measure = opts.measure ?? '696px';
  return typeof measure === 'string' ? `'${measure}'` : `(${(measure as { $: string }).$})`;
};

/** What scrolls: the hub or the open area. Fills what is left, and scrolls rather than growing. */
export const panelScroller = (children: SchemaNode[], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'Column',
  props: { flex: '1', minHeight: '0', minWidth: '0', overflowY: 'auto', gap: 'peers', p: '400', ...props },
  children,
});

/**
 * The panel: its top, then the hub or an area docked, or the list and the open area widened. The
 * caller gives it a surface to measure (`WIDE`) and a ground.
 */
export function areaPanel(opts: AreaPanelOptions): SchemaNode {
  const widened = `weApp.layout.dockPlacement['${opts.dock}'].maximised`;
  const label = openLabel(opts);

  /** Back to the hub, naming the panel above the area it leaves. */
  const back: SchemaNode = {
    type: 'Row',
    props: {
      role: 'button',
      tabindex: 0,
      gap: 'related',
      ay: 'center',
      cursor: 'pointer',
      minWidth: '0',
      flex: '1',
      onClick: opts.goTo(''),
      'aria-label': opts.backLabel,
    },
    children: [
      { type: 'we-icon', props: { name: 'caret-left', size: '500', color: 'text-muted' } },
      {
        type: 'Column',
        props: { gap: '0', minWidth: '0' },
        children: [
          text([{ $: opts.backContext }], { fontSize: '100', color: 'text-muted', truncate: true }),
          text([{ $: label }], { fontSize: '300', fontWeight: 'medium', truncate: true }),
        ],
      },
    ],
  };

  /** The top, which the panel draws itself (its dock gives it no titlebar). */
  const top: SchemaNode = {
    type: 'Row',
    props: {
      gap: 'peers',
      ay: 'center',
      pl: 'bar',
      /* pinned: no family: header end inset narrower than bar, to hold a button */ pr: '300',
      py: 'bar',
      minHeight: '62px',
      flexShrink: '0',
      borderBottom: '1px solid border',
    },
    children: [
      {
        type: '$if',
        props: {
          condition: { $: `(${opts.atHub}) || ${WIDE}${opts.unavailable ? ` || (${opts.unavailable.when})` : ''}` },
          then: opts.identity,
          else: back,
        },
      },
      {
        type: 'Row',
        props: { gap: 'lines', flexShrink: '0' },
        children: [
          // Not on a phone, where the panel is a sheet and has nothing wider to become.
          {
            type: '$if',
            props: {
              condition: { $: `!weApp.layout.dockGeometry['${opts.dock}'].sheet` },
              then: windowButton(
                { $: `${widened} ? 'arrows-in-simple' : 'arrows-out-simple'` },
                { $: `${widened} ? 'Dock' : 'Expand'` },
                { $invoke: 'weApp.layout.toggleMaximiseDock', args: [opts.dock] },
              ),
            },
          },
          windowButton('x', 'Close', opts.close),
        ],
      },
    ],
  };

  const docked: SchemaNode = panelScroller([
    opts.hub ? { type: '$if', props: { condition: { $: opts.atHub }, then: opts.hub, else: opts.body } } : opts.body,
  ]);

  const wide: SchemaNode = {
    type: 'Row',
    props: { flex: '1', minHeight: '0', ay: 'stretch' },
    children: [
      {
        type: 'Column',
        props: {
          width: '290px',
          flexShrink: '0',
          gap: 'lines',
          px: '250',
          py: '350',
          overflowY: 'auto',
          bg: 'chrome',
          borderRight: '1px solid border',
        },
        children: opts.areas.flatMap((area) => [...(area.ruleAbove ? [listRule] : []), areaEntry(area, opts)]),
      },
      panelScroller(
        [
          {
            type: 'Column',
            props: {
              gap: 'group',
              width: '100%',
              maxWidth: opts.fill ? { $: `(${opts.fill}) ? 'none' : ${measureOf(opts)}` } : (opts.measure ?? '696px'),
              mx: 'auto',
              ...(opts.fill && { flex: { $: `(${opts.fill}) ? '1' : 'none'` }, minHeight: '0' }),
            },
            children: [
              opts.titled
                ? {
                    type: '$if',
                    props: {
                      condition: { $: opts.titled },
                      then: text([{ $: label }], { fontSize: '500', fontWeight: 'semibold', tag: 'h1' }),
                    },
                  }
                : text([{ $: label }], { fontSize: '500', fontWeight: 'semibold', tag: 'h1' }),
              opts.wideBody ?? opts.body,
            ],
          },
        ],
        { px: '600', pt: '550', pb: '800' },
      ),
    ],
  };

  const arranged: SchemaNode = { type: '$if', props: { condition: { $: WIDE }, then: wide, else: docked } };
  return {
    type: 'Column',
    props: { width: '100%', flex: '1', minHeight: '0' },
    children: [
      top,
      opts.unavailable
        ? {
            type: '$if',
            props: {
              condition: { $: opts.unavailable.when },
              then: panelScroller([opts.unavailable.node]),
              else: arranged,
            },
          }
        : arranged,
    ],
  };
}
