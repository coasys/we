/**
 * A rail that widens when you point at it — the shape of WE's shell sidebar, as nodes.
 *
 * ## Why this is a fragment and not the widget it replaced
 *
 * `CollapsibleSidebar` (`@we/widgets`, now deleted) was a layer-5 widget whose entire job was
 * arrangement, and it was reached through an `items` array: data in, but not structure. That is the
 * distinction the project turns on. A prop is a customisation somebody predicted and shipped; a node
 * tree is every customisation, including the ones nobody thought of. Asked to put a second line
 * under a space's name, or a progress bar in a group header, or a section that is neither an item
 * nor a group, the widget's answer was "wait for a release" and the follow-up had no answer at all.
 *
 * Nothing in it needed code. Hover is two event handlers, the width is a transition, the group
 * collapse is a `reveal`, and the reorder is `we-sortable` — which is a primitive precisely because
 * pointer capture and drag geometry *are* code.
 *
 * ## Ambient scope
 *
 * `railShell` declares two fields that its contents read, rather than threading them down:
 *
 * | Field             | Type    | Written by                | Read by                       |
 * | ----------------- | ------- | ------------------------- | ----------------------------- |
 * | `expanded`        | boolean | `railShell` (hover)       | `railItem`, `railGroup`       |
 * | `collapsedGroups` | array   | `railGroup` (its header)  | `railGroup` (its items)       |
 * | `railInset`       | string  | `railShell` (its width)   | `railItem`, `railGroup`       |
 *
 * So `railItem` and `railGroup` are only valid inside a `railShell`. That is the same contract
 * `cardShell` has with `displayMode`, and it fails the same way if broken: `$local` warns to the
 * console and resolves to undefined, so the rail renders and simply never opens.
 *
 * `collapsedGroups` holds ids rather than one boolean per group, which is what lets a template
 * generate its groups from a `$query` — see `$toggleLocalIn` in OPERATORS.md.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { expr } from '@we/schema-shared';
import type { AvatarTone } from '@we/tokens';

import type { Content } from '../types.ts';
import { badgedAvatar } from './badgedAvatar.ts';

/**
 * How long the rail takes to open, in ms, and the duration its own reveals agree on.
 *
 * Deliberately the same number as the `300` animation token (250ms at the default theme), because
 * the shell's width uses the token — a theme's `animationSpeed` preset overrides those, so a
 * reduced-motion setting reaches it — while the reveals take a number, `TransitionEffect.duration`
 * being ms. Two routes to one value; if the token's definition changes, this has to follow it or
 * the label will finish after the rail it sits in.
 */
const DURATION_MS = 250;

/** The fade is shorter than the movement so the label is legible before the rail stops. */
const FADE_MS = 150;

/**
 * How a rail's labels arrive as it opens: sideways from nothing, in step with the rail. Exported so
 * anything else a rail shows only while open (an app's name beside its mark) arrives with them.
 */
export const RAIL_REVEAL = [
  { type: 'reveal' as const, axis: 'inline' as const, duration: DURATION_MS },
  { type: 'fade' as const, duration: FADE_MS },
];
const revealInline = RAIL_REVEAL;

/**
 * A group's own open/close (its caret, not the rail's hover-expand) has no width transition to
 * stay in sync with, so it keeps the timing the widget always used rather than `DURATION_MS` —
 * `CollapsibleSidebar`'s default `transitionDuration` (300) and its `* 0.6` opacity fraction, both
 * `ease-in-out`. `reveal`/`fade` default to `ease`, which reads as visibly quicker off the start
 * even at an equal duration, so the easing has to be named explicitly here too.
 */
const GROUP_DURATION_MS = 300;
const GROUP_FADE_MS = 180;

const revealBlock = [
  { type: 'reveal' as const, duration: GROUP_DURATION_MS, easing: 'ease-in-out' },
  { type: 'fade' as const, duration: GROUP_FADE_MS, easing: 'ease-in-out' },
];

/**
 * The square every row's face sits in: an avatar fills it, an icon is centred in it.
 *
 * The `sm` avatar's size. One slot for both is what makes every label on the rail start at the same
 * x, whether its row leads with a face or a glyph, and what the collapsed rail centres.
 */
const FACE = '2rem';

/**
 * A tile's side and corner — see `RailItemOptions.face`. The corner is the avatar's own `tile`
 * proportion, so an icon tile and a space's tile beside it are one shape.
 */
const TILE = '2.625rem';
// The same 42px as a scale step, for the `size` props that take one.
const TILE_STEP = '1050';
// The theme's tile family, which a space's tile reads too (`tileRadius`, 30% unless set).
const TILE_RADIUS = 'tile';
/**
 * A person's face in a rail of tiles. A circle is a different shape from the tiles around it, and
 * that is enough to tell a person from a place: at 30px it also read as a smaller thing than the
 * tiles. At 38px it lines up with a 42px rounded square, since a circle has no corners to fill.
 */
const PERSON = '950'; // 38px

/*
  What a theme can set on a rail of tiles, as `components.rail`: the space between tiles (`gap`), a
  tool square's corner (`radius`), its glyph's size and colour at rest (`iconSize`, `text`), and a
  ring round the place on screen (`selected.shadow`). Each falls back to the rail's own look, so a
  theme that sets none draws the rail as it was.
*/
/** Between a rail's tiles: the theme's `components.rail.gap`, else this space step. */
export const railGap = (step: string): string => `var(--we-theme-rail-gap, var(--we-space-${step}))`;
const TOOL_RADIUS = 'var(--we-theme-rail-radius, var(--we-theme-tile-radius, 30%))';
const TOOL_ICON_SIZE = 'var(--we-theme-rail-icon-size, var(--we-size-500))';
const TOOL_TEXT = 'var(--we-theme-rail-text, var(--we-role-text-faint))';
const PLACE_RING = 'var(--we-theme-rail-selected-shadow, none)';
/*
  The rail's parts, as a theme sets them (`components.rail.parts`, COMPONENT_PARTS in @we/tokens): the
  pip at the edge beside the place on screen, and how far a place not on screen steps back.
*/
const PIP_WIDTH = 'var(--we-theme-rail__pip-width, 5px)';
const PIP_HEIGHT = 'var(--we-theme-rail__pip-height, 10px)';
const PIP_RADIUS = 'var(--we-theme-rail__pip-radius, 0 4px 4px 0)';
const PIP_FILL = 'var(--we-theme-rail__pip-fill, var(--we-role-text))';
const PLACE_OPACITY = 'var(--we-theme-rail__place-opacity, 0.5)';
const PLACE_SATURATION = 'var(--we-theme-rail__place-saturation, 0.55)';

/** What a row's label leaves clear at its end for the row's own control — see `RailItemOptions.action`. */
const ACTION_ROOM = '2rem';

/** Between the rail's edge and its rows — what keeps a lit row's background off the border. */
const EDGE = '200';

/**
 * How far in from its row's edge a face sits: whatever puts its centre on the collapsed rail's
 * centre.
 *
 * Fixed padding could only centre the face at one rail width, and only by luck. The kit's 12px row
 * and list padding happened to suit its own 80px default (12 + 12 + 32 + 12 + 12 = 80) and nothing
 * else: at a 72px rail a 56px row overflowed the 47px it had, all of it to the right, and every
 * face sat four and a half pixels off centre. Derived from the width instead, so any width centres.
 *
 * The same inset holds while the rail opens, so a face never moves; only its label arrives. Centring
 * by alignment instead would have slid each face sideways as the rail widened and then snapped it
 * back to the start when the label mounted.
 */
function railInset(collapsedWidth: string, border: string): string {
  const borderPx = border === '0' ? 0 : Number(/^(\d+(?:\.\d+)?)px\b/.exec(border.trim())?.[1] ?? 0);
  return `calc((${collapsedWidth} - ${borderPx}px - ${FACE}) / 2 - var(--we-space-${EDGE}))`;
}

