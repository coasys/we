import { FOCUS_RING_BEYOND_BORDER } from '@we/tokens';
import { describe, expect, it } from 'vitest';

import DatePicker from '../primitives/date-picker';
import IconPicker from '../primitives/icon-picker';
import Input from '../primitives/input';
import LocationPicker from '../primitives/location-picker';
import NumberInput from '../primitives/number-input';
import Select from '../primitives/select';
import TextArea from '../primitives/textarea';
import { fieldSurface } from './field-surface';

/**
 * The field family agrees about what a field looks like.
 *
 * It stopped agreeing once already, and nothing said so. `we-select` was moved onto the recessed
 * fill and the ring; `we-location-picker`, `we-icon-picker` and `we-date-picker` kept the values
 * they had been copied with, and `we-number-input` kept the `page` fill the whole change had been
 * about. Each looked fine alone — a control is only obviously wrong beside the ones it is meant to
 * match, and the create-space modal is where that finally happened.
 *
 * So these assert the agreement rather than the appearance. A new field control that hardcodes its
 * own fill fails here on the day it is written, instead of on the day somebody opens a form holding
 * both.
 */

/** The declarations, comments stripped — half of this file's subject matter is discussed in prose. */
const declarations = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

const cssTextOf = (ctor: unknown): string => {
  const styles = (ctor as { styles?: ({ cssText?: string } | { cssText?: string }[])[] }).styles ?? [];
  return declarations(
    styles
      .flat()
      .map((s) => s.cssText ?? '')
      .join('\n'),
  );
};

/** The controls that paint a field on an inner shadow part, and the part each one paints. */
const PART_PAINTED: [string, unknown, string[]][] = [
  ['we-location-picker', LocationPicker, ["[part='trigger']"]],
  ['we-icon-picker', IconPicker, ["[part='trigger']", "[part='search']", "[part='emoji-input']"]],
  ['we-date-picker', DatePicker, ["[part='input-wrapper']", "input[part='time']"]],
  // The control the three rules were written on first and copied outward from. It is in this list
  // rather than asserted separately because "one definition" has to include the original — a
  // reference that merely happens to agree is how the family drifted the first time.
  ['we-select', Select, ["[part='input-wrapper']"]],
];

/** The controls that paint it on their own host, through DEFAULT_PROPS. */
const HOST_PAINTED: [string, unknown][] = [
  ['we-input', Input],
  ['we-textarea', TextArea],
  ['we-number-input', NumberInput],
];

const defaultsOf = (ctor: unknown) => (ctor as { getDefaultProps(): Record<string, unknown> }).getDefaultProps();

describe('fieldSurface is the one definition', () => {
  it.each(PART_PAINTED)('%s uses it for every field box it draws', (_name, ctor, parts) => {
    const css = cssTextOf(ctor);
    // The whole block, verbatim — Lit inlines an interpolated CSSResult's text, so a component that
    // called the function has it character for character, and one that reimplemented it does not.
    // The box that is the control's own field reads the control's theme keys; any other reads the family's.
    const component = (_name as string).slice('we-'.length);
    for (const part of parts) {
      const drawn = [undefined, component]
        .flatMap((c) => [fieldSurface(part, ':focus-visible', c), fieldSurface(part, ':focus-within', c)])
        .map((r) => declarations(r.cssText));
      expect(drawn.some((text) => css.includes(text))).toBe(true);
    }
  });

  it.each(PART_PAINTED)('%s hardcodes no field fill of its own', (_name, ctor) => {
    // `surface` is the sheet a field sits ON. A field painted with it disappears into the modal or
    // the card behind it, which is exactly the bug this file exists for.
    expect(cssTextOf(ctor)).not.toMatch(/background:\s*var\(--we-role-surface\)/);
  });

  it.each(PART_PAINTED)('%s answers focus with the ring rather than an inset halo', (_name, ctor) => {
    // The old spelling: `2px solid accent-soft` inset by -1px, which read as a halo inside the edge
    // rather than as the edge thickening — and made these the controls answering focus differently.
    expect(cssTextOf(ctor)).not.toContain('outline-offset: -1px');
    expect(cssTextOf(ctor)).toContain('--we-ring-color');
  });
});

describe('the host-painted fields say the same thing in DS props', () => {
  // Its own role, the sunken well by default — so a note in a form is never drawn in a field's colour.
  it.each(HOST_PAINTED)('%s rests on the field role', (_name, ctor) => {
    expect(defaultsOf(ctor).bg).toBe('field');
  });

  it.each(HOST_PAINTED)('%s marks keyboard focus', (_name, ctor) => {
    // we-number-input had no focus state at all, and its inner input is `all: unset` — so tabbing
    // into it put the caret somewhere with nothing on screen saying where. WCAG 2.4.7.
    // Border recoloured to the ring, and the ring the rest of the theme's ring width beyond it.
    expect(defaultsOf(ctor).focusProps).toMatchObject({ ring: FOCUS_RING_BEYOND_BORDER });
  });

  it.each(HOST_PAINTED)('%s answers the pointer with the fill, not the edge alone', (_name, ctor) => {
    // The WELL's hover, not the surface's. `surface-hover` is measured for a row sitting ON a
    // surface, so on a recessed field it landed at about surface level and the recess vanished
    // under the pointer — see the role's own note.
    expect(defaultsOf(ctor).hoverProps).toMatchObject({ bg: 'field-hover' });
  });

  it.each(HOST_PAINTED)('%s does not flash on mousedown — it has no pressed state', (_name, ctor) => {
    /*
      A field is clicked INTO, not pushed. Giving it a distinct pressed fill is a flash on mousedown
      that snaps back on release — press wins while the button is down and focus takes over when it
      comes up — which reads as the control losing its place rather than as feedback, and is what a
      separate `surfaceSunkenActive` produced for exactly one commit.

      So a field declares no pressed state at all. States compose, so a press shows the hover fill and
      the focus ring it already has. It used to repeat hover's values in `activeProps` instead, when a
      pressed state reset whatever it did not set — and that repeat also painted the hover outline over
      the focus ring for as long as the button was held. Asserted because "add the missing pressed
      step" is a plausible-looking change.
    */
    const defaults = defaultsOf(ctor) as Record<string, { bg?: string } | undefined>;
    expect(defaults.activeProps).toBeUndefined();
    expect(defaults.focusProps?.bg).toBe(defaults.hoverProps?.bg);
  });
});

describe('every field answers the pointer', () => {
  // we-input's note argues for lifting the fill on hover by pointing at we-select's trigger — which
  // had no hover rule at all, leaving it the only field in the family that did not respond. The
  // claim and the code now agree.
  it.each(PART_PAINTED)('%s changes fill on hover, not the edge alone', (_name, ctor) => {
    // Behind the control's own hover key, its variant's and an invalid field's, where its field reads them.
    expect(cssTextOf(ctor)).toMatch(
      /background: (var\(--we-[a-z-]+-(hover|invalid)-fill, ){0,4}var\(--we-role-field-hover\)/,
    );
  });
});
