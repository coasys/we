import { themeProblems } from '@we/themes/themeProblems';
import {
  COMPONENT_PART_KEYS,
  COMPONENT_PARTS,
  COMPONENT_SIZES,
  HEADING_LEVEL_KEYS,
  HEADING_LEVELS,
  PALETTE_HUES,
  SURFACE_IMAGE_ROLES,
  THEME_SCALES,
} from '@we/tokens';
import { z } from 'zod';

import { isMessageKey } from './messages';
import type {
  ExpressionToken,
  RouteSchema,
  SchemaNode,
  SchemaProp,
  TemplateMeta,
  TemplateSchema,
  ThemeOverrides,
} from './types';

// Zod's JIT probe trips Electron's production CSP — see the note in @we/backend-shared's
// queryIR.ts. Repeated per module because the probe fires on the first `z.object()`.
z.config({ jitless: true });

const lazySchemaNode = z.lazy(() => zSchemaNode);
const lazySchemaProp = z.lazy(() => zSchemaProp);
const lazyRouteSchema = z.lazy(() => zRouteSchema);

/*
  `ThemeOverrides`, key for key.

  A key missing here is refused on every template that sets it, while the renderer applies it
  happily: that is how `polarity`, the lightness range, `roles` and every radius, typography and
  density key came to fail `acceptTemplate` and the editor's validation. The `satisfies` makes the
  drift a type error that names the key, in either direction.

  `multiplier` and `subtractor` predate `polarity` and the lightness range, and `primaryHue` is the
  accent's hue before the accent had one name (see @we/themes `migrate.ts`). They stay accepted so a
  template saved before then is not newly refused.
*/
type LegacyThemeKey = 'multiplier' | 'subtractor' | 'primaryHue';
const LEGACY_THEME_KEYS: ReadonlySet<string> = new Set<LegacyThemeKey>(['multiplier', 'subtractor', 'primaryHue']);

/*
  A type role by name: a built-in one, or one the theme names in its typeStyles. Whether the name is
  one a template could write, and whether a component's type names a role the theme has, is
  themeProblems' to say, with where and why.
*/
const zTypeRoleName = z.string().regex(/^[a-zA-Z][a-zA-Z0-9-]*$/, 'a type role by name');
const zTypeStyle = z
  .object({
    family: z.string().optional(),
    // One size, or one per size of the component drawing the role.
    size: z.union([z.string(), z.partialRecord(z.enum(COMPONENT_SIZES), z.string())]).optional(),
    weight: z.union([z.string(), z.number()]).optional(),
    letterSpacing: z.string().optional(),
    lineHeight: z.string().optional(),
    textTransform: z.enum(['none', 'uppercase', 'lowercase', 'capitalize']).optional(),
    stretch: z.string().optional(),
    fontStyle: z.enum(['normal', 'italic', 'oblique']).optional(),
    textDecoration: z.enum(['none', 'underline', 'line-through', 'overline']).optional(),
    color: z.string().optional(),
    levels: z
      .partialRecord(
        z.enum(HEADING_LEVELS),
        z
          .object(
            Object.fromEntries(
              HEADING_LEVEL_KEYS.map((key) => [key, z.union([z.string(), z.number()]).optional()]),
            ) as Record<(typeof HEADING_LEVEL_KEYS)[number], z.ZodOptional<z.ZodUnion<[z.ZodString, z.ZodNumber]>>>,
          )
          .strict(),
      )
      .optional(),
  })
  .strict();
// What a component override says about one state (COMPONENT_THEME_STATE_KEYS).
const componentStateShape = {
  fill: z.string().optional(),
  text: z.string().optional(),
  border: z.string().optional(),
  icon: z.string().optional(),
  borderWidth: z.string().optional(),
  shadow: z.string().optional(),
};
const zComponentState = z.object(componentStateShape).strict().optional();
const componentOverrideShape = {
  height: z.string().optional(),
  minWidth: z.string().optional(),
  radius: z.string().optional(),
  padding: z.string().optional(),
  paddingX: z.string().optional(),
  gap: z.string().optional(),
  borderWidth: z.string().optional(),
  borderStyle: z.enum(['solid', 'dashed', 'dotted', 'double']).optional(),
  fontFamily: z.string().optional(),
  fontSize: z.string().optional(),
  fontWeight: z.union([z.string(), z.number()]).optional(),
  letterSpacing: z.string().optional(),
  lineHeight: z.string().optional(),
  textTransform: z.enum(['none', 'uppercase', 'lowercase', 'capitalize']).optional(),
  fontStyle: z.enum(['normal', 'italic', 'oblique']).optional(),
  textDecoration: z.enum(['none', 'underline', 'line-through', 'overline']).optional(),
  borderSides: z
    .string()
    .regex(
      /^(all|none|top|right|bottom|left|x|y)( (top|right|bottom|left|x|y))*$/,
      'sides: all, none, top, right, bottom, left, x, y',
    )
    .optional(),
  iconSize: z.string().optional(),
  shadow: z.string().optional(),
  // Frosted glass: a blur length or backdrop filter functions.
  glass: z.string().optional(),
  type: zTypeRoleName.optional(),
  fill: z.string().optional(),
  text: z.string().optional(),
  border: z.string().optional(),
  icon: z.string().optional(),
  hover: zComponentState,
  active: zComponentState,
  focus: zComponentState,
  disabled: zComponentState,
  selected: zComponentState,
  checked: zComponentState,
  invalid: zComponentState,
};
// One part's keys (COMPONENT_PART_KEYS), and the same keys when the component is on.
const partKeysShape = Object.fromEntries(COMPONENT_PART_KEYS.map((key) => [key, z.string().optional()])) as Record<
  (typeof COMPONENT_PART_KEYS)[number],
  z.ZodOptional<z.ZodString>
