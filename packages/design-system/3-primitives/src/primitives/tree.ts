import type { DesignSystemProps } from '@we/design-types';
import { componentThemeVar, FOCUS_RING } from '@we/tokens';
import { css, html, nothing, unsafeCSS } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { ifDefined } from 'lit/directives/if-defined.js';

import { DesignSystemElement } from '../shared/design-system-element';
import { seededFill } from '../shared/seededColor';
import sharedStyles from '../shared/styles';

/*
  The space between rows, at every depth: between a tree's top-level items, between a row and the
  rows under it, and between those. A theme sets it as the tree's own gap (components.tree.gap).
  On the tree's and each item's base, as their DS gap, since a primitive's base reads its gap
  from its own DS variable and a stylesheet rule never reaches it; and on an item's children.
  Rows used to touch, so two rows lit at once — the one hovered and the one you are on — read as one
  block.
*/
const ROW_GAP_VALUE = `var(${componentThemeVar('tree', 'gap')}, var(--we-space-100))`;

/*
  Rows stack. A DesignSystemElement host is a flex container around its `base` part, which is laid
  out as a row unless the element says otherwise: a tree left at the default drew its groups side by
  side on one line, and an open row's children beside it rather than under it. `we-menu` declares
  the same for the same reason.
*/
const STACKED: Partial<DesignSystemProps> = { direction: 'column', gap: ROW_GAP_VALUE };

const TREE_STYLES = css`
  :host {
    display: block;
  }
`;

/**
 * A tree — the space as a file browser, a folder list, an outline. The root of one, holding its items.
 *
 * ## One root, items to any depth
 *
 * The data a tree shows is usually fractal (a channel holds channels), and so is `we-tree-item`: an
 * item's children are more items, nested inside it. The widget is not: there is exactly one
 * `we-tree`, because ARIA allows one `tree` per widget and the keyboard treats every visible row as a
 * single list. Arrow-down from the last row of a sub-channel lands on its parent's next sibling, and
 * Tab enters and leaves the tree once. A `we-tree` per level would make every subtree its own tab stop
 * and its own island of focus, and a screen reader would announce a dozen trees.
 *
 * ## The keyboard
 *
 * Roving focus: one row is the tab stop, the arrows move it. Down and Up walk the visible rows in
 * order; Right opens a closed row, or steps into an open one; Left closes an open row, or steps out to
 * its parent; Home and End go to the ends; Enter and Space select. Typing a letter moves to the next
 * row whose label starts with it. This is the WAI-ARIA tree pattern, and it lives here, once, so no
 * template has to write it.
 *
 * ## What it emits, and what it does not decide
 *
 * `select` — `{ value }` — when a row is chosen, by click or key. What choosing means (navigating,
 * filtering) is the template's business.
 *
 * `rowdrag` — `{ value, label, clientX, clientY, pointerId }` — when a press on a row moves past a small
 * threshold ({@link ROW_DRAG_PX}): the row is being dragged out of the tree. It is emitted once per
 * press, where the pointer is when it crosses, and the click that ends the gesture does not select.
 * What the drag carries, and where it can land, is the template's business — the tree only says a row
 * was taken. Pointer events only: a touch that starts a scroll is the browser's, and ends in
 * `pointercancel`, which ends the press without a drag. Which row is selected is the template's too: pass
 * `selected` and the matching item marks itself, so a selection driven by the address stays in step.
 */
/** How far a press on a row travels, in pixels, before it is a drag out of the tree and not a click. */
const ROW_DRAG_PX = 6;

/** What `rowdrag` carries: the row, what it reads as, and the pointer where it crossed the threshold. */
interface RowDrag {
  value: string;
  /** What the row is called (its `label`), as type-to-find reads it — what a page taken from it is titled. */
  label: string;
  clientX: number;
  clientY: number;
  pointerId: number;
}

/**
 * A person to draw on a row: where they are (`at`, a row's value) and how to show them. The tree
 * puts them on that row, or, where the row is folded away, on the nearest open row above it.
 */
export interface TreePerson {
  did: string;
  name: string;
  /** A picture's URL; empty draws the initials. */
  image: string;
  at: string;
}

/** Most faces a row draws; the rest are a count. */
const MAX_FACES = 3;

const NO_FACES: TreePerson[] = [];

@customElement('we-tree')
export class Tree extends DesignSystemElement {
  static styles = [sharedStyles, TREE_STYLES];

