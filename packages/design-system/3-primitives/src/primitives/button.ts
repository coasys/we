import type { DesignSystemProps } from '@we/design-types';
import { type DSLayer, filterProps, getKeysForLayers, mergeProps } from '@we/design-utils';
import { safeHref } from '@we/design-utils';
import { FOCUS_RING, FOCUS_RING_WITHIN_BORDER } from '@we/tokens';
import { css, html, nothing, type PropertyValues } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';

import { DesignSystemElement } from '../shared/design-system-element';
import sharedStyles from '../shared/styles';
import type { ButtonVariant, ComponentSize } from '../types';

const DEFAULT_PROPS: Partial<DesignSystemProps> = {
  cursor: 'pointer',
  r: '400',
  ax: 'center',
  ay: 'center',
  // Every variant gets the same keyboard focus ring, including 'bare' — which needs it most,
  // since it is the one variant with no resting appearance to mark it as interactive. It lives
  // in DEFAULT_PROPS rather than per-variant for exactly that reason: a focus indicator is not
  // an emphasis level, and a variant that could opt out of it would be a variant that fails
  // WCAG 2.4.7. Ring colour follows --we-ring-color (the themeable `ringColor` key) rather than
  // a fixed token, matching we-input, so a theme restyles both together and we-form-field's
  // danger-state override reaches buttons nested inside it.
  focusProps: { ring: FOCUS_RING },
  // Faded by the shared host rule (shared/styles.ts), which reads the theme's disabledOpacity.
  disabledProps: { cursor: 'default' },
};

/**
 * The variants that paint a colour of their own, and so already have a foreground chosen against it.
 *
 * Only used to pick the spinner's colour — see `_spinner`. Kept as its own set rather than derived
 * from the tables below, because the question is not "does it set a background" (a neutral `soft`
 * does) but "is its foreground already the answer to a contrast problem".
 */
const FILLED_VARIANTS = new Set<ButtonVariant>(['solid']);

/*
  A step of a tinted fill toward its own fill, for the hover and pressed states of a toned `soft`.

  Mixing rather than two more roles per family: nobody pins "soft button, pressed", and a mix toward
  the fill moves the same way in every theme.
*/
const softStep = (percent: number) =>
  `color-mix(in srgb, var(--we-role-accent-soft) ${percent}%, var(--we-role-accent))`;

/*
  How a button is painted, and in which colour family — `variant` is the first and `tone` the second.

  A tone re-points the accent's roles inside the element (`toneVariables` in @we/tokens), so every
  entry below that names `accent` draws in whatever family the button was given: a `solid` with
  `tone: 'danger'` is the destructive button, with `tone: 'success'` the confirming half of a yes/no
  pair, with `tone: 'teal'` a palette hue. The labels are each family's own `on-<family>`, corrected
  at apply time against wherever that fill landed, so none of them is chosen here.

  `solid` has one entry because an untoned button is the accent — the main action — and a
  `tone: 'neutral'` one re-points the accent at the neutral family, which is the inverse surface.
  The other styles have a neutral entry as well, because an untoned `soft`, `outline` or `ghost` is
  a quiet grey control rather than an accent one, and every screen that has one depends on that.
*/
/** Light words on the shadow colour at a fraction, deeper as it is hovered and pressed. */
const scrimFill = (percent: number) => `color-mix(in srgb, var(--we-role-shadow-color) ${percent}%, transparent)`;
const SCRIM_TEXT = 'oklch(98% 0 0)';
const SCRIM: Partial<DesignSystemProps> = {
  bg: scrimFill(28),
  color: SCRIM_TEXT,
  hoverProps: { bg: scrimFill(42), color: SCRIM_TEXT },
  activeProps: { bg: scrimFill(54), color: SCRIM_TEXT },
};

export const VARIANT_DEFAULTS: Record<
  ButtonVariant,
  { neutral: Partial<DesignSystemProps>; toned: Partial<DesignSystemProps> }
