/**
 * What the theme editor offers: the option lists, the presets, the role groups and the contrast pairs.
 *
 * Shared by the side panel (`ThemePanel`) and the full-screen studio (`ThemeStudio`), so the two offer
 * the same choices and a change to one reaches both.
 */
import type { ContrastLevel } from '@we/design-utils';
import type { ThemeOverrides, ThemeRole } from '@we/schema-shared';
import type { SurfaceImageRole, TypeRole } from '@we/tokens';

// ─── Option lists ────────────────────────────────────────────────────────────

export const BASE_THEME_OPTIONS = [
  { value: '', label: 'None' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'black', label: 'Black' },
  { value: 'retro', label: 'Retro' },
  { value: 'cyberpunk', label: 'Cyberpunk' },
];

export const FONT_OPTIONS = [
  { value: 'default', label: 'DM Sans' },
  { value: "'Mozilla Text', serif", label: 'Mozilla Text' },
  { value: "'Boldonse', serif", label: 'Boldonse' },
];

/**
 * "Match body" rather than "Default": unset here does not mean a particular face, it means the
 * heading takes whatever the body font is — including a change made on the row above.
 */
export const HEADING_FONT_OPTIONS = [
  { value: 'match', label: 'Match body' },
  { value: "'DM Sans', sans-serif", label: 'DM Sans' },
  { value: "'Mozilla Text', serif", label: 'Mozilla Text' },
  { value: "'Boldonse', serif", label: 'Boldonse' },
];

export const MONO_FONT_OPTIONS = [
  { value: 'system', label: 'System mono' },
  { value: "'Courier New', monospace", label: 'Courier' },
  { value: "ui-monospace, 'Cascadia Code', monospace", label: 'Cascadia' },
];

export const LETTER_SPACING_OPTIONS = [
  { value: '-0.02em', label: 'Tight' },
  { value: 'default', label: 'Default' },
  { value: '0.04em', label: 'Airy' },
  { value: '0.08em', label: 'Wide' },
];

export const LINE_HEIGHT_OPTIONS = [
  { value: 'default', label: 'Default' },
  { value: '1.5', label: 'Comfortable' },
  { value: '1.625', label: 'Relaxed' },
  { value: '2', label: 'Loose' },
];

export const FONT_SCALE_PRESETS = {
  sm: 0.875,
  default: undefined,
  lg: 1.125,
  xl: 1.25,
} as const;

export type FontScalePreset = keyof typeof FONT_SCALE_PRESETS;

export const RADIUS_OPTIONS = [
  { value: '', label: 'Default' },
  { value: '0', label: 'None' },
  { value: 'var(--we-radius-100)', label: 'XS' },
  { value: 'var(--we-radius-200)', label: 'SM' },
  { value: 'var(--we-radius-300)', label: 'MD' },
  { value: 'var(--we-radius-400)', label: 'LG' },
  { value: 'var(--we-radius-600)', label: 'XL' },
  { value: 'var(--we-radius-pill)', label: 'Pill' },
];

/**
 * Avatars get Circle as well, and only avatars do.
 *
 * `full` is `50%` — a percentage, resolved per-axis — so it is a circle on a square box and an
 * ellipse on anything else. Avatars are square by construction; controls, surfaces and inputs are
 * not, which is why the option is absent from the shared list rather than filtered out of it.
 */
export const AVATAR_RADIUS_OPTIONS = [...RADIUS_OPTIONS, { value: 'var(--we-radius-full)', label: 'Circle' }];

/**
 * A tile's corner, as a proportion of its side: a tile is square and drawn at many sizes, and only a
 * proportion keeps a chip and a rail tile the same shape.
 */
export const TILE_RADIUS_OPTIONS = [
  { value: '', label: 'Default' },
  { value: '0', label: 'Sharp' },
  { value: '15%', label: 'Soft' },
  { value: '30%', label: 'Rounded' },
  { value: '50%', label: 'Circle' },
];

/**
 * Stroke weight, as the three answers anybody actually wants.
 *
 * A free length would be more expressive and worse: the interesting decisions here are hairline,
 * standard and heavy, and offering a number invites 1.5px, which renders as a smeared 2px on a
 * non-integer device pixel ratio.
 */