  static getDefaultProps() {
    return STACKED;
  }

  /** The value of the selected row, if any — matched against each item's `value`. */
  @property({ type: String }) selected = '';
  /** What the tree is, for a screen reader: "Space", "Channels". */
  @property({ type: String }) label = '';
  /**
   * Where a row's caret sits: before its content, as a file tree has it, or at the end of the row.
   *
   * At the end, nothing sits in the indent: leaf and group glyphs share one column with no empty
   * slots, each guide drops from the centre of its row's glyph, and the carets line up down the right
   * edge whatever their depth. It also keeps the caret apart from the row, which is what a tree whose
   * rows go somewhere when pressed wants — the caret is the one control that folds.
   */
  @property({ type: String }) caret: 'start' | 'end' = 'start';
  /**
   * The width of what leads each row — its glyph or its face — as a length. With the caret at the
   * end, a level indents by it and a guide falls at its centre. The kit's `treeRow` draws 24px leads
   * (`TREE_LEAD`). Absent, the caret's width.
   */
  @property({ type: String }) lead = '';
  /**
   * Other people, each with the value of the row they are on. A row draws the people on it as a small
   * stack of faces at its end; a person whose row is folded under a closed row is drawn smaller on the
   * nearest open row above ("they are in a subpage"). A value no row of this tree has draws nowhere, so
   * every tree of a sidebar can be given the same list.
   */
  @property({ attribute: false }) presence: TreePerson[] = NO_FACES;

  /*
    `querySelectorAll` rather than slotted elements: the schema renderer wraps children in
    `display: contents` divs, so what is assigned to a slot is the wrapper and never the item — the
    same reason `we-tabs` reads its tabs this way. Items nest in light DOM, so this finds them at any
    depth, in document order, which is the order the rows are read in.
  */
  private get items(): TreeItem[] {
    return [...this.querySelectorAll('we-tree-item')] as TreeItem[];
  }

  /** Rows a person can see: every ancestor open. */
  private get visibleItems(): TreeItem[] {
    // A heading is a label over rows: the keyboard, the tab stop and type-to-find all pass it by.
    return this.items.filter((item) => !item.heading && item.isVisibleInTree());
  }

  updated(changed: Map<PropertyKey, unknown>) {
    super.updated(changed);
    // Inherited by every row's shadow, where the indent and the guides are worked out from it.
    if (this.lead) this.style.setProperty('--we-tree-lead', this.lead);
    else this.style.removeProperty('--we-tree-lead');
    this.syncItems();
    // Said when the selection moves — by the address, not only by a press — so a template can report
    // where this person is. Once at first, too: arriving somewhere is a place.
    if (changed.has('selected') && this.reported !== this.selected) {
      this.reported = this.selected;
      this.dispatchEvent(
        new CustomEvent('selectedchange', { detail: { value: this.selected }, bubbles: true, composed: true }),
      );
    }
  }