interface RailShellBase {
  /** The rail's contents — `railItem`s and `railGroup`s, usually. */
  children: SchemaNode[];
  /** Pinned above the scrolling items — a logo, typically. */
  header?: SchemaNode;
  /** Pinned below them, outside the scroll region. */
  footer?: SchemaNode;
  /** Which edge it lives on. Decides which side the border falls on. Defaults to 'left'. */
  side?: 'left' | 'right';
  /** Width when closed. Defaults to '80px' — `SIDEBAR_PX` in the shell's dock geometry. */
  collapsedWidth?: string;
  /** Width when open. Defaults to '240px'. */
  expandedWidth?: string;
  /** Defaults to 'fixed', so the rail overlays rather than displacing the page. */
  position?: 'static' | 'fixed' | 'absolute';
  /**
   * A z-index token name (`'chrome'`) or a raw number.
   *
   * A rail that overlays wants the token: `chrome` is the layer that sits above a module's docked
   * panel, which a bare number can only match by knowing what `sticky` happens to be today.
   */
  zIndex?: number | string;
  /** Defaults to 'neutral-50'. */
  bg?: string;
  /**
   * Border shorthand on the rail's outer edge (right, for a `side: 'left'` rail; left otherwise).
   * Defaults to '1px solid neutral-200'. Pass '0' to omit it — for a rail that shares its
   * background with whatever sits beside it, where the seam only draws a line nothing else needs.
   */
  border?: string;
  /**
   * Start open. Defaults to false. An expression is read once, as the rail mounts: an app keeping
   * whether its rail is pinned somewhere of its own seeds the rail from there.
   */
  defaultExpanded?: boolean | SchemaProp;
  /** Between rows, a space token or a length. Defaults to '200'; a rail of tiles wants a little more air. */
  gap?: string;
  /**
   * Where the rows sit when there are fewer than fill the rail: `center` (the default) or `start`,
   * under the header, for a rail of tiles that reads from its mark down.
   */
  align?: 'center' | 'start';
  /**
   * Extra `$localState` fields, declared on the rail's own node.
   *
   * A rail holds controls, and a control that opens a dialog needs a flag declared by an *ancestor
   * of the button*, not merely of the dialog — undeclared, `$setLocal` warns and no-ops, so the
   * control renders, takes the click and does nothing. The rail is the only node above every item
   * in it, so a caller with such a control has nowhere else to put one.
   */
  localState?: Record<string, unknown>;
  /**
   * Ids of groups that start collapsed.
   *
   * Here rather than an option on `railGroup`, because a group declaring its own `$localState`
   * would *shadow* this shell's set for its own subtree — its toggle would work, in a private copy
   * nothing else could see. One set, declared once, is the whole point of holding ids.
   */
  initialCollapsedGroups?: SchemaProp[];
  /**
   * While true, the rail is a phone's: a bar across the top of the window, or the whole window.
   *
   * A phone has no width to give a rail beside the page, so the rail and the page take turns. Closed,
   * the rail is a bar `compactHeight` tall that shows only its `header`; open, it covers the window,
   * every row labelled. Put a control in the `header` carrying `{ $toggleLocal: 'expanded' }` — it is
   * the one way between the two — and close the rail behind every row that goes somewhere
   * (`closeWhenCompact`), so choosing a place shows it. The app declares the bar as its narrow
   * frame (`meta.frame.narrow`), which is what moves the page down to clear it.
   *
   * The pointer arriving does not open it either. A tap is reported as the pointer arriving, and
   * nothing reports it leaving until the next tap lands somewhere else, so a hover rail on a phone
   * opened under the first press and stayed open over the page it led to.
   *
   * An expression, because it is a fact about the window rather than about the rail (WE's sidebar
   * passes `layoutStore.narrowWindow`; a space's template answers to its own surface's tier instead —
   * the window is chrome's to read).
   */
  compact?: SchemaProp;
  /** How tall the bar is while `compact` and closed. Defaults to '56px'. */
  compactHeight?: string;
  /**
   * While this holds, the shut bar is not drawn at all — an expression, for the same reason
   * `compact` is.
   *
   * A cover can ask for the *whole* window, the app's chrome with the page (`COVER_ATTR="window"`
   * in app-shell's `windowCover.ts`), and the host answers by taking the frame's bands away — but
   * the bar is the rail's own to remove, and a bar left drawn stands over a cover it can no longer
   * be cleared of. Scoped to `shut`, because the bar is all the rail is then; an open rail is a
   * cover itself and is never asked to hide. The caller passes the same fact the frame reads
   * (`layoutStore.chromeCovered`).
   */
  barHidden?: SchemaProp;
}

/**
 * A rail is opened by the pointer or by a control, and only the second is worth remembering.
 *
 * `expanded` is one flag doing one of two jobs. Under `hoverExpand` it tracks *where the pointer
 * is*, which is not a preference and must not outlive the session: the only way it becomes true is
 * somebody's cursor passing over, and the only thing that sets it back is a `mouseleave` — an event
 * that is simply not delivered if the element is removed while the pointer is over it, or if the
 * window loses focus there. Persisted, a single missed one is remembered on that device for good,
 * and the rail comes back open on every reload with nothing to close it but hovering it again.
 *
 * With `hoverExpand: false` the flag means what the option says — somebody pressed a control to pin
 * it open — and remembering that is right. So the two are exclusive by type rather than by a note
 * somebody reads afterwards. This is written down because it was got wrong: WE's own sidebar
 * persisted its hover state.
 */
export type RailShellOptions = RailShellBase &
  (
    | {
        /** Open on hover. The default. Hover is not a preference, so there is nothing to persist. */
        hoverExpand?: true;
        persistKey?: never;
      }
    | {
        /** Nothing opens the rail by itself — put a control in the `header` carrying
         *  `{ $toggleLocal: 'expanded' }`. */
        hoverExpand: false;
        /**
         * Remember whether it was pinned open, per device, under this localStorage key.
         *
         * A preference rather than view state: it is about how somebody likes their own window, and
         * a shared link has no business imposing it on whoever opens it. Namespace the key.
         */
        persistKey?: string;
      }
  );