>;
const zComponentPart = z.object({ ...partKeysShape, selected: z.object(partKeysShape).strict().optional() }).strict();
const zComponentSizes = z.partialRecord(z.enum(COMPONENT_SIZES), z.object(componentOverrideShape).strict()).optional();
const zComponentParts = z.record(z.string(), zComponentPart).optional();
// A variant's keys, and its own sizes and parts, each ahead of the component's.
const zComponentVariant = z
  .object({ ...componentOverrideShape, sizes: zComponentSizes, parts: zComponentParts })
  .strict();
const zComponentOverride = z
  .object({
    ...componentOverrideShape,
    parts: zComponentParts,
    variants: z.record(z.string().regex(/^[a-z][a-z0-9-]*$/), zComponentVariant).optional(),
    sizes: zComponentSizes,
  })
  .strict();

// A theme's own scales: a length per step, by scale. The steps are the token tables' own keys.
const zThemeScales = z
  .object(
    Object.fromEntries(
      Object.keys(THEME_SCALES).map((scale) => [scale, z.record(z.string(), z.string()).optional()]),
    ) as Record<keyof typeof THEME_SCALES, z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>>,
  )
  .strict();

/*
  The built-in roles, and any other name a template could write: a colour the theme names for itself.
  `themeProblems` refuses a name a template could not write (a CSS colour, a ramp position) and a pin
  that is no colour, with the reason.
*/
const zThemeRoles = z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9-]*$/), z.string().optional());

