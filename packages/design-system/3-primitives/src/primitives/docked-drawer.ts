/**
 * `we-docked-drawer`: a panel docked to one side of its container, opening and closing in place.
 *
 * The inspector beside a table, the details of the row somebody picked, a filter panel: a drawer
 * that is part of the page rather than in front of it. Nothing behind it is dimmed or blocked, focus
 * is not held inside it, and Tab walks into it and out again as through any other region.
 *
 * ```json
 * { "type": "Row", "props": { "position": "relative", "height": "100%" }, "children": [
 *   { "type": "Column", "props": { "flex": "1" }, "children": ["…the table…"] },
 *   { "type": "we-docked-drawer",
 *     "props": { "open": { "$": "local.open != ''" }, "side": "right", "mode": "push", "width": "400px",
 *                "label": "User details", "onClose": { "$set": { "local.open": "" } } },
 *     "children": ["…its header, form and footer…"] }
 * ] }
 * ```
 *
 * ## Where it goes
 *
 * - `mode: 'overlay'` (the default) lays it over the edge of its container, which must be
 *   positioned (`position: 'relative'`), as anything placed absolutely is. The content keeps its
 *   width and the drawer covers its edge.
 * - `mode: 'push'` makes it a box beside the content, in a `Row` (left, right) or a `Column` (top,
 *   bottom), which takes its room from the content as it opens.
 *
 * Its extent is its `width` (left, right) or its `height` (top, bottom), as a length: how wide a
 * panel runs is layout, the template's to say. Its offsets (`top`, `bottom`…) move it within the
 * container, so a drawer can start under a bar.
 *
 * ## What the theme reaches
 *
 * `components.docked-drawer`: its `fill` (the surface, through the theme's surface opacity, with
 * the surface image and the theme's surface blur behind it), the `border` on its inner edge
 * (`borderWidth`, `borderStyle`), its `shadow` (the large one over the content, none beside it),
 * `radius`, `padding`, `gap` and `glass`. How it moves is the theme's motion: the 300 duration step
 * and the standard easing (`motion.durations['300']`, `motion.easings.standard`), and nothing moves
 * for somebody who asked for less motion, since those steps are then zero.
 *
 * ## What it does not take from `we-drawer`
 *
 * `we-drawer` is an `OverlayElement`, and every part of that is what a docked drawer must not do:
 * it is promoted to the browser's top layer and sized to the viewport (this one is sized and placed
 * by its container), it joins the stack of open overlays that Escape is routed through (this one
 * hears Escape only from inside itself, and only asks), it traps focus and takes it on opening
 * (this one does neither), and it draws a scrim and says `aria-modal` (this one is a labelled
 * region of the page). What it shares is what both are: a surface, drawn from the same surface
 * roles, opacity, image and blur, moving on the same motion tokens.
 *
 * Escape pressed inside it fires `close`, for the template to answer by closing it. Closing while
 * focus is inside gives focus back to where it came from.
 */