  private reported: string | undefined;

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener('keydown', this.onKeyDown);
    this.addEventListener('tree-item-select', this.onItemSelect as EventListener);
    this.addEventListener('tree-item-focus', this.onItemFocus as EventListener);
    this.addEventListener('tree-item-open', this.onItemOpen);
    this.addEventListener('tree-item-drag', this.onItemDrag as EventListener);
    // Items mount after the tree; let them settle, then give exactly one of them the tab stop.
    this.mutations = new MutationObserver(() => this.syncItems());
    this.mutations.observe(this, { childList: true, subtree: true });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener('keydown', this.onKeyDown);
    this.removeEventListener('tree-item-select', this.onItemSelect as EventListener);
    this.removeEventListener('tree-item-focus', this.onItemFocus as EventListener);
    this.removeEventListener('tree-item-open', this.onItemOpen);
    this.removeEventListener('tree-item-drag', this.onItemDrag as EventListener);
    this.mutations?.disconnect();
  }

  private mutations?: MutationObserver;
  /** The row holding the tab stop, by value — kept across re-renders of the rows themselves. */
  private focusedValue = '';

  /** Mark the selected row, and make exactly one visible row the tab stop. */
  private syncItems() {
    const visible = this.visibleItems;
    for (const item of this.items) {
      item.selected = !item.heading && !!this.selected && item.value === this.selected;
      item.level = item.depthInTree();
      item.caretAt = this.caret === 'end' ? 'end' : 'start';
    }
    // The row whose children hold the selected one: its guide draws a little stronger.
    const holder = this.items.find((item) => item.selected)?.parentItem();
    for (const item of this.items) item.scope = item === holder;
    this.placePeople();
    const stop =
      visible.find((item) => item.value === this.focusedValue) ?? visible.find((item) => item.selected) ?? visible[0];
    for (const item of this.items) item.tabStop = item === stop;
  }

  /**
   * Hand each row the people on it, and each open row the people folded under it. One pass over the
   * rows with the list in a map by value; nothing is read per row beyond what the DOM already holds.
   */
  private placePeople() {
    const here = new Map<TreeItem, TreePerson[]>();
    const under = new Map<TreeItem, TreePerson[]>();
    const people = this.presence ?? NO_FACES;
    if (people.length) {
      const byValue = new Map<string, TreeItem>();
      for (const item of this.items)
        if (!item.heading && item.value && !byValue.has(item.value)) byValue.set(item.value, item);
      for (const person of people) {
        let row: TreeItem | null = byValue.get(person.at) ?? null;
        if (!row) continue;
        const exact = row.isVisibleInTree();
        // The nearest row with every ancestor open: the first one up the chain that is on screen.
        while (row && !row.isVisibleInTree()) row = row.parentItem();
        if (!row) continue;
        const map = exact ? here : under;
        map.set(row, [...(map.get(row) ?? []), person]);
      }
    }
    for (const item of this.items) {
      item.faces = here.get(item) ?? NO_FACES;
      item.facesUnder = under.get(item) ?? NO_FACES;
    }
  }

  private onItemSelect = (event: CustomEvent<{ value: string }>) => {
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent('select', { detail: { value: event.detail.value }, bubbles: true, composed: true }),
    );
  };

  private onItemOpen = (event: Event) => {
    event.stopPropagation();
    this.placePeople();
  };

  private onItemDrag = (event: CustomEvent<RowDrag>) => {
    event.stopPropagation();
    this.dispatchEvent(new CustomEvent('rowdrag', { detail: event.detail, bubbles: true, composed: true }));
  };

  private onItemFocus = (event: CustomEvent<{ value: string }>) => {
    this.focusedValue = event.detail.value;
    this.syncItems();
  };

  private typeahead = '';
  private typeaheadTimer?: ReturnType<typeof setTimeout>;

  private onKeyDown = (event: KeyboardEvent) => {
    const target = (event.composedPath().find((node) => node instanceof TreeItem) as TreeItem | undefined) ?? null;
    if (!target) return;
    // Typing inside something a row holds — a rename field — is typing, never navigation.
    const origin = event.composedPath()[0] as HTMLElement | undefined;
    if (origin && (origin.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(origin.tagName))) return;

    const rows = this.visibleItems;
    const at = rows.indexOf(target);
    const go = (row: TreeItem | undefined) => {
      if (!row) return;
      event.preventDefault();
      row.focusRow();
    };

    switch (event.key) {
      case 'ArrowDown':
        return go(rows[at + 1]);
      case 'ArrowUp':
        return go(rows[at - 1]);
      case 'Home':
        return go(rows[0]);
      case 'End':
        return go(rows[rows.length - 1]);
      case 'ArrowRight':
        if (!target.hasChildren()) return;
        event.preventDefault();
        if (!target.open) target.setOpen(true);
        else target.firstChildItem()?.focusRow();
        return;
      case 'ArrowLeft':
        event.preventDefault();
        if (target.open && target.hasChildren()) target.setOpen(false);
        else target.parentItem()?.focusRow();
        return;
      case 'Enter':
      case ' ':
        event.preventDefault();
        target.choose();
        return;
      default:
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          clearTimeout(this.typeaheadTimer);
          this.typeahead += event.key.toLowerCase();
          this.typeaheadTimer = setTimeout(() => (this.typeahead = ''), 600);
          const after = [...rows.slice(at + 1), ...rows.slice(0, at + 1)];
          go(after.find((row) => row.textLabel().toLowerCase().startsWith(this.typeahead)));
        }
    }
  };

  render() {
    return html`<div part="base" role="tree" aria-label=${this.label || ''}><slot></slot></div>`;
  }
}