/** Every parameter a theme has, without its sides — what a side may hold, and the base of the whole. */
const themeParameterShape = {
  schemaVersion: z.number().int().positive().optional(),
  themeName: z.string().optional(),
  accentHue: z.number().optional(),
  successHue: z.number().optional(),
  warningHue: z.number().optional(),
  dangerHue: z.number().optional(),
  neutralHue: z.number().optional(),
  // 0–100 numbers, not percentage strings: OKLCH takes an absolute chroma. See @we/tokens.
  saturation: z.number().optional(),
  neutralSaturation: z.number().optional(),
  accentSaturation: z.number().optional(),
  successSaturation: z.number().optional(),
  warningSaturation: z.number().optional(),
  dangerSaturation: z.number().optional(),
  palette: z
    .object({
      saturation: z.number().optional(),
      lightness: z.number().optional(),
      hues: z
        .partialRecord(
          z.enum(PALETTE_HUES),
          z
            .object({ hue: z.number().optional(), lightness: z.number().optional(), saturation: z.number().optional() })
            .strict(),
        )
        .optional(),
    })
    .strict()
    .optional(),
  accentLightness: z.number().optional(),
  dangerLightness: z.number().optional(),
  successLightness: z.number().optional(),
  warningLightness: z.number().optional(),
  polarity: z.enum(['light', 'dark']).optional(),
  tints: z.enum(['ramp', 'wash']).optional(),
  lightnessFloor: z.string().optional(),
  lightnessCeiling: z.string().optional(),
  roles: zThemeRoles.optional(),
  fontFamily: z.string().optional(),
  headingFontFamily: z.string().optional(),
  monoFontFamily: z.string().optional(),
  fontFaces: z
    .array(
      z
        .object({
          family: z.string(),
          src: z.string(),
          weight: z.string().optional(),
          style: z.enum(['normal', 'italic']).optional(),
          stretch: z.string().optional(),
          unicodeRange: z.string().optional(),
        })
        .strict(),
    )
    .optional(),
  texture: z
    .object({
      grain: z.number().min(0).max(1).optional(),
      grainScale: z.number().optional(),
      image: z.string().optional(),
      size: z.number().optional(),
      blend: z.enum(['multiply', 'screen', 'overlay', 'soft-light', 'normal']).optional(),
      opacity: z.number().min(0).max(1).optional(),
    })
    .strict()
    .optional(),
  letterSpacing: z.string().optional(),
  lineHeight: z.string().optional(),
  fontScale: z.number().optional(),
  typeStyles: z.record(zTypeRoleName, zTypeStyle.optional()).optional(),
  scales: zThemeScales.optional(),
  motion: z
    .object({
      durations: z.partialRecord(z.enum(['100', '200', '300', '400', '500']), z.string()).optional(),
      easings: z.partialRecord(z.enum(['standard', 'out', 'in']), z.string()).optional(),
    })
    .strict()
    .optional(),
  stateSteps: z
    .object({ hover: z.number().min(0).max(0.3).optional(), active: z.number().min(0).max(0.3).optional() })
    .strict()
    .optional(),
  // The theme's gradients by name; the name is the word after `gradient-` in `bg: 'gradient-<name>'`.
  gradients: z.record(z.string(), z.string()).optional(),
  scrollbar: z
    .object({
      width: z.string().optional(),
      thumb: z.string().optional(),
      thumbHover: z.string().optional(),
      track: z.string().optional(),
      radius: z.string().optional(),
      inset: z.string().optional(),
    })
    .strict()
    .optional(),
  shadows: z
    .object({
      xs: z.string().optional(),
      sm: z.string().optional(),
      md: z.string().optional(),
      lg: z.string().optional(),
      xl: z.string().optional(),
      xxl: z.string().optional(),
      left: z.string().optional(),
      right: z.string().optional(),
      top: z.string().optional(),
      bottom: z.string().optional(),
      surface: z.string().optional(),
    })
    .strict()
    .optional(),
  components: z
    .record(z.string().regex(/^[a-z][a-z0-9-]*$/), zComponentOverride)
    .superRefine((components, ctx) => {
      // A part, or a key of one, that its component does not read: written, it would do nothing.
      const table = COMPONENT_PARTS as Record<
        string,
        Record<string, { keys: readonly string[]; selected: readonly string[] }>
      >;
      for (const [component, override] of Object.entries(components)) {
        for (const [part, keys] of Object.entries(override.parts ?? {})) {
          const known = table[component]?.[part];
          if (!known) {
            const parts = Object.keys(table[component] ?? {});
            ctx.addIssue({
              code: 'custom',
              path: [component, 'parts', part],
              message: parts.length
                ? `${component} has no themeable part "${part}"; it has ${parts.join(', ')}`
                : `${component} has no themeable parts`,
            });
            continue;
          }
          for (const key of Object.keys(keys)) {
            if (key === 'selected') {
              for (const on of Object.keys(keys.selected ?? {}))
                if (!known.selected.includes(on))
                  ctx.addIssue({
                    code: 'custom',
                    path: [component, 'parts', part, 'selected', on],
                    message: `${component}'s ${part} takes ${known.selected.join(', ') || 'nothing'} when on`,
                  });
            } else if (!known.keys.includes(key))
              ctx.addIssue({
                code: 'custom',
                path: [component, 'parts', part, key],
                message: `${component}'s ${part} takes ${known.keys.join(', ')}`,
              });
          }
        }
      }
    })
    .optional(),
  controlRadius: z.string().optional(),
  surfaceRadius: z.string().optional(),
  inputRadius: z.string().optional(),
  avatarRadius: z.string().optional(),
  tileRadius: z.string().optional(),
  borderWidth: z.string().optional(),
  stateDuration: z.string().optional(),
  focusRingWidth: z.string().optional(),
  focusRingOffset: z.string().optional(),
  paragraphSpacing: z.string().optional(),
  linkUnderlineOffset: z.string().optional(),
  linkUnderlineThickness: z.string().optional(),
  linkHoverUnderline: z.boolean().optional(),
  proseLinkUnderline: z.boolean().optional(),
  controlPaddingX: z.string().optional(),
  controlGap: z.string().optional(),
  controlHeightOffset: z.string().optional(),
  surfacePadding: z.string().optional(),
  surfaceGap: z.string().optional(),
  linesGap: z.string().optional(),
  tightGap: z.string().optional(),
  relatedGap: z.string().optional(),
  peersGap: z.string().optional(),
  groupGap: z.string().optional(),
  regionGap: z.string().optional(),
  itemRadius: z.string().optional(),
  itemPaddingX: z.string().optional(),
  itemPaddingY: z.string().optional(),
  barPaddingX: z.string().optional(),
  barPaddingY: z.string().optional(),
  gutter: z.string().optional(),
  inputPadding: z.string().optional(),
  spacingScale: z.number().optional(),
  radiusScale: z.number().min(0).optional(),
  disabledOpacity: z.number().optional(),
  iconWeight: z.enum(['thin', 'light', 'regular', 'bold', 'fill', 'duotone']).optional(),
  iconTextScale: z.number().optional(),
  shadowIntensity: z.enum(['flat', 'subtle', 'elevated', 'dramatic']).optional(),
  glowIntensity: z.enum(['none', 'subtle', 'medium', 'strong']).optional(),
  surfaceOpacity: z.number().optional(),
  surfaceBlur: z.number().optional(),
  surfaceImages: z.partialRecord(z.enum(SURFACE_IMAGE_ROLES), z.string()).optional(),
  animationSpeed: z.enum(['none', 'fast', 'normal', 'slow']).optional(),
  multiplier: z.number().optional(),
  subtractor: z.string().optional(),
  primaryHue: z.number().optional(),
};

const zThemeSide = z
  .object((({ schemaVersion: _version, themeName: _name, ...side }) => side)(themeParameterShape))
  .strict()
  .optional();