import type { DesignSystemProps } from '@we/design-types';
import { type DSLayer, filterProps, getKeysForLayers, mergeProps } from '@we/design-utils';
import { SURFACE_BACKDROP } from '@we/tokens';
import { css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';

import { DesignSystemElement } from '../shared/design-system-element';
import { pressedKey } from '../shared/pressed-key';
import sharedStyles from '../shared/styles';
import type { DockedDrawerMode, DrawerPosition } from '../types';

/*
  The surface, as a page's own panels are, through the theme's surface opacity: a glass theme's
  drawer frosts like its cards and its sheets. A mix rather than the bare role, so the cascade names
  the surface image it wears (see COMPONENT_CASCADE).
*/
const SURFACE_FILL =
  'color-mix(in srgb, var(--we-role-surface) calc(var(--we-theme-surface-opacity, 1) * 100%), transparent)';

const DEFAULT_PROPS: Partial<DesignSystemProps> = {
  bg: SURFACE_FILL,
  backdropFilter: SURFACE_BACKDROP,
  color: 'text',
  direction: 'column',
  overflow: 'auto',
};

/** The edge it is docked to carries no border; the edge facing the content does. */
const INNER_EDGE: Record<DrawerPosition, keyof DesignSystemProps> = {
  right: 'borderLeft',
  left: 'borderRight',
  top: 'borderBottom',
  bottom: 'borderTop',
};

/** Over the content it casts the large shadow, as anything floating over the page does. */
const OVERLAY_DEFAULTS: Partial<DesignSystemProps> = { shadow: 'lg' };

/*
  Where the host goes, and how it moves, in each mode. Attribute-gated, so these rules outrank the
  generated host rule: the host's place is the drawer's to decide, and the props that would move it
  (`width`, `top`…) are read here as what they mean for a drawer. A length the template gives is
  read from the variable the prop writes, with a default extent behind it.
*/
const styles = css`
  :host {
    --we-docked-drawer-host-display: block;
    --we-docked-drawer-extent-x: var(--we-docked-drawer-width, 20rem);
    --we-docked-drawer-extent-y: var(--we-docked-drawer-height, 16rem);
    --we-docked-drawer-motion: var(--we-transition-300, 250ms) var(--we-ease-standard, ease);
  }

  /* Over the content: placed against the container's edge, out of the flow. */
  :host([mode='overlay']) {
    position: absolute;
    z-index: var(--we-docked-drawer-z-index, var(--we-z-sticky));
    /* Closed, an empty box over the content must not take its clicks. */
    pointer-events: none;
    flex: none;
  }
  :host([mode='overlay'][side='right']),
  :host([mode='overlay'][side='left']) {
    top: var(--we-docked-drawer-top, 0);
    bottom: var(--we-docked-drawer-bottom, 0);
    width: var(--we-docked-drawer-extent-x);
    height: auto;
  }
  :host([mode='overlay'][side='top']),
  :host([mode='overlay'][side='bottom']) {
    left: var(--we-docked-drawer-left, 0);
    right: var(--we-docked-drawer-right, 0);
    height: var(--we-docked-drawer-extent-y);
    width: auto;
  }
  :host([mode='overlay'][side='right']) {
    right: var(--we-docked-drawer-right, 0);
    left: auto;
    /* Cut at the container's edge, so it slides in from there; its shadow falls on the content. */
    clip-path: inset(-100vmax 0 -100vmax -100vmax);
  }
  :host([mode='overlay'][side='left']) {
    left: var(--we-docked-drawer-left, 0);
    right: auto;
    clip-path: inset(-100vmax -100vmax -100vmax 0);
  }
  :host([mode='overlay'][side='top']) {
    top: var(--we-docked-drawer-top, 0);
    bottom: auto;
    clip-path: inset(0 -100vmax -100vmax -100vmax);
  }
  :host([mode='overlay'][side='bottom']) {
    bottom: var(--we-docked-drawer-bottom, 0);
    top: auto;
    clip-path: inset(-100vmax -100vmax 0 -100vmax);
  }

  /* Beside the content: a box in the row or column, growing from nothing to its extent. */
  :host([mode='push']) {
    position: relative;
    flex: none;
    align-self: stretch;
    overflow: hidden;
  }
  :host([mode='push'][side='right']),
  :host([mode='push'][side='left']) {
    width: 0;
    transition: width var(--we-docked-drawer-motion);
  }
  :host([mode='push'][side='top']),
  :host([mode='push'][side='bottom']) {
    height: 0;
    transition: height var(--we-docked-drawer-motion);
  }
  :host([mode='push'][open][side='right']),
  :host([mode='push'][open][side='left']) {
    width: var(--we-docked-drawer-extent-x);
  }
  :host([mode='push'][open][side='top']),
  :host([mode='push'][open][side='bottom']) {
    height: var(--we-docked-drawer-extent-y);
  }

  /*
    The panel at its full extent, held against the edge it is docked to. In push the host's growing
    box uncovers it; over the content it slides. Hidden once closed, after the motion, so a closed
    drawer is out of the tab order and out of what a screen reader reads.
  */
  .frame {
    position: absolute;
    display: flex;
    visibility: hidden;
    pointer-events: auto;
    transition:
      translate var(--we-docked-drawer-motion),
      visibility 0s linear var(--we-transition-300, 250ms);
  }
  :host([side='right']) .frame,
  :host([side='left']) .frame {
    top: 0;
    bottom: 0;
    width: var(--we-docked-drawer-extent-x);
  }
  :host([side='top']) .frame,
  :host([side='bottom']) .frame {
    left: 0;
    right: 0;
    height: var(--we-docked-drawer-extent-y);
  }
  :host([side='right']) .frame {
    right: 0;
  }
  :host([side='left']) .frame {
    left: 0;
  }
  :host([side='top']) .frame {
    top: 0;
  }
  :host([side='bottom']) .frame {
    bottom: 0;
  }
  :host([mode='overlay'][side='right']) .frame {
    translate: 100% 0;
  }
  :host([mode='overlay'][side='left']) .frame {
    translate: -100% 0;
  }
  :host([mode='overlay'][side='top']) .frame {
    translate: 0 -100%;
  }
  :host([mode='overlay'][side='bottom']) .frame {
    translate: 0 100%;
  }
  :host([open][mode][side]) .frame {
    visibility: visible;
    translate: 0 0;
    transition:
      translate var(--we-docked-drawer-motion),
      visibility 0s;
  }
  :host(:not([open])) .frame {
    pointer-events: none;
  }
`;

@customElement('we-docked-drawer')
export default class DockedDrawer extends DesignSystemElement {
  static styles = [sharedStyles, styles];

  /** Open or closed. The template holds it, and answers `close` by setting it. */
  @property({ type: Boolean, reflect: true }) open = false;
  /** The edge of its container it is docked to. */
  @property({ type: String, reflect: true }) side: DrawerPosition = 'right';
  /** Over the content's edge (`overlay`), or beside the content, taking room from it (`push`). */
  @property({ type: String, reflect: true }) mode: DockedDrawerMode = 'overlay';
  /** What the panel is, for a screen reader: "User details", "Filters". */
  @property({ type: String }) label = '';
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  override getInstanceProps() {
    const ctor = this.constructor as typeof DockedDrawer & { __dsLayers: readonly DSLayer[] };
    const usedProps = filterProps(this as unknown as Record<string, unknown>, getKeysForLayers([...ctor.__dsLayers]));
    const edge: Partial<DesignSystemProps> = {
      [INNER_EDGE[this.side] ?? INNER_EDGE.right]: '1px solid var(--we-role-border)',
    };
    const mode = this.mode === 'push' ? {} : OVERLAY_DEFAULTS;
    return mergeProps(usedProps, mergeProps(mode, mergeProps(edge, DEFAULT_PROPS))) as Partial<DesignSystemProps>;
  }

  /** Where focus was before it came into the drawer, to give it back when the drawer closes on it. */
  private returnFocus: HTMLElement | null = null;

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener('keydown', this.onKeyDown);
    this.addEventListener('focusin', this.onFocusIn);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener('keydown', this.onKeyDown);
    this.removeEventListener('focusin', this.onFocusIn);
  }

  updated(changed: Map<PropertyKey, unknown>) {
    super.updated(changed);
    if (changed.has('open') && !this.open && changed.get('open') === true) this.giveFocusBack();
  }

  /*
    Escape from inside asks to close, and nothing else: no stack of overlays to consult, since a
    keypress outside the drawer was never its business. A handler that already took the key (an
    open select inside it) keeps it.
  */
  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.open || e.defaultPrevented || pressedKey(e).key !== 'Escape') return;
    this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  };

  /** Focus arriving from outside remembers where it came from. */
  private onFocusIn = (e: FocusEvent) => {
    const from = e.relatedTarget as Node | null;
    if (from instanceof HTMLElement && !this.contains(from) && !this.shadowRoot?.contains(from)) {
      this.returnFocus = from;
    }
  };

  /*
    Closing hides the panel, and focus inside a hidden panel is focus nowhere: a keyboard user would
    be left on the page's body. Given back to what had it before, if that is still there.
  */
  private giveFocusBack() {
    const active = document.activeElement;
    const inside = active !== null && (this.contains(active) || active === this);
    const target = this.returnFocus;
    this.returnFocus = null;
    if (inside && target?.isConnected) target.focus();
  }

  render() {
    return html`<div class="frame">
      <div part="base" role="complementary" aria-label=${this.label || nothing} style=${styleMap(this.styles || {})}>
        <slot></slot>
      </div>
    </div>`;
  }
}