> = {
  solid: {
    neutral: {
      bg: 'accent',
      color: 'on-accent',
      // Steps from the fill, not positions on the scale — see `accentHover` in @we/tokens for why:
      // the label is chosen against the worst of the three states, so they have to stay together.
      hoverProps: { bg: 'accent-hover', color: 'on-accent' },
      activeProps: { bg: 'accent-active', color: 'on-accent' },
    },
    toned: {
      bg: 'accent',
      color: 'on-accent',
      hoverProps: { bg: 'accent-hover', color: 'on-accent' },
      activeProps: { bg: 'accent-active', color: 'on-accent' },
    },
  },
  soft: {
    /*
      The ladder by mixing, not by two more roles.

      A filled neutral control needs three steps and the vocabulary has a role for the first. Mixing
      toward `text` gives the other two, and because `text` inverts with the theme the same
      expression darkens in a light theme and lightens in a dark one.
    */
    neutral: {
      bg: 'control-surface',
      color: 'text',
      hoverProps: { bg: 'color-mix(in srgb, var(--we-role-control-surface) 88%, var(--we-role-text))', color: 'text' },
      activeProps: { bg: 'color-mix(in srgb, var(--we-role-control-surface) 76%, var(--we-role-text))', color: 'text' },
    },
    toned: {
      bg: 'accent-soft',
      color: 'accent-text',
      hoverProps: { bg: softStep(84), color: 'accent-text' },
      activeProps: { bg: softStep(70), color: 'accent-text' },
    },
  },
  outline: {
    neutral: {
      bg: 'transparent',
      color: 'text',
      border: '1px solid var(--we-role-border)',
      hoverProps: { bg: 'surface-hover', color: 'text', border: '1px solid var(--we-role-border-hover)' },
      activeProps: { bg: 'control-surface', color: 'text', border: '1px solid var(--we-role-border-hover)' },
      /*
        The only variant with an outline of its own, and so the only one whose focus ring would
        otherwise be a second line rather than the same one thickened. It takes `we-input`'s
        treatment — border recoloured to the ring, one pixel of ring outside it, one 2px perimeter —
        because a Select trigger and a field sit in the same row and must answer focus the same way.

        The ring is restated rather than inherited: `mergeProps` is a shallow spread, so a variant's
        `focusProps` *replaces* the one on DEFAULT_PROPS.
      */
      focusProps: { border: '1px solid var(--we-ring-color)', ring: FOCUS_RING_WITHIN_BORDER },
    },
    toned: {
      bg: 'transparent',
      color: 'accent-text',
      border: '1px solid var(--we-role-accent-border)',
      hoverProps: { bg: 'accent-soft', color: 'accent-text', border: '1px solid var(--we-role-accent-border)' },
      activeProps: { bg: softStep(84), color: 'accent-text', border: '1px solid var(--we-role-accent-border)' },
      focusProps: { border: '1px solid var(--we-ring-color)', ring: FOCUS_RING_WITHIN_BORDER },
    },
  },
  ghost: {
    neutral: {
      bg: 'transparent',
      color: 'text',
      hoverProps: { bg: 'surface-hover', color: 'text' },
      activeProps: { bg: 'control-surface', color: 'text' },
    },
    toned: {
      bg: 'transparent',
      color: 'accent-text',
      hoverProps: { bg: 'accent-soft', color: 'accent-text' },
      activeProps: { bg: softStep(84), color: 'accent-text' },
    },
  },
  /*
    Over a picture. The fill is the shadow colour at a fraction, so whatever the cover is, the light
    words sit on something dark; and the words are fixed light rather than a role, because the roles
    follow the surface behind the picture, not the picture. A tone does not change it: a cover's tools
    are not the accent's.
  */
  scrim: {
    neutral: SCRIM,
    toned: SCRIM,
  },
  // The appearance-free member of the scale: button semantics, no chrome. For wrapping arbitrary
  // content in a real <button> — the styling then lives on the wrapped Column/Card, which is
  // already DS-driven, instead of on a hand-rolled div with cursor + onClick.
  //
  // No hoverProps/activeProps is the point, not an omission: ghost's hover background is ghost's
  // whole job, and reusing it for a content wrapper paints a rectangle over content that supplies
  // its own affordance. `color` is deliberately absent too — an unset custom property resolves to
  // `inherit` for inherited properties (see the PropSpec contract in @we/design-utils). A tone does
  // not change it: there is nothing here to colour.
  // `height` and `r` neutralize the size and component defaults; padding, white-space and overflow
  // are not DS props, so they are unset by the :host([variant='bare']) rules below.
  bare: {
    neutral: { bg: 'transparent', height: 'auto', r: '0' },
    toned: { bg: 'transparent', height: 'auto', r: '0' },
  },
};

