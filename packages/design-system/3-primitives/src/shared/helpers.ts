import type { DesignSystemProps, ElementState } from '@we/design-types';
import type { DSLayer, PropSpec } from '@we/design-utils';
import {
  BASE_FLEX_SPECS as BASE_FLEX,
  BASE_LAYOUT_SPECS as BASE_LAYOUT,
  BASE_TYPOGRAPHY_SPECS as BASE_TYPOGRAPHY,
  BASE_VISUAL_SPECS as BASE_VISUAL,
  bgImageLayer,
  BLEND_MODES,
  borderParts,
  composeTransform,
  computeBgImageComposite,
  CURRENT_ATTR,
  CURRENT_LOOK,
  focusSelector,
  getMarginValues,
  getPaddingParts,
  getPaddingValues,
  getRadiusValues,
  gridAreasValue,
  gridColumnsValue,
  gridPlacement,
  GROUP_HOVER_ATTR,
  GROUP_ON_ATTR,
  HOST_LAYOUT_SPECS as HOST_LAYOUT,
  HOVER_GROUP_ATTR,
  isBgImageFaded,
  joinDeclsCSS as joinDecls,
  mapFlexAxes,
  marginKeys,
  paddingKeys,
  parseBorder,
  parseTransition,
  radiusKeys,
  resolveBorderWidth,
  resolveFontFamily,
  resolveFontWeight,
  resolveLineHeight,
  resolveOpacity,
  resolveRing,
  safeBackdropFilter,
  safeClip,
  safeFilter,
  scrollRoomPadding,
  scrollsBox,
  TIER_PROP_KEYS,
  tierBagOf,
  tierQuery,
  tokenVar,
  warnIfUnsurfaced,
  watchHoverGroups,
  withBoxSidesFilled,
  zIndexVar,
} from '@we/design-utils';
import {
  COMPONENT_THEME_STATE_KEYS,
  COMPONENT_THEME_STATES,
  componentChain,
  type ComponentChosenState,
  componentPartVar,
  componentSizeAliases,
  componentSizedVar,
  componentThemeVar,
  HEADING_LEVEL_KEYS,
  HEADING_LEVELS,
  type HeadingLevel,
  type HeadingLevelKey,
  headingLevelVar,
  ROLE_SCOPE_ATTR,
  roleTakes,
  type SurfaceImageRole,
  surfaceImageRoleOf,
  surfaceImageVar,
  surfaceRoleVariables,
  themedParts,
  type Tier,
  TIERS,
  toneVariables,
  type TypeRoleKey,
  type TypeRoleName,
  typeRoleRead,
  VARIANT_PART_COMPONENTS,
  variantPartVar,
} from '@we/tokens';

/**
 * Design System CSS Helpers
 *
 * Two responsibilities:
 * 1. Generate static CSS stylesheets (once per component class) that read CSS custom properties
 * 2. Update CSS custom properties on the host element at runtime based on DS props
 */

/*
  Lowest first: a later state's layer wins where two are true at once. The group's hover is the
  weakest (the element's own hover says more), and being current sits below focus, so a chosen row
  keeps its focus ring — a state rule falls back to the resting value for what it does not set, and
  a current rule above focus would put the ring back to none.
*/
const ELEMENT_STATES: ElementState[] = ['groupHover', 'hover', 'current', 'focus', 'active', 'disabled'];

/**
 * The states an attribute on the host decides rather than a pseudo-class: the group's hover, which
 * the shared listener in @we/design-utils writes (`watchHoverGroups`), and being current.
 */
const HOST_ATTR_STATES: Partial<Record<ElementState, string>> = {
  groupHover: GROUP_ON_ATTR,
  current: CURRENT_ATTR,
};

// ────────────────────────────────────────────
// Cascade layers
// ────────────────────────────────────────────

/*
  How a primitive's shadow root decides between its own CSS, its props, a breakpoint and a state.

  ## What went wrong without layers

  Every generated declaration is `prop: var(--we-x-<prop>)`, and a variable nobody set makes that
  declaration invalid at computed-value time, which drops the property to its initial value. So the
  stylesheet could not say "no opinion here". Every rule asserted a value for every property, and
  whichever rule won specificity decided all of them, including ones it had nothing to say about.
  A hover rule reset a truncated label's `white-space`. The same rule, outranking a breakpoint, hid
  a header label under the pointer, which ended the hover and showed it again: flashing. Focus
  outranking hover put a field's fill back to rest while the ring arrived, and pressing a textarea
  took its focus ring away. Each was patched where it was found (`!important`, a `:where()`
  specificity anchor, a copy of every state rule inside every breakpoint query, props restated in
  `focusProps`) and the class of bug stayed.

  ## The arrangement

      we-base              the component's own CSS, and the base DS rules, exactly as they always
                           resolved: by specificity and order
      we-tier-sm/md/lg     one layer per breakpoint, widest last
      we-state-hover/focus/active/disabled
                           one layer per state, in that order
      we-overlay           OverlayElement's surface rules

  Every declaration in a tier or state layer is `prop: var(--we-x-<variant>-<prop>, revert-layer)`.
  Unset means "roll back to the layer below", so a variant only ever changes what it names. A hover
  that sets a background leaves `white-space` to whatever the component and the breakpoints said. A
  focus that sets a ring leaves the hover's background in place when both are true, because they are
  separate layers and each reverts past only itself.

  States sit above breakpoints, so `hoverProps` beats `mdUpProps` on a property both set, which is
  what the specificity arrangement used to give.

  ## Why the base layer still uses specificity

  `revert-layer` has a real cost, and it scales with how many declarations actually revert on an
  element. Measured on real primitives, a base layer written the same way (every one of ~60
  properties reverting on every element) made mount noticeably slower, while layers on their own cost
  nothing. So only the variant layers revert, and they only match elements that carry variant props
  at all (`data-we-states` / `data-we-tiers`, written by `updateAllCustomVars`). An ordinary element
  pays nothing, and resizing a surface no longer restyles every primitive on it.

  The price is one thing the base layer does not fix: an explicit prop still loses to an
  attribute-gated rule in a component's own CSS on the same property, as it always has.

  ## The one rule for component authors

  Nothing may be adopted into a primitive's shadow root outside these layers. A rule outside every
  layer beats every layer, so a component sheet adopted as-is would override every breakpoint and
  state. `applyDSBehavior` moves a component's `static styles` into `we-base` as they are finalized,
  which covers the ordinary case with no work. Anything adopted some other way must name a layer.
*/
const TIER_LAYERS = TIERS.slice(1).map((tier) => `we-tier-${tier}`);
const STATE_LAYERS = ELEMENT_STATES.map((state) => `we-state-${state}`);

/**
 * Every cascade layer a primitive's shadow root is arranged in, lowest first.
 *
 * `we-own` is below everything: the element's reset of its own variables, so a component of the
 * same kind around it does not reach it. See {@link ownVarReset}.
 */
export const DS_LAYERS = ['we-own', 'we-base', ...TIER_LAYERS, ...STATE_LAYERS, 'we-overlay'] as const;

/**
 * A component's own variables, reset on its element: the values set on an element stop there.
 *
 * A DS prop reaches a component as a custom property on its element (`--we-modal-height`), read in
 * its shadow root. Custom properties inherit, so a component of the same kind nested inside it read
 * every one it had not set itself from the one around it: a confirmation opened inside a sized
 * dialog took the dialog's height, width and padding, and stretched to fill it. Its shadow root still
 * inherits from its own element, which is how its parts read the values; only the element itself is
 * reset. `initial` is the guaranteed-invalid value, so `var(name, fallback)` falls back exactly as it
 * does when nothing is written.
 *
 * Lowest of all the layers: the element's own value, written inline, beats it; so does a value its
 * own CSS gives it (`--we-text-host-display`), and one an outer root's rule gives the element (an
 * avatar sizing the icon inside it). Only what inherits in from above is cut.
 *
 * The names are those the generated sheet (`getStaticDSStyles`) reads under the component's own
 * prefix: the DS props, written per element. Not the component's authored CSS, which also reads
 * tokens under that prefix (`--we-avatar-size-md`) that are set once for the page and must inherit.
 * The same rule `dsInterop.ts` keeps for the Solid components' `--we-ds-*`.
 */
export function ownVarReset(component: string, generated: string): string {
  const own = new RegExp(String.raw`var\(\s*(--we-${component}-[a-z0-9-]+)`, 'g');
  const names = new Set<string>();
  for (const match of generated.matchAll(own)) names.add(match[1]);
  if (names.size === 0) return '';
  return `@layer we-own {\n  :host {\n${[...names].map((name) => `    ${name}: initial;`).join('\n')}\n  }\n}`;
}

/**
 * The layer order statement. Placed at the top of every sheet a primitive adopts: order is fixed by
 * first mention, and a sheet that named `we-overlay` before the others would put it at the bottom.
 */
export const DS_LAYER_ORDER = `@layer ${DS_LAYERS.join(', ')};`;

// ────────────────────────────────────────────
// Component cascade configuration
// ────────────────────────────────────────────

/**
 * Per-component cascade config. When set, the static CSS emits a fallback
 * chain for radius and padding rather than a bare var():
 *
 *   border-radius: var(--we-button-radius,          ← explicit r= prop
 *     var(--we-theme-button-radius,                 ← component-specific theme override
 *       var(--we-theme-control-radius,              ← group theme override
 *         var(--we-button-size-radius,              ← size-aware structural default (CSS host rule)
 *           var(--we-radius-400)))));               ← absolute token fallback
 *
 * radiusDefault and paddingDefault are optional. When absent, getStaticDSStyles()
 * auto-derives them from the component's DEFAULT_PROPS (via getPaddingValues /
 * getRadiusValues). Only set them explicitly when the value cannot be derived —
 * e.g. button's size-aware radius chain, or wrapper components that have no r/px
 * in DEFAULT_PROPS but still need a non-zero cascade fallback.
 */
export interface ComponentCascade {
  radiusGroup?: string; // e.g. '--we-theme-control-radius'
  radiusDefault?: string; // explicit override; omit to auto-derive from DEFAULT_PROPS
  /**
   * A second theme variable the group value may not exceed — for a control that can grow taller
   * than one line.
   *
   * `pill` is not a size, it is a shape: a capsule, and a capsule is only coherent on a box about as
   * tall as its text. A theme setting `inputRadius: pill` means every input is a capsule and is
   * right about `we-input`, which is one line by construction. `we-textarea` is three rows and
   * `we-file-upload` is a drop zone, and both came out as lozenges with their own content running
   * off the curved ends.
   *
   * Capping against `--we-theme-surface-radius` rather than a number keeps the theme in charge: it
   * is the value that theme already chose for a box that is not a capsule, so a sharp theme still
   * gets square corners and a rounded one still gets its own curve. Only the group value is capped —
   * a per-component `--we-theme-textarea-radius` is an explicit answer to exactly this question and
   * wins outright.
   */
  radiusCapGroup?: string;
  paddingGroup?: string; // e.g. '--we-theme-control-padding-x'
  paddingDefault?: string; // explicit override; omit to auto-derive from DEFAULT_PROPS
  nativePadding?: boolean; // if true, padding is omitted from [part='base'] — the component owns it in CSS_STYLES
  gapGroup?: string; // e.g. '--we-theme-control-gap'
  gapDefault?: string; // explicit override; omit to auto-derive from DEFAULT_PROPS
  /**
   * The kind of text the component's words are — see `TYPE_ROLES` in @we/tokens. A theme's
   * `typeStyles.<role>` reaches the component through it, ahead of the value the component would
   * otherwise have and behind anything its props say. A function when the role depends on the
   * variant: `we-text` is a heading in a heading variant and plain text otherwise.
   */
  typeRole?: TypeRoleName | ((variant: string | null) => TypeRoleName | undefined);
  /**
   * The surface role whose image the component wears when its fill is not a bare role name — a
   * menu's fill is the raised surface mixed through the theme's opacity, which no role names, and
   * it is still a raised surface. See SURFACE_IMAGE_ROLES in @we/tokens.
   */
  surfaceImage?: SurfaceImageRole;
  /**
   * The field the component draws is a part inside its base (a select's input wrapper, a picker's
   * trigger), painted by `fieldSurface`, which reads the component's theme keys for it: fill, border,
   * radius, shadow and their states. The base then takes none of them, or a theme's
   * `select.borderWidth` drew a second border round the field and made it taller by twice the width.
   */
  fieldPart?: boolean;
}

/**
 * Which theme group each component takes its shape and density from.
 *
 * Open to registration rather than a closed literal, which matters more here than it would in most
 * design systems. WE's premise is that modules are the developer layer beneath templates — "lower
 * volume, but they raise the ceiling on what every template above can express" — and until now they
 * could raise it for layout and behaviour and not for theming. A module could *read*
 * `--we-theme-control-radius`, and had no way to say "my surface is its own kind of thing, and here
 * is the group it should follow". Its options were to borrow a core group whose meaning did not
 * quite fit, or to hardcode.
 *
 * See `registerComponentCascade` for the contract, including when it has to be called.
 */