const themeOverridesShape = {
  ...themeParameterShape,
  /** A theme's light and dark sides — see `ThemeOverrides.light`. */
  light: zThemeSide,
  dark: zThemeSide,
  /** How the theme looks when somebody asks for more contrast — see `ThemeOverrides.contrast`. */
  contrast: z.object({ more: zThemeSide }).strict().optional(),
} satisfies {
  [K in keyof ThemeOverrides | LegacyThemeKey]-?: z.ZodType<(ThemeOverrides & Record<LegacyThemeKey, unknown>)[K]>;
};

/*
  The schema says what a theme may hold; `themeProblems` says what in it would do nothing once it is
  written: a colour word that names no role, a step without a unit, an image that would fetch. The
  writer drops those quietly, so a theme with one converts and looks wrong with nothing saying why.
*/
const zThemeOverrides = z
  .object(themeOverridesShape)
  .strict()
  .superRefine((theme, ctx) => {
    for (const { path, problem } of themeProblems(theme))
      ctx.addIssue({ code: 'custom', path: path.split('.'), message: `${path} ${problem}` });
  });

/** What a node's `theme` and a theme may set, by name: the core catalog's theme parameters. */
export const THEME_PARAMETER_NAMES: readonly string[] = Object.keys(themeOverridesShape)
  .filter((key) => !LEGACY_THEME_KEYS.has(key))
  .sort();

// `satisfies` checks each schema is no wider than its key's type. This checks the reverse, so a value
// added to a union there (a fifth `shadowIntensity`) is a type error here rather than a refused theme.
type _EveryThemeParses = Accepts<z.input<typeof zThemeOverrides>, ThemeOverrides>;
type Accepts<Schema, T extends Schema> = T;

// --- Token shape Zod schemas ---
// Each matches the corresponding TypeScript type in types.ts.
// Tried before the generic z.record() fallback in zSchemaProp so that
// malformed tokens (e.g. { $if: { wrong: true } }) produce specific errors.

// z.unknown() accepts undefined, which means missing keys pass silently.
// zDefined requires the value to be present (not undefined) while accepting any type.
const zDefined = z.custom<unknown>((v) => v !== undefined, 'Required');

/**
 * `{ $: '…' }` — an expression. See `expressions/index.ts`.
 *
 * Only the shape is checked here; the *content* is parsed and checked against what the template
 * can see by `semanticValidation`, which is where a column-precise error can be reported.
 */
const zExpressionToken = z.object({ $: z.string().min(1) }).strict();

/*
  A handler, or a list run in order — the shape every lifecycle key and `$if` branch holds.

  Annotated, and not merely inferred: a handler may carry handlers, so `zActionToken` reaches
  `zPropToken` which reaches `zActionToken`, and TypeScript cannot infer its way around a cycle.
  Saying `unknown` here costs nothing — the parse is what checks these, not the static type.
*/
const lazyToken = z.lazy((): z.ZodType<unknown> => zPropToken);
const lazyHandler = z.lazy((): z.ZodType<unknown> => z.union([zPropToken, z.array(zPropToken)]));
const zActionToken = z
  .object({
    $invoke: z.string().min(1),
    args: z.array(z.unknown()).optional(),
    onSuccess: z.array(lazyToken).optional(),
    onPending: z.array(lazyToken).optional(),
    onRefused: z.array(lazyToken).optional(),
    onFinally: z.array(lazyToken).optional(),
  })
  .strict();
// Neutral authoring DSL — `entity` (the entity to query) + `dataset` (the store path to its handle).
// `where`/`order`/`include`/`limit` are the concise DSL; the compiler maps them to the IR. No
// backend's own vocabulary (`model`, or its word for a dataset) — templates author neutral.
const zQuery = z.object({
  // A name, a list of names (one query over all of them), or an expression answering with either.
  entity: z.union([z.string().min(1), z.array(z.string().min(1)), z.record(z.string(), z.unknown())]),
  where: z.record(z.string(), z.unknown()).optional(),
  order: z.record(z.string(), z.unknown()).optional(),
  /*
    A literal, or a token resolving to one.

    Token-valued paging is what makes a "load more" button possible at all: the button raises a
    `$local` number and the query re-runs with a bigger window. The renderer has always supported it
    — `descriptor.params` is deep-resolved before the query is built, exactly like `where` — but the
    schema said `number`, so every paginated list was a validation error for a pattern that worked.
    `scope.anchorId` above already carries the same allowance, and for the same reason.
  */
  limit: z.union([z.number().int().positive(), z.record(z.string(), z.unknown())]).optional(),
  offset: z.union([z.number().int().nonnegative(), z.record(z.string(), z.unknown())]).optional(),
  include: z.record(z.string(), z.unknown()).optional(),
  // Neutral drill-down. `anchorId` may be a token (e.g. '$conversation.id') resolved before the query runs.
  scope: z
    .object({
      via: z.string().min(1),
      anchorId: z.union([
        z.string(),
        z.number(),
        z.array(z.union([z.string(), z.number()])),
        z.record(z.string(), z.unknown()),
      ]),
      // The anchor's kind, or a token resolving to one: a part drawn for whichever record is chosen.
      anchor: z.union([z.string(), z.record(z.string(), z.unknown())]).optional(),
      transitive: z.boolean().optional(),
      direction: z.enum(['out', 'in']).optional(),
      limitPerAnchor: z.number().int().positive().optional(),
      // A level's breadth may be a token, so "show more" is a local the template raises rather than
      // a second query shape. Resolved before the IR is built, like every other operand.
      levels: z.array(z.union([z.number().int().positive(), z.record(z.string(), z.unknown())])).optional(),
    })
    .optional(),
  // A literal, or an expression — a surface that is live only while its subject is. See
  // `QueryToken.subscribe`.
  subscribe: z.union([z.boolean(), z.record(z.string(), z.unknown())]).optional(),
  dataset: z.string().optional(),
  // Run only while this expression is truthy — a query that waits for another's answer.
  when: z.record(z.string(), z.unknown()).optional(),
});

