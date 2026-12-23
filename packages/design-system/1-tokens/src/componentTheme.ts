/**
 * Type roles, and the keys a theme can set per component.
 *
 * ## Type roles
 *
 * A theme says how *kinds* of text look — headings, body, a field's label, a control's words, a
 * badge, the small capitals above a group — rather than how each component sets its type. Every
 * component that draws one of these reads its role, so "headings in a display face at 300" is one
 * setting that reaches `we-text`'s heading variants, markdown and HTML headings alike.
 *
 * A role holds no defaults of its own. Each component keeps the value it had and reads the role in
 * front of it, so a theme that sets nothing renders exactly as before, and a role a theme does set
 * replaces that value wherever the role is drawn.
 *
 * ## Component overrides
 *
 * The narrow tier: one component, or one component in one variant, set apart from its family. The
 * keys are the ones a family already has — the vocabulary does not grow per component — and each
 * writes one variable a component reads ahead of its family:
 *
 * `--we-theme-<component>-<key>` for every variant, `--we-theme-<component>--<variant>-<key>` for one.
 *
 * The double dash keeps a variant from reading as part of a component's name: `button--soft` cannot
 * collide with a component called `button-soft`.
 */
/** `letterSpacing` → `letter-spacing`. */
const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * The sizes a sized component comes in, as its `size` attribute names them. Here rather than imported
 * from `size.ts`, whose `ComponentSize` is the same five, so this module stays free of the scales.
 */
export const COMPONENT_SIZES = ['xs', 'sm', 'md', 'lg', 'xl'] as const;
export type ComponentSizeName = (typeof COMPONENT_SIZES)[number];

/** The kinds of text a theme can style. */
/*
  `caption` is the small line under or beside a thing (a count, a date, who did it), `title` names a
  card, tile or row, and `code` is text set in the code face. A design states each as its own size
  and weight, and without a role a template could only state them on every node.

  `eyebrow` and `footnote` are the second of a kind, for a design that draws two: an eyebrow is a
  short label in the overline's manner that the design sets apart from it (a sidebar's section names
  beside a table's column heads), a footnote a meta line quieter than the caption (a summary under a
  title, a byline set apart from the dates). Each reads its parent's keys where the theme leaves its
  own unset (`TYPE_ROLE_PARENTS`), so it looks like its parent until a theme says otherwise.
*/
export const TYPE_ROLES = [
  'heading',
  'body',
  'label',
  'control',
  'badge',
  'overline',
  'eyebrow',
  'caption',
  'footnote',
  'title',
  'code',
] as const;
export type TypeRole = (typeof TYPE_ROLES)[number];

/**
 * A type role by name: a built-in one, or one a theme names for itself in its `typeStyles`
 * (`kicker`, `pullQuote`). A theme's own role is written as the built-in ones are, dashed
 * (`--we-type-pull-quote-size`), and a template draws it as `we-text variant: 'pull-quote'` or names
 * it as a component's `type`.
 */
export type TypeRoleName = TypeRole | (string & {});

/**
 * `we-text`'s variants that are not type roles of their own name: its heading scale, `display`, and
 * the two it styles itself. A theme's own type role may not take one, or `we-text` could not tell the
 * two apart.
 */
const TEXT_OWN_VARIANTS = ['display', 'subheading', 'ingress'];

/**
 * Why a theme could not name a type role `name`, or nothing. A name is lower-case words, camelCase or
 * dashed (`kicker`, `pullQuote`, `pull-quote`); not a built-in role, which it would restyle rather
 * than add; not one of `we-text`'s own variants; and not a built-in role and a dash
 * (`heading-xl`, `control-size`), whose variables would be the built-in role's.
 */
