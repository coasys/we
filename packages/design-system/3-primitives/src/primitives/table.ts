/**
 * `we-table`, `we-table-row` and `we-table-cell`: rows and columns of records, drawn by the theme.
 *
 * Designs draw tables everywhere a set of records is compared field by field: users, accounts,
 * invoices. Before these existed a template faked one from a `Column` of `Grid` rows, every row
 * restating the column tracks, every cell its padding, the header its fill and type, and each row its
 * divider. No theme could reach any of it, and the borders could not collapse the way a design's
 * `border-collapse` table does, so every converted table sat half a pixel off its design.
 *
 * ## The shape
 *
 * Three elements, so a template repeats rows the way it repeats anything: a `$each` whose child is
 * one `we-table-row`, inside the table.
 *
 * ```json
 * { "type": "we-table", "props": { "label": "Users", "columns": ["32px", "auto", "120px"] },
 *   "children": [
 *     { "type": "we-table-row", "props": { "variant": "header" }, "children": [ "…a we-table-cell per column…" ] },
 *     { "type": "$each", "props": { "items": { "$query": { "entity": "User" } }, "as": "user" },
 *       "children": [{ "type": "we-table-row", "props": { "selected": { "$": "user.id == local.open" } },
 *         "children": [ "…a we-table-cell per column, numeric ones marked numeric…" ] }] }
 *   ] }
 * ```
 *
 * Data-driven (a `rows` prop and a cell renderer) was the other shape, and it is the one the
 * conventions refuse: a cell's contents are arrangement, and a schema cannot pass a render function.
 *
 * ## How it lays out
 *
 * As a CSS table. The table's base is `display: table`, each row's base `table-row` and each cell's
 * base `table-cell`, and every host in between (and the renderer's `display: contents` wrappers) has
 * no box, so the browser's table layout sees rows and cells directly through the shadow roots. That
 * is what buys collapsed borders exactly as a design's table draws them, columns sized by their
 * content, and a row that grows with the tallest cell. Widths come from `columns`, which become
 * column boxes in the table's own shadow root.
 *
 * What a CSS table built of elements cannot do is span: a cell takes one column. A message across
 * the whole table (nothing found) belongs outside it.
 *
 * ## What the theme reaches
 *
 * Each element is its own component to a theme, with the component keys every component has:
 *
 * - `components.table`: the table's fill, outer border (`borderStyle` turns it on), corners, shadow.
 * - `components.table-row`: `height` (the least a row is), `fill`, the divider (`border`,
 *   `borderWidth`, `borderStyle`, `borderSides`), `hover.fill` (rows that answer the pointer),
 *   `selected.fill` and `.text` (the chosen row), `checked.fill` and `.text` (a row ticked for a bulk
 *   action). `variants.header` is the header row: its `fill`,
 *   `border`, `height` and `type` (`label` unless the theme says, `overline` for capitals), which
 *   its cells inherit. `variants.stripe.fill` is every other body row, so zebra rows are the
 *   theme's to turn on: unset, a striped row looks like any other.
 * - `components.table-cell`: `padding` (the `item` inset family unless the theme says), `text`, and
 *   the type keys; `borderStyle` and `borderSides: 'x'` draw column rules.
 *
 * A row that is checked (ticked for a bulk action) is distinct from the one chosen: it is drawn in the
 * `checked` and `onChecked` roles and reads `components.table-row.checked`. A row both chosen and
 * checked is drawn chosen.
 */
import type { DesignSystemProps } from '@we/design-types';
import { type DSLayer, filterProps, getKeysForLayers, mergeProps } from '@we/design-utils';
import { componentChain, type ComponentChosenState, componentThemeVar } from '@we/tokens';
import { css, html, nothing, unsafeCSS } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';

import { DesignSystemElement } from '../shared/design-system-element';
import sharedStyles from '../shared/styles';
import type { TableRowVariant } from '../types';

/** The props an element was given, with no defaults filled in: what `getInstanceProps` merges over. */
function ownProps(el: DesignSystemElement): Partial<DesignSystemProps> {
  const ctor = el.constructor as typeof DesignSystemElement & { __dsLayers: readonly DSLayer[] };
  return filterProps(
    el as unknown as Record<string, unknown>,
    getKeysForLayers([...ctor.__dsLayers]),
  ) as Partial<DesignSystemProps>;
}