const SIZE_DEFAULTS: Record<ComponentSize, Partial<DesignSystemProps>> = {
  xs: { fontSize: '100', height: 'calc(var(--we-component-height-xs) + var(--we-theme-control-height-offset, 0px))' },
  sm: { fontSize: '200', height: 'calc(var(--we-component-height-sm) + var(--we-theme-control-height-offset, 0px))' },
  md: { fontSize: '300', height: 'calc(var(--we-component-height-md) + var(--we-theme-control-height-offset, 0px))' },
  lg: { fontSize: '500', height: 'calc(var(--we-component-height-lg) + var(--we-theme-control-height-offset, 0px))' },
  xl: { fontSize: '500', height: 'calc(var(--we-component-height-xl) + var(--we-theme-control-height-offset, 0px))' },
};

const CSS_STYLES = css`
  :host {
    --we-button-host-display: inline-flex;
    white-space: nowrap;
  }

  /* Provide icon sizing context and size-specific padding/gap/radius for nested we-icon children */
  /*
    The glyph beside the words: the theme's size for the variant, then for this size, then for every
    size, then the step for the size. A design's 11px glyph in an 18px badge is a theme setting, not a template's.
  */
  :host([size='xs']) {
    --we-context-icon-size: var(
      --we-button-variant-icon-size,
      var(--we-button-sized-icon-size, var(--we-theme-button-icon-size, var(--we-size-xxs)))
    );
    --we-button-size-radius: var(--we-radius-200);
    --we-button-size-padding-x: var(--we-space-200);
    --we-button-size-gap: var(--we-space-100);
  }
  :host([size='sm']) {
    --we-context-icon-size: var(
      --we-button-variant-icon-size,
      var(--we-button-sized-icon-size, var(--we-theme-button-icon-size, var(--we-size-xs)))
    );
    --we-button-size-radius: var(--we-radius-300);
    --we-button-size-padding-x: var(--we-space-300);
    --we-button-size-gap: var(--we-space-200);
  }
  :host([size='md']) {
    --we-context-icon-size: var(
      --we-button-variant-icon-size,
      var(--we-button-sized-icon-size, var(--we-theme-button-icon-size, var(--we-size-sm)))
    );
    --we-button-size-radius: var(--we-radius-400);
    --we-button-size-padding-x: var(--we-space-400);
    --we-button-size-gap: var(--we-space-300);
  }
  :host([size='lg']) {
    --we-context-icon-size: var(
      --we-button-variant-icon-size,
      var(--we-button-sized-icon-size, var(--we-theme-button-icon-size, var(--we-size-md)))
    );
    --we-button-size-radius: var(--we-radius-400);
    --we-button-size-padding-x: var(--we-space-500);
    --we-button-size-gap: var(--we-space-300);
  }
  :host([size='xl']) {
    --we-context-icon-size: var(
      --we-button-variant-icon-size,
      var(--we-button-sized-icon-size, var(--we-theme-button-icon-size, var(--we-size-lg)))
    );
    --we-button-size-radius: var(--we-radius-400);
    --we-button-size-padding-x: var(--we-space-500);
    --we-button-size-gap: var(--we-space-300);
  }

  [part='base'] {
    all: unset;
    box-sizing: border-box;
    position: relative;
    overflow: hidden;
    /*
      Explicit prop (full shorthand) → the theme's padding for this variant, then for this size →
      its padding for this component (a shorthand, as components.<name>.padding is written) → group
      density (x only) → size default. The per-component step read a --we-theme-button-padding-x
      that nothing wrote, while the theme wrote --we-theme-button-padding, so
      components.button.padding never arrived.
    */
    padding: var(
      --we-button-padding,
      var(
        --we-button-variant-padding,
        var(
          --we-button-sized-padding,
          var(
            --we-theme-button-padding,
            0 var(--we-theme-control-padding-x, var(--we-button-size-padding-x, var(--we-space-400)))
          )
        )
      )
    );
  }

  /*
    The gradient overlay, and *only* when there is a gradient.

    The content property is driven by a variable, so the pseudo-element is not generated at all on an
    ordinary button. It used to exist on every button in the app: invisible, since its background
    resolved to none, and still transitioning its opacity from 1 to 0 on every hover. An opacity
    transition is compositor-driven, so each hover promoted the element to its own layer and demoted
    it afterwards, repainting the button's whole area independently of the background change happening
    underneath — two paints of the same region, which reads as the background stepping in, out and in
    again.

    That is a per-hover cost and a per-hover artefact paid by every button for a feature almost none
    of them use.
  */
  /*
    Under the content, not over it. The overlay is painted beneath the label by a negative z-index in
    a stacking context of the button's own ('isolation'), rather than the label being lifted above it:
    a label is slotted, and a slotted child cannot be raised from in here ('> *' matches the slot,
    which has no box). Lifted that way, an icon-only gradient button drew its icon under the
    gradient, and it showed only on hover, when the gradient faded out.
  */
  [part='base'] {
    isolation: isolate;
  }

  [part='base']::before {
    content: var(--we-button-gradient-overlay, none);
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: inherit;
    background: var(--we-button-gradient, none);
    /* No component-scoped override var here. --we-button-transition was consumed at this one
       site and set nowhere, and it sat in the --we-<component>-<prop> namespace, which the cascade
       reserves for an explicit DS prop on the instance — there is no transition prop for it to
       carry. Its only effect was a hardcoded fallback that opted every button out of the theme's
       animationSpeed setting. Per-component motion overrides are not something the theme layer
       has: animationSpeed is global, and every other theme key is global or group-level. */
    transition: filter var(--we-transition-200, 150ms);
    pointer-events: none;
  }

  /*
    Hover brightens the gradient rather than taking it away. Fading it out left the plain accent
    fill underneath, so a gradient button turned flat on hover and looked like a different button.
  */
  [part='base']:hover:not(:disabled):not([aria-disabled='true'])::before {
    filter: brightness(1.08) saturate(1.08);
  }

  /* Ensure text content sits above the gradient overlay */
  [part='base'] > * {
    position: relative;
    z-index: 1;
  }

  /* Icons inside buttons are decorative — pass pointer events through to the button */
  ::slotted(we-icon) {
    pointer-events: none;
  }

  /* A square button is the one shape that has to hold, so it refuses to be squeezed.

     The square flag sets an explicit width and height on the host (see hostProps), and in a flex
     row an explicit width is a BASIS rather than a promise: every item that may shrink gives some
     up, in proportion, and this one's min-content is a single glyph — so a tight row compresses a
     40px box to about 24 and the button becomes a rectangle. What such a row is actually short of
     is never the button: it is the text beside it, which can truncate and say so with an ellipsis.

     Here rather than at each call site, for the reason we-tooltip gives for its own boxless host —
     a rule nobody can be expected to remember at 99 call sites is a rule that belongs in the
     element. It is also the ONLY place it can go: flexShrink is a recognised layout key, so it
     type-checks and validates, but no PropSpec table emits flex-shrink for a primitive host, so
     passing it to a we-button sets a custom property nothing reads. That is worth fixing
     separately; it is not worth every square button waiting on it.

     Not gated behind the instance var the way padding is below, because there is no var to read:
     until flex-shrink joins HOST_LAYOUT_SPECS, one would never be set. */
  :host([square]) {
    flex-shrink: 0;
  }

  /* Square buttons are sized purely by component height — nothing from the padding cascade above
     applies. Still var()-first, for the same reason 'bare' is: see below. */
  :host([square]) [part='base'] {
    padding: var(--we-button-padding, 0);
  }

  /* Two of the things 'bare' has to unset are not DS props, so the variant map cannot carry them:
     white-space: nowrap inherits down into the wrapped content, which is wrong for a wrapper whose
     child does its own wrapping/truncation; and overflow: hidden exists to clip the gradient
     overlay, which 'bare' never has.

     Padding is a third case and not one of those. It is a DS prop — it just cannot ride in the
     variant map either, because button sets nativePadding and owns padding here in CSS. Declaring
     a flat 0 (which is what this was) outranks the cascade above at (0,3,0) vs (0,1,0) and does
     not read the var at all, so every p/px/py on a bare button computed correctly, landed on the
     host, and was then never consulted. Reading the var with 0 as the fallback keeps the default
     identical — the instance var is only set for an explicitly passed padding prop — while
     letting an explicit one through. */
  /* A bare button is a wrapper the size of what it wraps, so the theme's height for a size is not
     its to read: a theme that set sizes.md.height clamped every card drawn as a bare button to a
     control's height. Unsetting the size's alias here falls through to the variant's own auto,
     while a theme's height for the bare variant itself, or an explicit height, still wins. The size
     attribute is in the selector to outrank the size's own alias rule, which comes in a later sheet. */
  :host([variant='bare']) {
    white-space: normal;
  }
  :host([variant='bare'][size]) {
    --we-button-sized-height: initial;
  }
  :host([variant='bare']) [part='base'] {
    padding: var(--we-button-padding, 0);
    overflow: visible;
  }
`;