const COMPONENT_CASCADE: Record<string, ComponentCascade> = {
  // Media
  //
  // Avatars take their own group rather than the media/surface one: they are the only components
  // guaranteed square (width and height both come from --we-avatar-size), which is what makes a
  // percentage radius safe here and unsafe on a video. See ThemeOverrides.avatarRadius.
  avatar: { radiusGroup: '--we-theme-avatar-radius', radiusDefault: '50%' },
  // Rectangular embedded content joins the *surface* group rather than taking one of its own.
  // A theme that rounds its panels to 16px wants its photos at 16px — they are one visual
  // language — and a fifth group would be a row in every theme editor for a distinction
  // ("sharp panels, soft photos") nobody has asked for. Explicit '0' defaults because these
  // three declare no radius in DEFAULT_PROPS, so there is nothing to auto-derive from and the
  // cascade would otherwise reset border-radius to its initial value.
  image: { radiusGroup: '--we-theme-surface-radius', radiusDefault: '0' },
  video: { radiusGroup: '--we-theme-surface-radius', radiusDefault: '0' },
  iframe: { radiusGroup: '--we-theme-surface-radius', radiusDefault: '0' },
  // A glyph's tile: square, so a percentage radius is safe, as on an avatar. It joins no family (a
  // theme that rounds its avatars into circles does not want circular tiles), so its group is its
  // own component variable: the cascade then reads the theme's value per size, then for every size.
  'icon-tile': { radiusGroup: '--we-theme-icon-tile-radius', radiusDefault: '30%' },
  // Controls
  button: {
    typeRole: 'control',
    radiusGroup: '--we-theme-control-radius',
    // Explicit: size-aware CSS var chain — not derivable from DEFAULT_PROPS alone.
    radiusDefault: 'var(--we-button-size-radius, var(--we-radius-400))',
    // Padding is owned by CSS_STYLES (x-only, 0 y) — nativePadding suppresses the generic declaration.
    // The group is still declared: `nativePadding` says who writes the rule, not which family the
    // component belongs to, and CSS_STYLES reads this variable directly. Unused for emission,
    // load-bearing as the statement that reading it is membership rather than a copied chain.
    paddingGroup: '--we-theme-control-padding-x',
    nativePadding: true,
    gapGroup: '--we-theme-control-gap',
    gapDefault: 'var(--we-button-size-gap, var(--we-space-300))',
  },
  badge: {
    typeRole: 'badge',
    radiusGroup: '--we-theme-control-radius',
    paddingGroup: '--we-theme-control-padding-x', // As button — see the note there.
    nativePadding: true,
    gapGroup: '--we-theme-control-gap',
    gapDefault: 'var(--we-badge-size-gap, 0)',
  },
  tag: { radiusGroup: '--we-theme-control-radius', nativePadding: true, typeRole: 'badge' },
  /*
    A tree's padding, radius and height are its rows' (components.tree, read by we-tree-item), not the
    tree's own box: read for the box as well, a theme's row padding inset the whole tree a second time.
  */
  tree: { nativePadding: true },
  checkbox: { gapGroup: '--we-theme-control-gap', gapDefault: 'var(--we-space-200)' },
  radio: { gapGroup: '--we-theme-control-gap', gapDefault: 'var(--we-space-200)' },
  switch: { gapGroup: '--we-theme-control-gap', gapDefault: 'var(--we-space-200)' },
  slider: { gapGroup: '--we-theme-control-gap', gapDefault: 'var(--we-space-300)' },
  'menu-item': {
    typeRole: 'control',
    // The control family's padding is horizontal only, and this one is written as a shorthand: as
    // the group's value it padded all four sides (controlPaddingX 16px gave a 16px top and bottom).
    // So the family reaches the sides alone, through the default, and the item's own key (and its
    // size) the whole of it.
    // A named size's own room comes last, so a theme's values for the item outrank it: see the
    // :host([size]) rules in menu-item.ts.
    paddingDefault:
      'var(--we-menu-item-size-padding-y, var(--we-space-200)) var(--we-theme-control-padding-x, var(--we-menu-item-size-padding-x, var(--we-space-300)))',
    gapGroup: '--we-theme-control-gap',
    gapDefault: 'var(--we-menu-item-size-gap, var(--we-space-300))',
  },
  'progress-bar': { radiusGroup: '--we-theme-control-radius' },
  // A strip of page controls: the space between them is the control group's, like a button's.
  pagination: { gapGroup: '--we-theme-control-gap' },
  /*
    Inputs. Their words are set as body text, not in the control role a button's label takes: what a
    field holds is what somebody wrote or chose, and its placeholder stands in for that. In the
    control role a theme that sets buttons strong (Coasys Glow, at 600) set every field's text and
    placeholder bold. A field's label is the label role's, on the form field.
  */
  input: { radiusGroup: '--we-theme-input-radius', paddingGroup: '--we-theme-input-padding', typeRole: 'body' },
  textarea: {
    typeRole: 'body',
    radiusGroup: '--we-theme-input-radius',
    radiusCapGroup: '--we-theme-surface-radius',
    // As button and badge — `nativePadding` says who writes the rule, not which family this belongs
    // to, and CSS_STYLES reads this variable directly. `inputPadding`'s own docblock names textarea
    // as a member of the group; the table simply never said so, so the guard read the CSS as a
    // copied chain rather than as membership. It is unused for emission and load-bearing as the
    // statement of belonging.
    paddingGroup: '--we-theme-input-padding',
    nativePadding: true,
  },
  select: {
    typeRole: 'body',
    radiusGroup: '--we-theme-input-radius',
    radiusDefault: 'var(--we-radius-300)', // Explicit: wrapper — no r in DEFAULT_PROPS
    // As textarea — the padding is the visible field's, its input wrapper, which select.ts writes
    // from this group; on the base it padded around the field rather than inside it.
    paddingGroup: '--we-theme-input-padding',
    paddingDefault: '0 var(--we-space-200) 0 var(--we-space-300)',
    nativePadding: true,
    fieldPart: true,
  },
  'number-input': {
    typeRole: 'body',
    radiusGroup: '--we-theme-input-radius',
    radiusDefault: 'var(--we-radius-300)', // Explicit: intentionally matches input theme, not DEFAULT_PROPS r:'400'
    paddingGroup: '--we-theme-input-padding',
    paddingDefault: '0 var(--we-space-300)', // Explicit: no px in DEFAULT_PROPS
  },
  'date-picker': {
    typeRole: 'body',
    radiusGroup: '--we-theme-input-radius',
    radiusDefault: 'var(--we-radius-300)', // Explicit: wrapper — no r in DEFAULT_PROPS
    paddingGroup: '--we-theme-input-padding',
    paddingDefault: '0', // Explicit: wrapper div — inner parts own their own padding
    fieldPart: true,
  },
  'color-picker': {
    radiusGroup: '--we-theme-input-radius',
    radiusDefault: 'var(--we-radius-300)', // Explicit: wrapper — no r in DEFAULT_PROPS
    paddingGroup: '--we-theme-input-padding',
    paddingDefault: '0', // Explicit: wrapper div — inner parts own their own padding
  },
  'icon-picker': {
    radiusGroup: '--we-theme-input-radius',
    radiusDefault: 'var(--we-radius-300)', // Explicit: wrapper — no r in DEFAULT_PROPS
    fieldPart: true,
  },
  'location-picker': { fieldPart: true },
  'file-upload': {
    radiusGroup: '--we-theme-input-radius',
    // A drop zone, so it is as tall as a textarea and capped for the same reason.
    radiusCapGroup: '--we-theme-surface-radius',
    paddingGroup: '--we-theme-surface-padding',
  },
  /*
    A skeleton stands in for content, so it has to be shaped like the content. It was pinned at
    `r: '400'` with no group at all, which meant a sharp theme squared off every real box on the
    page and left every placeholder rounded — the one component whose entire job is to resemble
    something else was the one that did not follow the theme.
  */
  skeleton: { radiusGroup: '--we-theme-surface-radius' },
  'form-field': {
    radiusGroup: '--we-theme-input-radius',
    radiusDefault: 'var(--we-radius-300)', // Explicit: wrapper — no r in DEFAULT_PROPS
    gapGroup: '--we-theme-control-gap',
    gapDefault: 'var(--we-space-100)',
  },
  // Tabs
  // Padding is owned by CSS_STYLES (own vertical, control-group horizontal) — see the note there.
  tab: { radiusGroup: '--we-theme-control-radius', nativePadding: true, typeRole: 'control' },
  // Surfaces
  modal: {
    radiusGroup: '--we-theme-surface-radius',
    paddingGroup: '--we-theme-surface-padding',
    // Explicit: size-aware CSS var chain, declared per `size` in modal.ts — not derivable from
    // DEFAULT_PROPS, which can only hold the one figure that applies when no size is set.
    paddingDefault: 'var(--we-modal-size-padding, var(--we-space-700))',
    gapGroup: '--we-theme-surface-gap',
  },
  drawer: {
    radiusGroup: '--we-theme-surface-radius',
    paddingGroup: '--we-theme-surface-padding',
    gapGroup: '--we-theme-surface-gap',
  },
  menu: { radiusGroup: '--we-theme-surface-radius', nativePadding: true, surfaceImage: 'surfaceRaised' },
  // A panel docked in the page, not over it: the surface, mixed through the theme's surface opacity.
  'docked-drawer': { surfaceImage: 'surface' },
  /*
    Tables. The header row's words are labels: a theme restates them with the label role, or swaps
    the role (`components.table-row.variants.header.type: 'overline'`), and its cells inherit them.
    A body row and its cells take no role, so they are set as the text around the table is.
  */
  'table-row': { typeRole: (variant) => (variant === 'header' ? 'label' : undefined) },
  alert: {
    radiusGroup: '--we-theme-surface-radius',
    paddingGroup: '--we-theme-surface-padding',
    gapGroup: '--we-theme-surface-gap',
  },
  blockquote: { radiusGroup: '--we-theme-surface-radius', paddingGroup: '--we-theme-surface-padding' },
  code: {
    radiusGroup: '--we-theme-surface-radius',
    // Inline: a little room either side of the words. A block's own is set by its :host rule.
    paddingDefault: 'var(--we-code-mode-padding, 0 var(--we-space-100))',
  },
  /*
    Text takes its role from its variant: the four heading sizes and `display` are headings, `label` is a label,
    `body` is body text, and the rest take the role of their name (a footnote's and an eyebrow's
    read the caption's and the overline's until a theme sets them apart). No variant takes nothing — plain text
    inherits, so a `we-text` inside a button is set in the button's control type rather than reset to
    body text. `subheading` and `ingress` have no role of their own; a theme reaches them as
    `components.text.variants.<variant>` with the type keys. Any other variant is a type role the
    theme names for itself (`typeStyles.kicker`, drawn as `variant: 'kicker'`): under a theme that
    names none, it reads nothing and the text inherits, as with no variant.
  */
  text: {
    typeRole: (variant) =>
      variant?.startsWith('heading') || variant === 'display'
        ? 'heading'
        : variant && !TEXT_OWN_VARIANTS.has(variant)
          ? variant
          : undefined,
  },
};

/**
 * Register a component's theme cascade — for components that do not ship with the design system.
 *
 * A feature module owns components the core has never heard of, and those components have shape and
 * density decisions like any other. Registering says which theme group they follow, so a theme
 * setting "surfaces are square" reaches them too rather than stopping at the boundary of what
 * shipped in the box.
 *
 * **Call it before the component first renders** — module setup, or the module file's top level.
 * The cascade is read while building a component's styles, so a registration that lands afterwards
 * has no effect on anything already on screen and no way to say so.
 *
 * Re-registering the same name replaces the entry. That is deliberate: a module reloading during
 * development should not accumulate, and there is no meaningful merge between two answers to "which
 * group does this follow".
 */
/** A `gradient-<name>` fill as the image it is, or undefined for a colour. */
const gradientFill = (bg: unknown): string | undefined =>
  typeof bg === 'string' && bg.startsWith('gradient-')
    ? `var(--we-gradient-${bg.slice('gradient-'.length)})`
    : undefined;

export function registerComponentCascade(componentName: string, cascade: ComponentCascade): void {
  COMPONENT_CASCADE[componentName] = cascade;
}

/** What a component name currently resolves to, or undefined. Exposed for tests and diagnostics. */
export function componentCascadeFor(componentName: string): ComponentCascade | undefined {
  return COMPONENT_CASCADE[componentName];
}

/**
 * What a state change is allowed to animate.
 *
 * This was `all`, which is the default nearly every design system reaches for and is wrong here for a
 * specific, observable reason: the properties a hover block may set include layout and typography, so
 * `all` animates **geometry**. Instrumenting the hover flicker caught `border-top-width`,
 * `border-right-width`, `border-bottom-width`, `border-left-width` and `outline-width` transitioning
 * on ordinary hovers — an element whose box is mid-animation moves under the cursor, which can drop
 * and re-apply `:hover`, and repaints its own bounds every frame while it does.
 *
 * `all` also meant any incidental change to a computed value became visible motion rather than an
 * invisible no-op — which is how a stray `background-position` reset (fixed separately) turned into
 * 150ms of flicker instead of nothing at all.
 *
 * The list is every property a state block legitimately wants to animate and nothing that can move a
 * box. `border-color` and `outline-color` cover their four longhands; their *widths* deliberately do
 * not appear. A component that genuinely needs something else can still say so: the `transition` prop
 * overrides this per instance.
 */
const ANIMATABLE_STATE_PROPS = [
  'background-color',
  'border-color',
  'outline-color',
  'box-shadow',
  'opacity',
  'fill',
  'stroke',
];

/**
 * The same list plus `color`, for a theme change rather than a hover.
 *
 * `color` is absent above for a measured reason. Two otherwise identical columns of buttons — same
 * shape, same 50ms arrival, same instant departure, differing only in whether the hover changed the
 * text colour as well as the background — flickered at roughly a hundred to one. A column with no
 * text at all was as clean as the background-only one. Animating text means re-rasterising every
 * glyph on every frame of the fade, and glyph rendering is both far more perceptible than the fill
 * behind it and invisible to everything that had been measuring the fade: computed style is correct
 * throughout, the interpolation sits exactly on its line, the geometry never moves.
 *
 * Snapping it costs nothing anyone can see. The background carries the state change and arrives
 * inside 50ms; the text simply agrees with it immediately instead of catching up.
 *
 * A theme change is the opposite case and gets the longer list. There the text colour *is* the thing
 * changing — a switch that faded every background while the text jumped would read as broken — and it
 * happens once, deliberately, rather than repeatedly under a moving pointer.
 */
const THEME_FADE_PROPS = [...ANIMATABLE_STATE_PROPS, 'color'];