// ── we-table ──────────────────────────────────────────────────────────────

/*
  No fill and no outer border: a table sits on whatever surface holds it, its rows ruled. A theme
  gives it a sheet and an edge (`components.table.fill`, `borderStyle`), as designs that box their
  tables do.
*/
const TABLE_DEFAULTS: Partial<DesignSystemProps> = {
  display: 'table',
};

/*
  The host is the box a template places and sizes; the base inside it is the table, as wide as the
  host.
*/
const TABLE_STYLES = css`
  :host {
    --we-table-host-display: block;
  }
  [part='base'] {
    border-collapse: collapse;
    border-spacing: 0;
    box-sizing: border-box;
  }
  :host([fixed]) [part='base'] {
    table-layout: fixed;
  }
  .columns {
    display: table-column-group;
  }
  .columns > div {
    display: table-column;
  }
`;

@customElement('we-table')
export class Table extends DesignSystemElement {
  static styles = [sharedStyles, TABLE_STYLES];

  /** What the table holds, for a screen reader: "Users", "Accounts by revenue". */
  @property({ type: String }) label = '';
  /**
   * Column widths, first column first: a list (`["32px", "auto", "20%"]`) or the same words with
   * spaces between them. A length, a percentage or `auto`. A column left out, or `auto`, takes what
   * its widest cell needs and shares what is left; the template says only how wide a column is, the
   * theme everything else.
   */
  @property({ attribute: false }) columns: string[] | string = [];
  /**
   * Columns exactly as `columns` gives them, whatever the cells hold (CSS `table-layout: fixed`): a
   * long word is cut rather than widening its column. For a table whose columns must line up with
   * something outside it.
   */
  @property({ type: Boolean, reflect: true }) fixed = false;
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  static getDefaultProps() {
    return TABLE_DEFAULTS;
  }

  private mutations?: MutationObserver;

  connectedCallback() {
    super.connectedCallback();
    // Rows arrive after the table, and come and go as a query's results change; stripe them as they do.
    this.mutations = new MutationObserver(() => this.syncRows());
    this.mutations.observe(this, { childList: true, subtree: true });
    this.addEventListener('table-row-variant', this.syncRows);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.mutations?.disconnect();
    this.removeEventListener('table-row-variant', this.syncRows);
  }

  firstUpdated() {
    this.syncRows();
  }

  /*
    Every other body row is striped, counted from the first under the header. `querySelectorAll`
    rather than slotted elements: the renderer wraps each node in a `display: contents` div, so a
    slot is assigned the wrapper and never the row (as `we-tabs` and `we-tree` find theirs). A row of
    a table nested in a cell belongs to that table.
  */
  private syncRows = () => {
    const rows = ([...this.querySelectorAll('we-table-row')] as TableRow[]).filter(
      (row) => row.closest('we-table') === this,
    );
    let body = 0;
    for (const row of rows) {
      if (row.isHeader) {
        row.stripe = false;
        continue;
      }
      row.stripe = body % 2 === 1;
      body += 1;
    }
  };

  private get columnWidths(): string[] {
    const cols = this.columns;
    if (Array.isArray(cols)) return cols.map(String);
    return typeof cols === 'string' ? cols.split(/\s+/).filter(Boolean) : [];
  }

  render() {
    const widths = this.columnWidths;
    return html`<div part="base" role="table" aria-label=${this.label || nothing} style=${styleMap(this.styles || {})}>
      ${
        widths.length
          ? html`<div class="columns" aria-hidden="true">
              ${widths.map((w) => html`<div style=${styleMap({ width: w === 'auto' ? null : w })}></div>`)}
            </div>`
          : nothing
      }
      <slot></slot>
    </div>`;
  }
}

// ── we-table-row ──────────────────────────────────────────────────────────

/*
  A divider under every row, in the divider role at the theme's hairline: what a table's rows are
  told apart by when nothing else is said. A theme recolours it (`border`), thickens it
  (`borderWidth`), dashes it (`borderStyle`) or moves it (`borderSides`).
*/
const ROW_DEFAULTS: Partial<DesignSystemProps> = {
  display: 'table-row',
  borderBottom: '1px solid var(--we-role-divider)',
};