/*
  A row's corners read its own override slot (--we-theme-tree-radius), so a theme can round rows
  without rounding every control.

  The selected row reads the tree's `selected` state, as every component's selected look does:
  `components: { tree: { selected: { fill, text, border, borderWidth } } }`. Fill and text replace
  the selected role's. Border and its width draw a bar on the row's leading edge — the mark a
  navigation tree draws on the row you are on. Unset, the bar has no width, so every theme that says
  nothing renders as before.

  Read from the state only, not the tree's own keys: a `fill` set for every row would otherwise paint
  the selected one too, and the selection would disappear into it.
*/
const SELECTED = (key: string, fallback: string) =>
  unsafeCSS(`var(${componentThemeVar('tree', `selected-${key}`)}, ${fallback})`);

const ROW_RADIUS = unsafeCSS('var(--we-theme-tree-radius, var(--we-radius-300))');
/*
  A row's words and glyph, as a theme sets them (components.tree.fontSize, iconSize, icon and
  selected.icon). Unset, the words keep the size around the tree and the glyph is small and faint, as
  rows always drew. The glyph reads them as the size its container publishes and as --we-tree-icon,
  which a row's glyph is drawn in (treeRow), so a template names neither.
*/
const ROW_FONT_SIZE = unsafeCSS(`var(${componentThemeVar('tree', 'fontSize')}, inherit)`);
const ROW_ICON_SIZE = unsafeCSS(`var(${componentThemeVar('tree', 'iconSize')}, var(--we-size-sm))`);
const ROW_ICON_VALUE = `var(${componentThemeVar('tree', 'icon')}, var(--we-role-text-faint))`;
const ROW_ICON = unsafeCSS(ROW_ICON_VALUE);
const GUIDE_WIDTH = unsafeCSS(`var(${componentThemeVar('tree', 'borderWidth')}, 1px)`);
const GUIDE_COLOR = unsafeCSS(`var(${componentThemeVar('tree', 'border')}, var(--we-role-border))`);
const SCOPE_COLOR = unsafeCSS(`var(${componentThemeVar('tree', 'selected-border')}, var(--we-role-border-strong))`);