/*
  A state may take time to arrive. It must not take time to leave.

  ## What the flicker actually was

  Hovering across a list of buttons produced an occasional glitch that survived four rounds of
  instrumentation — zero dropped frames, zero long tasks, every individual transition textbook. It was
  finally isolated by building nine variants of the same list, each differing in one property, and
  the result had no exceptions: **every variant with a hover-*out* fade flickered, and every variant
  without one was clean.** `transition: none` was clean; fade-in-with-instant-out was clean; and
  instant-in-with-fade-out — which changes nothing about how the highlight appears — flickered as
  badly as the original. A single button on its own could not be made to flicker at all.

  So the mechanism is the trail. A pointer crosses one of these buttons in 40–70ms, measured; with a
  fade on the way out, each button keeps painting a decaying highlight after the pointer has gone, and
  one or two ghosts sit lit behind the cursor at any moment, appearing and vanishing in sequence. No
  single transition is wrong, which is exactly why nothing that examined transitions one at a time
  ever found anything.

  Stated as a rule: a hover indicator exists to say *the pointer is here*. Any persistence after the
  pointer leaves is the indicator asserting something false about somewhere it isn't. Arrival can be
  animated, because the statement is becoming true. Departure cannot, because it has already stopped
  being true.

  ## Why there are two declarations

  These properties are also what cross-fades when the theme changes, and that transition is wanted —
  it is the only thing making a light/dark switch feel like one event rather than a repaint. But it is
  a different job from state feedback, on a different timescale, and CSS gives us exactly one
  `transition` per rule to express both.

  The split falls out of where each rule applies. `STATE_TRANSITION` goes on the `:hover`/`:focus`/
  `:active` rules, which govern the animation *into* those states — the arrival. `REST_TRANSITION`
  goes on the base rule, which governs the animation back *out* of them — the departure — and so
  resolves to `0s` and snaps. A theme switch mutates custom properties while the base rule is the one
  matching, so it reads the same declaration; `--we-theme-switch-duration` is raised for the duration
  of the switch (see `applyThemeVars`) and lowered again, which buys the cross-fade back without ever
  putting a duration on a hover exit. Custom properties inherit through shadow boundaries, so one
  value on the root reaches every primitive.

  ## Why the arrival is 50ms

  Not because of interruption, which is the intuitive answer and is wrong. Back when both directions
  still faded, 150ms flickered *less* than 50ms — the opposite of what a theory about interrupted
  transitions predicts, and reason enough to discard it. Once departures snap the constraint reverses,
  and the measurement is unambiguous:

      over   -624
             -603   18% faded
             -588   34% faded
      out    -577
             -571    0%          ← snapped off at a third

  A pointer crosses one of these buttons in 40-70ms. With a 150ms arrival that buys about a third of
  the fade, so a quick pass lights the button dimly and then removes it — a partial state that
  appears and aborts, which reads as a glitch precisely because it never resolved into anything. With
  a 50ms arrival and `ease-out` the same pass is essentially complete, so it reads as a highlight
  that came and went.

  So the rule has a second half. A state may take time to arrive — but not more time than the gesture
  that triggers it, or the arrival never finishes and the user is shown a fraction of an answer. That
  makes the ceiling here a measured property of pointing at a small target, not a matter of taste.

  `ease-out` matters for the same reason at the margin: it front-loads the change, so the shortest
  hovers still land most of it.

  ## Why the text does not animate at all

  Even with both of the above right, the flicker persisted — and every number said it should not.
  Every transition was textbook, no two buttons were ever lit at once, the interpolation sat exactly
  on its line, the geometry never moved, and a full computed-style diff showed hovering changed
  `background-color`, `color`, and eighteen aliases of `color`, and nothing else.

  What settled it was noticing that every control which had tested clean changed the background
  *alone*. Adding a text-colour change to the clean shape, with nothing else different, brought the
  flicker back at roughly a hundred times the rate; removing the text entirely left it clean. So
  `color` leaves the state list — see the note on `THEME_FADE_PROPS` — and keeps its place in the
  theme fade, where it is the point rather than a side effect.

  What remains after that is a residual on the order of one percent, present on a plain `<button>`
  with hand-written CSS and no framework of any kind. That one is the browser's, and the honest thing
  is to say so rather than keep changing the design system in front of it.
*/
const STATE_TRANSITION = ANIMATABLE_STATE_PROPS.map(
  (prop) => `${prop} var(--we-theme-state-duration, var(--we-transition-100, 50ms)) var(--we-ease-out, ease-out)`,
).join(', ');

/**
 * The resting declaration: instant, except while a theme is being applied.
 *
 * Governs leaving a state, so `0s` is the whole point — see the note above. The variable is the seam
 * that lets a theme change animate the same properties without a hover exit ever inheriting a
 * duration from it.
 */
const REST_TRANSITION = THEME_FADE_PROPS.map(
  (prop) => `${prop} var(--we-theme-switch-duration, 0s) var(--we-ease-standard, ease)`,
).join(', ');

// ────────────────────────────────────────────
// Runtime: CSS custom property updates
// ────────────────────────────────────────────

/**
 * Custom properties this element has actually written, so clearing one that was never set can skip
 * the CSSOM call entirely.
 *
 * WeakMap-keyed, so entries are collected with the element and nothing leaks.
 */
const writtenVars = new WeakMap<HTMLElement, Set<string>>();

/** Inline declarations written from the `styles` prop, tracked so a removed one is actually removed. */
const writtenStyles = new WeakMap<HTMLElement, Set<string>>();

/**
 * Apply the `styles` escape hatch to the host element.
 *
 * `styles` is a documented design-system prop — "inline CSS applied directly to the component's own
 * element" — and every layout component honours it. Primitives accepted it, typed it, and dropped it
 * on the floor: the key is in `designSystemKeys`, so it survived prop filtering and then nothing ever
 * read it. Passing one to a primitive did nothing at all, with no error and no warning, which is how
 * a `--we-resize-handle-line: transparent` meant to suppress a divider ended up drawing one.
 *
 * Written last, after the custom properties above, so it overrides a DS prop setting the same thing —
 * which is what "applied last" in the prop table promises.
 */