export function typeRoleNameProblem(name: string): string | undefined {
  if (!/^[a-z][a-z0-9]*([A-Z][a-z0-9]*|-[a-z][a-z0-9]*)*$/.test(name))
    return 'is no type role name a template could write: lower-case words, camelCase or dashed';
  const dashed = kebab(name);
  if ((TYPE_ROLES as readonly string[]).includes(dashed)) return 'is a built-in type role';
  if (TEXT_OWN_VARIANTS.includes(dashed) || dashed.startsWith('heading')) return "is one of we-text's own variants";
  if (TYPE_ROLES.some((role) => dashed.startsWith(`${role}-`)))
    return 'starts with a built-in type role and a dash, whose variables it would share';
  return undefined;
}

/**
 * The role a role falls back to, key by key, where a theme leaves its own unset: an eyebrow is an
 * overline and a footnote a caption until the theme sets them apart.
 */
export const TYPE_ROLE_PARENTS: Partial<Record<TypeRole, TypeRole>> = { eyebrow: 'overline', footnote: 'caption' };

/**
 * What a type role can set, and the CSS property each becomes.
 *
 * `size` is for the roles drawn at one size — body, label, control, badge, overline. A theme's
 * eyebrows were otherwise sized on every template node that drew one. Headings are a scale rather
 * than a size (`we-text` has four, markdown six), so the heading role takes no size: one value would
 * flatten them.
 */
export const TYPE_ROLE_KEYS = {
  family: 'font-family',
  size: 'font-size',
  weight: 'font-weight',
  letterSpacing: 'letter-spacing',
  lineHeight: 'line-height',
  textTransform: 'text-transform',
  /** A width-axis face's width: `'118%'`. */
  stretch: 'font-stretch',
  /** The slant: `'italic'`, `'oblique'`, or `'normal'` to set a role upright that sits in italic text. */
  fontStyle: 'font-style',
  /** A line on the words: `'line-through'` for a struck former price set as a role of its own. */
  textDecoration: 'text-decoration',
  color: 'color',
} as const;
export type TypeRoleKey = keyof typeof TYPE_ROLE_KEYS;

/** Whether a role takes a key at all: every key but the heading role's size (see TYPE_ROLE_KEYS). */
export const roleTakes = (role: TypeRoleName, key: TypeRoleKey): boolean => !(role === 'heading' && key === 'size');

/**
 * A role's size for one size of the component drawing it: `--we-type-control-size-sm`. A theme states
 * a role's size per component size (`control: { size: { sm: '150', md: '200' } }`) where one size
 * would make every button, small or large, the same.
 */
export const typeRoleSizeVar = (role: TypeRoleName, size: ComponentSizeName): string =>
  `--we-type-${kebab(role)}-size-${size}`;

/**
 * The heading levels a theme can set one by one — `we-text`'s `heading-sm` … `heading-xl`, and
 * `display`, the hero line above them — and the keys it can set per level. A design's headings are a
 * scale, each step its own size, weight, tracking and leading; one value for the role flattened them.
 *
 * Every key a role takes, and `size`, which the heading role does not: a display line set in another
 * face, or in capitals, or in the accent, is a level's as much as its size is.
 */
export const HEADING_LEVELS = ['sm', 'md', 'lg', 'xl', 'display'] as const;
export type HeadingLevel = (typeof HEADING_LEVELS)[number];
export const HEADING_LEVEL_KEYS = [
  'family',
  'size',
  'weight',
  'letterSpacing',
  'lineHeight',
  'textTransform',
  'stretch',
  'fontStyle',
  'textDecoration',
  'color',
] as const satisfies readonly TypeRoleKey[];
export type HeadingLevelKey = (typeof HEADING_LEVEL_KEYS)[number];

/** One key of one heading level: `--we-type-heading-xl-size`. */
export const headingLevelVar = (level: HeadingLevel, key: HeadingLevelKey): string =>
  `--we-type-heading-${level}-${kebab(key)}`;

/** The variable one key of one role writes: `--we-type-heading-weight`. */
export const typeRoleVar = (role: TypeRoleName, key: TypeRoleKey): string => `--we-type-${kebab(role)}-${kebab(key)}`;