/*
  The geometry, in three values the rest is worked out from, so the indent, the guides and where a
  lit row starts cannot drift apart:

  - `--_step`: how far a level indents. With the caret first, the caret and its gap, so a child sits
    one step in. With the caret at the end, the lead's width, so a child's glyph starts half a lead
    to the right of its parent's guide.
  - `--_guide`: where a row's own guide falls, from the row's start padding: the caret's centre with
    the caret first, the lead's centre with it at the end.
  - `--_bar`: the selected row's bar, which a lit row is placed to put on its parent's guide.
*/
const ITEM_STYLES = css`
  :host {
    display: block;
    --_caret: 16px;
    --_lead: var(--we-tree-lead, var(--_caret));
    /* A row's start inset before its indent: the theme's (components.tree.paddingX), or 8px. */
    --_inset: var(${unsafeCSS(componentThemeVar('tree', 'paddingX'))}, var(--we-space-200));
    --_step: var(--we-tree-indent, calc(var(--_caret) + var(--we-space-200)));
    --_guide: calc(var(--_inset) + var(--_caret) / 2);
    --_bar: ${SELECTED('borderWidth', '0px')};
  }
  :host([caret-at='end']) {
    --_step: var(--we-tree-indent, var(--_lead));
    --_guide: calc(var(--_inset) + var(--_lead) / 2);
  }
  /*
    The guide: a hairline down an open row's children, from just below the row to its last
    descendant, at the row's own guide position (its caret's centre, or its glyph's with the caret at
    the end). Drawn above the rows, so a lit row does not cut it. The indent already says a row is a child; the line says whose, so an
    open group's rows and the group after it cannot be mistaken for one another. Indent guides
    rather than branch connectors: a tick into every row would meet the rows' rounding and the
    selected row's bar, and in a tree mostly one level deep it repeats what the indent says.

    A theme draws it with the tree's own border and borderWidth (components.tree), faint by default.
    The guide around the selected row is the active scope, a little stronger: the selected variant's
    border colour where a theme sets one (Glow's mint), at about half strength, so it reads as the
    same mark.
  */
  [part='children']::before {
    content: '';
    position: absolute;
    inset-block: 0;
    inset-inline-start: calc(var(--_step) * var(--we-tree-level, 0) + var(--_guide) - ${GUIDE_WIDTH} / 2);
    width: ${GUIDE_WIDTH};
    background: ${GUIDE_COLOR};
    pointer-events: none;
    z-index: 1;
  }
  :host([scope]) [part='children']::before {
    background: color-mix(in oklab, ${SCOPE_COLOR} 55%, transparent);
  }
  [part='children'] {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: ${unsafeCSS(ROW_GAP_VALUE)};
  }
  [part='row'] {
    display: flex;
    align-items: center;
    user-select: none;
    gap: var(--we-space-200);
    /* A theme sets a tree's density as its padding (components.tree.padding); the start is the indent's. */
    padding: var(--we-theme-tree-padding, var(--we-tree-row-padding, var(--we-space-100) var(--we-space-200)));
    /*
      A nested row starts on its parent's guide, less half the bar, so what lights it — the hover, the
      selection and its bar — begins at the line it hangs from rather than at the tree's edge: the lit
      row does not cover the guides beside it, and the bar sits on the guide, which widens into it.
      The padding gives back the difference, so the content is exactly where the indent puts it.
      A top-level row has no parent guide and starts at the edge.
    */
    --_start: max(0px, calc(var(--_step) * (var(--we-tree-level, 0) - 1) + var(--_guide) - var(--_bar) / 2));
    margin-inline-start: var(--_start);
    padding-inline-start: calc(var(--_step) * var(--we-tree-level, 0) + var(--_inset) - var(--_start));
    border-radius: ${ROW_RADIUS};
    color: var(--we-role-text-muted);
    cursor: pointer;
    outline: none;
    /* The theme's tree height (components.tree.height): the variable read here before it was one nothing
       wrote. */
    min-height: var(--we-theme-tree-height, var(--we-size-800));
    box-sizing: border-box;
    position: relative;
    font-size: ${ROW_FONT_SIZE};
    --we-context-icon-size: ${ROW_ICON_SIZE};
    --we-tree-icon: ${ROW_ICON};
  }
  /*
    A heading is a label over rows, not a row: no pointer, no hover, no lit state, and a little less
    room than a row so it reads as a section title. The template draws its text quiet.
  */
  :host([heading]) [part='row'],
  :host([heading]) [part='row']:hover {
    cursor: default;
    background: none;
    min-height: var(--we-tree-heading-height, 22px);
    padding-block: 0;
    color: var(--we-role-text-muted);
  }
  [part='row']:hover {
    background: var(--we-role-item-hover);
    color: var(--we-role-text);
  }
  /*
    Square where the bar is, so the guide, the bar and the row's edge run as one straight line. A 3px
    bar cannot take the row's 10px rounding, and the two curves side by side did not match. Only where
    a theme draws a bar: with none, this resolves to the row's own radius.

    The hovered row takes the same shape. It is where the selection will land, and a row rounded on
    its leading edge under the pointer and flat there once chosen read as two different shapes.
  */
  [part='row']:hover,
  :host([selected]) [part='row'] {
    border-start-start-radius: clamp(0px, calc(${ROW_RADIUS} - var(--_bar) * 1000), ${ROW_RADIUS});
    border-end-start-radius: clamp(0px, calc(${ROW_RADIUS} - var(--_bar) * 1000), ${ROW_RADIUS});
  }
  :host([selected]) [part='row'],
  :host([pressed]) [part='row'] {
    background: ${SELECTED('fill', 'var(--we-role-selected)')};
    color: ${SELECTED('text', 'var(--we-role-on-selected)')};
    --we-tree-icon: ${SELECTED('icon', ROW_ICON_VALUE)};
  }
  /* The leading bar, square with the row's start. */
  :host([selected]) [part='row']::before {
    content: '';
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    width: var(--_bar);
    background: ${SELECTED('border', 'transparent')};
    border-start-start-radius: inherit;
    border-end-start-radius: inherit;
    pointer-events: none;
  }
  [part='row']:focus-visible {
    box-shadow: ${unsafeCSS(FOCUS_RING)};
  }
  [part='caret'] {
    all: unset;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    flex: 0 0 auto;
    color: var(--we-role-text-faint);
    transition: transform var(--we-transition-200, 150ms) var(--we-ease-standard);
    position: relative;
    cursor: pointer;
  }
  /*
    The caret is the only way to fold a row whose press goes somewhere, so it is a target worth
    hitting: the glyph stays 16px, and this invisible box around it takes the press across the row's
    height and 24px of its width, without moving anything.
  */
  [part='caret']::before {
    content: '';
    position: absolute;
    inset: -8px -4px;
  }
  :host([open]) [part='caret'] {
    transform: rotate(90deg);
  }
  /*
    With the caret first, a leaf keeps the caret's space with nothing in it, at every depth, so its
    glyph lines up with the glyphs of the rows beside it that have a caret, and a child sits one step
    in from its parent rather than in line with the next row along. Not the hidden attribute: the
    shared sheet makes that display: none !important, which takes the space away.
  */
  [part='caret'][data-leaf] {
    visibility: hidden;
    pointer-events: none;
  }
  /*
    With the caret at the end there is no slot to keep: the caret follows the row's content, faint,
    and a leaf has none at all, so its trailing marks end at the row's edge.
  */
  :host([caret-at='end']) [part='caret'] {
    order: 2;
    margin-inline-start: var(--we-space-200);
    opacity: 0.6;
  }
  :host([caret-at='end']) [part='caret'][data-leaf] {
    display: none;
  }
  /*
    The people on a row, at its end and before the caret. Overlapped, each ringed in the row's own
    surface so two faces read as two. The small ones are people on rows folded away under this one.
  */
  [part='people'] {
    display: inline-flex;
    align-items: center;
    flex: 0 0 auto;
  }
  [part='people'] > * + * {
    margin-inline-start: -4px;
  }
  [part='face'] {
    box-sizing: border-box;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 8px;
    font-weight: 600;
    line-height: 1;
    overflow: hidden;
    background-size: cover;
    background-position: center;
    box-shadow: 0 0 0 1.5px var(--we-role-surface);
  }
  [part='face'][data-small] {
    width: 10px;
    height: 10px;
    font-size: 0;
    box-shadow: 0 0 0 1px var(--we-role-surface);
  }
  [part='face-count'] {
    font-size: 9px;
    color: var(--we-role-text-faint);
    margin-inline-start: 2px;
  }
  [part='content'] {
    display: flex;
    align-items: center;
    gap: var(--we-space-200);
    flex: 1 1 auto;
    min-width: 0;
  }
`;