@customElement('we-button')
export default class Button extends DesignSystemElement {
  static styles = [sharedStyles, CSS_STYLES];

  @property({ type: String, reflect: true }) variant: ButtonVariant = 'solid';

  /**
   * The built-in look the button is drawn from: its variant, or `solid`, the default, for a variant the
   * theme names for itself (`components.button.variants.pill`), whose keys then override it.
   */
  private get look(): ButtonVariant {
    return Object.prototype.hasOwnProperty.call(VARIANT_DEFAULTS, this.variant) ? this.variant : 'solid';
  }
  @property({ type: String, reflect: true }) size: ComponentSize = 'md';
  @property({ type: String }) text?: string;
  /**
   * What this button is called, for anybody who cannot see what is inside it.
   *
   * Every icon-only button in the app was announced as "button": the modal close, the ChromeRail's
   * launchers, a card's delete, a composer's toolbar. There was no way to fix one, either —
   * `aria-label` set on the host does not name the inner `<button>` that actually takes focus, and
   * nothing forwarded it.
   *
   * Unnecessary for a button with `text` or with text in its slot: that content is the name, and a
   * second one here would override what the reader can see. Necessary for every `square` one.
   */
  @property({ type: String }) label = '';
  /**
   * Whether the thing this button opens is currently open.
   *
   * A disclosure — a folding section's heading, a nav group, a row that opens its people — is a
   * button whose whole job is to say what state something else is in, and a screen reader learns
   * that from `aria-expanded` and from nothing else. Every one of them was silent: schemas assign
   * props as DOM properties, so a template cannot set an attribute the component does not declare,
   * and this one did not. The caret said it, visually, to the people who could see it.
   *
   * Three-valued on purpose. `undefined` is "this button does not open anything", which is almost
   * every button, and it must leave the attribute OFF — `aria-expanded="false"` on an ordinary
   * button announces it as a collapsed disclosure and invites a press that will do nothing of the
   * kind.
   *
   * `we-select`, `we-popover` and `we-date-picker` set it on their own triggers already; they own
   * their openness, where this is a button opening something a schema holds the state for.
   */
  @property({ type: Boolean }) expanded?: boolean;
  /**
   * Whether this button is a toggle that is on: `aria-pressed`, for a button that switches a view or a
   * setting on and off (a call's Transcript, Canvas and Interpretation panes) rather than opening one
   * thing. Three-valued, as `expanded` is: `undefined` is an ordinary button and leaves the attribute
   * off, since `aria-pressed="false"` would announce every button as a toggle that is off.
   */
  @property({ type: Boolean }) pressed?: boolean;
  @property({ type: String }) href?: string;
  @property({ type: Boolean, reflect: true }) disabled = false;
  @property({ type: Boolean, reflect: true }) loading = false;
  @property({ type: Boolean, reflect: true }) gradient = false;
  @property({ type: Boolean, reflect: true }) square = false;
  /**
   * Take focus when drawn — for the control a change of view puts first, such as the Back at the
   * top of a page that has just replaced a list.
   *
   * Done here rather than left to the attribute, because the browser honours `autofocus` once per
   * document, at load, and on the element itself — and the element that takes focus is the
   * `<button>` inside this one's shadow root. Without it, a press that swaps the whole view leaves
   * focus on a button that is no longer drawn, and a keyboard or screen reader starts again from the
   * top of the page.
   *
   * And again whenever it turns true after that, for a control that is not drawn anew but shown
   * again: Settings' list on a phone is put away while a page is open, not unmounted, so the entry
   * that opened the page is the same element when Back brings the list back, and it is told to take
   * focus by its `autofocus` turning on.
   */
  @property({ type: Boolean, reflect: true }) autofocus = false;
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  override firstUpdated(changedProperties: PropertyValues) {
    super.firstUpdated(changedProperties);
    if (this.autofocus) this.renderRoot.querySelector<HTMLElement>('[part="base"]')?.focus();
  }

