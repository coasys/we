import type { DesignSystemProps } from '@we/design-types';
import {
  colorValueCss,
  type DSLayer,
  filterProps,
  getKeysForLayers,
  mergeProps,
  resolveBorderWidth,
} from '@we/design-utils';
import { AVATAR_SIZE_ALIASES, AVATAR_TONES, type AvatarTone, avatarToneColor } from '@we/tokens';
import { toSvg } from 'jdenticon';
import { css, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import { unsafeSVG } from 'lit/directives/unsafe-svg.js';

import { LayoutVisualElement } from '../shared/design-system-element';
import { seededFill, seededVivid } from '../shared/seededColor';
import { applySizeLength } from '../shared/sizeStep';
import sharedStyles from '../shared/styles';
import type { SizeValue } from '../types';

const DEFAULT_PROPS: Partial<DesignSystemProps> = {
  flex: '0 0 auto',
};

/**
 * A tone name reads as that tone's colour; anything else as a colour does everywhere else: a role
 * (`page`, the colour behind a stack of faces), a palette colour, or a CSS colour as written.
 */
const ringColorOf = (value: string): string =>
  (AVATAR_TONES as readonly string[]).includes(value) ? avatarToneColor(value as AvatarTone) : colorValueCss(value, '');

/**
 * The ring an avatar paints inside its own edge, as a `box-shadow` — or nothing.
 *
 * Inset, and drawn on a layer *above* the picture — see the `::after` rule — because an inset
 * shadow on the box itself paints beneath its content, and the `<img>` would cover it. The layer is
 * the box inside the edge (see `avatarEdge`), so a ring sits just inside an edge without adding the
 * edge's width to its own.
 *
 * A width is a length or a step of the border widths (`'200'`, 2px; see `scales.borderWidth`).
 */
export function avatarInnerRings(opts: { ringColor?: string; ringWidth?: string }): string {
  const width = resolveBorderWidth(opts.ringWidth) || 'var(--we-avatar-ring-width)';
  return opts.ringColor ? `inset 0 0 0 ${width} ${ringColorOf(opts.ringColor)}` : '';
}

/**
 * The edge an avatar draws, as the declarations its face takes — or none.
 *
 * A thin band in the colour behind the avatar, which is how overlapping faces in a stack stay apart.
 * Drawn as a border, with the fill clipped inside it, as a design's `border: 2px solid white` on a
 * face is. It was an inset shadow over a fill that ran to the outer edge, and where the curve is
 * smoothed the fill showed through as a hairline around the band. The picture sits inside the
 * border too, so the band is never painted over it.
 */
export function avatarEdge(opts: { edgeColor?: string; edgeWidth?: string }): Record<string, string> {
  if (!opts.edgeColor) return {};
  return {
    ...(opts.edgeWidth ? { '--we-avatar-edge-width': resolveBorderWidth(opts.edgeWidth)! } : {}),
    border: `var(--we-avatar-edge-width) solid ${ringColorOf(opts.edgeColor)}`,
    'background-clip': 'padding-box',
  };
}

/** The first letter of some initials, whole even where it is more than one UTF-16 unit. */
const firstLetter = (initials: string): string => Array.from(initials)[0] ?? '';

/**
 * The letters an avatar draws for `initials`: initials as written, or a name to take them from.
 *
 * A name gives two letters: the first of its first and last words ("Ada Lovelace" is AL), or, when
 * it is one word, that word's first two ("Mara" is MA, "Jo" is JO). Two letters tell Mara from Mei
 * in a row of faces, where one drew both as M. Two capitals with nothing else are already initials
 * and are drawn as written (`initials: 'AB'` draws AB); a longer capitalised word is a name like any
 * other ("NASA" is NA). A one-letter name draws its one letter. Text with no letters in it is a count, not a name, and is drawn as written:
 * an overflow chip's `initials: '+3'` draws +3. No text at all (an avatar given no name, or a
 * framework passing `undefined`) draws no letters, and the avatar falls through to its pattern or glyph.
 */
export function initialsOf(text: string | null | undefined): string {
  const words = (text ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  if (!/\p{L}/u.test(words.join(''))) return words.join('');
  if (words.length === 1) return Array.from(words[0]).slice(0, 2).join('').toUpperCase();
  return (words[0].charAt(0) + words[words.length - 1].charAt(0)).toUpperCase();
}

const styles = css`
  :host {
    --we-avatar-host-display: inline-flex;
    --we-avatar-width: var(--we-avatar-size);
    --we-avatar-height: var(--we-avatar-size);
    --we-avatar-size: var(--we-avatar-size-md);
    --we-avatar-border: none;
    /* The disc's fill and letters are instance defaults (see getInstanceProps), not set here: a
       variable set on the host outranks the theme's components.avatar fill and text. */
    /* How thick a ring and an edge are, by size — see ringColor. Thinner small, since 2px is a fifth
       of the radius of a 20px face. Overridable per avatar with ringWidth, or by a theme. */
    --we-avatar-ring-width: 2px;
    --we-avatar-edge-width: 2px;
  }
  :host([size='xxs']),
  :host([size='xs']) {
    --we-avatar-ring-width: 1.5px;
    --we-avatar-edge-width: 1.5px;
  }
  /* The disc exists for the identicon/initials/icon fallbacks; a picture covers it
     entirely, so it is dropped when there is one. Keyed off the marker attribute rather
     than the image property itself — see the note there for why it is not reflected. */
  :host([has-image]) {
    --we-avatar-bg: transparent;
  }
  /*
    There is no "selected" ring and no "online" dot here any more.

    Both were single-purpose decorations with a fixed colour and a fixed position, neither of them
    ever set by anything — and being unused was the smaller problem. "selected" wrote the same
    --we-avatar-box-shadow the ring prop writes inline, so any caller passing a ring silently
    overrode it; "online" claimed the bottom-right corner, which is where a status badge goes, so
    the rail's live-call mark had to be built as a wrapper around the avatar to avoid reading as
    "online". A baked-in decoration nobody used was shaping the design of the one people did.

    What replaces them: a tone through ringColor, drawn inside the face (see the ::after rule),
    and badgedAvatar in the schema kit for a corner mark. Both are open vocabularies, so the next
    kind of badge needs no change here.
  */
  :host([size='xxs']) {
    --we-avatar-size: var(--we-avatar-size-xxs);
  }
  :host([size='xs']) {
    --we-avatar-size: var(--we-avatar-size-xs);
  }
  :host([size='sm']) {
    --we-avatar-size: var(--we-avatar-size-sm);
  }
  :host([size='md']) {
    --we-avatar-size: var(--we-avatar-size-md);
  }
  :host([size='lg']) {
    --we-avatar-size: var(--we-avatar-size-lg);
  }
  :host([size='xl']) {
    --we-avatar-size: var(--we-avatar-size-xl);
  }
  :host([size='xxl']) {
    --we-avatar-size: var(--we-avatar-size-xxl);
  }
  /*
    A shape of its own, set as the avatar-radius variable on this face alone, for an avatar that stands for a different kind of thing than the people the
    theme's avatar shape is chosen for. 'tile' is a space's: a rounded square whose corner is in
    proportion to the face, so an 18px chip and a 42px rail tile are the same shape at two sizes.
    'circle' keeps a person round whatever the theme chose. Unset, the theme decides. A theme sets the
    tile's own corner as the avatar's tile variant (components.avatar.variants.tile.radius), else
    its tiles' corner (tileRadius, the tile family) — the one the rail's icon tiles take too.
  */
  :host([shape='tile']) {
    --we-theme-avatar-radius: var(--we-theme-avatar--tile-radius, var(--we-theme-tile-radius, 30%));
  }
  :host([shape='circle']) {
    --we-theme-avatar-radius: 50%;
  }
  /* A vivid fill is a gradient, so it paints as a background image over the disc's colour. */
  [part='base'] {
    background-image: var(--we-avatar-bg-image, none);
  }
  [part='base'] {
    position: relative;
    align-items: center;
    justify-content: center;
    padding: 0;
    /* So the letters can ask how wide the face is: see the second letter, below. */
    container-type: inline-size;
  }

  /*
    The ring, inside the avatar's own box and above its picture.

    Inside, so an avatar is the size it says whether or not it is ringed: a ring drawn outside made a
    24px face look 28px beside a 24px button, made ringed and unringed faces in one row look like two
    sizes, and reached into whatever sat next to it. Above the picture, because an inset shadow on
    [part=base] itself paints beneath its content and the image would cover it. radius: inherit, so
    it follows the theme's avatar shape — a circle, a rounded square, a square. Inside the edge, which
    is the face's border: an absolute box fills its parent's padding box.
  */
  [part='base']::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    pointer-events: none;
    box-shadow: var(--we-avatar-inner-rings, none);
  }

  svg {
    width: calc(var(--we-avatar-size) - 30%);
    height: calc(var(--we-avatar-size) - 30%);
  }

  [part='icon'] {
    --we-icon-size: calc(var(--we-avatar-size) * 0.6);
  }

  /* inherit, not a second 50%: the host's radius is themeable (--we-theme-avatar-radius) and a
     hardcoded circle here would win for exactly the avatars that have a picture — so a theme asking
     for rounded-square avatars got squares everywhere except where it mattered most. */
  [part='img'] {
    width: 100%;
    height: 100%;
    border-radius: inherit;
    object-fit: cover;
  }

  /*
    Sized from the avatar, not from whatever it is sitting in.

    This set no font-size at all, so the letters inherited one — and in the sidebar the avatar sits
    inside a we-button at size lg, whose font-size is 20px, in a 32px disc. Measured at that size: a
    single letter takes 46% of the disc and reads fine, a pair takes 81% and looks squashed, and the
    widest pair takes 119% — wider than the circle containing it. Which is why only the two-letter
    spaces showed it, and why nobody had noticed the one-letter ones were oversized too.

    0.4 is chosen against the worst case rather than the common one: the widest pair lands at 76% of
    the disc. The icon branch above already scales this way at 0.6 — a glyph is one mark and can
    afford to fill more than two letters can.

    A lone letter takes the larger size, and that is an *optical* correction rather than a geometric
    one. One ratio gives "D" and "DT" the same cap height, so the single letter has half the mass in
    the same circle and reads as undersized — which is exactly how it looked. Sizing it up to 0.5
    lifts its cap height to 36% of the disc against the pair's 29%, so the two weigh the same
    without the single one starting to dominate, which is where 0.55 lands.

    line-height so the box is the letters and nothing more; the disc centres it.
  */
  [part='initials'] {
    font-size: var(--we-avatar-sized-font-size, var(--we-theme-avatar-font-size, calc(var(--we-avatar-size) * 0.4)));
    line-height: 1;
    font-weight: var(--we-avatar-sized-font-weight, var(--we-theme-avatar-font-weight, 600));
    text-transform: uppercase;
  }

  [part='initials'][data-single] {
    font-size: var(--we-avatar-sized-font-size, var(--we-theme-avatar-font-size, calc(var(--we-avatar-size) * 0.5)));
  }

  /*
    A face too small for two letters to be read draws one: under 24px across, the second letter of
    two-letter initials is left off, as a small face in a stack or a row's end carries only its first.
  */
  @container (max-width: 23.98px) {
    [part='second'] {
      display: none;
    }
  }

  /*
    A tile is a mark rather than a face, and carries its letters smaller: about 0.29 of the side
    reads as a label on a coloured square, where the disc's 0.4 reads as a person's initials. One
    proportion, so an 18px chip and a 64px header tile are the same mark at two sizes.
  */
  :host([shape='tile']) [part='initials'],
  :host([shape='tile']) [part='initials'][data-single] {
    font-size: var(--we-avatar-sized-font-size, var(--we-theme-avatar-font-size, calc(var(--we-avatar-size) * 0.29)));
  }
`;

@customElement('we-avatar')
export default class Avatar extends LayoutVisualElement {
  static styles = [sharedStyles, styles];

  static getDefaultProps(): Partial<DesignSystemProps> {
    return DEFAULT_PROPS;
  }

  /**
   * Deliberately not reflected, unlike every other string property here.
   *
   * A WE profile picture is a base64 data URI rather than a URL, and an uncapped one runs to
   * hundreds of kilobytes. Reflecting it writes that whole string into the DOM as an attribute:
   * held twice per avatar, re-written on every update, and serialized into anything that reads
   * `outerHTML`. It also stalls the element inspector for seconds on a single avatar, which is how
   * it was found. `we-image` leaves `src` unreflected for the same reason.
   *
   * CSS still needs to know whether there is a picture, so `willUpdate` maintains a `has-image`
   * marker attribute — one bit instead of the payload.
   */
  @property({ type: String }) image = '';
  @property({ type: String, reflect: true }) hash = '';
  /** Initials as written (`'AB'`), or a name to take them from (`'Ada Lovelace'` draws AL). */
  @property({ type: String, reflect: true }) initials = '';
  @property({ type: String }) icon = '';
  /** A name (`xxs`…`xxl`, `md` 40px), a step of the size scale (`850`, 34px: 100 is 4px) or a CSS length. */
  @property({ type: String, reflect: true }) size?: SizeValue;
  @property({ type: Boolean, reflect: true }) clickable = false;
  /**
   * A ring inside the avatar's edge — a tone (`primary`, `success`, `warning`, `danger`, `neutral`)
   * or any CSS colour. Empty for none.
   *
   * Not the generic `ring` design-system prop, which buttons and fields use for focus and which
   * paints *outside* the box. An avatar's ring is a mark on the face, so it is drawn inside it, and
   * the face stays the size it says.
   */
  @property({ type: String }) ringColor = '';
  /** How thick that ring is — a CSS length or a border-width step (`'200'`). Empty for the size's own default. */
  @property({ type: String }) ringWidth = '';
  /**
   * A thin band just inside the edge, in the colour behind the avatar — how faces that overlap stay
   * apart. `AvatarStack` sets it; a face on its own has no use for one.
   */
  @property({ type: String }) edgeColor = '';
  /**
   * How thick that band is — a CSS length or a border-width step (`'300'`, 3px). Empty for the size's
   * own default (2px, 1.5px small).
   */
  @property({ type: String }) edgeWidth = '';
  /**
   * `tile` (a rounded square in proportion to the face, for a space) or `circle` (for a person,
   * whatever shape the theme gives avatars). Empty for the theme's own avatar shape.
   */
  @property({ type: String, reflect: true }) shape: '' | 'tile' | 'circle' = '';
  /**
   * `vivid`: a strong generated fill with white letters, for a mark to be seen at a glance (a
   * space's tile). Empty for the tinted disc a person's letters sit on. Drawn under letters, and
   * under the glyph of a tile given a `hue` and nothing else to draw (a space not named yet).
   */
  @property({ type: String, reflect: true }) fill: '' | 'vivid' = '';
  /**
   * A hue, in degrees, for the generated fill instead of the one `hash` (or the letters) give: what a
   * thing chose for itself, as a space's `hue`. Unset, or not a number, the seed's own hue.
   */
  @property({ type: Number }) hue?: number;
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  // Before render rather than after, so the disc is already gone on the frame the picture first
  // paints — set in `updated` it would flash behind a transparent-edged image on mount.
  willUpdate(props: Map<string, unknown>) {
    super.willUpdate(props);
    this.toggleAttribute('has-image', !!this.image);
  }

  updated(props: Map<string, unknown>) {
    super.updated(props);

    // A numeric step or a CSS length, inline; a name, the sheet's.
    if (props.has('size')) applySizeLength(this, '--we-avatar-size', this.size, AVATAR_SIZE_ALIASES);
  }

  private get derivedInitials(): string {
    return initialsOf(this.initials);
  }

  /*
    A picture, else letters, else a generated pattern, else a glyph.

    Initials outrank `hash`, and the order is the whole design rather than a preference. `hash` used
    to win, which made `initials` unreachable on any element that set both — so a space passing its
    name as both showed generated art while the *same space* showed its letters everywhere else in
    the app, and nothing said why.

    What `hash` means here is "the stable thing this is", not "draw a pattern". It is the seed for
    the generated colour under the letters, and it draws the pattern only when there are no letters
    to draw — which is exactly the case the identicon exists for: an agent whose profile has not
    arrived has an empty `initials` and falls through, so two unresolved peers stay distinguishable
    instead of being two identical blank discs. Name arrives, letters take over.
  */
  private renderContent() {
    if (this.image) return html`<img part="img" .src=${this.image} />`;
    if (this.derivedInitials)
      return html`<span part="initials" ?data-single=${this.derivedInitials.length === 1}
        >${firstLetter(this.derivedInitials)}<span part="second"
          >${this.derivedInitials.slice(firstLetter(this.derivedInitials).length)}</span
        ></span
      >`;
    if (this.hash) return unsafeSVG(toSvg(this.hash, 100));
    // A hued tile given no glyph is its colour alone: a space being made, before it has a name, is
    // not a person, so the stand-in for a missing person's face is not its to draw.
    if (this.vividGlyph && !this.icon) return nothing;
    return html`<we-icon part="icon" name=${this.icon || 'user'}></we-icon>`;
  }

  /**
   * The vivid fill, when there are letters to sit on it, or a hued tile's glyph (`vividGlyph`).
   *
   * Seeded from `hash` where there is one and from the initials otherwise, so a caller that can
   * offer a stable id gets a colour that survives a rename, and one that cannot still gets a
   * colour rather than the flat grey every avatar shared before. A `hue` outranks the seed's.
   *
   * Nothing when a picture is showing: an image covers the disc, and tinting behind it would only
   * show through a transparent PNG as a colour nobody chose.
   */
  private initialsFill(): Record<string, string> {
    if (this.image || this.fill !== 'vivid' || !(this.derivedInitials || this.vividGlyph)) return {};
    const { bg, fg } = seededVivid(this.hash || this.initials, this.hue);
    return { '--we-avatar-bg-image': bg, color: fg };
  }

  /*
    A vivid tile with no letters and no pattern to draw, only a glyph, still wears its fill when it
    was given a hue: a space being made has a hue before it has a name or an id. Only then, so a tile
    given nothing to colour it by stays the plain disc it always was.
  */
  private get vividGlyph(): boolean {
    return this.fill === 'vivid' && !this.derivedInitials && !this.hash && Number.isFinite(this.hue);
  }

  /*
    The disc's fill and its letters' colour, as instance defaults: a theme's components.avatar fill
    and text rank above them, and a caller's own bg and color above that. The generated colour under
    a person's letters is the default when the theme says nothing; the sunken surface otherwise, and
    nothing at all behind a picture.
  */
  override getInstanceProps() {
    const ctor = this.constructor as typeof Avatar & { __dsLayers: readonly DSLayer[] };
    const usedProps = filterProps(this as unknown as Record<string, unknown>, getKeysForLayers([...ctor.__dsLayers]));
    let look: Partial<DesignSystemProps> = { bg: 'surface-sunken', color: 'text' };
    if (this.image) look = { bg: 'transparent', color: 'text' };
    else if (this.derivedInitials && this.fill !== 'vivid') {
      const { bg, fg } = seededFill(this.hash || this.initials, this.hue);
      look = { bg, color: fg };
    }
    return mergeProps(usedProps, mergeProps(look, DEFAULT_PROPS)) as Partial<DesignSystemProps>;
  }

  render() {
    // The caller's own `styles` last, so a call site that names a background still wins over the
    // generated one.
    const rings = avatarInnerRings({ ringColor: this.ringColor, ringWidth: this.ringWidth });
    const inline = {
      ...this.initialsFill(),
      ...(rings ? { '--we-avatar-inner-rings': rings } : {}),
      ...avatarEdge({ edgeColor: this.edgeColor, edgeWidth: this.edgeWidth }),
      ...(this.styles || {}),
    };
    return this.clickable
      ? html` <button part="base" style=${styleMap(inline)}>${this.renderContent()}</button> `
      : html` <div part="base" style=${styleMap(inline)}>${this.renderContent()}</div> `;
  }
}