export const BORDER_WIDTH_OPTIONS = [
  { value: '', label: 'Default' },
  { value: '1px', label: 'Hairline' },
  { value: '2px', label: 'Medium' },
  { value: '3px', label: 'Heavy' },
];

export const RING_WIDTH_OPTIONS = [
  { value: '', label: 'Default' },
  { value: '1px', label: 'Thin' },
  { value: '2px', label: 'Medium' },
  { value: '4px', label: 'Thick' },
];

export const DISABLED_OPACITY_OPTIONS = [
  { value: '', label: 'Default' },
  { value: '0.7', label: 'Subtle' },
  { value: '0.5', label: 'Standard' },
  { value: '0.3', label: 'Strong' },
];

export type ComponentOverride = NonNullable<ThemeOverrides['components']>[string];
export type TypeStyle = NonNullable<NonNullable<ThemeOverrides['typeStyles']>[TypeRole]>;

export const WEIGHT_OPTIONS = [
  { value: '', label: 'Default' },
  { value: '300', label: 'Light' },
  { value: '400', label: 'Regular' },
  { value: '500', label: 'Medium' },
  { value: '600', label: 'Semibold' },
  { value: '700', label: 'Bold' },
  { value: '800', label: 'Heavy' },
];

/** A type role's size, as the font-size scale's steps. Not offered for headings, which are a scale. */
export const SIZE_OPTIONS = [
  { value: '', label: 'Default' },
  { value: '100', label: '12' },
  { value: '200', label: '14' },
  { value: '300', label: '16' },
  { value: '400', label: '18' },
  { value: '500', label: '20' },
];

export const TRACKING_OPTIONS = [
  { value: '', label: 'Default' },
  { value: 'tight', label: 'Tight' },
  { value: 'normal', label: 'Normal' },
  { value: 'wide', label: 'Wide' },
  { value: 'wider', label: 'Wider' },
];

export const CASE_OPTIONS = [
  { value: '', label: 'Default' },
  { value: 'none', label: 'As written' },
  { value: 'uppercase', label: 'Capitals' },
];

export const SLANT_OPTIONS = [
  { value: '', label: 'Default' },
  { value: 'normal', label: 'Upright' },
  { value: 'italic', label: 'Italic' },
];

/** The foregrounds a type role or a component's words can take — roles, so contrast is measured. */
export const TEXT_ROLE_OPTIONS = [
  { value: '', label: 'Default' },
  { value: 'text', label: 'Text' },
  { value: 'text-muted', label: 'Muted' },
  { value: 'text-faint', label: 'Faint' },
  { value: 'accent-text', label: 'Accent' },
];

/** Fills a component can be set apart with — roles only, for the reason above. */
export const FILL_ROLE_OPTIONS = [
  { value: '', label: 'Default' },
  { value: 'surface', label: 'Surface' },
  { value: 'surface-raised', label: 'Raised' },
  { value: 'surface-sunken', label: 'Sunken' },
  { value: 'control-surface', label: 'Control' },
  { value: 'accent', label: 'Accent' },
  { value: 'accent-soft', label: 'Accent soft' },
];

export const BORDER_ROLE_OPTIONS = [
  { value: '', label: 'Default' },
  { value: 'border', label: 'Border' },
  { value: 'border-strong', label: 'Strong' },
  { value: 'accent-border', label: 'Accent' },
];

export const SHADOW_OPTIONS = [
  { value: '', label: 'Default' },
  { value: 'none', label: 'None' },
  { value: 'xs', label: 'Hairline' },
  { value: 'sm', label: 'Small' },
  { value: 'md', label: 'Medium' },
  { value: 'lg', label: 'Large' },
  { value: 'xl', label: 'Extra large' },
  { value: 'xxl', label: 'Deepest' },
  { value: 'left', label: 'Cast left' },
  { value: 'right', label: 'Cast right' },
  { value: 'top', label: 'Cast up' },
  { value: 'bottom', label: 'Cast down' },
  { value: 'glow', label: 'Glow' },
];