/**
 * One key of a role as a component reads it, ahead of `fallback`: `var(--we-type-label-size, 12px)`,
 * and for a role with a parent the parent's key between the two
 * (`var(--we-type-footnote-size, var(--we-type-caption-size, 12px))`), so an eyebrow is the overline
 * wherever its own key is unset, whether or not the theme writer stated the link.
 */
export function typeRoleRead(role: TypeRoleName, key: TypeRoleKey, fallback?: string): string {
  const parent = TYPE_ROLE_PARENTS[role as TypeRole];
  const behind = parent ? `var(${typeRoleVar(parent, key)}${fallback ? `, ${fallback}` : ''})` : fallback;
  return `var(${typeRoleVar(role, key)}${behind ? `, ${behind}` : ''})`;
}

/**
 * The keys a theme can set on one component, each the same word a family uses.
 *
 * `type` names a type role; `fill`, `text` and `border` name colour roles. The geometry keys take a
 * length or a token, as the family settings do; `height` is a fixed-height component's (a button's,
 * a badge's), most useful per size, and `minWidth` the least it is wide (a badge's floor, its height
 * unless set). `paddingX` is the inset at a component's start and end where its start is worked out
 * from something else as well (a tree row's, which adds the indent). `iconSize` is the glyph a component draws beside its words (a
 * field's magnifier), as a length or a size token, and `icon` the colour role it is drawn in (a tree
 * row's glyph, fainter than its words, and the accent on the row you are on). `borderStyle` and `borderSides` shape the border
 * the component draws itself: `'dashed'`, and which sides it is on (`'bottom'`, `'x'`, `'top bottom'`).
 * The type keys (`fontSize`, `fontWeight`, `letterSpacing`, `lineHeight`, `textTransform`,
 * `fontStyle`, `fontFamily`) set one component's words where swapping its whole `type` role would say
 * too much.
 * `glass` frosts what shows through the component: a blur length, or backdrop filter functions.
 */
export const COMPONENT_THEME_KEYS = [
  'height',
  'minWidth',
  'radius',
  'padding',
  'paddingX',
  'gap',
  'borderWidth',
  'borderStyle',
  'borderSides',
  'iconSize',
  'shadow',
  'glass',
  'type',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'letterSpacing',
  'lineHeight',
  'textTransform',
  'fontStyle',
  'fill',
  'text',
  'border',
  'icon',
] as const;
export type ComponentThemeKey = (typeof COMPONENT_THEME_KEYS)[number];

/**
 * The states a component override can restyle, and the keys it can set in them.
 *
 * `hover`, `active`, `focus` and `disabled` are the element's interaction states. `selected` is the
 * one a component is put in: a tab that is chosen, a menu item that is current, a toggle button that
 * is on, a tree row that is selected. A theme's resting `fill` is the component at rest and never
 * reaches its selected look, which reads `selected` alone. `checked` is the same for a component that
 * has been ticked rather than chosen: a table row checked for a bulk action, beside the one row that
 * is selected. A component both selected and checked is drawn selected. `invalid` is a field's whose
 * value is wrong (`invalid`, or `aria-invalid="true"`): input, textarea, number input and select. Its
 * keys win at rest and under the pointer; focus keeps its ring, the one indicator that has to stay
 * unambiguous. A theme that sets none draws an invalid field as it always did.
 *
 * Colours, the border's width and the shadow: a state changes what a control looks like, and its
 * shape and size hold still. Written as `<state>-<key>` beside the resting keys, so the outline
 * button's hover fill is `--we-theme-button--outline-hover-fill`.
 */
export const COMPONENT_THEME_STATES = [
  'hover',
  'active',
  'focus',
  'disabled',
  'selected',
  'checked',
  'invalid',
] as const;

/**
 * The states a component is put in rather than passes through: chosen, ticked, or (a field) holding a
 * wrong value. See COMPONENT_THEME_STATES.
 */
