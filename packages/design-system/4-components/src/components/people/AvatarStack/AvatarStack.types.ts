import type { AvatarTone } from '@we/tokens';

/**
 * The status tones a ring is most often drawn in, named rather than spelled out, so themes stay in
 * control.
 *
 * Re-exported rather than declared: the vocabulary is the token layer's, shared with the schema
 * kit's `badgedAvatar` so a tone means one colour wherever it is written. See `ringColor` on `we-avatar`.
 */
export type { AvatarTone };

export interface AvatarInfo {
  image?: string;
  hash?: string;
  initials?: string;
  icon?: string;
  /**
   * A ring on this face — drawn inside the face, so a ringed face is the size of the rest. A status
   * tone (`success`, `warning`, `danger`, `accent`, `neutral`) or any colour a template can write: a
   * role, a palette hue (`teal`), a ramp position (`teal-400`), a colour the theme names
   * (`person-rose`) or CSS. Empty for none.
   *
   * Colour rather than opacity is the only workable per-avatar signal here: avatars in a stack
   * overlap, so a translucent one shows the avatar behind it through itself.
   */
  tone?: AvatarTone | (string & {});
  /**
   * This person's own colour: the disc their letters sit on, in any colour a template can write
   * (`person-rose`, `teal-soft`, `#ffd7c2`). Unset, the colour generated from who they are.
   */
  bg?: string;
  /** The colour of this person's letters, in any colour a template can write. Unset, the avatar's own. */
  color?: string;
  /** `vivid`: letters in white on a strong generated fill, as `we-avatar`'s `fill` draws them. */
  fill?: '' | 'vivid';
}

export interface AvatarStackProps {
  avatars: AvatarInfo[];
  max?: number;
  size?: 'xxs' | 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'xxl';
  /**
   * How far each face tucks under the one before, in pixels. Unset, the theme's
   * (`components.avatar-stack.gap`, a negative length: `'-9px'` overlaps by 9px, and a positive one
   * spaces the faces apart), else 8px.
   */
  overlap?: number;
  /**
   * The colour behind the stack, drawn as a thin band just inside each face's edge — how
   * overlapping faces stay apart. A CSS colour or role variable: `var(--we-role-surface)` on a card.
   *
   * Unset means none, and it has to be named rather than defaulted, because only the caller knows
   * what the stack is sitting on: a band in the wrong colour reads as a border. This replaced `ring`,
   * a `box-shadow` string most callers filled with `var(--we-ring-color)` — the theme's *focus*
   * colour — so every stack in the app wore a permanent accent ring nobody chose, and it was drawn
   * outside the faces, making them look bigger than their size.
   */
  edge?: string;
  /**
   * How each face's disc is filled: `vivid` for the strong generated colour with white letters
   * (`fill` on `we-avatar`), where the faces should read at a glance, as a call's who-was-there does.
   * Unset for the tinted disc.
   */
  fill?: '' | 'vivid';
  /** How thick that band is — a CSS length or a border-width step (`'200'`). Unset for the size's own default. */
  edgeWidth?: string;
  /** How thick each face's tone ring is — a CSS length or a border-width step. Unset for the size's own default. */
  ringWidth?: string;
  styles?: Record<string, string | number>;
}