export function railShell(opts: RailShellOptions): SchemaNode {
  const side = opts.side ?? 'left';
  const hoverExpand = opts.hoverExpand ?? true;
  // Belt as well as braces: the type refuses the pair, and so does this, for a caller reaching the
  // fragment from untyped JSON.
  const persistKey = hoverExpand ? undefined : opts.persistKey;
  const border = opts.border ?? '1px solid neutral-200';
  const collapsedWidth = opts.collapsedWidth ?? '80px';
  const width = expr`local.expanded ? ${opts.expandedWidth ?? '240px'} : ${collapsedWidth}`;
  const compact = opts.compact;
  // Shut to the bar: only the header is drawn. A rail that is never compact is never shut.
  const shut = compact === undefined ? undefined : expr`${compact} && !local.expanded`;
  /*
    Nor is even the bar drawn while the whole window is a cover's — see `barHidden`. Scoped to
    `shut`: it is the bar the cover must not stand over, and the same `display` trick the shut
    children use, so `expanded` and every fold survives the cover letting go.
  */
  const barGone = shut !== undefined && opts.barHidden !== undefined ? expr`${shut} && ${opts.barHidden}` : undefined;
  // `display` rather than an `$if`, so what the rail holds (a folded group, a scroll position)
  // is where it was when the rail opens again.
  const hiddenWhileShut = shut === undefined ? {} : { display: expr`${shut} ? 'none' : 'flex'` };
  /*
    Open and compact, the rail is the whole window, and what it covers must not be reachable behind
    it: Tab past its last control landed on the covered page, and a screen reader read it out. The
    host does that part, for any element marked as covering the window (`COVER_ATTR` in app-shell's
    `windowCover.ts`): everything else is made inert, Tab is kept inside, and focus goes back to
    what opened it — the Menu button — once it closes. Escape is the rail's, since only the rail
    holds the flag that closes it.
  */
  const covering = compact === undefined ? undefined : expr`${compact} && local.expanded`;

  return {
    type: 'Column',
    props: {
      width: compact === undefined ? width : expr`${compact} ? '100%' : ${width}`,
      ...(shut !== undefined && { height: expr`${shut} ? ${opts.compactHeight ?? '56px'} : '100%'` }),
      // The token, not a number of ms — this is the one duration here that can be a token, and a
      // theme's animationSpeed preset overrides it. See DURATION_MS.
      transition: 'width 300 ease-in-out',
      ...(shut === undefined && { height: '100%' }),
      // A rail never scrolls sideways: labels truncate and icons are a fixed width. Left to
      // compute, `overflow-x` becomes `auto` the moment `overflow-y` is set, and content caught
      // mid-open is briefly wider than the rail — enough to grow a horizontal scrollbar that takes
      // height from the bottom and shifts everything up.
      overflow: 'hidden',
      bg: opts.bg ?? 'neutral-50',
      ...(border !== '0' && (side === 'left' ? { borderRight: border } : { borderLeft: border })),
      position: opts.position ?? 'fixed',
      ...(opts.zIndex !== undefined && { zIndex: opts.zIndex }),
      ...(opts.position !== 'static' && { top: '0', [side]: '0' }),
      ...(barGone !== undefined && { display: expr`${barGone} ? 'none' : 'flex'` }),
      ...(covering !== undefined && {
        'data-we-covers-window': expr`${covering} ? 'true' : 'false'`,
        onKeyDown: {
          $if: { condition: expr`${covering} && event.key == 'Escape'`, then: { $setLocal: 'expanded', value: false } },
        },
      }),
      ...(hoverExpand && {
        onMouseEnter:
          opts.compact === undefined
            ? { $setLocal: 'expanded', value: true }
            : { $if: { condition: expr`!${opts.compact}`, then: { $setLocal: 'expanded', value: true } } },
        onMouseLeave: { $setLocal: 'expanded', value: false },
      }),
    },
    $localState: {
      expanded: {
        type: 'boolean',
        initial: opts.defaultExpanded ?? false,
        ...(persistKey && { persist: persistKey }),
      },
      collapsedGroups: { type: 'array', initial: opts.initialCollapsedGroups ?? [] },
      // A constant rather than state, held here because this is the one node every row is under.
      railInset: { type: 'string', initial: railInset(collapsedWidth, border) },
      // Last, so a caller's field cannot shadow the two the rail runs on.
      ...(opts.localState ?? {}),
    },
    children: [
      ...(opts.header ? [opts.header] : []),
      {
        type: 'Column',
        props: {
          flex: '1',
          width: '100%',
          px: EDGE,
          py: '300',
          overflowY: 'auto',
          overflowX: 'hidden',
          ...hiddenWhileShut,
        },
        /*
          Centred by its margins rather than by the scroller. A scroller that centres what is taller
          than itself puts the top of it above where scrolling can reach: with a dozen spaces the rows
          above the list were gone. Margins share out only the room there is.
        */
        children: [
          {
            type: 'Column',
            props: {
              width: '100%',
              gap: opts.gap ?? '200',
              ...(opts.align === 'start' ? { mb: 'auto' } : { my: 'auto' }),
              flexShrink: '0',
            },
            children: opts.children,
          },
        ],
      },
      ...(opts.footer
        ? [
            {
              type: 'Column',
              props: { width: '100%', gap: opts.gap ?? '200', px: EDGE, py: '300', ...hiddenWhileShut },
              children: [opts.footer],
            },
          ]
        : []),
    ],
  };
}

/**
 * Shut a `compact` rail behind a press — on each row that goes somewhere.
 *
 * A compact rail covers the page while it is open, so a row that left it open after somebody chose
 * where to go would cover the place they chose. On each row rather than once on the rail, because a
 * press on a group heading folds the group and should leave the rail open to show the fold. Does
 * nothing while the rail is not compact: there the pointer leaving closes it.
 *
 * What shuts defaults to the rail's own `expanded` flag. A caller whose openness lives elsewhere
 * passes `then` — a space tree drawn as a `PanelLane` on a phone rather than as a compact rail,
 * whose rows fold the lane (`layout.setLaneCollapsed`) instead of clearing a local here.
 */
export function closeWhenCompact(compact: SchemaProp, then?: SchemaProp): SchemaProp {
  return { $if: { condition: compact, then: then ?? { $setLocal: 'expanded', value: false } } };
}

export interface RailButtonOptions {
  /** Phosphor icon name. The whole of the button — there is no label. */
  icon: SchemaProp;
  /** What it is, in words. Not optional: an icon-only control has no other way to say. */
  tooltip: SchemaProp;
  /** Highlights it, which is what makes a rail of these read as tabs rather than as buttons. */
  active?: SchemaProp;
  /**
   * Draws a spinner in place of the icon — something is happening behind this button.
   *
   * The one place a rail can say "a pass is running" to somebody who has not opened the panel. In
   * place of the icon rather than beside it, because a rail button is a square with one glyph in
   * it and a second object makes the column's width a lie, exactly as a label would.
   */
  busy?: SchemaProp;
  /** Action token, or an array of them. */
  onClick?: SchemaProp;
  /** Which side the tooltip opens on. Defaults to `left`, for a right-edge rail. */
  tooltipPlacement?: 'top' | 'bottom' | 'left' | 'right';
}

/**
 * One button in a rail that never opens — an icon, a tooltip, and a lit state.
 *
 * The sibling of {@link railItem}, for the other kind of rail. `railItem` is a row in something that
 * widens on hover to show labels, so it is full-width, left-aligned, and its label is the thing that
 * appears. This is for a rail that stays icon-wide: a square button, named only by its tooltip.
 *
 * Extracted because it was written three times — the two module launchers in WE's chrome rail, and
 * again inside `pickerPopover` for the template and theme pickers that sit in the same rail — and
 * the three had already drifted: two lit up with `variant: 'soft'` when active while the
 * settings button had no active state to drift *to*, so it was the one row of that rail that could
 * never show you where you were. A rail whose buttons disagree about what "selected" looks like is
 * not a set of tabs, and that is the only thing the arrangement was for.
 *
 * `square` matters more than it looks: a `we-button`'s side padding is sized for a word, so an
 * icon-only button without it is a wide rectangle with a glyph adrift in the middle of it, and a
 * column of them makes the rail's width a lie.
 *
 * Portable — it names no store, so a feature module can render its own rail button rather than
 * approximating one.
 */
export function railButton(opts: RailButtonOptions): SchemaNode {
  return {
    type: 'we-tooltip',
    props: { content: opts.tooltip, placement: opts.tooltipPlacement ?? 'left' },
    children: [
      {
        type: 'we-button',
        props: {
          square: true,
          // The tooltip's words double as the accessible name: an icon-only button has none
          // otherwise, and a screen reader would announce an unnamed button.
          label: opts.tooltip,
          variant: expr`${opts.active ?? false} ? 'soft' : 'ghost'`,
          ...(opts.onClick !== undefined && { onClick: opts.onClick }),
        },
        children: [
          opts.busy === undefined
            ? { type: 'we-icon', props: { name: opts.icon } }
            : {
                type: '$if',
                props: {
                  condition: opts.busy,
                  then: { type: 'we-animated-icon', props: { name: 'spinner', size: 'xs' } },
                  else: { type: 'we-icon', props: { name: opts.icon } },
                },
              },
        ],
      },
    ],
  };
}