export const STATE_DURATION_OPTIONS = [
  { value: '', label: 'Default' },
  { value: '0ms', label: 'Instant' },
  { value: '80ms', label: 'Quick' },
  { value: '150ms', label: 'Easy' },
];

/** The kinds of text a theme styles, in the order a reader meets them. */
export const TYPE_ROLE_LABELS: Record<TypeRole, string> = {
  heading: 'Heading',
  body: 'Body',
  label: 'Label',
  control: 'Control',
  badge: 'Badge',
  overline: 'Overline',
  eyebrow: 'Eyebrow',
  caption: 'Caption',
  footnote: 'Footnote',
  title: 'Title',
  code: 'Code',
};

/** The surfaces a theme can lay an image over — see SURFACE_IMAGE_ROLES in @we/tokens. */
export const SURFACE_IMAGE_LABELS: Record<SurfaceImageRole, string> = {
  chrome: 'Chrome',
  page: 'Page',
  surface: 'Surfaces',
  surfaceRaised: 'Raised',
  surfaceSunken: 'Sunken',
};

/**
 * Components a theme can set apart here, by the name a theme's `components` addresses them by — the
 * ones whose look themes most often want to change. Any registered component's name works in the
 * theme's JSON; this list is what the panel offers, not what the system accepts.
 */
export const COMPONENT_NAMES = [
  'alert',
  'avatar',
  'badge',
  'button',
  'card',
  'checkbox',
  'input',
  'menu',
  'menu-item',
  'modal',
  'select',
  'switch',
  'tab',
  'tag',
  'text',
  'textarea',
  'tooltip',
];

export const SPACING_SCALE_OPTIONS = [
  { value: '', label: 'Default' },
  { value: '0.85', label: 'Compact' },
  { value: '1.15', label: 'Roomy' },
  { value: '1.3', label: 'Spacious' },
];

export const SPACING_OPTIONS = [
  { value: '', label: 'Default' },
  { value: 'var(--we-space-100)', label: 'XS' },
  { value: 'var(--we-space-200)', label: 'SM' },
  { value: 'var(--we-space-300)', label: 'MD' },
  { value: 'var(--we-space-400)', label: 'LG' },
  { value: 'var(--we-space-500)', label: 'XL' },
  { value: 'var(--we-space-600)', label: 'XXL' },
  { value: 'var(--we-space-900)', label: 'XXXL' },
];

/**
 * Input padding is a full shorthand, not a single token: textarea shares this group and has no
 * fixed height to supply the vertical from, so a one-value option would either crush its text
 * against the top edge or push a fixed-height input's content out of its box.
 */
export const INPUT_SPACING_OPTIONS = [
  { value: '', label: 'Default' },
  { value: 'var(--we-space-100) var(--we-space-200)', label: 'Compact' },
  { value: 'var(--we-space-200) var(--we-space-400)', label: 'Comfortable' },
  { value: 'var(--we-space-300) var(--we-space-500)', label: 'Spacious' },
];

/**
 * Every semantic role, grouped the way somebody designing a theme thinks about them.
 *
 * Roles are the difference between a theme that recolours and a theme that is designed: the
 * lightness scale steps evenly, so no combination of hue, saturation, polarity and range can
 * say "raised surfaces are lighter than the page by 6 but the rail is darker by 3.5". Both built-in
 * reference themes (channels, timeline) reach for roles to express exactly that, and until now the
 * only way for anyone else to do it was hand-writing the theme's CSS.
 */
