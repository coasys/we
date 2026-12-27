import {
  componentChain,
  type ComponentSizeName,
  componentSizeVar,
  componentThemeVar,
  FOCUS_RING_WITHIN_BORDER,
} from '@we/tokens';
import { css, type CSSResult, unsafeCSS } from 'lit';

/**
 * What a field looks like: the fill, the edge, and how both answer the pointer and the keyboard.
 *
 * ## Why this is a function rather than four copies
 *
 * `we-input` and `we-textarea` paint this on their host, through `DEFAULT_PROPS`, so the DS state
 * machinery gives them hover, press and focus for nothing. The rest of the field family cannot:
 * their visible box is an inner part — `we-select`'s `[part='input-wrapper']`, the pickers'
 * `[part='trigger']` — and a DS prop on the host lands on a wrapper that draws nothing. So they
 * write it in CSS, by hand, once each.
 *
 * Which is exactly how they drifted. `we-input`'s own note records the shape of it: "every call
 * site that wanted them to look like one row of controls restated the select's two values by hand."
 * The restatements went stale one at a time, and each was invisible on its own — `we-select` was
 * moved onto the recessed fill and the ring, and `we-location-picker`, `we-icon-picker` and
 * `we-date-picker` were left on `surface` with a `2px accent-soft` outline inset by `-1px`. The
 * create-space modal is where that finally showed: two inputs reading as fields above a location
 * picker painted the same colour as the sheet behind it.
 *
 * One function, so the next change reaches all of them.
 *
 * ## The three rules
 *
 * **Resting** is a recessed well with an outline — the `field` role, the sunken well unless a theme
 * says otherwise, because an input is somewhere you put something; the radius reads `--we-theme-input-radius`
 * so a theme reshapes every field together, rather than the ones that remembered to ask.
 *
 * **Hover** lifts the fill *and* the edge. An edge alone is the quieter half, and it left these
 * controls the only ones in a row that barely answered the pointer.
 *
 * **Focus** turns the resting outline into the ring's outer pixel and adds one pixel inside it, so
 * nothing of the ring lies outside the box to be clipped, and it reads as one 2px perimeter — the resting line thickened and recoloured, which is what a field
 * gaining focus does. The growth comes from the `box-shadow` rather than from `border-width`,
 * because a border is inside the border box and animating 1px → 2px shrinks the content box and
 * nudges the text sideways mid-transition. `--we-ring-color` rather than the accent directly, so a
 * theme's `ringColor` reaches these too.
 *
 * Transitions sit on the state rules and not on the resting one, which is the split the DS state
 * rules make deliberately: arrivals ease, departures snap. See STATE_TRANSITION / REST_TRANSITION in
 * `helpers.ts` for the measurement behind it.
 *
 * @param part      The selector for the visible box — `"[part='trigger']"`.
 * @param focusWith Which pseudo-class means "focused" for this box. A `<button>` wants
 *                  `:focus-visible`, so a mouse press does not paint a ring; a wrapper around a real
 *                  field wants `:focus-within`, since the ring has to follow the caret inside it and
 *                  `:focus-visible` never matches the wrapper at all.
 */
/**
 * A field's corner: the input family's radius, falling back to the input's own default (the one
 * we-input has). For a box that stands in a field's place without being one, such as an inline map
 * in a form, so it is reshaped with every other field.
 */
/**
 * The height of a field that is not a `we-input` — a select, a picker's trigger — at one size.
 *
 * Its own theme height, for the size and then for every size, then the input's the same way, then the
 * control height the size has always had. These draw the box inline, which no stylesheet chain
 * reaches, so the chain is written into the value: a theme that sets the input's heights resizes every
 * field with them, and one that sets the select's moves only that. The component's own height for
 * every size goes ahead of the input's for one size: `select.height` is the select's whatever size
 * the input's heights are stated for.
 */
export function fieldHeight(component: string, size: ComponentSizeName): string {
  const control = `calc(var(--we-component-height-${size}) + var(--we-theme-control-height-offset, 0px))`;
  return [
    componentSizeVar(component, size, 'height'),
    componentThemeVar(component, 'height'),
    componentSizeVar('input', size, 'height'),
    componentThemeVar('input', 'height'),
  ].reduceRight((fallback, name) => `var(${name}, ${fallback})`, control);
}