function applyInlineStyles(el: HTMLElement, styles?: Record<string, string | number>): void {
  const previous = writtenStyles.get(el);
  const next = new Set<string>();

  for (const [property, value] of Object.entries(styles ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    el.style.setProperty(property, String(value));
    next.add(property);
  }

  // Anything this element used to set and no longer does. Without this, removing a key from `styles`
  // would leave its declaration behind for the life of the element.
  if (previous) for (const property of previous) if (!next.has(property)) el.style.removeProperty(property);
  writtenStyles.set(el, next);
}

/**
 * The shrink factor a `flex` shorthand sets: 0 for `none`, its second number, else 1. Reads the
 * grow-first literals the templates write (`'none'`, `'0 0 auto'`, `'1 1 0'`, `'auto'`, `'1'`); a
 * basis-first form (`'100px 1 0'`) or a `var(...)` reads as 1. A template written as JSON can give
 * `flex` as a number (`"flex": 1`), which the style itself has always accepted, so it reads as text.
 */
export function flexShrinkOf(flex: string | number | undefined): string | undefined {
  if (flex === undefined || flex === null || flex === '') return undefined;
  const [first, second] = String(flex).trim().split(/\s+/);
  if (first === 'none') return '0';
  const factor = (token: string | undefined) => token !== undefined && /^\d*\.?\d+$/.test(token);
  return factor(first) && factor(second) ? second : '1';
}

/**
 * Set or clear a single `--we-*` custom property.
 *
 * The early return on the clear path is the point. `updateCustomVars` walks a fixed list of ~59
 * properties on every update and calls this for each, whether or not the corresponding prop is set
 * — so a bare `we-text` with no design-system props still issued ~59 `removeProperty` calls, almost
 * all of them clearing properties that had never been written.
 *
 * Measured by ablation on a 3006-element tree: `updateAllCustomVars` accounted for 83% of the flush
 * phase (~564ms of ~681ms). Removing a property that was never set cannot change rendered output —
 * it is a no-op by definition — so skipping it is behaviour-preserving.
 *
 * Safe because every one of the 66 call sites passes a prefixed custom-property name and nothing
 * outside this module writes `--we-*` inline. If that ever changes, a property written elsewhere
 * would not be in this set and would no longer be cleared here.
 */
function setProperty(el: HTMLElement, name: string, value?: string) {
  if (value !== undefined && value !== null && value !== '') {
    el.style.setProperty(name, value);
    let written = writtenVars.get(el);
    if (!written) {
      written = new Set<string>();
      writtenVars.set(el, written);
    }
    written.add(name);
    return;
  }

  const written = writtenVars.get(el);
  if (written === undefined || !written.has(name)) return;
  el.style.removeProperty(name);
  written.delete(name);
}

/**
 * Sync border CSS custom properties. When the `border` shorthand is set, its
 * components (width, color, per-side values) are extracted and written as
 * sub-property vars so that static CSS declarations like
 * `border-color: var(--we-button-border-color)` resolve to the shorthand's
 * own values instead of becoming guaranteed-invalid. Explicit sub-property
 * overrides (e.g. borderColor) take priority over extracted values.
 */
function syncBorderVars(el: HTMLElement, prefix: string, props: Partial<DesignSystemProps>) {
  setProperty(el, `${prefix}border`, props.border ? parseBorder(props.border) : undefined);

  if (props.border) {
    const parts = borderParts(props.border);
    if (parts) {
      if (!props.borderColor) setProperty(el, `${prefix}border-color`, parts.color);
      if (!props.borderWidth) setProperty(el, `${prefix}border-width`, parts.width);
    }
    /*
      Each side restates the shorthand, so a `border` in a state resets a side the resting element
      set on its own. It restates it through this element's width and colour variables rather than
      as the shorthand's text: the sides are declared after `border-color` and `border-width`, so a
      side carrying its own colour beat both, and a theme's `components.<name>.border` (which lands
      in the colour variable) never reached a component whose default border is a shorthand —
      Glow's outline buttons drew 1px in the plain border colour, not its 1.5px muted outline.
    */
    const side = parts
      ? `var(${prefix}border-width) ${parts.style} var(${prefix}border-color)`
      : parseBorder(props.border);
    // A side written on its own is that side, beside the shorthand as well as without it. It used to
    // be skipped here and written only when there was no shorthand, so `border` with `borderTop`
    // drew no top at all: a layer card lost its 4px coloured edge, and gained 1px on hover.
    setProperty(el, `${prefix}border-top`, props.borderTop ? parseBorder(props.borderTop) : side);
    setProperty(el, `${prefix}border-right`, props.borderRight ? parseBorder(props.borderRight) : side);
    setProperty(el, `${prefix}border-bottom`, props.borderBottom ? parseBorder(props.borderBottom) : side);
    setProperty(el, `${prefix}border-left`, props.borderLeft ? parseBorder(props.borderLeft) : side);
  } else {
    setProperty(el, `${prefix}border-color`, props.borderColor ? tokenVar('color', props.borderColor, '') : undefined);
    setProperty(el, `${prefix}border-top`, props.borderTop ? parseBorder(props.borderTop) : undefined);
    setProperty(el, `${prefix}border-right`, props.borderRight ? parseBorder(props.borderRight) : undefined);
    setProperty(el, `${prefix}border-bottom`, props.borderBottom ? parseBorder(props.borderBottom) : undefined);
    setProperty(el, `${prefix}border-left`, props.borderLeft ? parseBorder(props.borderLeft) : undefined);
    setProperty(el, `${prefix}border-width`, resolveBorderWidth(props.borderWidth));
  }
  if (props.border && props.borderColor)
    setProperty(el, `${prefix}border-color`, tokenVar('color', props.borderColor, ''));
  if (props.border && props.borderWidth)
    setProperty(el, `${prefix}border-width`, resolveBorderWidth(props.borderWidth));
}

/**
 * A `display` value split between the element and the box inside it — see `updateCustomVars`.
 *
 * `inline` is inline on both, since a block inside an inline element breaks the line around it. An
 * `inline-flex`/`-grid`/`-block` sits on the line as one box (`inline-block`) and lays its content out
 * as the rest of its name says. A table, a row or a group of rows holds the table's parts, so its base
 * steps aside (`contents`) and the slotted cells are the table's own children; a cell or a caption
 * keeps its base, which is the cell's content. `contents` and `none` place the element and leave its
 * content as it was. Everything else is how the content is laid out, and stays on base.
 */
export function splitDisplay(display: string | undefined): { host?: string; base?: string } {
  if (!display) return {};
  if (display === 'inline') return { host: 'inline', base: 'inline' };
  const inner = /^inline-(block|flex|grid)$/.exec(display);
  if (inner) return { host: 'inline-block', base: inner[1] };
  if (display === 'table-cell' || display === 'table-caption') return { host: display };
  if (display.startsWith('table') || display === 'inline-table') return { host: display, base: 'contents' };
  if (display === 'contents' || display === 'none') return { host: display };
  return { base: display };
}

function updateCustomVars(
  el: HTMLElement,
  componentName: string,
  props: Partial<DesignSystemProps>,
  rawExplicitProps?: Partial<DesignSystemProps>,
  // A state name or a breakpoint tier — both are just a prefix, and the CSS that reads them is
  // generated from the same spec tables either way.
  variant?: ElementState | Exclude<Tier, 'base'>,
) {
  const prefix = variant ? `--we-${componentName}-${variant}-` : `--we-${componentName}-`;

  // Layout: host positioning
  const hasMargin = marginKeys.some((k) => props[k] !== undefined && props[k] !== null);
  setProperty(el, `${prefix}width`, props.width);
  setProperty(el, `${prefix}height`, props.height);
  setProperty(el, `${prefix}min-width`, props.minWidth);
  setProperty(el, `${prefix}min-height`, props.minHeight);
  setProperty(el, `${prefix}max-width`, props.maxWidth);
  setProperty(el, `${prefix}max-height`, props.maxHeight);
  setProperty(el, `${prefix}aspect-ratio`, props.aspectRatio);
  setProperty(el, `${prefix}container-type`, props.containerUnits ? 'inline-size' : undefined);
  setProperty(el, `${prefix}grid-area`, gridPlacement(props));
  setProperty(el, `${prefix}scroll-snap-align`, props.scrollSnapAlign);
  setProperty(el, `${prefix}vertical-align`, props.verticalAlign);
  setProperty(el, `${prefix}position`, props.position);
  /*
    Offsets resolve space tokens, exactly as margin, padding and gap do.

    They were raw passthrough, so `top: '200'` emitted an unitless `top: 200` — invalid, silently
    dropped by the browser, and indistinguishable from a working offset at author time since the
    prop is typed `string`. The failure is worse than a no-op: `position: absolute` still applies,
    and an absolutely positioned box with no valid offsets renders at its *static* position — so
    inside a centring parent the element lands dead centre and reads as a deliberate choice. That
    is what put the call tile's reconnect button in the middle of everybody's face.

    `buildLayoutStyles` in @we/design-utils fixed this for the Solid components and this parallel
    path was missed, which is the hazard of two implementations of one job: the comment there says
    offsets "were raw passthrough" in the past tense, and for every Lit primitive they still were.

    No `axis` argument, deliberately — margin and the offsets share the `space` prefix and read no
    theme family, so this stays a plain scale lookup. See tokenVar.
  */
  setProperty(el, `${prefix}top`, props.top ? tokenVar('space', props.top) : undefined);
  setProperty(el, `${prefix}right`, props.right ? tokenVar('space', props.right) : undefined);
  setProperty(el, `${prefix}bottom`, props.bottom ? tokenVar('space', props.bottom) : undefined);
  setProperty(el, `${prefix}left`, props.left ? tokenVar('space', props.left) : undefined);
  setProperty(el, `${prefix}z-index`, zIndexVar(props.zIndex));
  setProperty(el, `${prefix}margin`, hasMargin ? getMarginValues(props) : undefined);
  setProperty(el, `${prefix}flex`, props.flex === undefined ? undefined : String(props.flex));
  /*
    `flexShrink` is a number or a string (as `flex` is, written above as a string).

    Missing entirely until now — this path and the `HOST_LAYOUT_SPECS` declaration it feeds both
    skipped it — so `flexShrink` on a `we-*` element set nothing and read nothing. The same hazard
    the offsets above record, one concept along: two hand-written implementations of one job, and a
    prop added to the key list reaches CSS only if somebody remembers both.
  */
  /*
    With no `flexShrink`, the shrink half of `flex`. The host rule declares `flex-shrink` after the
    `flex` shorthand, so an unset `flex-shrink` variable resets the shrink to its initial 1 and undoes
    every `flex: 'none'` or `'0 0 auto'`: an avatar whose default is `0 0 auto` was squeezed to a
    sliver in a tight row.
  */
  const shrink = props.flexShrink ?? flexShrinkOf(props.flex);
  setProperty(el, `${prefix}flex-shrink`, shrink === undefined ? undefined : String(shrink));
  setProperty(el, `${prefix}align-self`, props.alignSelf);

  // Visual
  // `bg: 'gradient-accent'` is an image, not a colour: drawn as the base's background image, as the
  // Solid renderer draws it. As a colour it was `var(--we-color-gradient-accent)`, which is nothing.
  const gradient = gradientFill(props.bg);
  setProperty(el, `${prefix}bg`, props.bg && !gradient ? tokenVar('color', props.bg, '') : undefined);
  setProperty(el, `${prefix}color`, props.color ? tokenVar('color', props.color, '') : undefined);
  setProperty(el, `${prefix}opacity`, resolveOpacity(props.opacity));
  syncBorderVars(el, prefix, props);

  // bg-image — faded images render via a ::before overlay (see getStaticDSStyles),
  // since bgImageOpacity needs the image on its own paint layer, independent of the
  // element's own content — CSS can't scope opacity to one background layer. The
  // unfaded (common) case bypasses that entirely and sets a plain background-image
  // directly on [part='base'] instead — no pseudo-element, no custom-property
  // indirection, same as before bgImageOpacity existed. Both paths resolve the URL
  // through bgImageLayer, which routes a URL via resolveBgImageUrl (data URI -> short-lived
  // object URL) and passes a gradient through verbatim: a large base64
  // payload embedded as a CSS custom property value hits a real, empirically-confirmed
  // length ceiling in Chromium (silently dropped, no error) — bgImageLayer keeps
  // the actual CSS value fixed-length regardless of the source image's size.
  // Not variant-varied (no {variant}-bg-image-* writes) — swapping the image itself on
  // hover/active/focus, or at a breakpoint, is out of scope, unlike the rest of this fn.
  if (!variant) {
    const isFaded = isBgImageFaded(props);
    setProperty(el, `${prefix}bg-image-composite`, isFaded ? computeBgImageComposite(props) : undefined);
    // An element's own image, or else the theme's image for the surface role its fill names.
    const surface = props.bgImage
      ? undefined
      : (surfaceImageRoleOf(props.bg) ?? COMPONENT_CASCADE[componentName]?.surfaceImage);
    setProperty(
      el,
      `${prefix}bg-image`,
      props.bgImage && !isFaded
        ? bgImageLayer(props.bgImage)
        : gradient && !props.bgImage
          ? gradient
          : surface
            ? `var(${surfaceImageVar(surface)}, none)`
            : undefined,
    );
    setProperty(el, `${prefix}bg-image-fit`, props.bgImage ? (props.bgFit ?? 'cover') : undefined);
    setProperty(el, `${prefix}bg-image-position`, props.bgImage ? (props.bgPosition ?? 'center') : undefined);
  }

  setProperty(el, `${prefix}shadow`, props.shadow ? tokenVar('shadow', props.shadow) : undefined);
  setProperty(el, `${prefix}ring`, props.ring ? resolveRing(props.ring) : undefined);
  // Compose box-shadow from shadow + ring (both are optional, comma-separated when both present)
  const shadowVal = props.shadow ? tokenVar('shadow', props.shadow) : undefined;
  const ringVal = props.ring ? resolveRing(props.ring) : undefined;
  /*
    A state that adds a ring and says nothing about the shadow keeps the shadow the element rests
    with, as a separate layer. Writing the ring alone replaced it: a raised card lost its elevation
    the moment it took focus, and a glowing one went dark exactly when it was chosen.
  */
  const resting =
    variant && (ELEMENT_STATES as readonly string[]).includes(variant) && ringVal && !shadowVal
      ? `var(--we-${componentName}-shadow, var(--we-theme-${componentName}-shadow, 0 0 #0000))`
      : undefined;
  if (shadowVal || ringVal) {
    const parts = [ringVal, shadowVal ?? resting].filter(Boolean).join(', ');
    setProperty(el, `${prefix}box-shadow`, parts);
  } else {
    setProperty(el, `${prefix}box-shadow`, undefined);
  }
  // `x`/`y`/`rotate` are emitted as part of this one variable rather than three of their own, which
  // is what gets them the state and tier axes for free: `transform` is already in
  // `BASE_VISUAL_SPECS`, so every prefix this function writes under already declares it.
  setProperty(el, `${prefix}transform`, composeTransform(props));
  setProperty(el, `${prefix}transition`, parseTransition(props.transition));
  // Checked as the Solid path checks them (`computeStyles`): a value that could fetch is dropped.
  setProperty(el, `${prefix}filter`, safeFilter(props.filter));
  setProperty(
    el,
    `${prefix}blend`,
    props.blend && (BLEND_MODES as readonly string[]).includes(props.blend) ? props.blend : undefined,
  );
  setProperty(el, `${prefix}clip`, safeClip(props.clip));
  setProperty(el, `${prefix}transform-origin`, props.transformOrigin);
  setProperty(el, `${prefix}backdrop-filter`, safeBackdropFilter(props.backdropFilter));
  setProperty(el, `${prefix}cursor`, props.cursor);
  setProperty(el, `${prefix}pointer-events`, props.pointerEvents);
  setProperty(el, `${prefix}visibility`, props.visibility);
  const hasRadius = radiusKeys.some((k) => props[k] !== undefined && props[k] !== null);
  // Only set the instance radius var when the prop was explicitly passed (not from DEFAULT_PROPS).
  // If not explicitly set, the static CSS fallback chain handles it via --we-theme-*-radius.
  const radiusExplicit = !rawExplicitProps || radiusKeys.some((k) => rawExplicitProps[k] !== undefined);
  // The rest of the cascade for whichever corners the props did not name — see `cascadeRestFor`.
  // Without it a single named corner sent the other three to `0` and discarded the theme.
  setProperty(
    el,
    `${prefix}radius`,
    hasRadius && radiusExplicit ? getRadiusValues(props, cascadeRestFor(componentName, 'radius')) : undefined,
  );

  /*
    `display` is two questions, and each has its own box.

    How the element sits among its neighbours — inline, as a table's row or cell, not at all — is the
    element's own: those go on the host (`outer-display`, which `:host` reads ahead of the component's
    own `host-display`). How its content is laid
    out — flex, grid, block — is base's, where every layout prop already lands. Both went to base, so the
    host stayed `block` around them: a table of `we-text` cells drew as a stack of lines, and an inline
    `we-text` still broke its line.

    Only a `display` somebody passed is split. A component's own default stays on base, where it was
    written to go: `we-table` makes its base the table and its host `contents`, so the table layout sees
    through every host to the rows and cells.

    States and breakpoints split theirs the same way: their host rules read `outer-display` under their
    prefix (see the tier and state layers), so `display: 'none'` below `md` and `'inline'` above it hide
    and show the element itself. A state or breakpoint that names an inner kind gives the element back
    its own display — the component's `host-display` — or `display: 'none'` with `smUpProps: { display:
    'flex' }` would stay hidden at every size, its `flex` reaching only the box inside.

    `lineClamp` needs a box that clamps — `-webkit-box`, hidden overflow — on base, unless the element has
    said how its content is laid out itself.
  */
  const displayNamed = variant !== undefined || !rawExplicitProps || rawExplicitProps.display !== undefined;
  const display = displayNamed ? splitDisplay(props.display) : { base: props.display };
  setProperty(
    el,
    `${prefix}outer-display`,
    display.host ?? (variant && display.base ? `var(--we-${componentName}-host-display, flex)` : undefined),
  );
  setProperty(el, `${prefix}display`, display.base ?? (props.lineClamp ? '-webkit-box' : undefined));
  setProperty(el, `${prefix}overflow`, props.overflow ?? (props.lineClamp ? 'hidden' : undefined));
  setProperty(el, `${prefix}scroll-snap`, props.scrollSnap);
  setProperty(el, `${prefix}user-select`, props.userSelect);
  setProperty(el, `${prefix}overflow-x`, props.overflowX);
  setProperty(el, `${prefix}overflow-y`, props.overflowY);
  setProperty(el, `${prefix}scrollbar-width`, props.scrollbarWidth);
  setProperty(el, `${prefix}scrollbar-gutter`, props.scrollbarGutter);
  setProperty(el, `${prefix}zoom`, props.zoom === undefined ? undefined : String(props.zoom));

  // Flex
  const { main, cross } = mapFlexAxes(props, props.direction ?? 'row');
  setProperty(el, `${prefix}direction`, props.direction);
  setProperty(el, `${prefix}main-axis`, main);
  setProperty(el, `${prefix}cross-axis`, cross);
  setProperty(el, `${prefix}wrap`, 'wrap' in props ? (props.wrap ? 'wrap' : 'nowrap') : undefined);
  // Only set the instance gap var when explicitly passed — not from SIZE_DEFAULTS or DEFAULT_PROPS.
  // When not explicit, the static CSS fallback chain handles it via --we-theme-control-gap.
  const gapExplicit = !rawExplicitProps || rawExplicitProps['gap'] !== undefined;
  // A gap names a theme family (`gap: 'tight'`) as it does on the Solid components, so it passes
  // its axis: without one, `tight` resolved to `--we-space-tight`, which nothing declares.
  setProperty(el, `${prefix}gap`, props.gap && gapExplicit ? tokenVar('space', props.gap, '0', 'gap') : undefined);
  setProperty(el, `${prefix}row-gap`, props.rowGap ? tokenVar('space', props.rowGap, '0', 'gap') : undefined);
  setProperty(el, `${prefix}column-gap`, props.columnGap ? tokenVar('space', props.columnGap, '0', 'gap') : undefined);
  setProperty(el, `${prefix}grid-columns`, gridColumnsValue(props.gridColumns));
  setProperty(el, `${prefix}grid-rows`, props.gridRows);
  setProperty(el, `${prefix}grid-areas`, gridAreasValue(props.gridAreas));
  const hasPadding = paddingKeys.some((k) => props[k] !== undefined && props[k] !== null);
  // Same guard as radius — only set the instance padding var when explicitly passed.
  const paddingExplicit = !rawExplicitProps || paddingKeys.some((k) => rawExplicitProps[k] !== undefined);
  // A content scroller (a component that says it is one, `keepsPaintRoom`) that scrolls keeps the
  // theme's paint room on every side, whether or not a padding was passed — see scrollRoomPadding.
  // Otherwise only a padding passed is written.
  const keepsRoom = (el.constructor as { keepsPaintRoom?: boolean }).keepsPaintRoom === true && scrollsBox(props);
  setProperty(
    el,
    `${prefix}padding`,
    keepsRoom
      ? scrollRoomPadding(
          getPaddingParts(hasPadding && paddingExplicit ? props : {}, cascadeRestFor(componentName, 'padding')),
        )
      : hasPadding && paddingExplicit
        ? getPaddingValues(props, cascadeRestFor(componentName, 'padding'))
        : undefined,
  );

  // Typography
  setProperty(el, `${prefix}text-align`, props.textAlign);
  setProperty(el, `${prefix}font-family`, resolveFontFamily(props.fontFamily));
  setProperty(el, `${prefix}font-weight`, resolveFontWeight(props.fontWeight));
  setProperty(el, `${prefix}font-size`, props.fontSize ? tokenVar('font-size', props.fontSize) : undefined);
  setProperty(el, `${prefix}line-height`, resolveLineHeight(props.lineHeight));
  setProperty(
    el,
    `${prefix}letter-spacing`,
    props.letterSpacing ? tokenVar('letter-spacing', props.letterSpacing) : undefined,
  );
  setProperty(el, `${prefix}text-decoration`, props.textDecoration);
  setProperty(el, `${prefix}text-transform`, props.textTransform);
  setProperty(el, `${prefix}font-stretch`, props.fontStretch);
  // Declared by the static sheet from the same spec table and, until these two lines, never written:
  // `whiteSpace` and `overflowWrap` typechecked, validated and did nothing on every primitive, while
  // the same props worked on a Column. (`font-style` is in the table too, and is not a prop — a
  // component writes `--we-<name>-font-style` from its own CSS, as `we-text`'s `italic` does.)
  setProperty(el, `${prefix}white-space`, props.whiteSpace);
  setProperty(el, `${prefix}overflow-wrap`, props.overflowWrap);
  // A component may write `font-style` from its own CSS (`we-text`'s `italic`); the prop is written
  // only when given, so that still works where it is not.
  setProperty(el, `${prefix}font-style`, props.fontStyle);
  setProperty(el, `${prefix}font-variant-numeric`, props.fontVariantNumeric);
  setProperty(el, `${prefix}text-overflow`, props.textOverflow);
  setProperty(el, `${prefix}line-clamp`, props.lineClamp ? String(props.lineClamp) : undefined);
  setProperty(el, `${prefix}box-orient`, props.lineClamp ? 'vertical' : undefined);
}

/**
 * The tone's variables on the host, and only those: the previous tone's are removed by name, so a
 * host's other inline variables (a shell's layout variables, `styles`) are left alone. Set on the
 * host rather than in the shadow root so the tone reaches slotted children too — a toned card's
 * buttons are its light-DOM children.
 */
const appliedTones = new WeakMap<HTMLElement, string[]>();

function applyTone(el: HTMLElement, tone: DesignSystemProps['tone']): void {
  for (const prop of appliedTones.get(el) ?? []) el.style.removeProperty(prop);
  if (!tone) {
    appliedTones.delete(el);
    return;
  }
  const vars = toneVariables(tone);
  for (const [prop, value] of Object.entries(vars)) el.style.setProperty(prop, value);
  appliedTones.set(el, Object.keys(vars));
}

/**
 * The roles an inverted surface re-points inside itself (`surfaceRoleVariables` in @we/tokens): on a
 * host whose `bg` is `surface-inverse`, the fields inside read the inverse field roles. Removed by
 * name when the `bg` changes, as a tone's are.
 */
const appliedSurfaceRoles = new WeakMap<HTMLElement, string[]>();

/** Whether an element re-points roles inside itself: a tone, or an inverted surface. */
const rePointsRoles = (props: Partial<DesignSystemProps>) =>
  !!props.tone || Object.keys(surfaceRoleVariables(typeof props.bg === 'string' ? props.bg : undefined)).length > 0;

function applySurfaceRoles(el: HTMLElement, bg: DesignSystemProps['bg']): void {
  for (const prop of appliedSurfaceRoles.get(el) ?? []) el.style.removeProperty(prop);
  const vars = surfaceRoleVariables(typeof bg === 'string' ? bg : undefined);
  for (const [prop, value] of Object.entries(vars)) el.style.setProperty(prop, value);
  if (Object.keys(vars).length) appliedSurfaceRoles.set(el, Object.keys(vars));
  else appliedSurfaceRoles.delete(el);
}

// ────────────────────────────────────────────
// The component tier
// ────────────────────────────────────────────

/** What one themable key reads: the prop, the instance variable it writes, and its theme key. */
interface ThemedKey {
  /** The DS prop whose value is the component's own default for this key. */
  prop: keyof DesignSystemProps;
  /** The instance variable, after `--we-<component>-`. */
  suffix: string;
  /** The key a theme's `components.<name>` sets — see `COMPONENT_THEME_KEYS` in @we/tokens. */
  key: string;
  /** The type-role key this falls back to, for the keys a type role sets. */
  roleKey?: TypeRoleKey;
  /** The component's own default for this key, as CSS, or undefined when it has none. */
  value: (props: Partial<DesignSystemProps>) => string | undefined;
  /** Whether the props an author wrote set this key, so the theme must not touch it. */
  explicit: (raw: Partial<DesignSystemProps>) => boolean;
}

/** The parts of a `border` shorthand, as `syncBorderVars` reads them. */
const borderPart = (props: Partial<DesignSystemProps>, part: 'width' | 'color'): string | undefined =>
  props.border ? borderParts(props.border)?.[part] : undefined;

const THEMED_KEYS: ThemedKey[] = [
  /*
    A fixed-height component's height: what a theme sets per size where one control-height scale for
    every component is too coarse, a design's pill being shorter than its small button.
  */
  {
    prop: 'height',
    suffix: 'height',
    key: 'height',
    value: (p) => (typeof p.height === 'string' && p.height !== '' ? p.height : undefined),
    explicit: (raw) => raw.height !== undefined,
  },
  // The least it is wide: a badge's floor, square at its narrowest, which a design draws wider.
  {
    prop: 'minWidth',
    suffix: 'min-width',
    key: 'minWidth',
    value: (p) => (typeof p.minWidth === 'string' && p.minWidth !== '' ? p.minWidth : undefined),
    explicit: (raw) => raw.minWidth !== undefined,
  },
  {
    prop: 'bg',
    suffix: 'bg',
    key: 'fill',
    value: (p) => (p.bg && !gradientFill(p.bg) ? tokenVar('color', p.bg, '') : undefined),
    explicit: (raw) => raw.bg !== undefined,
  },
  {
    prop: 'color',
    suffix: 'color',
    key: 'text',
    roleKey: 'color',
    value: (p) => (p.color ? tokenVar('color', p.color, '') : undefined),
    explicit: (raw) => raw.color !== undefined,
  },
  {
    prop: 'borderColor',
    suffix: 'border-color',
    key: 'border',
    value: (p) => (p.borderColor ? tokenVar('color', p.borderColor, '') : borderPart(p, 'color')),
    explicit: (raw) => raw.borderColor !== undefined || raw.border !== undefined,
  },
  {
    prop: 'borderWidth',
    suffix: 'border-width',
    key: 'borderWidth',
    value: (p) => resolveBorderWidth(p.borderWidth) ?? borderPart(p, 'width'),
    explicit: (raw) => raw.borderWidth !== undefined || raw.border !== undefined,
  },
  {
    prop: 'shadow',
    suffix: 'box-shadow',
    key: 'shadow',
    value: (p) => (p.shadow ? tokenVar('shadow', p.shadow) : undefined),
    // A resting ring is composed into the same property, so a component that has one keeps its own.
    explicit: (raw) => raw.shadow !== undefined || raw.ring !== undefined,
  },
  // Frosted glass: what shows through a card, a sidebar or a panel, blurred as the theme says.
  {
    prop: 'backdropFilter',
    suffix: 'backdrop-filter',
    key: 'glass',
    value: (p) => safeBackdropFilter(p.backdropFilter),
    explicit: (raw) => raw.backdropFilter !== undefined,
  },
  {
    prop: 'fontFamily',
    suffix: 'font-family',
    key: 'fontFamily',
    roleKey: 'family',
    value: (p) => resolveFontFamily(p.fontFamily),
    explicit: (raw) => raw.fontFamily !== undefined,
  },
  {
    prop: 'fontSize',
    suffix: 'font-size',
    key: 'fontSize',
    roleKey: 'size',
    value: (p) => (p.fontSize ? tokenVar('font-size', p.fontSize) : undefined),
    explicit: (raw) => raw.fontSize !== undefined,
  },
  {
    prop: 'fontWeight',
    suffix: 'font-weight',
    key: 'fontWeight',
    roleKey: 'weight',
    value: (p) => resolveFontWeight(p.fontWeight),
    explicit: (raw) => raw.fontWeight !== undefined,
  },
  {
    prop: 'lineHeight',
    suffix: 'line-height',
    key: 'lineHeight',
    roleKey: 'lineHeight',
    value: (p) => resolveLineHeight(p.lineHeight),
    explicit: (raw) => raw.lineHeight !== undefined,
  },
  {
    prop: 'letterSpacing',
    suffix: 'letter-spacing',
    key: 'letterSpacing',
    roleKey: 'letterSpacing',
    value: (p) => (p.letterSpacing ? tokenVar('letter-spacing', p.letterSpacing) : undefined),
    explicit: (raw) => raw.letterSpacing !== undefined,
  },
  {
    prop: 'textTransform',
    suffix: 'text-transform',
    key: 'textTransform',
    roleKey: 'textTransform',
    value: (p) => p.textTransform,
    explicit: (raw) => raw.textTransform !== undefined,
  },
  // The slant: a standfirst or a masthead a design sets in italic, said by the theme.
  {
    prop: 'fontStyle',
    suffix: 'font-style',
    key: 'fontStyle',
    roleKey: 'fontStyle',
    value: (p) => p.fontStyle,
    explicit: (raw) => raw.fontStyle !== undefined,
  },
  // A line on the words: a design's links drawn underlined, which the theme says once for all of them,
  // or a type role's (a struck former price, `typeStyles.wasPrice.textDecoration`).
  {
    prop: 'textDecoration',
    suffix: 'text-decoration',
    key: 'textDecoration',
    roleKey: 'textDecoration',
    value: (p) => p.textDecoration,
    explicit: (raw) => raw.textDecoration !== undefined,
  },
  {
    prop: 'fontStretch',
    suffix: 'font-stretch',
    key: 'fontStretch',
    roleKey: 'stretch',
    value: (p) => p.fontStretch,
    explicit: (raw) => raw.fontStretch !== undefined,
  },
];

/**
 * The `we-text` variants that are not a type role of the same name. Every other one is: a built-in
 * role (`caption`, `body`; a footnote is a caption, and an eyebrow an overline, until a theme sets
 * them apart, see `TYPE_ROLE_PARENTS` in @we/tokens), or one the theme names for itself.
 */
const TEXT_OWN_VARIANTS = new Set<string>(['subheading', 'ingress']);

const THEMED_SUFFIXES = new Map(THEMED_KEYS.map((k) => [k.suffix, k]));

/** Every key a theme can set for one size of a component: the themed keys and the cascade's three. */
const SIZED_KEYS = [
  ...new Set([
    ...THEMED_KEYS.map((k) => k.key),
    'radius',
    'padding',
    'gap',
    'iconSize',
    ...COMPONENT_THEME_STATES.flatMap((state) => COMPONENT_THEME_STATE_KEYS.map((key) => `${state}-${key}`)),
  ]),
];

function roleFor(componentName: string, variant: string | null): TypeRoleName | undefined {
  const role = COMPONENT_CASCADE[componentName]?.typeRole;
  return typeof role === 'function' ? role(variant) : role;
}

/**
 * The type role's variable for one key, ahead of `fallback`, or `fallback` alone without a role.
 *
 * A role's size can be stated per component size; the component's sheet aliases the one for the
 * size it is drawn at (see `componentSizeAliases`), read ahead of the role's single size.
 */
const roleChain = (
  componentName: string,
  role: TypeRoleName | undefined,
  key: ThemedKey,
  fallback: string | undefined,
  level: HeadingLevel | null = null,
) => {
  const chain = (() => {
    if (!(role && key.roleKey && roleTakes(role, key.roleKey))) return fallback;
    const one = typeRoleRead(role, key.roleKey, fallback);
    return key.roleKey === 'size' ? `var(--we-${componentName}-sized-role-size, ${one})` : one;
  })();
  // A heading's own level, ahead of the role: `typeStyles.heading.levels.xl.size`.
  if (role !== 'heading' || !level || !key.roleKey || !(HEADING_LEVEL_KEYS as readonly string[]).includes(key.roleKey))
    return chain;
  return `var(${headingLevelVar(level, key.roleKey as HeadingLevelKey)}${chain ? `, ${chain}` : ''})`;
};

/** The heading level a variant draws at — `we-text`'s `heading-xl` is `xl`, `display` is `display` — or none. */
const headingLevelOf = (variant: string | null): HeadingLevel | null => {
  const level =
    variant === 'display' ? variant : variant?.startsWith('heading-') ? variant.slice('heading-'.length) : null;
  return level && (HEADING_LEVELS as readonly string[]).includes(level) ? (level as HeadingLevel) : null;
};

/**
 * The static sheet's fallback for one themable key: the component's theme value, then its type role.
 *
 * What an element gets when it has no default of its own for the key and no variant, which is most
 * of them — so most elements read the component tier without writing a variable for it.
 */
function staticThemeChain(componentName: string, suffix: string): string | undefined {
  const side = BORDER_SIDE_SUFFIXES.get(suffix);
  if (side) return themeAddedBorderSide(componentName, null, side);
  const key = THEMED_SUFFIXES.get(suffix);
  if (!key) return undefined;
  return componentChain(
    componentName,
    key.key,
    null,
    roleChain(componentName, roleFor(componentName, null), key, undefined),
  );
}

/** The keys a variant states that the static sheet reads through the element (see `withVariant`). */
const VARIANT_AXES = ['radius', 'padding', 'gap'] as const;
type VariantAxis = (typeof VARIANT_AXES)[number];

/**
 * The keys `fieldSurface` paints a `fieldPart` component's field with, which its variant reaches the
 * same way: `--we-select-variant-fill` points at `components.select.variants.<variant>.fill`, read
 * ahead of the component's own. A variant the theme names for itself has no attribute a static sheet
 * could select on.
 */
export const FIELD_VARIANT_KEYS = [
  'fill',
  'border',
  'borderWidth',
  'borderStyle',
  'shadow',
  'hover-fill',
  'hover-border',
  'focus-fill',
  'focus-border',
  'disabled-fill',
  'disabled-border',
  'disabled-borderWidth',
  'disabled-text',
  'disabled-shadow',
] as const;

/** The keys of a `fieldPart` component's `invalid` state its field reads (see `fieldSurface`). */
export const FIELD_INVALID_KEYS = ['fill', 'border', 'borderWidth', 'shadow'] as const;

const BORDER_SIDES = ['Top', 'Right', 'Bottom', 'Left'] as const;
const BORDER_SIDE_SUFFIXES = new Map(BORDER_SIDES.map((side) => [`border-${side.toLowerCase()}`, side]));

/**
 * The keys a component whose field is an inner part (`fieldPart`) paints on that part rather than on
 * its base: the fill, the shadow and the border. `fieldSurface` reads the component's keys for them.
 */
const FIELD_PART_SUFFIXES = new Set([
  'bg',
  'box-shadow',
  'border-color',
  'border-width',
  ...BORDER_SIDE_SUFFIXES.keys(),
]);

/**
 * A side of a border the theme gives a component that draws none of its own.
 *
 * It draws when the theme asks for it: `components.<name>.borderStyle` (or its variant's) says how,
 * and a `border` colour or `borderWidth` without one draws it solid (the theme writer's
 * `addedBorderStyle`). With none of those the style ends at `none`, so nothing appears that no one
 * asked for. The width ends at the theme's hairline and the colour at the border role, and both
 * take the theme's own `borderWidth`, per-side widths and `border` first, and the element's
 * `borderColor` and `borderWidth` ahead of those. A theme could not give a filled button the 1px
 * edge in its own fill that a design drew round it: a component with no border of its own was
 * beyond `borderStyle`.
 */
function themeAddedBorderSide(componentName: string, variant: string | null, side: (typeof BORDER_SIDES)[number]) {
  const prefix = `--we-${componentName}-`;
  const width = componentChain(
    componentName,
    `border${side}Width`,
    variant,
    componentChain(componentName, 'borderWidth', variant, `var(${prefix}border-width, var(--we-border-width, 1px))`),
  );
  // The theme's `borderStyle`, else solid where it gave the component a border colour or width (the
  // writer's `addedBorderStyle`), else none.
  const style = componentChain(
    componentName,
    'borderStyle',
    variant,
    componentChain(componentName, 'addedBorderStyle', variant, 'none'),
  );
  const color = `var(${prefix}border-color, ${componentChain(componentName, 'border', variant, 'var(--we-role-border)')})`;
  return `${width} ${style} ${color}`;
}

/**
 * A component's own border, drawn through the theme's `borderStyle` and `borderSides`.
 *
 * The sides of a border the component chose (not one the author wrote) are written through
 * `components.<name>.borderStyle` (`'dashed'`) and the per-side widths `borderSides` writes, so a theme
 * can draw a field as a single underline or a row as a ruled line without touching templates. Unset,
 * each chain ends at the width and style the component always had.
 */
function themeBorderSides(
  el: HTMLElement,
  componentName: string,
  prefix: string,
  variant: string | null,
  style: string,
  width: string,
  color: string,
): void {
  const themedStyle = componentChain(componentName, 'borderStyle', variant, style);
  for (const side of BORDER_SIDES) {
    const themedWidth = componentChain(componentName, `border${side}Width`, variant, width);
    setProperty(el, `${prefix}border-${side.toLowerCase()}`, `${themedWidth} ${themedStyle} ${color}`);
  }
}

/** Whether a bag names a border side of its own. */
const hasOwnSide = (bag: Partial<DesignSystemProps>) => BORDER_SIDES.some((side) => bag[`border${side}`] !== undefined);

/**
 * Put the component tier in front of the defaults this element wrote.
 *
 * A value a component's own tables chose — a variant's fill, a size's weight — is wrapped so a
 * theme's `components.<name>` (and its variant entry) and the component's type role are read ahead
 * of it. A value the author wrote is left alone: the props on a node are the narrowest statement
 * there is, and a theme is never more specific than that.
 *
 * Where the element has no default for a key and no variant, nothing is written and the static
 * sheet's chain answers instead (see `staticThemeChain`).
 */
/**
 * A gradient the theme fills a component or variant with: `button: { variants: { solid: { fill:
 * 'gradient-accent' } } }`. A gradient is an image, so it cannot ride the fill colour; the static
 * sheet reads the component's own (`--we-theme-<c>-fill-image`) behind the element's background
 * image, and a variant's is written here, which the static sheet can't. An element given its own
 * `bg` or `bgImage` keeps it: the theme's gradient is the component's default look, not an overlay.
 */
function themeFillImage(
  el: HTMLElement,
  componentName: string,
  variant: string | null,
  raw: Partial<DesignSystemProps>,
): void {
  const own = raw.bg !== undefined || raw.bgImage !== undefined;
  setProperty(
    el,
    `--we-${componentName}-fill-image`,
    own ? 'none' : variant ? componentChain(componentName, 'fillImage', variant, 'none') : undefined,
  );
}

/** Each part key a component's variant may give, as `[part, key, selected]` (see `VARIANT_PART_COMPONENTS`). */
function variantPartKeys(componentName: string): [string, string, boolean][] {
  if (!(VARIANT_PART_COMPONENTS as readonly string[]).includes(componentName)) return [];
  return themedParts()
    .filter((p) => p.component === componentName)
    .flatMap(({ part, keys, selected }) => [
      ...keys.map((key): [string, string, boolean] => [part, key, false]),
      ...selected.map((key): [string, string, boolean] => [part, key, true]),
    ]);
}

function applyComponentTheme(
  el: HTMLElement,
  componentName: string,
  props: Partial<DesignSystemProps>,
  raw: Partial<DesignSystemProps> | undefined,
  selected: Partial<DesignSystemProps> | undefined,
  chosenState: ComponentChosenState = 'selected',
): void {
  if (!raw) return; // Everything was passed as explicit.
  const own = (el as { variant?: unknown }).variant;
  const variant = typeof own === 'string' && own !== '' ? own : null;
  const role = roleFor(componentName, variant);
  const staticRole = roleFor(componentName, null);
  // The variant's corner, room and gap, which the static sheet reads ahead of the component's.
  for (const axis of VARIANT_AXES)
    setProperty(
      el,
      `--we-${componentName}-variant-${axis}`,
      variant ? `var(${componentThemeVar(componentName, axis, variant)})` : undefined,
    );
  // The variant's glyph size, which a sized component's sheet reads ahead of its size's when it
  // publishes the size its icons and shapes are drawn at (`--we-context-icon-size`).
  setProperty(
    el,
    `--we-${componentName}-variant-icon-size`,
    variant ? `var(${componentThemeVar(componentName, 'iconSize', variant)})` : undefined,
  );
  // The variant's parts (a compact switch's thumb), which the sheet reads ahead of the part's own.
  for (const [part, key, selected] of variantPartKeys(componentName))
    setProperty(
      el,
      variantPartVar(componentName, part, key, selected),
      variant ? `var(${componentPartVar(componentName, part, key, selected, variant)})` : undefined,
    );
  // A field drawn by an inner part takes its fill, shadow and border there (see `fieldPart`).
  const fieldPart = COMPONENT_CASCADE[componentName]?.fieldPart === true;
  if (fieldPart) {
    for (const key of FIELD_VARIANT_KEYS)
      setProperty(
        el,
        `--we-${componentName}-variant-${key}`,
        variant ? `var(${componentThemeVar(componentName, key, variant)})` : undefined,
      );
    // An invalid field's keys, which `fieldSurface` reads ahead of the resting and hover ones.
    const invalid = selected !== undefined && chosenState === 'invalid';
    for (const key of FIELD_INVALID_KEYS)
      setProperty(
        el,
        `--we-${componentName}-invalid-${key}`,
        invalid ? componentChain(componentName, `invalid-${key}`, variant) : undefined,
      );
  }
  for (const key of THEMED_KEYS) {
    if (key.explicit(raw)) continue;
    if (fieldPart && FIELD_PART_SUFFIXES.has(key.suffix)) continue;
    const value = key.value(props);
    /*
      A value the component's selected look chose reads the theme's `selected` keys, and never the
      resting ones. A theme's `tab.fill` is the tab at rest: read ahead of the selected fill, as it
      once was, it painted the chosen tab the same as the others and the selection disappeared.
    */
    const chosen = selected && isSelectedKey(key) ? key.value(selected) : undefined;
    if (chosen !== undefined && chosen === value) {
      setProperty(
        el,
        `--we-${componentName}-${key.suffix}`,
        componentChain(componentName, `${chosenState}-${key.key}`, variant, value),
      );
      continue;
    }
    const resting =
      value === undefined && variant === null && role === staticRole
        ? undefined
        : componentChain(
            componentName,
            key.key,
            variant,
            roleChain(componentName, role, key, value, headingLevelOf(variant)),
          );
    /*
      A state key the selected look leaves alone (a menu item's selected look sets fill and text, not
      shadow or border) is still the theme's to say for the chosen item: `menu-item.selected.shadow`
      was documented and never read, as only the keys the selected look set read their selected
      variable. Ahead of the resting value, which it falls back to.
    */
    if (selected && isSelectedKey(key)) {
      setProperty(
        el,
        `--we-${componentName}-${key.suffix}`,
        componentChain(
          componentName,
          `${chosenState}-${key.key}`,
          variant,
          resting ?? staticThemeChain(componentName, key.suffix),
        ),
      );
      continue;
    }
    if (resting === undefined) continue;
    setProperty(el, `--we-${componentName}-${key.suffix}`, resting);
  }
  if (fieldPart) return;
  themeFillImage(el, componentName, variant, raw);
  const border =
    props.border && raw.border === undefined && !hasOwnSide(raw) && !hasOwnSide(props) && borderParts(props.border);
  if (border) {
    const prefix = `--we-${componentName}-`;
    themeBorderSides(
      el,
      componentName,
      prefix,
      variant,
      border.style,
      `var(${prefix}border-width)`,
      `var(${prefix}border-color)`,
    );
    return;
  }
  /*
    A border the component draws on some sides only — a blockquote's rule down its left — takes the
    theme's colour, width and style too, on the sides it draws. Without this, a side the component
    chose was beyond the theme: `blockquote: { border: 'accent' }` left the rule grey.
  */
  if (raw.border !== undefined || hasOwnSide(raw) || props.border) return;
  const prefix = `--we-${componentName}-`;
  const drawsNone = !hasOwnSide(props);
  /*
    A side the component leaves out is drawn where the theme's `borderSides` names it (the writer marks
    it `border<Side>Drawn`), in the look of a side it does draw: `blockquote: { borderSides: 'top' }`
    moves the rule to the top. Unnamed, its width is `calc(0 * …)`, nothing.
  */
  const drawn = drawsNone
    ? undefined
    : BORDER_SIDES.map((side) => props[`border${side}`])
        .map((value) => (typeof value === 'string' ? borderParts(value) : undefined))
        .find((parts) => parts !== undefined);
  for (const side of BORDER_SIDES) {
    const value = props[`border${side}`];
    const own = typeof value === 'string' ? borderParts(value) : undefined;
    const parts = own ?? drawn;
    /*
      No border at all: the theme may add one (see themeAddedBorderSide). The static sheet answers for
      an element with no variant; a variant's own keys are written here, which the static sheet can't.
    */
    if (drawsNone && variant !== null) {
      setProperty(el, `${prefix}border-${side.toLowerCase()}`, themeAddedBorderSide(componentName, variant, side));
      continue;
    }
    if (!parts) continue;
    const themedWidth = componentChain(
      componentName,
      `border${side}Width`,
      variant,
      componentChain(componentName, 'borderWidth', variant, parts.width),
    );
    const width = own
      ? themedWidth
      : `calc(${componentChain(componentName, `border${side}Drawn`, variant, '0')} * ${themedWidth})`;
    const style = componentChain(componentName, 'borderStyle', variant, parts.style);
    const color = componentChain(componentName, 'border', variant, parts.color);
    setProperty(el, `${prefix}border-${side.toLowerCase()}`, `${width} ${style} ${color}`);
  }
}

/** The keys a theme can set per state, but the border's width, which `applyComponentStateTheme` chains on its own. */
const STATE_THEMED_KEYS = THEMED_KEYS.filter(
  (key) => key.key !== 'borderWidth' && (COMPONENT_THEME_STATE_KEYS as readonly string[]).includes(key.key),
);
const BORDER_WIDTH_KEY = THEMED_KEYS.find((key) => key.key === 'borderWidth')!;
const isSelectedKey = (key: ThemedKey) => (COMPONENT_THEME_STATE_KEYS as readonly string[]).includes(key.key);

/**
 * A component's state keys a theme can add where the component makes no change of its own: the
 * state rule reads `--we-theme-<name>-<state>-<key>` when the element wrote nothing for the state.
 * Fill, words and shadow; not the border, whose sides are drawn from the element's own variables
 * (see `syncStateBorderSides`) and would not take a colour that arrived here.
 */
const ADDED_STATE_KEYS: Record<string, string> = { bg: 'fill', color: 'text', 'box-shadow': 'shadow' };

/**
 * Put the component tier in front of the colours a component's own state defaults chose.
 *
 * `components.button.variants.outline.hover.fill` is read ahead of the fill an outline button takes
 * under the pointer, as `…outline.fill` is read ahead of its resting one. Only where the component
 * already changes that colour in that state: the theme says what the change is, not whether there
 * is one. A state the author wrote on the node is left alone, as the resting props are.
 *
 * The resting width follows into every state. A width is the component's shape, and a state that
 * restates its border (an outline button does, to recolour it) would otherwise put it back to the
 * default width under the pointer.
 */

/**
 * A state that recolours or rethickens the border, and says nothing about its sides, reaches them.
 *
 * The sides are declared after `border-color` and `border-width`, and at rest each one is drawn from
 * the element's own width and colour variables (see `syncBorderVars`) — the resting ones. A state's
 * `borderColor` lands in the state's colour variable, which no side read, so `hoverProps:
 * { borderColor }` on anything with a border did nothing at all: a card meant to ring in its colour
 * under the pointer stayed grey. Here each side the element has a border on is restated for the
 * state, from its resting width and style, with the state's colour or width in place.
 */
function syncStateBorderSides(
  el: HTMLElement,
  componentName: string,
  state: ElementState,
  stateProps: Partial<DesignSystemProps>,
  props: Partial<DesignSystemProps>,
): void {
  const recolours = stateProps.borderColor !== undefined || stateProps.borderWidth !== undefined;
  const ownSides = stateProps.border !== undefined || BORDER_SIDES.some((s) => stateProps[`border${s}`] !== undefined);
  if (!recolours || ownSides) return;
  const base = `--we-${componentName}-`;
  const prefix = `--we-${componentName}-${state}-`;
  for (const side of BORDER_SIDES) {
    const own = props[`border${side}`];
    const parts = borderParts(own ?? props.border ?? '');
    if (!parts) continue;
    // A side of the shorthand reads the resting variables, as at rest; a side written on its own
    // has its own width and colour.
    const width = stateProps.borderWidth
      ? `var(${prefix}border-width)`
      : own
        ? parts.width
        : `var(${base}border-width)`;
    const color = stateProps.borderColor
      ? `var(${prefix}border-color)`
      : own
        ? parts.color
        : `var(${base}border-color)`;
    setProperty(el, `${prefix}border-${side.toLowerCase()}`, `${width} ${parts.style} ${color}`);
  }
}

function applyComponentStateTheme(
  el: HTMLElement,
  componentName: string,
  state: ElementState,
  stateProps: Partial<DesignSystemProps>,
  raw: Partial<DesignSystemProps> | undefined,
  selected: Partial<DesignSystemProps> | undefined,
  props: Partial<DesignSystemProps>,
  chosenState: ComponentChosenState = 'selected',
): void {
  if (!raw) return; // Everything was passed as explicit.
  const authored = (raw[`${state}Props`] ?? {}) as Partial<DesignSystemProps>;
  const own = (el as { variant?: unknown }).variant;
  const variant = typeof own === 'string' && own !== '' ? own : null;
  /*
    The theme's border style and sides hold in a state too: a state that restates the border (an
    input's hover recolours it) would otherwise put every side back. Its own shorthand where the state
    has one, else the resting one it recolours (see syncStateBorderSides).
  */
  const prefix = `--we-${componentName}-${state}-`;
  const base = `--we-${componentName}-`;
  if (!hasOwnSide(stateProps) && !hasOwnSide(authored) && authored.border === undefined) {
    const stateBorder = stateProps.border && borderParts(stateProps.border);
    const restBorder =
      !stateProps.border &&
      (stateProps.borderColor !== undefined || stateProps.borderWidth !== undefined) &&
      props.border &&
      raw.border === undefined &&
      !hasOwnSide(raw) &&
      !hasOwnSide(props) &&
      borderParts(props.border);
    if (stateBorder)
      themeBorderSides(
        el,
        componentName,
        prefix,
        variant,
        stateBorder.style,
        `var(${prefix}border-width)`,
        `var(${prefix}border-color)`,
      );
    else if (restBorder)
      themeBorderSides(
        el,
        componentName,
        prefix,
        variant,
        restBorder.style,
        stateProps.borderWidth ? `var(${prefix}border-width)` : `var(${base}border-width)`,
        stateProps.borderColor ? `var(${prefix}border-color)` : `var(${base}border-color)`,
      );
  }
  // Being current is being the chosen one, and reads the theme's (and its variant's) `selected` keys.
  const themed = state === 'current' ? 'selected' : state;
  if ((COMPONENT_THEME_STATES as readonly string[]).includes(themed)) {
    for (const key of STATE_THEMED_KEYS) {
      const value = key.value(stateProps);
      if (value === undefined || key.explicit(authored)) continue;
      // A toggle that is on keeps its on fill under the pointer: there it is the selected look (or
      // the checked one), and reads the theme's `selected` (or `checked`) keys as it does at rest.
      const kept = selected ? key.value(selected) === value : false;
      // A border the disabled state only restated is the resting one, the theme's and its variant's
      // included, until the theme gives `disabled.border` (see `withDisabledBorder`).
      const fallback =
        key.key === 'border' && RESTATED_BORDERS.has(stateProps)
          ? componentChain(componentName, key.key, variant, value)
          : value;
      const chain = componentChain(componentName, `${kept ? chosenState : themed}-${key.key}`, variant, fallback);
      // An invalid field stays invalid under the pointer: the theme's `invalid` keys ahead of its
      // hover and press. Focus keeps its own, the ring that says where typing goes.
      const held = selected && chosenState === 'invalid' && (themed === 'hover' || themed === 'active');
      setProperty(
        el,
        `--we-${componentName}-${state}-${key.suffix}`,
        held ? componentChain(componentName, `invalid-${key.key}`, variant, chain) : chain,
      );
    }
  }
  // The state's own width, then the resting one: a width is the component's shape, and follows it
  // into a state that restates its border unless the theme gives the state a width of its own.
  const width = BORDER_WIDTH_KEY.value(stateProps);
  if (width !== undefined && !BORDER_WIDTH_KEY.explicit(authored) && !BORDER_WIDTH_KEY.explicit(raw)) {
    const resting = componentChain(componentName, BORDER_WIDTH_KEY.key, variant, width);
    setProperty(
      el,
      `--we-${componentName}-${state}-${BORDER_WIDTH_KEY.suffix}`,
      (COMPONENT_THEME_STATES as readonly string[]).includes(state)
        ? componentChain(componentName, `${state}-${BORDER_WIDTH_KEY.key}`, variant, resting)
        : resting,
    );
  }
}

/**
 * @param selected What the component's selected look put in `props` — its chosen tab's, its current
 * item's, its toggle's on fill — for the component tier's `selected` keys (see `applyComponentTheme`).
 * @param chosenState Which keys that look reads: `selected`, or `checked` for a row that is ticked rather
 * than chosen.
 */
/**
 * The props that say one thing between them: an author who sets one of a family at rest has said
 * what that family is, and a default state must not say otherwise for any of it.
 */
const PROP_FAMILIES: readonly (readonly string[])[] = [
  ['border', 'borderColor', 'borderWidth', 'borderTop', 'borderRight', 'borderBottom', 'borderLeft'],
  ['bg', 'bgImage'],
];
const familyOf = (key: string) => PROP_FAMILIES.find((family) => family.includes(key)) ?? [key];

/**
 * A component's default state, less what the author turned off at rest.
 *
 * A field's default `hoverProps` gives it a fill and a 1px border. An author who drew a field with
 * no border and no fill (Hollyhock's composer: `border: 'none'`, `bg: 'transparent'`) still got
 * both under the pointer: the box grew by the border, the words moved, and the border faded in from
 * the text colour. A default state is the component's idea of its states for its own look; where the
 * author has replaced the look at rest, it drops what it would have said about that, and keeps the
 * rest (a focus ring that does not move anything, say). An author's own state bag is theirs and is
 * left alone.
 */
function defaultStateLessRest(
  stateProps: Partial<DesignSystemProps> | undefined,
  bag: string,
  rawExplicitProps: Partial<DesignSystemProps> | undefined,
): Partial<DesignSystemProps> | undefined {
  if (!stateProps || !rawExplicitProps || (rawExplicitProps as Record<string, unknown>)[bag] !== undefined)
    return stateProps;
  const rest = rawExplicitProps as Record<string, unknown>;
  const kept = Object.entries(stateProps).filter(([key]) => !familyOf(key).some((k) => rest[k] !== undefined));
  return kept.length === Object.keys(stateProps).length
    ? stateProps
    : (Object.fromEntries(kept) as Partial<DesignSystemProps>);
}

export function updateAllCustomVars(
  el: HTMLElement,
  componentName: string,
  props: Partial<DesignSystemProps>,
  rawExplicitProps?: Partial<DesignSystemProps>,
  selected?: Partial<DesignSystemProps>,
  chosenState: ComponentChosenState = 'selected',
) {
  updateCustomVars(el, componentName, props, rawExplicitProps);
  applyComponentTheme(el, componentName, props, rawExplicitProps, selected, chosenState);
  applyTone(el, props.tone);
  applySurfaceRoles(el, props.bg);
  // Where it re-points roles, the theme's colours stated as roles are re-declared (`ROLE_SCOPE_ATTR`).
  el.toggleAttribute(ROLE_SCOPE_ATTR, rePointsRoles(props));
  applyInlineStyles(el, props.styles);
  let hasState = false;
  ELEMENT_STATES.forEach((state) => {
    const stateProps = defaultStateLessRest(
      props[`${state}Props`] ?? (state === 'current' && props.current ? CURRENT_LOOK : undefined),
      `${state}Props`,
      rawExplicitProps,
    );
    const given = state === 'disabled' ? withDisabledBorder(el, props, stateProps) : stateProps;
    // State props are always treated as explicit — no DEFAULT_PROPS fill state blocks.
    if (given && typeof given === 'object') {
      hasState = true;
      updateCustomVars(el, componentName, withBoxSidesFilled(given, [props]), undefined, state);
      syncStateBorderSides(el, componentName, state, given, props);
      applyComponentStateTheme(el, componentName, state, given, rawExplicitProps, selected, props, chosenState);
    }
  });
  /*
    Breakpoint tiers, by the same route as the states.

    Explicit like a state bag and for the same reason: a tier says what changes at that width, so
    filling it from DEFAULT_PROPS would pin every unmentioned prop at that width and stop it
    cascading through from the tier below.
  */
  let hasTier = false;
  for (const tier of Object.keys(TIER_PROP_KEYS) as (keyof typeof TIER_PROP_KEYS)[]) {
    const tierProps = tierBagOf(props, tier);
    if (tierProps) {
      hasTier = true;
      updateCustomVars(el, componentName, tierProps, undefined, tier as never);
    }
  }
  // The one failure this design cannot make unreachable: a query with no container is silently
  // false, so a breakpoint prop outside every surface renders its base value and looks correct.
  if (hasTier) warnIfUnsurfaced(el, `<${el.tagName.toLowerCase()}>`);

  /*
    What the state and tier layers match on. An element with no state bag carries no state rule at
    all, so it has nothing to revert and costs what it did before layers; the same for tiers. Written
    from the merged props, so a state a component's own defaults declare (every button's focus ring)
    counts. `toggleAttribute` with the value already in place is not a mutation, so this is free on
    the common update.
  */
  el.toggleAttribute(STATES_ATTR, hasState);
  el.toggleAttribute(TIERS_ATTR, hasTier);
  markStateFlags(el, props);
}

/**
 * The disabled state of an element that can be disabled and draws a border at rest, with that border
 * restated in it where the state says nothing of it.
 *
 * A theme's state key reaches a colour the component changes in that state (see
 * `applyComponentStateTheme`), and a field changes nothing about its edge when disabled, so
 * `input.disabled.border` had nothing to stand in front of. Restated, the disabled edge is the resting
 * one until the theme says otherwise.
 */
function withDisabledBorder(
  el: HTMLElement,
  props: Partial<DesignSystemProps>,
  stateProps: Partial<DesignSystemProps> | undefined,
): Partial<DesignSystemProps> | undefined {
  if (!('disabled' in el) || typeof props.border !== 'string') return stateProps;
  const parts = borderParts(props.border);
  const own = stateProps && (stateProps.border ?? stateProps.borderColor ?? stateProps.borderWidth);
  if (!parts || own !== undefined) return stateProps;
  const restated = { ...stateProps, borderColor: parts.color, borderWidth: parts.width };
  RESTATED_BORDERS.add(restated);
  return restated;
}

/** The disabled bags `withDisabledBorder` restated a border into, which read the resting chain. */
const RESTATED_BORDERS = new WeakSet<Partial<DesignSystemProps>>();

/**
 * The attributes the group and current states match on, and `aria-current` with them. Shared with
 * nothing else on purpose: both families write the same names, so one listener serves both.
 */
export function markStateFlags(el: HTMLElement, props: Partial<DesignSystemProps>): void {
  el.toggleAttribute(HOVER_GROUP_ATTR, !!props.hoverGroup);
  el.toggleAttribute(GROUP_HOVER_ATTR, !!props.groupHoverProps);
  el.toggleAttribute(CURRENT_ATTR, !!props.current);
  if (props.current) el.setAttribute('aria-current', 'true');
  else if (el.getAttribute('aria-current') === 'true') el.removeAttribute('aria-current');
  if (props.hoverGroup || props.groupHoverProps) watchHoverGroups(el.ownerDocument);
}

/** Present on a primitive whose props include any state bag (`hoverProps`, `focusProps`, …). */
export const STATES_ATTR = 'data-we-states';
/** Present on a primitive whose props include any breakpoint bag (`smUpProps`, …). */
export const TIERS_ATTR = 'data-we-tiers';
// ────────────────────────────────────────────
// Static CSS generation (once per component class)
// ────────────────────────────────────────────
//
// PropSpec tables (HOST_LAYOUT, BASE_VISUAL, BASE_LAYOUT, BASE_FLEX, BASE_TYPOGRAPHY) and
// the decl/stateDecl/joinDecls/joinStateDecls builders live in @we/design-utils — shared
// with the Solid DS-interop stylesheet so hoverProps/activeProps/focusProps support the
// same property surface on both component families. See that file for the fallback
// semantics rationale.

// Build a PropSpec with an optional cascade fallback chain for a single prop.
function cascadeSpec(
  componentName: string,
  cssProp: string,
  varSuffix: string,
  groupVar: string | undefined,
  tokenDefault: string | undefined,
  capGroupVar?: string,
): PropSpec {
  if (!groupVar) {
    // No theme group — the component's own theme value, then a direct token fallback so
    // DEFAULT_PROPS values still take effect even though the runtime no longer sets the custom var
    // for non-explicit props.
    // The theme's value for the size it is drawn at ahead of its value for every size, as in
    // `cascadeRest`: without it a theme's `sizes.sm.padding` reached only the components with a
    // group, and a menu item's or a tab's size kept the padding of every size.
    const own = componentThemeVar(componentName, varSuffix);
    const sized = componentSizedVar(componentName, varSuffix);
    return [
      cssProp,
      varSuffix,
      tokenDefault ? `var(${sized}, var(${own}, ${tokenDefault}))` : `var(${sized}, var(${own}))`,
    ];
  }
  if (!tokenDefault) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        `[DS] ${componentName}: "${varSuffix}" has a cascade group (${groupVar}) but no fallback value. ` +
          `Add the corresponding prop to ${componentName}'s DEFAULT_PROPS so it can be auto-derived, ` +
          `or set ${varSuffix}Default explicitly in COMPONENT_CASCADE. ` +
          `Without a fallback, ${cssProp} will reset to its initial value when no theme variable is set.`,
      );
    }
    return [cssProp, varSuffix];
  }
  return [cssProp, varSuffix, cascadeRest(componentName, varSuffix, groupVar, tokenDefault, capGroupVar)];
}