export const ROLE_GROUPS: { label: string; hint: string; roles: { role: ThemeRole; label: string; hint: string }[] }[] =
  [
    {
      label: 'Lists and selection',
      hint: 'Where the pointer is and what has been chosen, for every list, menu, tree, calendar and tab strip at once.',
      roles: [
        { role: 'itemHover', label: 'Hover', hint: 'A row or a cell under the pointer.' },
        { role: 'selected', label: 'Selected', hint: 'The chosen item — a menu entry, a tab, a day, a page.' },
        { role: 'onSelected', label: 'On selected', hint: 'The words on the chosen item.' },
        {
          role: 'checked',
          label: 'Checked',
          hint: 'A row ticked for a bulk action, beside the one chosen. The selected colour unless set.',
        },
        { role: 'onChecked', label: 'On checked', hint: 'The words on a checked row.' },
        { role: 'textSelection', label: 'Text selection', hint: 'Text somebody has selected with the pointer.' },
        { role: 'textSelectionText', label: 'Selected text', hint: "Selected text's own colour, unless set." },
        { role: 'caret', label: 'Text cursor', hint: 'The cursor in a field. The text colour unless set.' },
        {
          role: 'placeholder',
          label: 'Placeholder',
          hint: 'The words in an empty field that say what goes there. The faint text unless set.',
        },
      ],
    },
    {
      label: 'Surfaces',
      hint: 'How far a thing sits from the page. Ordered here the way they stack.',
      roles: [
        // First because it is the bottom of the stack and the one the rest is measured from — the
        // group is ordered the way things sit, and everything here sits on the app's own ground.
        {
          role: 'chrome',
          label: 'Chrome',
          hint: "The app's own furniture — the sidebar, the module rail, a docked panel's frame, and the app's own screens. How dark the app is; everything else is measured from it.",
        },
        {
          role: 'page',
          label: 'Page',
          hint: "The plane a space's content sits on, a step above the chrome framing it. Set it to the chrome to have them match.",
        },
        {
          role: 'surfaceSunken',
          label: 'Sunken',
          hint: 'A well recessed into a surface — an inset box, a code block, an input trough.',
        },
        {
          role: 'surface',
          label: 'Surface',
          hint: 'A card, panel or sheet sitting on the page. Most content sits on this.',
        },
        {
          role: 'surfaceRaised',
          label: 'Raised',
          hint: 'Something floating above the page — a popover, a menu, a docked rail, a floating bar.',
        },
      ],
    },
    {
      label: 'Interaction',
      hint: 'Feedback under the pointer. These are states, not places — they apply to rows, tabs, menu items and buttons alike.',
      roles: [
        { role: 'surfaceHover', label: 'Hover', hint: 'The tint a row or a ghost button takes under the pointer.' },
        { role: 'surfaceActive', label: 'Pressed', hint: 'The tint while it is actually being pressed.' },
        {
          role: 'controlSurface',
          label: 'Control fill',
          hint: 'The filled neutral of a control — a slider or switch track, a progress trough, a scrollbar thumb, a secondary button.',
        },
        { role: 'focus', label: 'Focus ring', hint: 'The ring around whatever the keyboard is on.' },
      ],
    },
    {
      label: 'Text',
      hint: 'Three levels of emphasis, plus the one that sits on a dark surface.',
      roles: [
        {
          role: 'text',
          label: 'Text',
          hint: 'Body copy and headings. Most text in the app inherits this without asking.',
        },
        { role: 'textMuted', label: 'Muted', hint: 'Secondary text — captions, labels, metadata, timestamps.' },
        { role: 'textFaint', label: 'Faint', hint: 'Tertiary text — placeholders, disabled labels, decorative icons.' },
        {
          role: 'onInverse',
          label: 'On inverse',
          hint: 'Text on the inverse surface — a tooltip. Holds its lightness in both light and dark.',
        },
        {
          role: 'onInverseMuted',
          label: 'Muted on inverse',
          hint: 'Secondary text on the inverse surface — a note in a dark band. On inverse, a step quieter.',
        },
      ],
    },
    {
      label: 'Accent',
      hint: 'Your brand colour, in the four jobs it has to do.',
      roles: [
        { role: 'accent', label: 'Accent fill', hint: 'A filled accent — a solid button, a selected disc.' },
        { role: 'accentHover', label: 'Fill hover', hint: 'That fill under the pointer.' },
        { role: 'accentActive', label: 'Fill pressed', hint: 'That fill while pressed.' },
        { role: 'onAccent', label: 'On accent', hint: 'Text and icons placed ON an accent fill. Usually near-white.' },
        {
          role: 'accentText',
          label: 'Accent text',
          hint: 'The accent used AS text — a coloured heading or icon on an ordinary surface, where the fill colour is often too light to read.',
        },
        {
          role: 'accentSoft',
          label: 'Accent soft',
          hint: 'An accent-tinted fill — a selected row, a subtle highlight.',
        },
      ],
    },
    {
      label: 'Lines',
      hint: 'Borders and dividers.',
      roles: [
        { role: 'border', label: 'Border', hint: 'Default borders and hairlines.' },
        {
          role: 'borderStrong',
          label: 'Strong border',
          hint: 'Emphasised separation, and the outline a control takes on hover.',
        },
        {
          role: 'divider',
          label: 'Divider',
          hint: 'A rule between things: a divider, a heading rule. The border unless set.',
        },
        { role: 'fieldBorder', label: 'Field edge', hint: "The outline of an input, a select, a picker's trigger." },
        { role: 'fieldBorderHover', label: 'Field edge, hover', hint: 'The same, under the pointer.' },
        {
          role: 'fieldInverseBorder',
          label: 'Field edge on inverse',
          hint: 'The outline of a field inside an inverse surface. The field edge unless set.',
        },
      ],
    },
    {
      label: 'Status',
      hint: 'Each status has a foreground and a tint. The foreground is the message; the tint is the panel behind it.',
      roles: [
        { role: 'dangerText', label: 'Danger', hint: 'Error text, a destructive icon, a failed state.' },
        { role: 'dangerSoft', label: 'Danger tint', hint: 'The panel behind danger content.' },
        { role: 'successText', label: 'Success', hint: 'A confirmation, a connected tick.' },
        { role: 'successSoft', label: 'Success tint', hint: 'The panel behind success content.' },
        { role: 'warningText', label: 'Warning', hint: 'A caution, something needing attention.' },
        { role: 'warningSoft', label: 'Warning tint', hint: 'The panel behind warning content.' },
      ],
    },
    {
      label: 'Depth & inversion',
      hint: 'The things that do not simply follow the light/dark ramp.',
      roles: [
        {
          role: 'surfaceInverse',
          label: 'Inverse surface',
          hint: 'A surface deliberately opposite to the page — a tooltip. Measured from the page, so it stays clear of it in a dark theme too.',
        },
        {
          role: 'fieldInverse',
          label: 'Field on inverse',
          hint: "A field inside an inverse surface — a dark band's email box. The field unless set.",
        },
        {
          role: 'overlay',
          label: 'Scrim',
          hint: 'The dimming behind a modal or drawer. Carries its own transparency.',
        },
        {
          role: 'shadowColor',
          label: 'Shadow',
          hint: 'The colour shadows are built from. Tint it to match a coloured theme.',
        },
      ],
    },
  ];