/**
 * One row of a `railShell`. Every row on a rail is one of these, including a module's launcher: a
 * module's own button part (`notes.toggleButton`) is a plain icon button for anywhere, and placed on a
 * rail it neither labels itself when the rail opens nor matches the rows around it. Draw the launcher
 * as a row instead — `onClick: { $invoke: 'shell.launchModule', args: ['notes:main'] }`.
 */
export interface RailItemOptions {
  label: Content;
  /** Phosphor icon name. Ignored when `avatar` is given. */
  icon?: SchemaProp;
  /**
   * A space or a person, rather than a destination.
   *
   * `hash` is optional and is the stable id — a uuid, a DID. It seeds the generated colour behind
   * the initials, so the colour survives a rename; pass a name and it does not. A row without one
   * still gets a colour, seeded from the name it has.
   */
  avatar?: {
    src: SchemaProp;
    name: SchemaProp;
    hash?: SchemaProp;
    /** A hue the space chose for itself, drawn instead of the one `hash` gives. */
    hue?: SchemaProp;
    /**
     * A person rather than a place, for a `tile` face: a smaller round face in the person's tint
     * rather than a vivid tile, and no current ring. A row face draws both kinds alike.
     */
    person?: boolean;
    /** For a `person` tile: their availability, a green dot on the face's corner while it holds. */
    present?: SchemaProp;
  };
  /** A count beside the label. Only visible while the rail is open. */
  badge?: Content;
  /** Highlights the row. Usually a `$eq` against a route segment or a store's active id. */
  active?: SchemaProp;
  /** Action token, or an array of them. */
  onClick?: SchemaProp;
  disabled?: SchemaProp;
  /**
   * Identifies the row to a `reorderable` group's drag handling. Required there, pointless
   * elsewhere — see `railGroup`.
   */
  id?: SchemaProp;
  /** Shown on hover while the rail is closed and the label is not readable. */
  tooltip?: SchemaProp;
  /**
   * Ring the row's avatar and mark it with a glyph — "something is live here".
   *
   * A ring rather than a dot, and on the avatar rather than beside the label, for one reason that
   * comes from the collapsed rail: a label-side badge is not rendered at all while the rail is
   * closed, which is exactly when an ambient cue is worth having.
   *
   * `tone` is an {@link AvatarTone}, shared with `AvatarStack` so a tone means one colour wherever
   * it is written. `success` is the default and is almost always right. Avoid `danger`: red is the
   * app's word for something being wrong, and spending it on a healthy call in progress makes the
   * genuinely wrong things harder to see.
   *
   * The glyph is what makes it legible — a coloured ring says "something", an icon says what. It
   * must read correctly without motion: a theme's reduced-motion setting zeroes the animation
   * tokens, so anything relying on a pulse to be noticed is invisible to those users.
   *
   * Needs an `avatar`; an icon row is a destination rather than a place, and has nothing for a
   * presence mark to be about. Drawn by {@link badgedAvatar}, which owns the geometry.
   */
  live?: { when: SchemaProp; icon: string; tone?: AvatarTone };
  /**
   * A second, smaller control at the end of the row, while the rail is open: a way to something about
   * the row's place without going there first (a space's settings beside the space).
   *
   * Beside the row's own button rather than inside it, since a button cannot hold another, and drawn
   * only while the rail is open: closed there is no room for it, and the row is a face to press.
   */
  action?: { icon: SchemaProp; label: string; onClick: SchemaProp };
  /**
   * A dot on the row's face: something new is there that the person has not seen — a reply that came
   * back while they were elsewhere. `urgent` is something there waits on them (a question to answer),
   * drawn in the warning colour and a step larger.
   *
   * On the face rather than beside the label, for the reason `live` is: a label-side badge is not
   * drawn while the rail is closed, which is when a cue that something happened elsewhere is worth
   * most. Unlike `live` it marks icon rows too: a destination can have news as well as a place.
   */
  /**
   * A context menu on the row: a right-click, a long press, Shift+F10 or the menu key open it, while
   * a press still goes where the row goes. Things to do with the row's place without going there
   * first (a space's settings, its invite link, leaving it). A `DropdownMenu` with `trigger:
   * 'context'`: `items` and `onSelect` are its own, and `heading` names the row above the entries,
   * since a menu opened on one of a column of tiles should say which.
   */
  menu?: {
    items: SchemaProp;
    onSelect: SchemaProp;
    heading?: SchemaProp;
    placement?: SchemaProp;
  };
  notice?: {
    when: SchemaProp;
    urgent?: SchemaProp;
    /**
     * How many, for a `tile` face: drawn as a number on the tile's corner in place of the dot while
     * it is above 0. A row face has its label's `badge` for a count, and ignores this.
     */
    count?: SchemaProp;
  };
  /**
   * How the row draws while the rail is shut.
   *
   * - `row` (the default): the face in a full-width row, whose label arrives as the rail opens.
   * - `tile`: a square the rail centres. An icon is a faint glyph that comes up on a fill under the
   *   pointer, the accent's fill while the row is current, with a notice in the danger colour on its
   *   corner (`notice.count` as a number). A place's avatar is a vivid rounded tile, dimmed unless it
   *   is current or live and up to full under the pointer or the keyboard, its notice a pill at the
   *   rail's edge and its `action` a small badge on the corner of whichever tile is hovered.
   *   A person's (`avatar.person`) is a smaller round face.
   *
   * A tile has no label, so it is for a rail that does not open under the pointer, named by its
   * `tooltip`. While such a rail is open (a phone's menu, where it covers the window) the row is
   * drawn as a row again, labelled. A rail that wants its tiles kept as they are while open, names
   * beside them, draws its own open rail around {@link railTile}.
   */
  face?: 'row' | 'tile';
}

/**
 * The face with a dot at its top corner while `when` holds. The dot is outside the face's box (a
 * wrapper the face's size), so a ringed avatar keeps its ring and an icon keeps its centre.
 */
function withNotice(face: SchemaNode, notice: NonNullable<RailItemOptions['notice']>): SchemaNode {
  const urgent = notice.urgent ?? false;
  return {
    type: 'Column',
    props: { position: 'relative', flex: '0 0 auto' },
    children: [
      face,
      {
        type: '$if',
        props: {
          condition: notice.when,
          then: {
            type: 'Column',
            props: {
              position: 'absolute',
              top: '-3px',
              right: '-3px',
              // The border is inside the box: a 2px ring round an 8px dot, or a 10px one.
              width: expr`${urgent} ? '14px' : '12px'`,
              height: expr`${urgent} ? '14px' : '12px'`,
              r: 'full',
              bg: expr`${urgent} ? 'warning' : 'accent'`,
              // A ring of the rail's own ground, so the dot reads against any face it sits on.
              border: '2px solid chrome',
              pointerEvents: 'none',
            },
          },
        },
      },
    ],
  };
}

/** Whether a label can also be an accessible name: a string, or an expression that reads one. */
const isName = (label: Content): label is string | { $: string } =>
  typeof label === 'string' || (typeof label === 'object' && label !== null && '$' in label && !('type' in label));

/**
 * A row drawn as a tile — see `RailItemOptions.face`. The square is centred in a full-width box, so a
 * place's notice pill can sit at the rail's own edge, outside the tile.
 *
 * Exported for a rail that draws its tiles its own way while it is open, rather than as `railItem`'s
 * labelled rows: the tile alone, with every cue it carries shut. `menu`, `id` and `face` are
 * `railItem`'s and are ignored here.
 */