const zQueryToken = z.object({ $query: zQuery }).strict();

/**
 * The conditional between handlers. `condition` is an expression; `then`/`else` a handler or a list,
 * either optional — `{ $if: { condition, else: [...] } }` is how "on nothing selected" is written.
 */
const zIfToken = z
  .object({
    $if: z.object({
      condition: zDefined,
      then: lazyHandler.optional(),
      else: lazyHandler.optional(),
    }),
  })
  .strict();
// `value` is a literal or an expression evaluated when the handler fires; `merge` shallow-merges.
const zSetLocalToken = z.union([
  z.object({ $setLocal: z.string().min(1), value: z.unknown() }).strict(),
  z.object({ $setLocal: z.string().min(1), merge: z.record(z.string(), z.unknown()) }).strict(),
]);
const zTouchToken = z.object({ $touch: z.string().min(1) }).strict();
// `'$scope'` resets the whole scope; any other value names the one field to reset.
const zResetLocalToken = z.object({ $resetLocal: z.string().min(1) }).strict();
const zToggleLocalToken = z.object({ $toggleLocal: z.string().min(1) }).strict();
const zToggleLocalInToken = z.object({ $toggleLocalIn: z.string().min(1), value: z.unknown() }).strict();
const zCallLocalToken = z.object({ $callLocal: z.string().min(1), args: z.array(z.unknown()).optional() }).strict();

// --- Validation rule Zod schemas ---
const zRequiredRule = z.object({ rule: z.literal('required'), message: z.string().optional() }).strict();
const zMinLengthRule = z
  .object({ rule: z.literal('minLength'), value: z.number().int().positive(), message: z.string().optional() })
  .strict();
const zMaxLengthRule = z
  .object({ rule: z.literal('maxLength'), value: z.number().int().positive(), message: z.string().optional() })
  .strict();
const zMinRule = z.object({ rule: z.literal('min'), value: z.number(), message: z.string().optional() }).strict();
const zMaxRule = z.object({ rule: z.literal('max'), value: z.number(), message: z.string().optional() }).strict();
const zPatternRule = z
  .object({ rule: z.literal('pattern'), value: z.string().min(1), message: z.string().optional() })
  .strict();
const zMatchRule = z
  .object({ rule: z.literal('match'), field: z.string().min(1), message: z.string().optional() })
  .strict();
const zValidationRule = z.union([
  zRequiredRule,
  zMinLengthRule,
  zMaxLengthRule,
  zMinRule,
  zMaxRule,
  zPatternRule,
  zMatchRule,
]);

/** Every token a schema writes in a value or handler position — one expression, the verbs, a query. */
const zPropToken = z.union([
  zExpressionToken,
  zActionToken,
  zIfToken,
  zQueryToken,
  zSetLocalToken,
  zTouchToken,
  zResetLocalToken,
  zToggleLocalToken,
  zToggleLocalInToken,
  zCallLocalToken,
]);

const zLocalStateField = z.object({
  type: z.enum(['string', 'boolean', 'number', 'file', 'function', 'object', 'array']),
  // Arrays are structurally distinct from token objects, so admitting them here cannot make a
  // malformed token (`{ $storee: … }`) pass as a plain-object initial.
  initial: z.union([z.string(), z.boolean(), z.number(), z.null(), z.array(z.unknown()), zPropToken]),
  validate: z.array(zValidationRule).optional(),
  persist: z.string().optional(),
  syncParam: z.union([z.string(), z.object({ name: z.string(), push: z.boolean().optional() })]).optional(),
});
const zLocalStateDeclaration = z.record(z.string(), zLocalStateField);

const zQueryStateField = zQuery; // $queries entries use the same neutral query grammar
const zQueriesDeclaration = z.record(z.string(), zQueryStateField);

/**
 * What a child is: text, a node, or an expression drawn as its value. No other token — a handler in a
 * child has no event to run on, and a query no owner to hold its subscription; a question for the
 * backend is hoisted into `$queries`.
 *
 * A token is refused in words before the union is tried, since the union can only say which key it
 * did not recognise, and "Unrecognized key: $invoke" does not tell the author where it goes instead.
 */