/**
 * The pairs the vocabulary already declares, and what each has to clear.
 *
 * This is the check nothing was doing: you could pin `text` to the same colour as `surface` and the
 * editor would smile at you. It is possible here *only* because the roles name their pairings —
 * `onAccent` is defined as the thing that sits on `accent`, `dangerText` as the message on
 * `dangerSoft` — so the foreground and the background of each test are known rather than guessed
 * at by walking the DOM.
 *
 * `ui` pairs are the 3:1 ones: a border or a focus ring is not text, and holding it to 4.5 would
 * fail every reasonable design. `large` is for text that is always rendered big.
 */
/**
 * A measurement rendered so it can never read as passing.
 *
 * `toFixed` rounds, and every one of these numbers is printed *because it fell short* — so a
 * `dangerText` at Lc 59.6 printed "Lc 60, needs Lc 60", which reads as a warning about a pair that
 * is fine. Truncating instead means the number shown is never above the true one, so a reported
 * failure always looks like one.
 *
 * Only correct for values known to be non-negative, which these are: `apcaContrast` returns an
 * absolute Lc and a contrast ratio starts at 1.
 */
export function shortfall(value: number, decimals = 0): string {
  const scale = 10 ** decimals;
  return (Math.floor(value * scale) / scale).toFixed(decimals);
}