/** How a tile sits in a larger entry that draws round it (WE's sidebar, a name beside the tile). */
export interface RailTileLayout {
  /**
   * Whether the tile is its own hover group. Off when the entry round it is one, so the pointer
   * anywhere on the entry brings the tile up and shows its badge: a member answers its nearest group.
   */
  hoverGroup?: boolean;
  /** When the action's corner badge is drawn, where the entry puts the action somewhere else at times. Default always. */
  badgeWhen?: SchemaProp;
  /**
   * When the tile draws at a list's size, 32px rather than the rail's 42px: while an open sidebar
   * names every tile, the entries are a list of names and their faces a row's. It eases between the
   * two with the sidebar's opening. A tool's square then leaves the fill under the pointer to the row
   * round it. Default never.
   */
  compact?: SchemaProp;
}

export function railTile(opts: RailItemOptions, layout: RailTileLayout = {}): SchemaNode {
  const active = opts.active ?? false;
  const compact = layout.compact ?? false;
  // A list's face: 32px, the shut rail's 42px otherwise. See `RailTileLayout.compact`.
  const side = layout.compact === undefined ? TILE : expr`${compact} ? '2rem' : ${TILE}`;
  const avatar = opts.avatar;
  const name = isName(opts.label) ? { label: opts.label } : {};

  const square: SchemaNode = avatar?.person
    ? {
        type: 'we-button',
        props: {
          variant: 'bare',
          p: '0',
          r: 'pill',
          position: 'relative',
          ...name,
          ...(opts.disabled !== undefined && { disabled: opts.disabled }),
          ...(opts.onClick !== undefined && { onClick: opts.onClick }),
        },
        children: [
          {
            type: 'we-avatar',
            props: {
              image: avatar.src,
              initials: avatar.name,
              ...(avatar.hash !== undefined && { hash: avatar.hash }),
              ...(avatar.hue !== undefined && { hue: avatar.hue }),
              size: layout.compact === undefined ? PERSON : expr`${compact} ? '800' : ${PERSON}`,
              shape: 'circle',
            },
          },
          ...(avatar.present !== undefined
            ? [
                {
                  type: '$if',
                  props: {
                    condition: avatar.present,
                    then: {
                      type: 'Column',
                      props: {
                        position: 'absolute',
                        right: '-1px',
                        bottom: '-1px',
                        width: '11px',
                        height: '11px',
                        r: 'pill',
                        bg: 'success',
                        ring: '0 0 0 2px var(--we-role-chrome)',
                        pointerEvents: 'none',
                      },
                    },
                  },
                },
              ]
            : []),
        ],
      }
    : avatar
      ? {
          type: 'we-button',
          props: {
            variant: 'bare',
            width: side,
            height: side,
            p: '0',
            r: TILE_RADIUS,
            /*
              No ring on the space on screen: the pip at the rail's edge says which it is, and the
              others step back. Dimmed and drained of some colour, they come up to full under the
              pointer or the keyboard (the row's hover group), easing both ways. A space with a call
              live in it is never dimmed, since its ring is the news. The strength is the theme's:
              `components.rail.parts.place`'s `opacity` and `saturation`.
            */
            ...(layout.compact === undefined
              ? { ring: expr`(${active}) ? ${PLACE_RING} : 'none'` }
              : { ring: expr`(${active}) && !(${compact}) ? ${PLACE_RING} : 'none'` }),
            opacity: expr`(${active}) || (${opts.live?.when ?? false}) ? 1 : ${PLACE_OPACITY}`,
            filter: expr`(${active}) || (${opts.live?.when ?? false}) ? 'none' : ${`saturate(${PLACE_SATURATION})`}`,
            transition: 'opacity 200, filter 200, width 200, height 200',
            groupHoverProps: { opacity: 1, filter: 'none' },
            ...name,
            ...(opts.disabled !== undefined && { disabled: opts.disabled }),
            ...(opts.onClick !== undefined && { onClick: opts.onClick }),
          },
          children: [
            {
              type: 'we-avatar',
              props: {
                image: avatar.src,
                initials: avatar.name,
                ...(avatar.hash !== undefined && { hash: avatar.hash }),
                ...(avatar.hue !== undefined && { hue: avatar.hue }),
                size: layout.compact === undefined ? TILE_STEP : expr`${compact} ? '800' : ${TILE_STEP}`,
                shape: 'tile',
                fill: 'vivid',
                ...(opts.live && {
                  ringColor: expr`${opts.live.when} ? ${opts.live.tone ?? 'success'} : ''`,
                  ringWidth: '2.5px',
                }),
              },
            },
          ],
        }
      : {
          type: 'we-button',
          props: {
            variant: 'ghost',
            width: side,
            height: side,
            p: '0',
            r: TOOL_RADIUS,
            ax: 'center',
            ay: 'center',
            ...name,
            ...(opts.disabled !== undefined && { disabled: opts.disabled }),
            ...(opts.onClick !== undefined && { onClick: opts.onClick }),
            /*
              Quiet at rest: a faint glyph with no fill, so the rail's tools sit back as the spaces
              not on screen do, and come up to the text colour on a fill under the pointer or the
              keyboard. The accent's fill while current.
            */
            bg: expr`${active} ? 'accent' : 'transparent'`,
            color: expr`${active} ? 'on-accent' : ${TOOL_TEXT}`,
            transition: 'color 200, background-color 200, width 200, height 200',
            // In a list (`compact`) the row round the square takes the fill under the pointer.
            hoverProps: expr`${active} ? { bg: 'accent-hover', color: 'on-accent' } : ${compact} ? { color: 'text' } : { bg: 'item-hover', color: 'text' }`,
            focusProps: expr`${active} ? { color: 'on-accent' } : ${compact} ? { color: 'text' } : { bg: 'item-hover', color: 'text' }`,
            activeProps: expr`${active} ? { bg: 'accent-active', color: 'on-accent' } : { bg: 'surface-active', color: 'text' }`,
          },
          children: [
            {
              type: 'we-icon',
              props: {
                name: opts.icon ?? '',
                size: layout.compact === undefined ? TOOL_ICON_SIZE : expr`${compact} ? '450' : ${TOOL_ICON_SIZE}`,
              },
            },
          ],
        };

  const tooltipped: SchemaNode = opts.tooltip
    ? { type: 'we-tooltip', props: { content: opts.tooltip, placement: 'right' }, children: [square] }
    : square;

  /*
    The corner: a count while there is one to give, the dot otherwise. The pill is ringed in the rail's
    colour, so it reads against the tile it overlaps.
  */
  const notice = opts.notice;
  const count = notice?.count;
  const urgent = notice?.urgent ?? false;
  const dot: SchemaNode | undefined = notice && {
    type: '$if',
    props: {
      condition: notice.when,
      then: {
        type: 'Column',
        props: {
          position: 'absolute',
          top: '-2px',
          right: '-2px',
          width: expr`${urgent} ? '12px' : '10px'`,
          height: expr`${urgent} ? '12px' : '10px'`,
          r: 'pill',
          bg: expr`${urgent} ? 'warning' : 'danger'`,
          ring: '0 0 0 3px var(--we-role-chrome)',
          pointerEvents: 'none',
        },
      },
    },
  };
  const corner: SchemaNode[] = !dot
    ? []
    : count === undefined
      ? [dot]
      : [
          {
            type: '$if',
            props: {
              condition: expr`${count} > 0`,
              then: {
                type: 'Row',
                props: {
                  position: 'absolute',
                  top: '-4px',
                  right: '-6px',
                  minWidth: '18px',
                  height: '18px',
                  px: '5px',
                  r: 'pill',
                  bg: 'danger',
                  color: 'on-danger',
                  ring: '0 0 0 3px var(--we-role-chrome)',
                  ax: 'center',
                  ay: 'center',
                  pointerEvents: 'none',
                },
                children: [
                  {
                    type: 'we-text',
                    props: { fontSize: '100', fontWeight: '600', lineHeight: '1' },
                    children: [count],
                  },
                ],
              },
              else: dot,
            },
          },
        ];

  /*
    A place's pip at the rail's own edge: there while it is the place on screen, and while it has
    news. Not a dot on its corner: the corner is the vivid tile's colour, where a dot is lost, and the
    edge is where a rail of places says which one you are in and which has news. The warning colour
    when the news waits on the person.
  */
  const place = avatar && !avatar.person;
  const pipWhen: SchemaProp | undefined = !place
    ? undefined
    : notice
      ? expr`(${active}) || (${notice.when})`
      : opts.active;
  const pill: SchemaNode[] =
    pipWhen !== undefined
      ? [
          {
            type: '$if',
            props: {
              condition: pipWhen,
              then: {
                type: 'Column',
                props: {
                  position: 'absolute',
                  left: `calc(-1 * var(--we-space-${EDGE}))`,
                  top: '50%',
                  y: '-50%',
                  width: PIP_WIDTH,
                  height: PIP_HEIGHT,
                  bg: notice ? expr`${urgent} && (${notice.when}) ? 'warning' : ${PIP_FILL}` : PIP_FILL,
                  r: PIP_RADIUS,
                  pointerEvents: 'none',
                },
              },
            },
          },
        ]
      : [];

  /*
    The row's own control, as a badge on the tile's corner: a space's settings. On any tile, while
    the pointer or the keyboard is on it (the row's hover group), so every space's settings are one
    press away and none are drawn at rest. Hidden rather than absent, so it is in place the moment
    it is wanted; `visibility` keeps a hidden badge out of the tab order too.
  */
  const action = opts.action;
  const badge: SchemaNode[] = action
    ? [
        {
          type: '$if',
          props: {
            condition: layout.badgeWhen ?? true,
            then: {
              type: 'Column',
              props: {
                position: 'absolute',
                right: '-5px',
                bottom: '-5px',
                opacity: 0,
                visibility: 'hidden',
                transition: 'opacity 150, visibility 150',
                groupHoverProps: { opacity: 1, visibility: 'visible' },
              },
              children: [
                {
                  type: 'we-tooltip',
                  props: { content: action.label, placement: 'right' },
                  children: [
                    {
                      type: 'we-button',
                      props: {
                        variant: 'bare',
                        width: '1.25rem',
                        height: '1.25rem',
                        p: '0',
                        r: 'pill',
                        ax: 'center',
                        ay: 'center',
                        // A small raised disc, ringed in the rail's colour so it reads against the tile.
                        bg: 'surface-raised',
                        color: 'text',
                        border: '1px solid border',
                        ring: '0 0 0 2px var(--we-role-chrome)',
                        shadow: 'sm',
                        hoverProps: { color: 'accent-text' },
                        label: action.label,
                        onClick: action.onClick,
                      },
                      children: [{ type: 'we-icon', props: { name: action.icon, size: '300' } }],
                    },
                  ],
                },
              ],
            },
          },
        },
      ]
    : [];

  const faced: SchemaNode = {
    type: 'Column',
    props: { position: 'relative', flex: '0 0 auto' },
    children: [tooltipped, ...badge, ...(place ? [] : corner)],
  };

  return {
    type: 'Row',
    // A hover group: the pointer or the keyboard on the tile brings it up to full and shows its badge.
    props: { position: 'relative', width: '100%', ax: 'center', hoverGroup: layout.hoverGroup ?? true },
    children: [...pill, faced],
  };
}