  override updated(changedProperties: Map<string, unknown>) {
    super.updated(changedProperties);
    // Turned on after the first render: `false` before, where the first render's is `undefined`.
    if (this.autofocus && changedProperties.get('autofocus') === false) {
      this.renderRoot.querySelector<HTMLElement>('[part="base"]')?.focus();
    }
    // Gradients are a solid-variant affordance; anywhere else the flag is meaningless.
    const hasGradient = this.gradient && this.look === 'solid';
    this.style.setProperty('--we-button-gradient', hasGradient ? 'var(--we-gradient-accent)' : 'none');
    // Generates the overlay pseudo-element only when it has something to draw — see the note beside
    // `[part='base']::before`. `none` suppresses the box entirely rather than drawing an invisible one.
    this.style.setProperty('--we-button-gradient-overlay', hasGradient ? "''" : 'none');
  }

  /** The on fill of a toggle that is on, set by `getInstanceProps`, for the theme's `button.selected`. */
  private selectedLook?: Partial<DesignSystemProps>;

  getSelectedProps() {
    return this.selectedLook;
  }

  override getInstanceProps() {
    const ctor = this.constructor as typeof Button & { __dsLayers: readonly DSLayer[] };
    const activeKeys = getKeysForLayers([...ctor.__dsLayers]);
    const usedProps = filterProps(this as unknown as Record<string, unknown>, activeKeys);
    const table = VARIANT_DEFAULTS[this.look];
    const variantDefaults = this.tone && this.tone !== 'neutral' ? table.toned : table.neutral;
    const sizeDefaults = SIZE_DEFAULTS[this.size] ?? {};
    // Merge chain: explicit user props > variant > size > component defaults
    const props = mergeProps(
      usedProps,
      mergeProps(variantDefaults, mergeProps(sizeDefaults, DEFAULT_PROPS)),
    ) as Partial<DesignSystemProps>;

    if (this.square) {
      const h = `calc(var(--we-component-height-${this.size}) + var(--we-theme-control-height-offset, 0px))`;
      // A height or width the caller set stays theirs: a control in a themed cluster (a call's bar)
      // can be drawn larger than its size without leaving the square.
      props.height = (usedProps.height as string | undefined) ?? h;
      // Square through whatever height the theme gives this size: the width reads the button's own
      // height variable, which carries the component tier's chain, rather than restating the default.
      props.width = (usedProps.width as string | undefined) ?? 'var(--we-button-height)';
      delete props.px;
      delete props.py;
    }

    /*
      A toggle that is on rests where a pressed button sits: the variant's own active fill, kept under
      the pointer too, so the on state reads without colour alone (`aria-pressed` carries it for a reader).
      A fill the caller set itself stays theirs.
    */
    if (this.pressed && variantDefaults.activeProps && usedProps.bg === undefined) {
      const on = variantDefaults.activeProps;
      props.bg = on.bg;
      props.hoverProps = { ...props.hoverProps, bg: on.bg };
      // Its words and edge too, so a theme's `selected.text` and `selected.border` reach a toggle that is
      // on, not only its fill: an on chip drawn dark with light words needs all three.
      this.selectedLook = { bg: on.bg, color: props.color, border: props.border };
    } else this.selectedLook = undefined;

    return props;
  }