/**
 * The cascade below the instance variable: per-component theme override, then group, then token.
 *
 * Split out of `cascadeSpec` because it is needed in two places that must not disagree. The static
 * sheet uses it as the fallback of `--we-{component}-{axis}`; `updateCustomVars` uses it as the
 * fallback for a side or corner the props did not name, so a partially-specified radius keeps
 * reading the theme for the rest instead of collapsing to `0`. Deliberately excludes the instance
 * variable itself, which would be circular in the second use.
 */
function cascadeRest(
  componentName: string,
  varSuffix: string,
  groupVar: string,
  tokenDefault: string,
  capGroupVar?: string,
): string {
  const compThemeVar = componentThemeVar(componentName, varSuffix);
  // Capped inside the group arm only, so the per-component variable stays the last word.
  const group = capGroupVar
    ? `min(var(${groupVar}, ${tokenDefault}), var(${capGroupVar}, ${tokenDefault}))`
    : `var(${groupVar}, ${tokenDefault})`;
  // The theme's value for the size it is drawn at, ahead of its value for every size.
  return `var(${componentSizedVar(componentName, varSuffix)}, var(${compThemeVar}, ${group}))`;
}

/**
 * What an unnamed side or corner of this component should fall back to.
 *
 * Answers `undefined` where there is genuinely nothing behind the props — an unregistered component,
 * or one whose group has no default — and the builders then use `0`, which is the old behaviour and
 * correct in that case.
 */
