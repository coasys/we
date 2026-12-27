import type { DesignSystemProps } from '@we/design-types';

/**
 * A field whose value is wrong: `invalid`, or `aria-invalid="true"` written on it. Input, textarea,
 * number input and select take it.
 *
 * It is drawn by the theme alone: `components.<field>.invalid` (`border`, `fill`, `text`, `shadow`,
 * `borderWidth`), each ahead of the field's resting key and its hover, through the same path a chosen
 * tab's `selected` keys take (`getSelectedProps` and `getChosenState`). The look is empty, so a theme
 * that sets none draws an invalid field as it always did; inside a `we-form-field` with an error its
 * focus ring is in the danger role, as before.
 */
export const INVALID_LOOK: Partial<DesignSystemProps> = Object.freeze({});

/** Whether `field` is invalid, by its property or the `aria-invalid` written on it. */
export const isInvalid = (field: { invalid: boolean; _ariaInvalid: string | null }): boolean =>
  field.invalid || field._ariaInvalid === 'true';