export type ComponentChosenState = 'selected' | 'checked' | 'invalid';
export type ComponentThemeState = (typeof COMPONENT_THEME_STATES)[number];
export const COMPONENT_THEME_STATE_KEYS = ['fill', 'text', 'border', 'icon', 'borderWidth', 'shadow'] as const;
export type ComponentThemeStateKey = (typeof COMPONENT_THEME_STATE_KEYS)[number];

/**
 * The keys a theme can set on one part of a component — `switch: { parts: { thumb: { fill } } }` —
 * the same words as a component's own keys, plus a part's `width` and `height`, and how far a part
 * steps back: its `opacity` (0 to 1) and `saturation` (1 its own colour, 0 grey).
 */
export const COMPONENT_PART_KEYS = [
  'fill',
  'text',
  'border',
  'borderWidth',
  'radius',
  'shadow',
  'padding',
  'width',
  'height',
  'opacity',
  'saturation',
] as const;
export type ComponentPartKey = (typeof COMPONENT_PART_KEYS)[number];

/**
 * The parts a theme can style by setting, and which keys each reads. `selected` lists the keys the
 * part also reads when the component is on: a switch's track when checked, a checkbox's box.
 *
 * Only parts that are not the component's base, which its own keys already reach. Each is a public
 * part (`PUBLIC_PARTS` in @we/primitives), and a test holds every key here to a variable the part's
 * CSS reads, so a key listed is a key that works.
 */
export const COMPONENT_PARTS = {
  switch: {
    track: { keys: ['fill', 'border', 'borderWidth', 'radius', 'width', 'height'], selected: ['fill', 'border'] },
    thumb: { keys: ['fill', 'radius', 'shadow', 'width'], selected: ['fill'] },
  },
  checkbox: {
    control: { keys: ['fill', 'border', 'borderWidth', 'radius', 'width'], selected: ['fill', 'border'] },
    check: { keys: ['text', 'width'], selected: [] },
  },
  radio: {
    control: { keys: ['fill', 'border', 'borderWidth', 'width'], selected: ['fill', 'border'] },
    dot: { keys: ['fill', 'width'], selected: [] },
  },
  modal: {
    backdrop: { keys: ['fill'], selected: [] },
  },
  drawer: {
    backdrop: { keys: ['fill'], selected: [] },
  },
  'progress-bar': {
    fill: { keys: ['fill', 'radius'], selected: [] },
  },
  /*
    A slider's thumb, its track, and the range of the track it has filled. Drawn on the range input's
    pseudo-elements, so held to its keys by a test of its own that reads the pixels. No sizes: the
    fill is placed from the thumb's size in script.
  */
  slider: {
    thumb: { keys: ['fill', 'radius', 'shadow'], selected: [] },
    track: { keys: ['fill', 'radius'], selected: [] },
    range: { keys: ['fill'], selected: [] },
  },
  // A calendar's day, at rest and chosen: a design's round or square date cells.
  'date-picker': {
    day: { keys: ['fill', 'text', 'radius', 'width', 'height'], selected: ['fill', 'text'] },
  },
  /*
    WE's rail, which the schema kit draws (`railItem`) rather than a primitive: the pip at its edge
    beside the place on screen (or one with news), and a place that is not on screen, which steps
    back until it is pointed at. A design's 4x20 bar, or places left at full strength.
  */
  rail: {
    pip: { keys: ['fill', 'radius', 'width', 'height'], selected: [] },
    place: { keys: ['opacity', 'saturation'], selected: [] },
  },
} as const satisfies Record<
  string,
  Record<string, { keys: readonly ComponentPartKey[]; selected: readonly ComponentPartKey[] }>
>;
export type ThemedPartComponent = keyof typeof COMPONENT_PARTS;

/**
 * The components whose element takes a variant a theme names and reads that variant's `parts`
 * (`components.switch.variants.compact.parts.thumb`). A component with parts and no variant of its
 * own (a slider, a modal's backdrop) has no element to say which variant it is.
 */
export const VARIANT_PART_COMPONENTS: readonly ThemedPartComponent[] = ['switch', 'checkbox', 'radio'];