export function cascadeRestFor(componentName: string, axis: 'radius' | 'padding'): string | undefined {
  const cascade = COMPONENT_CASCADE[componentName];
  const groupVar = axis === 'radius' ? cascade?.radiusGroup : cascade?.paddingGroup;
  const tokenDefault = axis === 'radius' ? cascade?.radiusDefault : cascade?.paddingDefault;
  if (!groupVar || !tokenDefault) return undefined;
  return cascadeRest(
    componentName,
    axis,
    groupVar,
    tokenDefault,
    axis === 'radius' ? cascade?.radiusCapGroup : undefined,
  );
}

/**
 * Generate static CSS string for a DS component. Called once per component class.
 * The CSS reads CSS custom properties that are set at runtime by updateAllCustomVars().
 *
 * @param defaultProps - The component's DEFAULT_PROPS. Used to auto-derive paddingDefault and
 * radiusDefault when they are not explicitly set in COMPONENT_CASCADE.
 */
export function getStaticDSStyles(
  componentName: string,
  layers?: readonly DSLayer[],
  defaultProps?: Partial<DesignSystemProps>,
): string {
  // `state` always: a state is a condition every element can be under, not a kind of prop an element
  // opts into — see `getKeysForLayers`. What it may change is still bounded by the other layers.
  const l = new Set<DSLayer>([...(layers ?? ['layout', 'visual', 'flex', 'typography']), 'state']);
  const p = `--we-${componentName}-`;
  const cascade = COMPONENT_CASCADE[componentName];

  // Auto-derive cascade fallback defaults from DEFAULT_PROPS when not explicitly set.
  // Explicit values in COMPONENT_CASCADE always take precedence.
  const dp = defaultProps as Record<string, unknown> | undefined;
  /*
    A capped radius has to be ONE value, not the four-value shorthand.

    `radiusCapGroup` wraps the default in `min(group, cap)`, and `min()` takes single values — so a
    derived `var(--we-radius-300) var(--we-radius-300) var(--we-radius-300) var(--we-radius-300)`
    inside it is not merely wrong, it is invalid, which drops the whole `border-radius` declaration
    and leaves the element at its initial `0`. `we-textarea` and `we-file-upload` are the two
    components with a cap, and both had square corners for exactly this reason: sharp against every
    rounded field beside them, from a rule that was being discarded rather than applied.

    Nothing said so, because an invalid declaration is silent by design and the corners it produces
    look like a decision somebody made.
  */
  const capped = cascade?.radiusCapGroup !== undefined;
  const derivedRadius = () => {
    if (!dp || !radiusKeys.some((k) => dp[k] !== undefined)) return undefined;
    if (!capped) return getRadiusValues(defaultProps as DesignSystemProps);
    if (dp['r'] !== undefined) return tokenVar('radius', dp['r'] as string);
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        `[DS] ${componentName}: radiusCapGroup needs a single radius, and DEFAULT_PROPS sets only ` +
          `per-corner values. min() cannot take a shorthand, so the declaration would be invalid. ` +
          `Set \`r\` in DEFAULT_PROPS, or radiusDefault in COMPONENT_CASCADE.`,
      );
    }
    return undefined;
  };
  const radiusDefault = cascade?.radiusDefault ?? derivedRadius();
  const paddingDefault =
    cascade?.paddingDefault ??
    (dp && paddingKeys.some((k) => dp[k] !== undefined)
      ? getPaddingValues(defaultProps as DesignSystemProps)
      : undefined);
  const gapDefault =
    cascade?.gapDefault ??
    (dp && dp['gap'] !== undefined ? tokenVar('space', dp['gap'] as string, '0', 'gap') : undefined);

  // Build per-component visual and flex specs with cascade fallbacks where applicable.
  // The component tier for the keys a theme can set per component: its own value, then its role.
  const themed = (spec: PropSpec): PropSpec => {
    if (cascade?.fieldPart && FIELD_PART_SUFFIXES.has(spec[1])) return spec;
    const chain = spec.length === 2 ? staticThemeChain(componentName, spec[1]) : undefined;
    return chain ? [spec[0], spec[1], chain] : spec;
  };
  /*
    A variant's corner, room and gap (`components.code.variants.inline.padding`), ahead of the
    component's and its size's, as every other key reads a variant first. The static sheet cannot know
    the variant, so the element names its variant's variable (`--we-<c>-variant-<axis>`, written by
    `applyComponentTheme`); a `:host` rule below resets it, so an element never inherits one from an
    element of its kind around it.
  */
  const withVariant = (spec: PropSpec, axis: VariantAxis): PropSpec =>
    spec[2] ? [spec[0], spec[1], `var({p}variant-${axis}, ${spec[2]})`] : spec;
  const baseVisual: PropSpec[] = BASE_VISUAL.map((spec) =>
    spec[1] === 'radius'
      ? withVariant(
          cascadeSpec(
            componentName,
            'border-radius',
            'radius',
            cascade?.radiusGroup,
            radiusDefault,
            cascade?.radiusCapGroup,
          ),
          'radius',
        )
      : themed(spec),
  );
  const baseTypography: PropSpec[] = BASE_TYPOGRAPHY.map(themed);
  const baseFlex: PropSpec[] = BASE_FLEX.flatMap((spec) => {
    if (spec[1] === 'gap') {
      return [withVariant(cascadeSpec(componentName, 'gap', 'gap', cascade?.gapGroup, gapDefault), 'gap')];
    }
    // An axis of the gap falls back to the gap itself, its whole chain — see the spec's note.
    if (spec[1] === 'row-gap' || spec[1] === 'column-gap') {
      const gap = withVariant(cascadeSpec(componentName, 'gap', 'gap', cascade?.gapGroup, gapDefault), 'gap');
      return [[spec[0], spec[1], gap[2] ? `var({p}gap, ${gap[2]})` : 'var({p}gap)'] as PropSpec];
    }
    if (spec[1] === 'padding') {
      if (cascade?.nativePadding) return []; // padding owned by CSS_STYLES, not [part='base']
      return [
        withVariant(cascadeSpec(componentName, 'padding', 'padding', cascade?.paddingGroup, paddingDefault), 'padding'),
      ];
    }
    return [spec];
  });

  // The order statement first, so this sheet agrees with the component's own on what sits where.
  const styles: string[] = [DS_LAYER_ORDER];
  /** Everything that resolves the way it always did — by specificity, below every variant. */
  const base: string[] = [];

  // The theme's values for the size this is drawn at, under one name each (see componentSizedVar).
  // Every element gets them: they cost nothing where no `size` attribute matches.
  base.push(componentSizeAliases(componentName, SIZED_KEYS, roleFor(componentName, null)));

  // ── Host (:host) ──
  // Transition lives on [part='base'], not :host. The host is the outer positioning shell
  // (width, height, margin) — these properties rarely animate and hosting a transition
  // here would add a redundant animation layer for every nested content primitive.
  const hostLines: string[] = [
    // A `display` somebody passed for the element itself, then the component's own — see `splitDisplay`.
    `display: var(${p}outer-display, var(${p}host-display, flex));`,
    ...VARIANT_AXES.map((axis) => `${p}variant-${axis}: initial;`),
    `${p}variant-icon-size: initial;`,
    ...variantPartKeys(componentName).map(
      ([part, key, selected]) => `${variantPartVar(componentName, part, key, selected)}: initial;`,
    ),
    ...(COMPONENT_CASCADE[componentName]?.fieldPart
      ? [
          ...FIELD_VARIANT_KEYS.map((key) => `${p}variant-${key}: initial;`),
          ...FIELD_INVALID_KEYS.map((key) => `${p}invalid-${key}: initial;`),
        ]
      : []),
  ];
  if (l.has('layout')) hostLines.push(joinDecls(p, HOST_LAYOUT));
  base.push(`:host { ${hostLines.join('\n    ')} }`);

  // ── Base ([part="base"]) ──
  const baseLines: string[] = ['width: 100%;', 'height: 100%;'];
  if (l.has('visual')) {
    baseLines.push(`transition: var(${p}transition, ${REST_TRANSITION});`);
    baseLines.push(joinDecls(p, baseVisual));
  }
  if (l.has('layout')) baseLines.push(joinDecls(p, BASE_LAYOUT));
  if (l.has('flex')) baseLines.push(joinDecls(p, baseFlex));
  if (l.has('typography')) baseLines.push(joinDecls(p, baseTypography));

  const hasBase = l.has('visual') || l.has('layout') || l.has('flex') || l.has('typography');
  if (hasBase) {
    base.push(`[part='base'] { ${baseLines.join('\n    ')} }`);
  }

  // ── bg-image ──
  // Unfaded case: a plain background-image directly on [part='base'] — safe to declare
  // unconditionally since it has an explicit `none` fallback (see the "always-emitted
  // property needs a static fallback" rule this file follows throughout).
  //
  // Faded case (bgImageOpacity set): needs its own paint layer, so it renders via a
  // ::before overlay instead (CSS has no way to scope `opacity` to one background —
  // see computeBgImageComposite). Gated on the `bgimage` reflected attribute (Lit's
  // default attribute-name conversion for `bgImage` — lowercased, no dash) so
  // components that never set bgImage don't pay for an extra paint layer.
  //
  // isolation: isolate is required, not optional: position:relative alone does not
  // establish a new stacking context, so the ::before's z-index:-1 would otherwise
  // escape to compete in whatever ancestor stacking context actually exists instead of
  // staying scoped to "behind this element's own content" — isolation:isolate fixes
  // that with no other visual side effects.
  if (l.has('visual')) {
    base.push(
      // Behind the element's own image, the theme's gradient fill (see `themeFillImage`), else none.
      `[part='base'] { background-image: var(${p}bg-image, var(${p}fill-image, ${componentChain(componentName, 'fillImage', null, 'none')})); background-size: var(${p}bg-image-fit, cover); ` +
        `background-position: var(${p}bg-image-position, center); background-repeat: no-repeat; }\n` +
        `:host([bgimage]) [part='base'] { position: relative; isolation: isolate; }\n` +
        `:host([bgimage]) [part='base']::before { content: ''; position: absolute; inset: 0; z-index: -1; ` +
        `border-radius: inherit; pointer-events: none; ` +
        `background-image: var(${p}bg-image-composite); background-size: var(${p}bg-image-fit, cover); ` +
        `background-position: var(${p}bg-image-position, center); background-repeat: no-repeat; }`,
    );
  }

  // The two element layers a variant can address, in the layers this component actually has. Shared
  // by the state layers and the tier layers below, so a `we-icon` gets layout props at a breakpoint
  // and nothing it never accepted in the first place.
  const hostSpecs: PropSpec[] = [];
  // The element's own `display`, which `:host` reads from `outer-display` — see `splitDisplay`.
  if (l.has('layout')) hostSpecs.push(...HOST_LAYOUT, ['display', 'outer-display']);

  const baseSpecs: PropSpec[] = [];
  if (l.has('visual')) baseSpecs.push(...baseVisual);
  if (l.has('layout')) baseSpecs.push(...BASE_LAYOUT);
  if (l.has('flex')) baseSpecs.push(...baseFlex);
  if (l.has('typography')) baseSpecs.push(...baseTypography);

  /*
    A variant's declarations: what it names, and for everything else, the layer below.

    No fallback chain and no component default here — those live in the base rule, which is exactly
    where an unset variant rolls back to. `revert-layer` inside a `var()` fallback was checked in
    Chromium, Firefox, WebKit and Electron's Chromium, shorthands and inherited properties included.
  */
  const variantDecls = (prefix: string, specs: PropSpec[]) =>
    specs.map(([cssProp, varSuffix]) => `${cssProp}: var(${prefix}${varSuffix}, revert-layer);`).join(' ');

  // ── Breakpoint tiers ──
  //
  // Not gated on the `state` layer: a `we-icon` accepts layout props and nothing else, and there is
  // no reason it should not accept them at a breakpoint too.
  //
  // The query resolves against the nearest `$surface` — a light-DOM ancestor, several shadow
  // boundaries up. That works: container selection walks the flat tree, so a rule authored inside
  // this shadow root matches a container declared outside it. Verified in Chrome and Firefox.
  //
  // A tier that sets nothing for a property rolls back to the tier beneath it, which is what makes
  // something set only in `smUpProps` still apply at `lg`.
  const tiers: string[] = [];
  for (const tier of TIERS.slice(1) as Exclude<Tier, 'base'>[]) {
    const tp = `${p}${tier}-`;
    const rules: string[] = [];
    if (hostSpecs.length > 0) rules.push(`:host([${TIERS_ATTR}]) { ${variantDecls(tp, hostSpecs)} }`);
    if (baseSpecs.length > 0) rules.push(`:host([${TIERS_ATTR}]) [part='base'] { ${variantDecls(tp, baseSpecs)} }`);
    tiers.push(`@layer we-tier-${tier} { ${tierQuery(tier)} { ${rules.join(' ')} } }`);
  }

  // ── States ──
  const states: string[] = [];
  if (l.has('state')) {
    for (const state of ELEMENT_STATES) {
      const sp = `${p}${state}-`;
      const rules: string[] = [];

      // Host state — layout props only, no transition (see :host comment above)
      //
      // Focus stays :focus-within here, unlike the base below, because there is no selector
      // that expresses "a shadow descendant is *keyboard*-focused" from the host. :focus-within
      // is the one thing that crosses the shadow boundary; :focus-visible only ever matches the
      // focused element itself, and :host(:has(…)) matches the host's *light* tree, so it sees
      // slotted content rather than the shadow <button>/<input> that actually took focus. The
      // asymmetry is tolerable because the host layer carries HOST_LAYOUT only (sizing,
      // position, margin) — focus-driven layout changes are vanishingly rare, and every visual
      // state prop lands on [part='base'], which is corrected below.
      const hostAttr = HOST_ATTR_STATES[state];
      if (hostSpecs.length > 0) {
        const sel = hostAttr
          ? `:host([${STATES_ATTR}][${hostAttr}])`
          : state === 'disabled'
            ? `:host([${STATES_ATTR}][disabled])`
            : `:host([${STATES_ATTR}]:${state === 'focus' ? 'focus-within' : state})`;
        rules.push(`${sel} { ${variantDecls(sp, hostSpecs)} }`);
      }

      if (baseSpecs.length > 0 && hostAttr) {
        // Decided on the host, so the base is matched under it rather than by a pseudo-class of its own.
        if (l.has('visual'))
          base.push(
            `:host([${hostAttr}]) [part='base'] { transition: var(${sp}transition, var(${p}transition, ${STATE_TRANSITION})); }`,
          );
        rules.push(`:host([${STATES_ATTR}][${hostAttr}]) [part='base'] { ${variantDecls(sp, baseSpecs)} }`);
      } else if (baseSpecs.length > 0) {
        const state_ =
          state === 'disabled'
            ? `[part='base']:disabled, [part='base'][aria-disabled='true']`
            : state === 'focus'
              ? focusSelector(`[part='base']`, `:not(:disabled):not([aria-disabled='true'])`)
              : `[part='base']:${state}:not(:disabled):not([aria-disabled='true'])`;
        /*
          The rule's selector, its host given as the attributes it must carry ('' for any element,
          `[data-we-states]` for the gated rule). A disabled element is one whose base is disabled or
          whose host is: a field's base is a `div` wrapping the native control, which `:disabled`
          never matches, so a theme's `input.disabled.fill` never reached a disabled input. And a host
          that is disabled takes no hover, press or focus look, whatever its base is.
        */
        const under = (attrs: string) =>
          state === 'disabled'
            ? `:host${attrs ? `(${attrs})` : ''} [part='base']:where(${state_}), :host(${attrs}[disabled]) [part='base']`
            : `:host(${attrs}:not([disabled])) [part='base']:where(${state_})`;
        /*
          How a state arrives stays in the base layer, ungated. The transition into a state is part of
          every element that has one — the resting rule's is `0s` so departures snap, and this is the
          one that gives arrivals their 50ms — so it cannot wait for the element to carry state props.
          Anchored at 0,2,0 as the state rules were, so it still outranks the resting transition.
        */
        if (l.has('visual')) {
          base.push(
            `:host [part='base']:where(${state_}) { transition: var(${sp}transition, var(${p}transition, ${STATE_TRANSITION})); }`,
          );
        }
        /*
          What a theme adds in this state where the element changes nothing itself: the component's
          `<state>.fill`, `.text` and `.shadow`, behind the element's own state variable. Ungated, so
          a component with no state props takes them too; the rule matches only an element in the
          state, so the rest pay nothing for it. Restated in the gated rule, which outranks this one
          and would otherwise roll the property back past it.
        */
        const added = (cssProp: string, varSuffix: string) =>
          `${cssProp}: var(${sp}${varSuffix}, var(${componentThemeVar(componentName, `${state}-${ADDED_STATE_KEYS[varSuffix]}`)}, revert-layer));`;
        // A field drawn by an inner part takes its state fill and shadow there (see `fieldPart`).
        const isAdded = (varSuffix: string) =>
          varSuffix in ADDED_STATE_KEYS && !(cascade?.fieldPart && FIELD_PART_SUFFIXES.has(varSuffix));
        const addedSpecs = l.has('visual') ? baseSpecs.filter(([, varSuffix]) => isAdded(varSuffix)) : [];
        const stateDecls = baseSpecs
          .map(([cssProp, varSuffix]) =>
            isAdded(varSuffix) ? added(cssProp, varSuffix) : variantDecls(sp, [[cssProp, varSuffix]]),
          )
          .join(' ');
        if (addedSpecs.length > 0) rules.push(`${under('')} { ${addedSpecs.map(([c, v]) => added(c, v)).join(' ')} }`);
        rules.push(`${under(`[${STATES_ATTR}]`)} { ${stateDecls} }`);
      }

      if (rules.length > 0) states.push(`@layer we-state-${state} { ${rules.join(' ')} }`);
    }
  }

  styles.push(`@layer we-base { ${base.join('\n')} }`, ...tiers, ...states);
  return styles.join('\n');
}