export function railItem(opts: RailItemOptions): SchemaNode {
  if (opts.menu) {
    // The menu round the row, and the reorder id round the menu: a sortable reads its items' ids.
    const { menu, id, ...rest } = opts;
    const menued: SchemaNode = {
      type: 'DropdownMenu',
      props: {
        trigger: 'context',
        placement: menu.placement ?? 'right-start',
        // The rail's own scale: a md item's 32px glyph stands larger than the tile it was opened on.
        itemSize: 'sm',
        items: menu.items,
        onSelect: menu.onSelect,
        ...(menu.heading !== undefined && { heading: menu.heading }),
      },
      children: [railItem(rest)],
    };
    return id !== undefined
      ? { type: 'div', props: { 'data-we-id': id, style: { width: '100%' } }, children: [menued] }
      : menued;
  }
  if (opts.face !== 'tile') return railRow(opts);
  /*
    The tile while the rail is shut, the labelled row while it is open — open, a rail of tiles is a
    phone's menu over the window, where there is room for every row's name. `display` rather than an
    `$if`, so neither copy loses what it holds as the rail opens and shuts.
  */
  const row = railRow({ ...opts, id: undefined });
  const both: SchemaNode = {
    type: 'Column',
    props: { width: '100%' },
    children: [
      { type: 'Column', props: { width: '100%', display: { $: "local.expanded ? 'flex' : 'none'" } }, children: [row] },
      {
        type: 'Column',
        props: { width: '100%', display: { $: "local.expanded ? 'none' : 'flex'" } },
        children: [railTile(opts)],
      },
    ],
  };
  return opts.id !== undefined
    ? { type: 'div', props: { 'data-we-id': opts.id, style: { width: '100%' } }, children: [both] }
    : both;
}