export const FIELD_RADIUS = unsafeCSS('var(--we-theme-input-radius, var(--we-radius-300))');

/**
 * @param component The component whose theme keys the box reads (`components.select.borderWidth`,
 *                  `.fill`, `.radius`, `.shadow` and their `hover`, `focus` and `disabled` states),
 *                  ahead of the field family's. A component whose field is this part is marked
 *                  `fieldPart` in the cascade, so its base takes none of them. Omitted for a box
 *                  that is a field inside a component rather than the component's own (a date
 *                  picker's time input), which reads the family alone.
 */
export function fieldSurface(
  part: string,
  focusWith: ':focus-visible' | ':focus-within' = ':focus-visible',
  component?: string,
): CSSResult {
  const box = unsafeCSS(part);
  const focus = unsafeCSS(`${part}${focusWith}`);
  const stateTransition = unsafeCSS('var(--we-theme-state-duration, var(--we-transition-100, 50ms)) ease-out');
  /*
    The component's variant's key, then the component's, then `fallback`; the fallback alone for a box
    that is no component's own. The variant's is pointed at by the element (`FIELD_VARIANT_KEYS` in
    helpers), since a variant the theme names for itself has no attribute to select on.
  */
  const key = (name: string, fallback: string) =>
    unsafeCSS(
      component
        ? `var(--we-${component}-variant-${name}, ${componentChain(component, name, null, fallback)})`
        : fallback,
    );
  /*
    A key an invalid field's own goes ahead of, at rest and under the pointer: `invalid.border` over
    `border` and `hover.border` (see `FIELD_INVALID_KEYS` in helpers). Unset, it is the key alone.
  */
  const held = (invalid: string, name: string, fallback: string) =>
    component
      ? unsafeCSS(`var(--we-${component}-invalid-${invalid}, ${String(key(name, fallback))})`)
      : key(name, fallback);
  const fill = 'var(--we-role-field)';
  const border = 'var(--we-role-field-border)';
  const width = 'var(--we-border-width, 1px)';

  return css`
    ${box} {
      border-width: ${held('borderWidth', 'borderWidth', width)};
      border-style: ${key('borderStyle', 'solid')};
      border-color: ${held('border', 'border', border)};
      border-radius: ${component ? key('radius', String(FIELD_RADIUS)) : FIELD_RADIUS};
      background: ${held('fill', 'fill', fill)};
      box-shadow: ${held('shadow', 'shadow', 'none')};
    }

    ${box}:hover:not([disabled]) {
      background: ${held('fill', 'hover-fill', 'var(--we-role-field-hover)')};
      border-color: ${held('border', 'hover-border', 'var(--we-role-field-border-hover)')};
      transition:
        background-color ${stateTransition},
        border-color ${stateTransition};
    }

    /*
      The fill is set here as well as on hover because focus outlasts the pointer: a field clicked
      into and then left would otherwise drop to its resting fill with the ring still on it.
    */
    ${focus} {
      background: ${key('focus-fill', 'var(--we-role-field-hover)')};
      border-color: ${key('focus-border', 'var(--we-ring-color)')};
      box-shadow: ${unsafeCSS(FOCUS_RING_WITHIN_BORDER)};
      /* Both properties travel together or the ring pops in over an edge that is still moving. */
      transition:
        border-color ${stateTransition},
        box-shadow ${stateTransition};
    }

    /*
      Disabled is the host's: the box is a wrapper or a trigger, and the component's disabled keys
      are read here, each falling back to the box at rest. The fade is the host's, as on every
      primitive (see shared/styles.ts).
    */
    :host([disabled]) ${box} {
      background: ${key('disabled-fill', String(key('fill', fill)))};
      border-color: ${key('disabled-border', String(key('border', border)))};
      border-width: ${key('disabled-borderWidth', String(key('borderWidth', width)))};
      color: ${key('disabled-text', 'inherit')};
      box-shadow: ${key('disabled-shadow', String(key('shadow', 'none')))};
    }
  `;
}