/*
  The header row: its words quieter and heavier than the rows', its divider in the stronger border
  role. Set in the label role (see the cascade), which a theme restates as it likes; these are what
  it falls back to.
*/
const HEADER_DEFAULTS: Partial<DesignSystemProps> = {
  color: 'text-muted',
  fontSize: '100',
  fontWeight: 'semibold',
  borderBottom: '1px solid var(--we-role-border)',
};

/*
  A striped row, before a theme says how it looks: like any other. Stated as a fill, so the row's
  stripe variant has a value for the theme's `variants.stripe.fill` to stand in front of.
*/
const STRIPE_DEFAULTS: Partial<DesignSystemProps> = { bg: 'transparent' };

/** The chosen row, in the state contract's selected pair, as a chosen menu item is. */
const SELECTED_DEFAULTS: Partial<DesignSystemProps> = { bg: 'selected', color: 'on-selected' };

/** A checked row, in the checked pair: the selected pair until a theme draws them apart. */
const CHECKED_DEFAULTS: Partial<DesignSystemProps> = { bg: 'checked', color: 'on-checked' };

/*
  A row's host has no box: its base is the table row, so the table's layout sees it through the
  shadow root. The generated base rule's `width: 100%` and `height: 100%` are restated above it,
  and the height is the theme's: the least a row is, else its content and its cells' padding. Read
  here rather than left to the generated host rule, since the host that rule sizes has no box: the
  row's own height first, then the theme's (written per variant on the element, else read here).
*/
const ROW_STYLES = css`
  :host {
    --we-table-row-host-display: contents;
  }
  :host [part='base'] {
    width: auto;
    height: var(--we-table-row-height, ${unsafeCSS(componentChain('table-row', 'height', null, 'auto'))});
  }
`;

@customElement('we-table-row')
export class TableRow extends DesignSystemElement {
  static styles = [sharedStyles, ROW_STYLES];

  private _variant: TableRowVariant = '';

  /**
   * `header` for the row that names the columns: its cells are column headers, set in the header
   * row's type. Any other row is a row of the table's body.
   *
   * Read by the theme as the row's variant (`components.table-row.variants.header`). A body row the
   * table stripes reads as `stripe` (`variants.stripe`), which is set by its place, never written.
   * Any other name is a variant the theme names for itself (`variants.total`): a body row, with the
   * theme's keys for it.
   */
  @property({ type: String })
  get variant(): TableRowVariant {
    // The theme's name for a striped row is not a value a template writes, so it is not in the type.
    return (this._variant || (this.stripe ? 'stripe' : '')) as TableRowVariant;
  }
  set variant(value: TableRowVariant) {
    this._variant = typeof value === 'string' && (value as string) !== 'stripe' ? value : '';
  }

  /**
   * Whether this is the header row.
   * @internal
   */
  get isHeader(): boolean {
    return this._variant === 'header';
  }

  /** The chosen row: the one open beside the table, the current record. Drawn in the selected pair. */
  @property({ type: Boolean, reflect: true }) selected = false;
  /**
   * A row ticked for a bulk action, as distinct from the one chosen: drawn in the checked pair, and
   * the theme's `table-row.checked`. Its checkbox, if it has one, is what a screen reader announces:
   * a `row` in a table takes no checked state of its own in ARIA.
   */
  @property({ type: Boolean, reflect: true }) checked = false;
  /**
   * Set by the table on every other body row, for the theme's zebra stripes.
   * @internal
   */
  @property({ type: Boolean, reflect: true }) stripe = false;
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  static getDefaultProps() {
    return ROW_DEFAULTS;
  }

  override getInstanceProps() {
    const look = this.isHeader ? HEADER_DEFAULTS : this.stripe ? STRIPE_DEFAULTS : {};
    const chosen = this.getSelectedProps() ?? {};
    return mergeProps(ownProps(this), mergeProps(chosen, mergeProps(look, ROW_DEFAULTS))) as Partial<DesignSystemProps>;
  }