/**
 * One row of a `we-tree`, and the rows under it.
 *
 * The row's own content goes in the default slot — an icon, a label, a badge, a count, whatever the
 * template arranges (the kit's `treeRow` fragment is the usual one). Rows under it go in the
 * `children` slot, rendered only while it is open: a template that loads them lazily puts its query
 * inside an `$if` on the same open state, so nothing is read for a row nobody has opened.
 *
 * `open` is the template's to hold, as `selected` is the tree's: the row asks (`openchange`, `{ open }`,
 * bound as `onOpenChange`) and the template answers by setting it, so a row's open state can live in the address, in local
 * state or anywhere else.
 */
@customElement('we-tree-item')
export class TreeItem extends DesignSystemElement {
  static styles = [sharedStyles, ITEM_STYLES];

  static getDefaultProps() {
    return STACKED;
  }

  /** What `select` reports, and what the tree's `selected` is matched against. Unique within a tree. */
  @property({ type: String, reflect: true }) value = '';
  /**
   * What the row is called, in words: what type-to-find matches and what `rowdrag` carries. Absent,
   * the row's text — which also holds its badges, its controls and the rows under it.
   */
  @property({ type: String }) label = '';
  /** Whether the rows under it are shown. Set by the template, asked for with `openchange`. */
  @property({ type: Boolean, reflect: true }) open = false;
  /**
   * Whether it can have rows under it — shows the caret. Set it for a row whose children are not
   * loaded until it opens; otherwise the caret appears once there are children to show.
   */
  @property({ type: Boolean }) expandable = false;
  /**
   * A heading over the rows that follow: it cannot be chosen, focused or dragged, draws no hover and
   * no pointer, and takes less height than a row. The tree's keyboard skips it.
   */
  @property({ type: Boolean, reflect: true }) heading = false;
  /** Set by the tree. */
  @property({ type: Boolean, reflect: true }) selected = false;
  /**
   * Whether this row is a switch that is on, apart from the tree's one selected row: a call's
   * Transcript, Canvas and Interpretation rows each turn a pane of the call's page on and off, so
   * several are on at once. Drawn as selected is and announced as `aria-checked` — the state a
   * `treeitem` takes; `aria-pressed` belongs to buttons, and a row in a tree is not one. Three-valued:
   * `undefined` is an ordinary row and says nothing.
   */
  @property({ type: Boolean, reflect: true }) pressed?: boolean;
  /** Set by the tree: whether this row is the tree's one tab stop. */
  @property({ type: Boolean }) tabStop = false;
  /** Set by the tree: how deep the row is, for indentation and `aria-level`. */
  @property({ type: Number }) level = 0;
  /** Its children hold the selected row, so its guide is the active scope. Set by the tree. */
  @property({ type: Boolean, reflect: true }) scope = false;
  /** The people on this row, as the tree places them (`presence`). Set by the tree. */
  @property({ attribute: false }) faces: TreePerson[] = NO_FACES;
  /** The people on rows folded away under this one, drawn smaller. Set by the tree. */
  @property({ attribute: false }) facesUnder: TreePerson[] = NO_FACES;
  /** Where its caret sits, as the tree says (`caret`). Set by the tree. */
  @property({ type: String, reflect: true, attribute: 'caret-at' }) caretAt: 'start' | 'end' = 'start';

