import { familyVar } from '@we/design-utils';
import { SURFACE_BACKDROP } from '@we/tokens';
import { unsafeCSS } from 'lit';

/**
 * How everything that floats over the page is drawn — a menu, a listbox, a picker's panel, a tooltip,
 * a toast. Where it goes is `floating-panel.ts`; this is what it looks like when it gets there.
 *
 * Each had its own: three radii, four shadows, two of them read the surface family and three a
 * literal step, and none took the theme's surface opacity or blur, so a glass theme frosted every
 * card and left every menu opaque. Floating is one kind of thing, so it is said once:
 *
 * - the raised surface, through the theme's surface opacity, with the theme's raised-surface image;
 * - a border in the border role at the theme's border width;
 * - the surface family's corner;
 * - the large shadow, which the theme's elevation settings move;
 * - the theme's surface blur behind it.
 *
 * `FLOATING_PANEL_BG` is the fill alone, for a component that draws its fill through its DS props.
 */
export const FLOATING_PANEL_BG =
  'color-mix(in srgb, var(--we-role-surface-raised) calc(var(--we-theme-surface-opacity, 1) * 100%), transparent)';
export const FLOATING_PANEL_RADIUS = familyVar('surface', 'radius');
export const FLOATING_PANEL_SHADOW = 'var(--we-shadow-lg)';
export const FLOATING_PANEL_BLUR = SURFACE_BACKDROP;

/**
 * The panel's declarations, for a rule that also says where the panel goes and what it holds.
 *
 * Every floating list is one kind of thing to a theme as well: a listbox and a picker's panel read
 * the theme's `menu` keys (fill, border and its width, corner, shadow) as `we-menu` does, so a design's
 * menu style is said once and reaches every panel that opens over the page.
 */
export const floatingPanel = (fill = FLOATING_PANEL_BG) =>
  unsafeCSS(
    `background-color: var(--we-theme-menu-fill, ${fill}); ` +
      `background-image: var(--we-surface-image-surface-raised, none); ` +
      `border: var(--we-theme-menu-border-width, var(--we-border-width, 1px)) solid var(--we-theme-menu-border, var(--we-role-border)); ` +
      `border-radius: var(--we-theme-menu-radius, ${FLOATING_PANEL_RADIUS}); ` +
      `box-shadow: var(--we-theme-menu-shadow, ${FLOATING_PANEL_SHADOW}); ` +
      `backdrop-filter: ${FLOATING_PANEL_BLUR};`,
  );

/** A floating list's own padding, read from the theme's `menu.padding` as `we-menu`'s is. */
export const menuPanelPadding = (fallback: string) => unsafeCSS(`var(--we-theme-menu-padding, ${fallback})`);

/**
 * One row of a floating list that is not a `we-menu-item` — a listbox's option — read from the theme's
 * `menu-item` keys, so it is drawn as the menu's rows are: padding, corner, words, and the fill under
 * the pointer and when chosen.
 */
export const MENU_OPTION = {
  padding: unsafeCSS(
    'var(--we-theme-menu-item-padding, var(--we-space-200) var(--we-theme-control-padding-x, var(--we-space-300)))',
  ),
  radius: unsafeCSS('var(--we-theme-menu-item-radius, 0)'),
  fill: unsafeCSS('var(--we-theme-menu-item-fill, transparent)'),
  text: unsafeCSS('var(--we-theme-menu-item-text, inherit)'),
  hoverFill: unsafeCSS('var(--we-theme-menu-item-hover-fill, var(--we-role-item-hover))'),
  selectedFill: unsafeCSS('var(--we-theme-menu-item-selected-fill, var(--we-role-selected))'),
  selectedText: unsafeCSS('var(--we-theme-menu-item-selected-text, var(--we-role-on-selected))'),
};