const HANDLER_KEYS = new Set([
  '$invoke',
  '$if',
  '$setLocal',
  '$touch',
  '$resetLocal',
  '$toggleLocal',
  '$toggleLocalIn',
  '$callLocal',
]);
const zChild = z.union([lazySchemaNode, z.string(), zExpressionToken]);
const zChildren = z.array(z.custom<SchemaNode | string | ExpressionToken>()).superRefine((children, ctx) => {
  children.forEach((child, index) => {
    const misplaced =
      typeof child === 'object' && child !== null && !Array.isArray(child) && !('type' in child) && !('id' in child)
        ? Object.keys(child).find((key) => key.startsWith('$') && key !== '$')
        : undefined;
    if (misplaced) {
      ctx.addIssue({
        code: 'custom',
        path: [index],
        message:
          misplaced === '$query'
            ? 'A child is text, a node or an expression. A $query has no owner here: hoist it into $queries and read it back as local.<name>.'
            : HANDLER_KEYS.has(misplaced)
              ? `A child is text, a node or an expression. ${misplaced} has no event to run on here: put it in an event prop such as onClick.`
              : `A child is text, a node or an expression ({ "$": "…" }); ${misplaced} is not a token.`,
      });
      return;
    }
    const parsed = zChild.safeParse(child);
    if (!parsed.success)
      for (const issue of parsed.error.issues) ctx.addIssue({ ...issue, path: [index, ...issue.path] });
  });
});

/** Known node-level operator types */

/**
 * One versioned key of `meta.requires`: format 1's list of ids, or format 2's map of id to a version
 * range or `{ version, depth }` (`requiresShape.ts`).
 */
const versionedIds = z.union([
  z.array(z.string()),
  z.record(
    z.string(),
    z.union([
      z.string(),
      z.object({ version: z.string(), depth: z.array(z.enum(['whole', 'steps', 'redraw'])).optional() }).strict(),
    ]),
  ),
]);

export const NODE_OPERATORS = new Set(['$each', '$if', '$routes']);

function schemaNodeShape() {
  return {
    id: z.string().optional(),
    type: z.string().optional(),
    props: z.record(z.string(), lazySchemaProp).optional(),
    slots: z.record(z.string(), lazySchemaNode).optional(),
    slot: z.string().optional(),
    routes: z.array(lazyRouteSchema).optional(),
    children: zChildren.optional(),
    // A theme written out, or an expression answering one (a row drawn in the theme it shows).
    theme: z.union([zThemeOverrides, zExpressionToken]).optional(),
    styles: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
    $localState: zLocalStateDeclaration.optional(),
    $queries: zQueriesDeclaration.optional(),
    // Ask before navigating away while `when` holds — see routing.md, "Leaving with unsaved work".
    leaveGuard: z.object({ when: lazySchemaProp, message: z.string().optional() }).strict().optional(),
    // Root only in practice, but declared here because the shape is checked node by node.
    $defs: z.record(z.string(), lazySchemaNode).optional(),
    // Set when a shared shape was given a copy of its own — see `definitions.ts`.
    forkedFrom: z.string().optional(),
    // On a copied part's levels: the placement it replaced, and a fingerprint — see `forkPrint.ts`.
    forkedPart: z
      .object({ placement: z.record(z.string(), z.unknown()), print: z.string() })
      .strict()
      .optional(),
    // Names a node among its siblings, so a built-in's derived id survives a reorder — see `nodeIdentity.ts`.
    key: z.string().optional(),
  };
}

export const zSchemaNode: z.ZodType<SchemaNode> = z
  .object(schemaNodeShape())
  .strict()
  .superRefine((node, ctx) => {
    if (node.type === '$each') {
      if (!node.props?.items)
        ctx.addIssue({ code: 'custom', path: ['props', 'items'], message: '$each requires an "items" prop' });
      if (!node.children?.length)
        ctx.addIssue({
          code: 'custom',
          path: ['children'],
          message: '$each requires at least one child as item template',
        });
    }
    if (node.type === '$if') {
      if (!node.props?.condition)
        ctx.addIssue({ code: 'custom', path: ['props', 'condition'], message: '$if requires a "condition" prop' });
      if (!node.props?.then)
        ctx.addIssue({ code: 'custom', path: ['props', 'then'], message: '$if requires a "then" prop' });
    }
    // Note: $routes is a render slot — it marks where routed content appears.
    // The actual routes array lives on the parent template or route node, not on the $routes node itself.
  });

/**
 * A `type` plus anything only a node carries.
 *
 * `type` alone is not enough: a transition effect is `{ type: 'fade', duration: 400 }`, a graph
 * layout is `{ type: 'force', options: … }`, and a behaviour the same — specs that name a kind
 * and are no part of the tree. What separates a node is that it also holds tree things.
 */
function looksLikeNode(val: object): boolean {
  if (typeof (val as { type?: unknown }).type !== 'string') return false;
  return ['props', 'children', 'slots', 'slot', 'routes', '$localState', '$queries'].some((key) => key in val);
}

export const zSchemaProp: z.ZodType<SchemaProp> = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  // Token objects — tried before the generic record fallback
  zPropToken,
  // Nested schema nodes (e.g. $if.then / $if.else containing a node with $localState).
  // Must come before the plain-record fallback because the fallback rejects objects
  // that have any $-prefixed key, which would incorrectly reject nodes with $localState.
  lazySchemaNode,
  // Fallback: plain objects/arrays that aren't tokens or schema nodes.
  // Rejects objects with $-prefixed keys at the parse level (not via superRefine)
  // so that the union properly rejects malformed tokens.
  z.custom<Record<string, unknown>>(
    (val) =>
      typeof val === 'object' &&
      val !== null &&
      !Array.isArray(val) &&
      !Object.keys(val).some((k) => k.startsWith('$')) &&
      !looksLikeNode(val),
  ),
  z.array(lazySchemaProp),
  z.undefined(),
]);