  /** Whether every row above this one is open, so this one is on screen. */
  isVisibleInTree(): boolean {
    let parent = this.parentItem();
    while (parent) {
      if (!parent.open) return false;
      parent = parent.parentItem();
    }
    return true;
  }

  depthInTree(): number {
    let depth = 0;
    let parent = this.parentItem();
    while (parent) {
      depth += 1;
      parent = parent.parentItem();
    }
    return depth;
  }

  parentItem(): TreeItem | null {
    return (this.parentElement?.closest('we-tree-item') as TreeItem | null) ?? null;
  }

  childItems(): TreeItem[] {
    return ([...this.querySelectorAll('we-tree-item')] as TreeItem[]).filter((item) => item.parentItem() === this);
  }

  firstChildItem(): TreeItem | undefined {
    return this.childItems()[0];
  }

  /*
    Rows under this one can arrive after it has drawn — a query answering, a channel being made — and
    whether it has any decides its caret and whether an open row draws its group. So it draws again
    when what is under it changes, rather than only when one of its own properties does.
  */
  private readonly rowsUnder = new MutationObserver(() => this.requestUpdate());

  override willUpdate(changed: Map<PropertyKey, unknown>) {
    super.willUpdate?.(changed);
    // Whatever the tree said before the row was made a heading, it is not the selected row.
    if (this.heading && this.selected) this.selected = false;
  }

  /** A row opening or closing changes which rows are on screen, which the tree places people by. */
  override updated(changed: Map<PropertyKey, unknown>) {
    super.updated(changed);
    if (changed.has('open') && changed.get('open') !== undefined) {
      this.dispatchEvent(new CustomEvent('tree-item-open', { bubbles: true, composed: true }));
    }
  }

  override connectedCallback() {
    super.connectedCallback();
    this.rowsUnder.observe(this, { childList: true, subtree: true });
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    this.rowsUnder.disconnect();
    this.endPress?.();
  }

  hasChildren(): boolean {
    return this.expandable || this.childItems().length > 0;
  }

  textLabel(): string {
    return this.label || (this.textContent ?? '').trim();
  }

  focusRow() {
    (this.shadowRoot?.querySelector('[part="row"]') as HTMLElement | null)?.focus();
  }

  /** Ask the template to open or close it. */
  setOpen(open: boolean) {
    this.dispatchEvent(new CustomEvent('openchange', { detail: { open }, bubbles: false }));
  }

  choose() {
    this.dispatchEvent(
      new CustomEvent('tree-item-select', { detail: { value: this.value }, bubbles: true, composed: true }),
    );
  }

  /**
   * A press on a control the row holds (a + , a menu) is that control's. Walked along the event's
   * path rather than asked with `closest`, which stops at a shadow root: a press lands on the
   * glyph inside a button's icon, two shadow roots below the button, and `closest` from there
   * never reaches it — so the row chose itself as well, after the control had acted.
   */
  private onControl(event: Event): boolean {
    for (const node of event.composedPath()) {
      if (node === event.currentTarget) break;
      if (node instanceof Element && node.matches('button, a, we-button, we-icon-button, input')) return true;
    }
    return false;
  }

  /** Set when a press became a drag, so the click that ends it does not choose the row. */
  private dragged = false;
  private endPress?: () => void;

  private onRowClick = (event: MouseEvent) => {
    if (this.heading || this.dragged) return;
    if (this.onControl(event)) return;
    this.choose();
  };