  /**
   * The look being chosen or checked gave this row: read from the theme's `table-row.selected`, or
   * `table-row.checked` (see getChosenState).
   */
  getSelectedProps() {
    if (this.isHeader) return undefined;
    return this.selected ? SELECTED_DEFAULTS : this.checked ? CHECKED_DEFAULTS : undefined;
  }

  /** Which of the theme's keys that look reads: chosen wins over checked. */
  getChosenState(): ComponentChosenState {
    return this.selected ? 'selected' : 'checked';
  }

  private mutations?: MutationObserver;

  connectedCallback() {
    super.connectedCallback();
    this.mutations = new MutationObserver(() => this.syncCells());
    this.mutations.observe(this, { childList: true, subtree: true });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.mutations?.disconnect();
  }

  firstUpdated() {
    this.syncCells();
  }

  updated(changed: Map<PropertyKey, unknown>) {
    super.updated(changed);
    if (changed.has('variant')) {
      this.syncCells();
      // Whether it is the header changes which rows the table counts for its stripes.
      this.dispatchEvent(new CustomEvent('table-row-variant', { bubbles: true }));
    }
  }

  /** A header row's cells are column headers; the rest are cells. Same discovery as the table's rows. */
  private syncCells() {
    const header = this.isHeader;
    for (const cell of this.querySelectorAll('we-table-cell') as NodeListOf<TableCell>) {
      if (cell.closest('we-table-row') === this) cell.header = header;
    }
  }

  render() {
    return html`<div
      part="base"
      role="row"
      aria-selected=${this.selected && !this.isHeader ? 'true' : nothing}
      style=${styleMap(this.styles || {})}
    >
      <slot></slot>
    </div>`;
  }
}

// ── we-table-cell ─────────────────────────────────────────────────────────

/*
  The room around a cell's contents is a list row's: the `item` inset family, which a theme names
  once for every row of every list. A theme sets a table's own with `components.table-cell.padding`.
*/
const CELL_DEFAULTS: Partial<DesignSystemProps> = {
  display: 'table-cell',
  px: 'item',
  py: 'item',
  textAlign: 'start',
};

/** A number reads down its column by its last digit. */
const NUMERIC_DEFAULTS: Partial<DesignSystemProps> = { textAlign: 'end' };

/*
  The theme's keys for every cell (`components.table-cell.fontSize`, `.text`, and the role its `type`
  names), unset in a header cell, so it is set in what its row gives it: the header row's type and
  colour (`components.table-row.variants.header`). A cell's own props still win.
*/
const HEADER_CELL_INHERITS = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'letterSpacing',
  'lineHeight',
  'textTransform',
  'fontStretch',
  'fontStyle',
  'text',
]
  .map((key) => `${componentThemeVar('table-cell', key)}: initial;`)
  .join(' ');

/* As a row's: no host box, and a cell sized by its column rather than by the generated 100%. */
const CELL_STYLES = css`
  :host {
    --we-table-cell-host-display: contents;
  }
  :host [part='base'] {
    width: auto;
    height: auto;
    vertical-align: middle;
  }
  /* Figures of one width, so a column of numbers lines up digit under digit. */
  :host([numeric]) [part='base'] {
    font-variant-numeric: tabular-nums;
  }
  /* A header cell's words are its row's: the theme's type and colour for every cell are the body's. */
  :host([header]) {
    ${unsafeCSS(HEADER_CELL_INHERITS)}
  }
`;

@customElement('we-table-cell')
export class TableCell extends DesignSystemElement {
  static styles = [sharedStyles, CELL_STYLES];

  /** A number, a sum or a count: set at the end of its column in figures of one width. */
  @property({ type: Boolean, reflect: true }) numeric = false;
  /**
   * Set by its row: a cell of the header row names its column.
   * @internal
   */
  @property({ type: Boolean, reflect: true }) header = false;
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  static getDefaultProps() {
    return CELL_DEFAULTS;
  }

  override getInstanceProps() {
    return mergeProps(
      ownProps(this),
      mergeProps(this.numeric ? NUMERIC_DEFAULTS : {}, CELL_DEFAULTS),
    ) as Partial<DesignSystemProps>;
  }

  render() {
    return html`<div part="base" role=${this.header ? 'columnheader' : 'cell'} style=${styleMap(this.styles || {})}>
      <slot></slot>
    </div>`;
  }
}