function railRow(opts: RailItemOptions): SchemaNode {
  const active = opts.active ?? false;

  const live = opts.live;
  const tone = live?.tone ?? 'success';

  /*
    The face never gives up width; the label does, since it truncates.

    While the rail opens, a long label's reveal asks for more room than the row has yet, and the
    deficit came out of the avatar's box — which shrank around a disc that stayed its own size and
    centred in it, so face and name slid left together and back as the rail finished. The avatar's
    own `flex: '0 0 auto'` default was not holding on its host, so the row says it outright.
  */
  const unshrinking = (node: SchemaNode): SchemaNode => ({ ...node, props: { ...node.props, flexShrink: '0' } });

  const avatar = opts.avatar;
  /*
    A glyph is centred in the face's square at 24px rather than filling it.

    It took the `lg` button's own icon size, which is the whole 32px — a glyph that large beside 16px
    type made every icon row loose. And Phosphor draws inside a margin of its box, so the visible
    glyph started a little in from the padding and stopped a little short of the gap: more room to
    its left than the text had to its right, and a gap that looked wider than the padding around it.
    In the square, both sides of the glyph have the same room, and its label lines up with a face's.
  */
  const face: SchemaNode = unshrinking(
    avatar
      ? badgedAvatar({ avatar: { src: avatar.src, name: avatar.name, hash: avatar.hash, hue: avatar.hue }, size: 'sm' })
      : {
          type: 'Row',
          props: { width: FACE, height: FACE, ax: 'center', ay: 'center' },
          children: [{ type: 'we-icon', props: { name: opts.icon ?? '', size: 'sm' } }],
        },
  );

  /*
    The live mark: the same face, ringed and badged.

    All of the geometry moved to `badgedAvatar`, which is where it stopped being wrong at every
    avatar size but one. What is left here is the *condition* — when a rail row is live — which is
    the only part of this that was ever the rail's business.

    Only rows with an avatar can be marked, which is what `live` has always documented itself as
    doing ("ring the row's avatar"). An icon row is a destination rather than a place, so there is
    nothing there for a presence mark to be about.
  */
  const mark: SchemaNode =
    live && avatar
      ? {
          type: '$if',
          props: {
            condition: live.when,
            then: unshrinking(
              badgedAvatar({
                avatar: { src: avatar.src, name: avatar.name, hash: avatar.hash },
                size: 'sm',
                ring: tone,
                badge: { icon: live.icon, tone },
              }),
            ),
            else: face,
          },
        }
      : face;

  const noticed = opts.notice ? withNotice(mark, opts.notice) : mark;

  const button: SchemaNode = {
    type: 'we-button',
    props: {
      variant: 'ghost',
      size: 'lg',
      width: '100%',
      height: 'auto',
      ax: 'start',
      ay: 'center',
      gap: '200',
      py: '300',
      // From the rail's width, so the face is centred when the rail is closed — see `railInset`.
      px: { $: 'local.railInset' },
      /*
        The row's name, whether or not its label is showing. Closed, the label is unmounted and the
        row was a bare glyph that a screen reader announced as "button". Text only: a label written
        as nodes has no string to give.
      */
      ...(isName(opts.label) && { label: opts.label }),
      ...(opts.disabled !== undefined && { disabled: opts.disabled }),
      ...(opts.onClick !== undefined && { onClick: opts.onClick }),
      /*
        Roles, not steps. `accent-soft` is the role for a selected row and `accent-text` the accent
        used as a foreground; the steps these replace could not follow a theme's decision about
        either, and a rail is the most-looked-at chrome in the app.

        `accent-soft` is a small chroma shift from the `neutral-100` it replaces rather than a
        redesign — same lightness, the theme's primary saturation instead of its neutral one.
      */
      bg: expr`${active} ? 'accent-soft' : ''`,
      color: expr`${active} ? 'accent-text' : 'text-muted'`,
      /*
        The current row deepens on hover rather than losing its colour.

        `ghost` carries hover and active states of its own — `color: 'text'`, which is
        near-white in a dark theme — and a state object from the caller *replaces* the variant's
        rather than merging with it (see `getInstanceProps` in button.ts). So the row that had just
        been marked as where-you-are flashed back to looking like every other row the moment the
        pointer crossed it, which reads as a deselection.

        One step along the same hue instead: a hover that says "yes, this one" without restating the
        answer to a different question. The inactive arm repeats ghost's own values, since replacing
        the object means restating everything it would have set.
      */
      hoverProps: expr`${active} ? { bg: 'surface-active', color: 'accent-text' } : { bg: 'surface-hover', color: 'text' }`,
      activeProps: expr`${active} ? { bg: 'surface-active', color: 'accent-text' } : { bg: 'surface-active', color: 'text' }`,
    },
    children: [
      noticed,
      /*
        The label is mounted only while the rail is open, and arrives by opening sideways from
        nothing rather than by fading in at full width.

        `$if` rather than an always-present element narrowed to zero: at `collapsedWidth` there is
        no room for it, and a hidden-but-present label is still in the accessibility tree and still
        found by the browser's find-in-page.
      */
      {
        type: '$if',
        props: {
          condition: { $: 'local.expanded' },
          enterTransition: revealInline,
          exitTransition: revealInline,
          then: {
            type: 'Row',
            // Clear of the end control, so a long label truncates before it rather than under it.
            props: { gap: '200', ay: 'center', minWidth: '0', ...(opts.action && { pr: ACTION_ROOM }) },
            children: [
              // `we-button size="lg"` sets a font-size of its own for slotted content to inherit —
              // right for a label sat directly in the button, wrong for one this size. Pin it back
              // to the body size rather than the button's.
              { type: 'we-text', props: { truncate: true, fontSize: '300' }, children: [opts.label] },
              ...(opts.badge !== undefined
                ? [
                    {
                      type: 'we-badge',
                      // `on-accent`, not `on-inverse`: the fill under it is the accent, and
                      // `on-inverse` belongs to `surface-inverse` (the tooltip). The two are
                      // near-identical in a dark theme and diverge completely in a light one,
                      // where `on-inverse` stays light and the accent may not be dark enough to
                      // carry it. `on-accent` is derived against this exact fill, so it follows.
                      props: { size: 'sm', fontWeight: '600', bg: 'accent', color: 'on-accent' },
                      children: [opts.badge],
                    },
                  ]
                : []),
            ],
          },
        },
      },
    ],
  };

  // A tooltip is worth having only while the rail is closed, but it wraps the button either way —
  // it takes its own trigger, so the alternative is two copies of the button in an $if, and a
  // duplicated subtree is exactly how two call sites drift apart.
  //
  /*
    No width on the tooltip: it generates no box, so the button is the child of whatever contains
    the pair and its own `width: '100%'` resolves against that.

    It used to need one. While the host was `inline-flex` it shrink-wrapped its trigger, so the
    button's 100% had nothing definite to be 100% *of* and fell back to the label's content width —
    every rail item a different width. Giving the wrapper the width was the fix for a wrapper that
    should not have been in the way; now that it is not, the workaround would be a geometry prop on
    a boxless element, which does nothing and says so in development.
  */
  const withTooltip: SchemaNode = opts.tooltip
    ? { type: 'we-tooltip', props: { content: opts.tooltip, placement: 'right' }, children: [button] }
    : button;

  /*
    The end control over the row's right end, so the row keeps its whole width to be pressed and
    hovered as before; the label leaves it room (above).
  */
  const action = opts.action;
  const row: SchemaNode = action
    ? {
        type: 'Row',
        props: { position: 'relative', width: '100%', ay: 'center' },
        children: [
          withTooltip,
          {
            type: '$if',
            props: {
              condition: { $: 'local.expanded' },
              then: {
                type: 'Row',
                props: { position: 'absolute', right: '200', top: '0', height: '100%', ay: 'center' },
                children: [
                  {
                    type: 'we-tooltip',
                    props: { content: action.label, placement: 'right' },
                    children: [
                      {
                        type: 'we-button',
                        props: {
                          variant: 'ghost',
                          size: 'xs',
                          square: true,
                          color: 'text-muted',
                          label: action.label,
                          onClick: action.onClick,
                        },
                        children: [{ type: 'we-icon', props: { name: action.icon, size: 'xs' } }],
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      }
    : withTooltip;

  /*
    `data-we-id` goes on a native div, not on the button.

    Two reasons, both firm: a web component's non-event props are assigned as DOM *properties* by
    the renderer, so the attribute `we-sortable` looks for would never exist; and a native element
    is the one node type the validator has no prop list for, so a data attribute on it is not
    reported as unknown.

    `style: { width: '100%' }` is explicit rather than left to flex-stretch, because this div is
    also the one thing `we-sortable`'s drag geometry measures (see `_resolveItem` in sortable.ts) —
    worth keeping a definite, un-ambiguous width regardless of what its own parent's alignment
    happens to compute.
  */
  return opts.id !== undefined
    ? { type: 'div', props: { 'data-we-id': opts.id, style: { width: '100%' } }, children: [row] }
    : row;
}

/** The short way to describe a heading's action: one icon button with an accessible name. */
export interface RailGroupIconAction {
  icon: string;
  label: string;
  onClick: SchemaProp;
}

export interface RailGroupOptions {
  /**
   * Identifies the group in the shell's `collapsedGroups` set. Unique within one rail, and free to
   * be an expression (`{ $: 'category.id' }`) — which is the point: groups can come from data.
   */
  id: SchemaProp;
  label: Content;
  children: SchemaNode[];
  /** A count beside the heading. */
  badge?: Content;
  /**
   * An action offered beside the heading — a `+` that adds to the group, typically.
   *
   * The object form is the common one and stays the short way to say it: an icon, its accessible
   * name, and what pressing it does, drawn as a ghost square with a tooltip.
   *
   * A **node** is taken instead where the heading's action is not one button. The case that asked
   * for it is the spaces group, where `+` now offers creating a space *or* joining one, which is a
   * `DropdownMenu` — and there is no honest way to express a menu as `{ icon, label, onClick }`.
   * Two icons side by side was the alternative and reads worse: the heading is narrow, and a second
   * glyph crowds the label it is meant to be beside rather than the group it acts on.
   *
   * A node is placed as-is, so it owns its own size and variant. Match the object form — `ghost`,
   * `sm`, square — unless there is a reason not to; the heading reserves the height of a small
   * control and a bigger one makes this group taller than every other.
   */
  action?: RailGroupIconAction | SchemaNode;
  /**
   * Enable drag-to-reorder. Every child must then carry an `id` (see `railItem`), because that is
   * what the reorder event reports.
   */
  reorderable?: boolean;
  /** Receives the reordered ids. Pass `$arg.detail`, which is where `we-sortable` puts them. */
  onReorder?: SchemaProp;
  /**
   * Rows below the group's own, folded away with them but never part of a `reorderable` set — an
   * "Add a space" row at the foot of the spaces. Placed in `children` it could be dragged in among
   * the spaces and would be reported as one; placed after the group it would stay put when the
   * group is folded.
   */
  after?: SchemaNode[];
  /**
   * Whether the heading folds the group away. Defaults to true.
   *
   * False for a rail's only group: folding the one group there is empties the rail, and with the
   * rail closed nothing on it then says anything is there at all. The heading is a plain label, and
   * the group cannot be left folded. Folding earns its place beside other groups — putting away the
   * ones not in use — and a long list is the rail's scrolling to handle, not a fold's.
   */
  foldable?: boolean;
  /**
   * What stands for the heading while the rail is shut. `'space'` (the default) keeps its room, empty,
   * so nothing moves as the rail opens. `'divider'` draws a short rule there instead, for a rail of
   * tiles that does not open under the pointer: there a heading's room is a gap that says nothing,
   * and a rule says where one group ends.
   */
  whileShut?: 'space' | 'divider';
  /** Between the group's rows, a space token or a length — the rail's own `gap`. Defaults to '200'. */
  gap?: string;
}

/** A short rule across a shut rail, between groups of tiles. */
export function railDivider(): SchemaNode {
  return {
    type: 'Row',
    props: { width: '100%', ax: 'center' },
    children: [{ type: 'Column', props: { width: '2rem', height: '1px', bg: 'border' } }],
  };
}

/**
 * A heading's action, however it was described.
 *
 * A node is placed as it was given; the object form is expanded into the ghost square with a
 * tooltip that every rail heading wore before there was a second form.
 *
 * Told apart by `icon` rather than by `type`, which reads as the more obvious test and does not
 * narrow: `SchemaNode` is loose enough that `'type' in action` leaves the negative branch holding
 * the whole union. `icon` belongs to exactly one of the two.
 */
const isIconAction = (action: NonNullable<RailGroupOptions['action']>): action is RailGroupIconAction =>
  'icon' in action && typeof action.icon === 'string';

function actionNode(action: NonNullable<RailGroupOptions['action']>): SchemaNode {
  if (!isIconAction(action)) return action;
  return {
    type: 'we-tooltip',
    props: { content: action.label, placement: 'right' },
    children: [
      {
        type: 'we-button',
        props: { variant: 'ghost', size: 'sm', square: true, label: action.label, onClick: action.onClick },
        children: [{ type: 'we-icon', props: { name: action.icon, size: 'xs' } }],
      },
    ],
  };
}

export function railGroup(opts: RailGroupOptions): SchemaNode {
  const foldable = opts.foldable ?? true;
  const isCollapsed = expr`${opts.id} in local.collapsedGroups`;
  const isExpanded = { $: 'local.expanded' };
  const gap = opts.gap ?? '200';
  const gapLength = /^\d+$/.test(gap) ? `var(--we-space-${gap})` : gap;

  const words: SchemaNode[] = [
    ...(foldable
      ? [{ type: 'we-icon', props: { name: expr`${isCollapsed} ? 'caret-right' : 'caret-down'`, size: 'xs' } }]
      : []),
    { type: 'we-text', props: { fontSize: '200', fontWeight: '600', truncate: true }, children: [opts.label] },
    ...(opts.badge !== undefined
      ? [{ type: 'we-badge', props: { size: 'sm', bg: 'surface-active', color: 'text-muted' }, children: [opts.badge] }]
      : []),
  ];
  const headingBox = {
    flex: '1',
    minWidth: '0',
    ax: 'start',
    ay: 'center',
    gap: '200',
    py: '200',
    px: { $: 'local.railInset' },
    color: 'text-faint',
  };

  const items: SchemaNode = opts.reorderable
    ? {
        type: 'we-sortable',
        props: {
          direction: 'vertical',
          gap: gapLength,
          width: '100%',
          ...(opts.onReorder !== undefined && { onReorder: opts.onReorder }),
        },
        children: opts.children,
      }
    : { type: 'Column', props: { width: '100%', gap }, children: opts.children };
  const body: SchemaNode = opts.after?.length
    ? { type: 'Column', props: { width: '100%', gap }, children: [items, ...opts.after] }
    : items;

  return {
    type: 'Column',
    // The group's id says which it is, so its id holds if the rail's groups are reordered. Only a
    // literal one: an id computed per row is not known until render, and a key is fixed when written.
    ...(typeof opts.id === 'string' && { key: opts.id }),
    props: { width: '100%', gap },
    children: [
      ...(opts.whileShut === 'divider'
        ? [
            {
              type: 'Column',
              props: { width: '100%', display: expr`${isExpanded} ? 'none' : 'flex'` },
              children: [railDivider()],
            },
          ]
        : []),
      /*
        The heading stays mounted at all times, fading in place rather than opening and closing with
        the rail. An $if here — as it once was — grows the heading from nothing on every expand,
        which pushes this group's own items down while it does; a fixed-height heading never moves
        them. `pointerEvents` follows the fade so a collapsed, invisible heading can't be clicked.
      */
      {
        type: 'Row',
        props: {
          width: '100%',
          ay: 'center',
          gap: '100',
          // Under a divider, the heading is not drawn at all while shut — see `whileShut`.
          ...(opts.whileShut === 'divider' && { display: expr`${isExpanded} ? 'flex' : 'none'` }),
          opacity: expr`${isExpanded} ? 1 : 0`,
          pointerEvents: expr`${isExpanded} ? 'auto' : 'none'`,
          transition: 'opacity 300 ease-in-out',
        },
        children: [
          /*
            A label that folds its group, not a button among the rows: `bare`, so it has no surface
            to light up, and it answers the pointer by brightening instead. The colour is the
            button's and the caret and the text inherit it — set on each of them, as it was, a hover
            on the button could not reach either. Its caret starts where the faces do. A group that
            does not fold has the same label, standing still.
          */
          foldable
            ? {
                type: 'we-button',
                props: {
                  ...headingBox,
                  variant: 'bare',
                  size: 'sm',
                  height: 'auto',
                  hoverProps: { color: 'text-muted' },
                  expanded: expr`!${isCollapsed}`,
                  onClick: { $toggleLocalIn: 'collapsedGroups', value: opts.id },
                },
                children: words,
              }
            : { type: 'Row', props: headingBox, children: words },
          /*
            Beside the heading, never inside it: the heading is a button, and a button nested in
            a button is invalid markup that would also collapse the group on the way past.

            Unlike the heading, the action mounts and unmounts with the rail rather than fading in
            place — it sits beside a heading whose height never changes, so unmounting it costs
            nothing the heading's own fade doesn't already cover.
          */
          ...(opts.action
            ? [
                {
                  type: '$if',
                  props: { condition: isExpanded, then: actionNode(opts.action) },
                },
              ]
            : []),
        ],
      },
      /*
        `$animate`, not `$if`: a collapsed group's rows still hold live store bindings (space
        names, app icons) and, for Spaces, a `we-sortable` — none of which should tear down and
        resubscribe every time somebody collapses a group. `$if` unmounted them, which also meant
        remounting the whole row list synchronously the instant a group reopened, right before the
        reveal could even start — a small but real hitch this avoids by never unmounting at all.
      */
      foldable
        ? {
            type: '$animate',
            props: {
              condition: expr`!${isCollapsed}`,
              enterTransition: revealBlock,
              exitTransition: revealBlock,
            },
            children: [body],
          }
        : body,
    ],
  };
}