  /*
    A press that travels past the threshold is a drag out of the tree, said once. The listeners are on
    the window, since the pointer leaves the row at once; they come off when the press ends either way.
  */
  private onRowPointerDown = (event: PointerEvent) => {
    if (this.heading || event.button !== 0 || this.onControl(event)) return;
    this.endPress?.();
    this.dragged = false;
    const { clientX: x0, clientY: y0, pointerId } = event;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      if (Math.hypot(e.clientX - x0, e.clientY - y0) < ROW_DRAG_PX) return;
      this.dragged = true;
      // Said once: the drag is the template's now, and the press ends at its release.
      window.removeEventListener('pointermove', move);
      this.dispatchEvent(
        new CustomEvent<RowDrag>('tree-item-drag', {
          detail: { value: this.value, label: this.textLabel(), clientX: e.clientX, clientY: e.clientY, pointerId },
          bubbles: true,
          composed: true,
        }),
      );
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      stop();
      // The click that ends a drag comes right after this, and is not a choice. Past it, a click is.
      if (this.dragged) setTimeout(() => (this.dragged = false), 0);
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      this.endPress = undefined;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    this.endPress = stop;
  };

  private onCaretClick = (event: MouseEvent) => {
    event.stopPropagation();
    this.setOpen(!this.open);
  };

  private onRowFocus = () => {
    this.dispatchEvent(
      new CustomEvent('tree-item-focus', { detail: { value: this.value }, bubbles: true, composed: true }),
    );
  };

  /** Up to three faces and a "+N" for the rest. The name is the tooltip, a picture or the initials the face. */
  private renderPeople(people: TreePerson[], small: boolean) {
    if (!people.length) return nothing;
    const shown = people.slice(0, MAX_FACES);
    const more = people.length - shown.length;
    return html`<span part="people" ?data-small=${small}>
      ${shown.map((person) => {
        const { bg, fg } = seededFill(person.did);
        const initials = Array.from(person.name.trim())[0]?.toUpperCase() ?? '';
        const style = person.image
          ? `background-image: url("${encodeURI(person.image).replace(/"/g, '%22')}")`
          : `background-color: ${bg}; color: ${fg}`;
        return html`<span part="face" ?data-small=${small} title=${person.name || 'Someone'} style=${style}
          >${person.image || small ? '' : initials}</span
        >`;
      })}
      ${more > 0 ? html`<span part="face-count">+${more}</span>` : nothing}
    </span>`;
  }

  render() {
    const expandable = this.hasChildren();
    // One `base` part around the row and its children, as every primitive draws: it is the box the
    // design system lays out (the host is a flex row around it), so the default `direction` lands
    // here and the children stack under the row rather than beside it.
    return html`
      <div part="base">
        <div
          part="row"
          role=${this.heading ? 'presentation' : 'treeitem'}
          tabindex=${ifDefined(this.heading ? undefined : this.tabStop ? '0' : '-1')}
          aria-level=${ifDefined(this.heading ? undefined : this.level + 1)}
          aria-selected=${ifDefined(this.heading ? undefined : this.selected ? 'true' : 'false')}
          aria-checked=${ifDefined(this.heading || this.pressed === undefined ? undefined : this.pressed ? 'true' : 'false')}
          aria-expanded=${ifDefined(expandable && !this.heading ? (this.open ? 'true' : 'false') : undefined)}
          style=${`--we-tree-level: ${this.level}`}
          @click=${this.onRowClick}
          @pointerdown=${this.onRowPointerDown}
          @focus=${this.onRowFocus}
        >
          <button part="caret" tabindex="-1" aria-hidden="true" ?data-leaf=${!expandable} @click=${this.onCaretClick}>
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <path
                d="M3 1.5 L7 5 L3 8.5"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <span part="content"><slot></slot></span>
          ${this.renderPeople(this.faces, false)}${this.renderPeople(this.facesUnder, true)}
        </div>
        ${
          /*
            Only while open and with something to show. Open with nothing under it drew an empty group,
            and the row's gap above it: a press on a row with no children appeared to open it onto
            a sliver of space.
          */
          this.open && expandable
            ? html`<div role="group" part="children" style=${`--we-tree-level: ${this.level}`}>
                <slot name="children"></slot>
              </div>`
            : ''
        }
      </div>
    `;
  }
}

export default Tree;