export const CONTRAST_PAIRS: { fg: ThemeRole; bg: ThemeRole; level: ContrastLevel; what: string }[] = [
  { fg: 'text', bg: 'page', level: 'body', what: 'Body text on the page' },
  { fg: 'text', bg: 'surface', level: 'body', what: 'Body text on a card' },
  { fg: 'text', bg: 'surfaceSunken', level: 'body', what: 'Body text in a well' },
  { fg: 'textMuted', bg: 'surface', level: 'body', what: 'Muted text on a card' },
  { fg: 'textFaint', bg: 'surface', level: 'large', what: 'Faint text on a card' },
  { fg: 'onAccent', bg: 'accent', level: 'body', what: 'Label on a primary button' },
  { fg: 'onAccent', bg: 'accentHover', level: 'body', what: 'Label on a hovered primary button' },
  { fg: 'accentText', bg: 'surface', level: 'body', what: 'Accent text on a card' },
  { fg: 'accentText', bg: 'accentSoft', level: 'body', what: 'Accent text on its own tint' },
  { fg: 'onInverse', bg: 'surfaceInverse', level: 'body', what: 'Tooltip text' },
  { fg: 'onInverseMuted', bg: 'surfaceInverse', level: 'ui', what: 'Muted text on an inverse surface' },
  { fg: 'onChecked', bg: 'checked', level: 'body', what: 'Words on a checked row' },
  { fg: 'dangerText', bg: 'dangerSoft', level: 'body', what: 'Danger text on its tint' },
  { fg: 'dangerText', bg: 'surface', level: 'body', what: 'Danger text on a card' },
  { fg: 'successText', bg: 'successSoft', level: 'body', what: 'Success text on its tint' },
  { fg: 'warningText', bg: 'warningSoft', level: 'body', what: 'Warning text on its tint' },
  { fg: 'border', bg: 'surface', level: 'ui', what: 'A border against a card' },
  { fg: 'focus', bg: 'page', level: 'ui', what: 'The focus ring on the page' },
];

export const HEIGHT_OPTIONS = [
  { value: '', label: 'Default' },
  { value: '-4px', label: 'Short' },
  { value: '4px', label: 'Tall' },
  { value: '8px', label: 'Taller' },
  { value: '12px', label: 'Tallest' },
];

// ─── Presets ──────────────────────────────────────────────────────────────────

/**
 * Only `sharp` touches `avatarRadius` and `tileRadius`. "Rounded" and "Pill" describe a corner treatment, and an
 * avatar is already as round as a corner gets — squaring it off there would surprise. A sharp theme
 * is the one case where circular avatars actively contradict what the preset says.
 */
export const SHAPE_PRESETS = {
  sharp: { controlRadius: '0', surfaceRadius: '0', inputRadius: '0', avatarRadius: '0', tileRadius: '0' },
  default: {
    controlRadius: undefined,
    surfaceRadius: undefined,
    inputRadius: undefined,
    avatarRadius: undefined,
    tileRadius: undefined,
  },
  rounded: {
    controlRadius: 'var(--we-radius-600)',
    surfaceRadius: 'var(--we-radius-600)',
    inputRadius: 'var(--we-radius-600)',
    avatarRadius: undefined,
    tileRadius: undefined,
  },
  pill: {
    controlRadius: 'var(--we-radius-pill)',
    surfaceRadius: 'var(--we-radius-600)',
    inputRadius: 'var(--we-radius-pill)',
    avatarRadius: undefined,
    tileRadius: undefined,
  },
} as const;

export const SPACING_PRESETS = {
  compact: {
    controlPaddingX: 'var(--we-space-200)',
    controlGap: 'var(--we-space-100)',
    controlHeightOffset: '-4px',
    surfacePadding: 'var(--we-space-300)',
    surfaceGap: 'var(--we-space-200)',
    inputPadding: 'var(--we-space-100) var(--we-space-200)',
  },
  comfortable: {
    controlPaddingX: undefined,
    controlGap: undefined,
    controlHeightOffset: undefined,
    surfacePadding: undefined,
    surfaceGap: undefined,
    inputPadding: undefined,
  },
  spacious: {
    controlPaddingX: 'var(--we-space-600)',
    controlGap: 'var(--we-space-400)',
    controlHeightOffset: '8px',
    surfacePadding: 'var(--we-space-900)',
    surfaceGap: 'var(--we-space-600)',
    inputPadding: 'var(--we-space-300) var(--we-space-500)',
  },
} as const;

export type ShapePreset = keyof typeof SHAPE_PRESETS;
export type SpacingPreset = keyof typeof SPACING_PRESETS;