/**
 * The components that read a variant's `sizes` (`components.card.variants.today.sizes.sm`). A layout
 * component names its variant's size in its own chain; a primitive's sheet aliases one size per
 * element, and aliasing every variant's too would multiply that sheet for every theme.
 */
export const VARIANT_SIZE_COMPONENTS: readonly string[] = ['card'];

/** One themeable part, as `COMPONENT_PARTS` lists it. */
export interface ThemedPart {
  component: string;
  part: string;
  keys: readonly ComponentPartKey[];
  selected: readonly ComponentPartKey[];
}

/** Every themeable part, in table order. */
export const themedParts = (): ThemedPart[] =>
  Object.entries(
    COMPONENT_PARTS as Record<
      string,
      Record<string, { keys: readonly ComponentPartKey[]; selected: readonly ComponentPartKey[] }>
    >,
  ).flatMap(([component, parts]) => Object.entries(parts).map(([part, spec]) => ({ component, part, ...spec })));

/** The themeable part `part` of `component`, if it is one. */
export const themedPart = (component: string, part: string): ThemedPart | undefined =>
  themedParts().find((p) => p.component === component && p.part === part);

/**
 * The variable a part's key reads: `--we-theme-switch__thumb-fill`, `--we-theme-switch__track-selected-fill`,
 * and for one variant `--we-theme-switch--compact__thumb-width`.
 */
export const componentPartVar = (
  component: string,
  part: string,
  key: string,
  selected = false,
  variant?: string,
): string =>
  `--we-theme-${component}${variant ? `--${variant}` : ''}__${part}-${selected ? 'selected-' : ''}${kebab(key)}`;

/**
 * The name an element gives its own variant's value for a part's key: `--we-switch-variant__thumb-width`.
 *
 * A component's sheet cannot know the variant names a theme gives, so the element points this at
 * its variant's variable inline (`applyComponentTheme` in @we/primitives), and its sheet reads it
 * ahead of the part's own. Its `:host` rule resets it, so a component of the same kind inside never
 * inherits it.
 */
export const variantPartVar = (component: string, part: string, key: string, selected = false): string =>
  `--we-${component}-variant__${part}-${selected ? 'selected-' : ''}${kebab(key)}`;

/**
 * A part's key ahead of `fallback`: `var(--we-theme-slider__thumb-fill, <fallback>)`, and on a
 * component that reads its variant's parts (`VARIANT_PART_COMPONENTS`) the variant's first:
 * `var(--we-switch-variant__thumb-fill, var(--we-theme-switch__thumb-fill, <fallback>))`.
 */
export const partChain = (component: string, part: string, key: string, fallback: string, selected = false): string => {
  const own = `var(${componentPartVar(component, part, key, selected)}, ${fallback})`;
  return (VARIANT_PART_COMPONENTS as readonly string[]).includes(component)
    ? `var(${variantPartVar(component, part, key, selected)}, ${own})`
    : own;
};

/** The sides `borderSides` may name, and the sides each word means. */
export const BORDER_SIDE_WORDS: Record<string, readonly ('Top' | 'Right' | 'Bottom' | 'Left')[]> = {
  all: ['Top', 'Right', 'Bottom', 'Left'],
  none: [],
  top: ['Top'],
  right: ['Right'],
  bottom: ['Bottom'],
  left: ['Left'],
  x: ['Left', 'Right'],
  y: ['Top', 'Bottom'],
};

/**
 * Family settings whose variable a component's own key would otherwise be named: `inputRadius` and
 * `inputPadding` are every field's corner and padding, `avatarRadius` every square face's.
 *
 * By the naming rule `components.input.padding` is `--we-theme-input-padding`, which is the whole
 * field family's — so a theme padding its inputs padded every select and picker with them. A
 * component whose name is a family's writes these keys under `-own-` instead
 * (`--we-theme-input-own-padding`): the component reads its own ahead of the family's, and the
 * family's other members never see it.
 */