/** How a panel is framed. See `PanelFrame`. */
const zPanelFrame = z.enum(['window', 'flush', 'none']);
/** One edge of an app. See `TemplateMeta.edges`. */
const zEdgeSetting = z.object({ frame: zPanelFrame.optional() }).strict().optional();

export const zTemplateMeta: z.ZodType<TemplateMeta> = z
  .object({
    name: z.string(),
    description: z.string(),
    icon: z.string(),
    /** A theme this template suggests. See `TemplateMeta.themeId` — a suggestion, not a setting. */
    themeId: z.string().optional(),
    /** The themes this template is designed for, its default first. See `TemplateMeta.themeIds`. */
    themeIds: z.array(z.string()).optional(),
    /** A sketch of the template's layout, drawn where templates are chosen. See `TemplateMeta.thumbnail`. */
    thumbnail: z
      .array(
        z
          .object({
            x: z.number(),
            y: z.number(),
            width: z.number().nonnegative(),
            height: z.number().nonnegative(),
            rx: z.number().nonnegative().optional(),
            fill: z.string().optional(),
          })
          .strict(),
      )
      .optional(),
    /** The view slots a space template offers new views for, in order. See `TemplateMeta.viewSlots`. */
    viewSlots: z.array(z.object({ id: z.string().min(1), label: z.string().optional() }).strict()).optional(),
    /** What a view can be handed. See `TemplateMeta.draws`. */
    draws: z
      .array(
        z
          .object({
            subject: z.enum(['space', 'record', 'agent']),
            entity: z
              .string()
              .regex(/^[A-Z][A-Za-z0-9]*$/)
              .optional(),
            kind: z.string().optional(),
            slot: z.string().optional(),
          })
          .strict(),
      )
      .optional(),
    /** Where the view suits being drawn: a page, a panel. See `TemplateMeta.contexts`. */
    contexts: z.array(z.enum(['page', 'panel'])).optional(),
    /** How this template draws one record, by type. See `TemplateMeta.recordViews`. */
    recordViews: z.record(z.string(), z.union([z.string(), lazySchemaNode])).optional(),
    /** A space template, a view inside one, the app around them, an app's page, a part kept to use again, or the app before a session. See `TemplateMeta.role`. Absent means a space template. */
    role: z.enum(['space', 'view', 'app', 'page', 'part', 'base']).optional(),
    /** A part's example rows, by the query they answer. See `TemplateMeta.sample`. */
    sample: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))).optional(),
    /** The kinds of record a part reads. See `TemplateMeta.kinds`. */
    kinds: z.array(z.string()).optional(),
    /** A view's default URL segment. See `TemplateMeta.segment`. */
    segment: z.string().optional(),
    /** Address parameters kept across navigation inside the space. See `TemplateMeta.keepParams`. */
    keepParams: z.array(z.string()).optional(),
    /** The language the template's own text is written in. See `TemplateMeta.language`. */
    language: z.string().min(1).optional(),
    /** The template's words per language. See `TemplateMeta.messages` and `messagesProblems`. */
    messages: z
      .record(
        z.string().min(1),
        z.record(
          z.string().refine(isMessageKey, 'A message key starts with a letter and holds letters, digits, . and _'),
          z.union([
            z.string(),
            z
              .object({
                zero: z.string().optional(),
                one: z.string().optional(),
                two: z.string().optional(),
                few: z.string().optional(),
                many: z.string().optional(),
                other: z.string(),
              })
              .strict(),
          ]),
        ),
      )
      .optional(),
    /** A view that stays mounted across sibling navigation. See `TemplateMeta.keepAlive`. */
    keepAlive: z.boolean().optional(),
    /** The contracts and modules (required and optional), and the function catalogs this interface names. See `TemplateMeta.requires`. */
    requires: z
      .object({
        contracts: versionedIds.optional(),
        optionalContracts: versionedIds.optional(),
        functions: versionedIds.optional(),
        modules: versionedIds.optional(),
        optionalModules: versionedIds.optional(),
        parts: versionedIds.optional(),
        optionalParts: versionedIds.optional(),
        catalogs: versionedIds.optional(),
        recordTypes: z.record(z.string(), z.string()).optional(),
        workflows: z.record(z.string(), z.string()).optional(),
        operations: z.record(z.string(), z.string()).optional(),
      })
      .strict()
      .optional(),
    /** Fixed chrome this shell paints, for floating panels to clear. See `TemplateMeta.chromeReserve`. */
    chromeReserve: z
      .object({
        top: z.number().optional(),
        bottom: z.number().optional(),
        width: z.number().optional(),
      })
      .optional(),
    /** The bands an app's own chrome holds. See `TemplateMeta.frame`. */
    frame: z
      .object({
        left: z.number().optional(),
        right: z.number().optional(),
        top: z.number().optional(),
        bottom: z.number().optional(),
        narrow: z
          .object({
            left: z.number().optional(),
            right: z.number().optional(),
            top: z.number().optional(),
            bottom: z.number().optional(),
          })
          .strict()
          .optional(),
        // The rail pinned open on a wide window: see `TemplateMeta.frame.open`.
        open: z
          .object({
            left: z.number().optional(),
            right: z.number().optional(),
            top: z.number().optional(),
            bottom: z.number().optional(),
          })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
    /** How an app's edges frame the panels pushing the content aside there. See `TemplateMeta.edges`. */
    edges: z
      .object({ left: zEdgeSetting, right: zEdgeSetting, top: zEdgeSetting, bottom: zEdgeSetting })
      .strict()
      .optional(),
    /** The module settings an app ships with. See `TemplateMeta.settings`. */
    settings: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
    /** Whether a space template scrolls only inside its own panes. See `TemplateMeta.scrollsWithin`. */
    scrollsWithin: z.boolean().optional(),
    /** Whether a space template draws the call itself. See `TemplateMeta.callsInPlace`. */
    callsInPlace: z.boolean().optional(),
    /** Whether an app offers the space's assistant. See `TemplateMeta.offersAssistant`. */
    offersAssistant: z.boolean().optional(),
    /** Whether an app has Activity across the person's spaces. See `TemplateMeta.offersActivity`. */
    offersActivity: z.boolean().optional(),
    /** Whether an app has Messages. See `TemplateMeta.offersMessages`. */
    offersMessages: z.boolean().optional(),
    /**
     * The panels this interface has, and where each starts. See `TemplatePanel`.
     *
     * `node` is checked as a node, through the lazy reference every other nested position uses —
     * the cycle this once worried about is what `z.lazy` is for. Unchecked, a shell's panels were
     * the largest unvalidated region in the repo: 248k of the workshop template's 570k characters.
     * The node inside a panel is walked like any other by the
     * validator's own traversal, which is where its props and component names are verified.
     */
    panels: z
      .array(
        z.object({
          id: z.string(),
          module: z.string().optional(),
          /** Which of a module's panels this places, where it contributes several. */
          dock: z.string().optional(),
          node: lazySchemaNode.optional(),
          title: z.string().optional(),
          snap: z
            .enum(['top-left', 'top', 'top-right', 'right', 'bottom-right', 'bottom', 'bottom-left', 'left'])
            .optional(),
          order: z.number().optional(),
          // How far inboard, where `order` is how far along. See `band` on `TemplatePanel`.
          band: z.number().optional(),
          // Position within a shared seat. See `tab` on `TemplatePanel`.
          tab: z.number().optional(),
          // Start in the template, at the `$panels` outlet of this name. See `home` on `TemplatePanel`.
          home: z.string().optional(),
          // Not promotable. See `fixed` on `TemplatePanel`.
          fixed: z.boolean().optional(),
          size: z.enum(['sm', 'md', 'lg', 'full']).optional(),
          // The opening box in pixels, clamped by the host. See `box` on `TemplatePanel`. Listed
          // because this object is not strict: a key it does not name passes with nothing checked,
          // so `box: { width: '252px' }` would validate and then resolve to NaN.
          box: z.object({ width: z.number().optional(), height: z.number().optional() }).optional(),
          grow: z.number().optional(),
          displace: z.boolean().optional(),
          // The smallest usable box, in pixels — a fact about the content. See `min` on `TemplatePanel`.
          min: z.object({ width: z.number().optional(), height: z.number().optional() }).optional(),
          // One segment or several — see `route` on `TemplatePanel` for why it is a list and why
          // it says *whether* rather than *where*.
          route: z.union([z.string(), z.array(z.string())]).optional(),
          open: z.boolean().optional(),
          // Its titlebar, or not. See `frame` on `TemplatePanel`.
          frame: zPanelFrame.optional(),
        }),
      )
      .optional(),
    stores: z
      .union([
        z.array(z.string()),
        z.record(
          z.string(),
          z.union([
            z.literal(true),
            z.object({
              actions: z.array(z.string()).optional(),
              state: z.array(z.string()).optional(),
            }),
          ]),
        ),
      ])
      .optional(),
    components: z.array(z.string()).optional(),
  })
  .strict();

export const zTemplateSchema: z.ZodType<TemplateSchema> = z
  .object({
    ...schemaNodeShape(),
    author: z.string().optional(),
    templateVersion: z.number().optional(),
    // Required in the format; a reader supplies 1 for a template stored without it (readTemplate).
    schemaVersion: z.number().int().positive(),
    meta: zTemplateMeta,
    _fromSpace: z.boolean().optional(),
    _fromStranger: z.boolean().optional(),
    source: z
      .object({
        bundle: z.string(),
        version: z.string(),
        piece: z.string(),
        hash: z.string().optional(),
        key: z.string().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const zRouteSchema: z.ZodType<RouteSchema> = z
  .object({
    ...schemaNodeShape(),
    path: z.string(),
    redirect: z.string().optional(),
    keepAlive: z.boolean().optional(),
  })
  .strict();