  private _onClick = (e: MouseEvent) => {
    if (this.disabled || this.loading) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  /**
   * The spinner shown while `loading`, sized and coloured for the button it is standing in.
   *
   * ## Its size is the icon's size, not a fixed one
   *
   * It was pinned at `sm`, which is 24px whatever the button is. That is the icon size of an `md`
   * button and wrong everywhere else — worst on `xs`, whose whole box is 24px, so the spinner filled
   * it edge to edge with the padding and border still to find room. `--we-context-icon-size` is the
   * variable this component already publishes to size nested `we-icon`s per size, so a spinner
   * standing in for an icon takes exactly the room the icon would have. The fallback keeps the old
   * 24px for a button whose size attribute has not reflected yet.
   *
   * ## Its colour is chosen against the button's own fill
   *
   * `currentColor` was right for half the variants and flat for the rest. On a filled variant the
   * foreground is already chosen to contrast with the fill, so the spinner should take it. On a
   * variant with no fill of its own it made the spinner the same colour as ordinary text, which
   * reads as furniture rather than as something happening — and on a dark theme that is a white
   * wheel, which is what got this looked at.
   *
   * `accent-text` is the role for exactly that case: the accent used as a foreground, on a surface,
   * at a lightness that stays readable. It must NOT be used on the filled variants — `accent` on an
   * accent fill is an invisible spinner, which is worse than a flat one.
   */
  private _spinner() {
    const onOwnFill = FILLED_VARIANTS.has(this.look);
    return html`<we-animated-icon
      name="spinner"
      part="spinner"
      size="var(--we-context-icon-size, var(--we-size-sm))"
      color=${onOwnFill ? 'currentColor' : 'accent-text'}
    ></we-animated-icon>`;
  }

  private _content() {
    /*
      On a square button the spinner REPLACES the content rather than joining it.

      `square` sizes the width from the height, so the button is a box with room for one glyph — it
      is icon-only by construction. A spinner beside the icon therefore had nowhere to go: two 24px
      children in a 40px square, overflowing, which is what this looked like on the transcript
      composer's send button.

      Only on `square`. A button with a label keeps it and takes the spinner alongside, because the
      word is what says which action is running, and swapping it for a wheel would both lose that
      and change the button's width mid-press.
    */
    if (this.loading && this.square) return this._spinner();

    return html`
      ${this.loading ? this._spinner() : null}
      <slot name="start"></slot>
      ${this.text ? html`<span>${this.text}</span>` : html`<slot></slot>`}
      <slot name="end"></slot>
    `;
  }

  render() {
    const inline = this.styles || {};

    const href = safeHref(this.href);
    if (href) {
      return html`
        <a
          part="base"
          role="button"
          href=${href}
          aria-label=${this.label || nothing}
          aria-busy=${this.loading ? 'true' : nothing}
          aria-expanded=${this.expanded === undefined ? nothing : this.expanded ? 'true' : 'false'}
          aria-pressed=${this.pressed === undefined ? nothing : this.pressed ? 'true' : 'false'}
          aria-disabled=${this.disabled || this.loading ? 'true' : 'false'}
          @click=${this._onClick}
          style=${styleMap(inline)}
        >
          ${this._content()}
        </a>
      `;
    }

    /*
      `loading` is `aria-busy`, not `disabled`.

      A native `disabled` removes the element from the tab order, so a button disabled *while its own
      submit is in flight* takes focus away from the person who just pressed it and drops them at the
      top of the document — mid-submit, with no announcement, and with nowhere obvious to return to.
      `aria-busy` says the same thing to a screen reader and keeps the button where it was; the click
      is still refused, by `_onClick`, which has always been what actually stops a second submit.

      `disabled` itself still disables. That is a statement about whether the action is available at
      all, which is a different thing from whether it is currently running.
    */
    return html`
      <button
        part="base"
        ?disabled=${this.disabled}
        aria-label=${this.label || nothing}
        aria-busy=${this.loading ? 'true' : nothing}
        aria-expanded=${this.expanded === undefined ? nothing : this.expanded ? 'true' : 'false'}
        aria-pressed=${this.pressed === undefined ? nothing : this.pressed ? 'true' : 'false'}
        @click=${this._onClick}
        style=${styleMap(inline)}
      >
        ${this._content()}
      </button>
    `;
  }
}