const FAMILY_VARIABLES: ReadonlySet<string> = new Set([
  '--we-theme-input-radius',
  '--we-theme-input-padding',
  '--we-theme-avatar-radius',
]);

/** The variable a component override writes, for every variant or for one. */
export const componentThemeVar = (component: string, key: string, variant?: string): string => {
  const name = `--we-theme-${component}${variant ? `--${variant}` : ''}-${kebab(key)}`;
  return FAMILY_VARIABLES.has(name) ? `--we-theme-${component}-own-${kebab(key)}` : name;
};

/**
 * The variable a component override writes for one size: `--we-theme-button-size-sm-padding`, and
 * for one size of one variant `--we-theme-card--today-size-sm-padding`.
 */
export const componentSizeVar = (component: string, size: ComponentSizeName, key: string, variant?: string): string =>
  `--we-theme-${component}${variant ? `--${variant}` : ''}-size-${size}-${kebab(key)}`;

/**
 * The name a component's stylesheet gives the size it is drawn at, for one key:
 * `--we-button-sized-padding`.
 *
 * Its static sheet points this at the theme's variable for the size it is drawn at
 * (`:host([size='sm']) { --we-button-sized-padding: var(--we-theme-button-size-sm-padding) }`), so a
 * chain reads one name whatever the size. Where the theme says nothing for that size the alias is
 * invalid, which a `var()` treats as unset: it falls through to the component's own value.
 */
export const componentSizedVar = (component: string, key: string): string => `--we-${component}-sized-${kebab(key)}`;

/**
 * A component's own value for one key, read ahead of what it would otherwise be.
 *
 * Variant first, then the component, then `fallback` — the family, the type role, or the value the
 * component always had. With no fallback the chain ends unset, which for an inherited property is
 * inherit: a component that never set a value keeps inheriting when no theme says otherwise.
 */
export function componentChain(component: string, key: string, variant: string | null | undefined, fallback?: string) {
  const own = `var(${componentThemeVar(component, key)}${fallback ? `, ${fallback}` : ''})`;
  // The size it is drawn at, ahead of every size: the narrower statement. Behind a variant, which
  // says what kind of thing this is rather than how big.
  const sized = `var(${componentSizedVar(component, key)}, ${own})`;
  return variant ? `var(${componentThemeVar(component, key, variant)}, ${sized})` : sized;
}

/**
 * The aliases a sized component's stylesheet declares: for each size, each key pointed at the
 * theme's variable for that size. See `componentSizedVar`. With `role`, the role's size for that size
 * too, as `--we-<component>-sized-role-size`.
 */
export function componentSizeAliases(component: string, keys: readonly string[], role?: TypeRoleName): string {
  return COMPONENT_SIZES.map((size) => {
    const decls = keys.map(
      (key) => `${componentSizedVar(component, key)}: var(${componentSizeVar(component, size, key)});`,
    );
    if (role && roleTakes(role, 'size'))
      decls.push(`--we-${component}-sized-role-size: var(${typeRoleSizeVar(role, size)});`);
    return `:host([size='${size}']) { ${decls.join(' ')} }`;
  }).join('\n');
}

/**
 * A type role's declarations for a stylesheet, each falling back to the value that rule had.
 *
 * For text a component draws in its own CSS rather than through its DS props — a form field's
 * label, a group's overline. A key with no fallback ends unset, which is inherit for every one of
 * these properties, so a rule that never set it keeps inheriting. `omit` leaves a key out where the
 * role must not reach: a tooltip's words are measured against its inverse fill, not the page.
 */
export function typeRoleDeclarations(
  role: TypeRole,
  fallbacks: Partial<Record<TypeRoleKey, string>> = {},
  omit: readonly TypeRoleKey[] = [],
): string {
  return (Object.entries(TYPE_ROLE_KEYS) as [TypeRoleKey, string][])
    .filter(([key]) => !omit.includes(key) && roleTakes(role, key))
    .map(([key, property]) => {
      return `${property}: ${typeRoleRead(role, key, fallbacks[key])};`;
    })
    .join(' ');
}
