import {
  APCA_MINIMUM,
  apcaContrast,
  CONTRAST_MINIMUM,
  type ContrastLevel,
  contrastRatio,
  type Gamut,
  isBuiltInRole,
  maxChromaFor,
  namedColourProblem,
  oklchToRgb,
  parseColor,
  type Rgba,
  rgbToOklch,
  roleValueCss,
  themeColourWords,
} from '@we/design-utils';
import type { ChromaticFamily, ColorHueToken, ColorLightnessToken, PaletteHue } from '@we/tokens';
import {
  capitalise,
  CHROMA_CEILING,
  CHROMA_PER_SATURATION,
  CHROMATIC_FAMILIES,
  color,
  COLOR_FAMILIES,
  familySaturationVar,
  FILL_LIGHTNESS,
  HELD_ACCENT_VARS,
  MOTION_ATTRIBUTE,
  RAMP,
  role,
  ROLE_ALIASES,
  ROLE_RELATIVE_FALLBACK,
  SCOPED_FONT_SCALE_VAR,
  STATE_STEPS,
  SURFACE_IMAGE_ROLES,
  surfaceImageVar,
  THEME_DERIVED_VARIABLES,
} from '@we/tokens';

import {
  GRADIENT_NAME,
  namedColours,
  writeComponentOverrides,
  writeMotion,
  writeScales,
  writeScrollbar,
  writeShadows,
  writeTypeStyles,
} from './componentStyles';
import { currentDisplay, onDisplayChange, withDisplay } from './display';
import { applyFontFaces } from './fontFaces';
import type { ThemeOverrides, ThemeRole, ThemeStateSteps } from './overrides';
import { GLOW_REACH, PAINT_ROOM_VAR, paintRoom } from './paintRoom';
import { isThemeName, THEME_PRESETS } from './presets';
import { clearRoleScope, writeRoleScope } from './roleScope';
import { fetchesRemotely } from './sanitiseCss';
import { isImageList, TEXTURE_ATTRIBUTE, TEXTURE_VARS, textureVars } from './texture';
import { type DirectSetting, SETTING_DEFAULTS, THEME_SETTING_VARIABLES, writeThemeSettings } from './themeSettings';
import { washRoles } from './tints';

/**
 * The chroma taper at step 500, as CSS rather than as a number computed here.
 *
 * The lightness beside it is already `var(--we-color-lightness-500)` — the post-ramp value, which
 * moves with the theme's floor, ceiling and polarity — so a taper baked at build time is taken at a
 * lightness this gradient is not being drawn at. Written as the same expression the generated ramp
 * uses, so the two cannot disagree.
 *
 * At 500 the difference is small, because 500 is the ramp's polarity fixed point: 0.800 light and
 * 0.792 dark. It is written this way anyway — a number that happens to be nearly right is how the
 * JS and CSS models of this came to disagree by 2.3× at step 200 without anyone noticing.
 */
const TAPER_500 = '2 * max(0, min(var(--we-color-lightness-500), 1 - var(--we-color-lightness-500)))';

/** camelCase role name → --we-role-<kebab-case> custom property. */
export function roleVar(role: ThemeRole): string {
  return `--we-role-${role.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
}

/**
 * What a role *renders as* — which is not what `getPropertyValue` returns.
 *
 * ## The bug this exists to fix
 *
 * A custom property has no type. `getComputedStyle(root).getPropertyValue('--we-role-text-muted')`
 * hands back the declaration's **token stream**, substituted but unevaluated — for a parametric role
 * that is the literal string `oklch(calc(0.2 + (0.51 - 1) * -1 * (1.21 - 0.2)) calc(26 / 100 * …) 288)`.
 * `parseColor` returns null for it, every derivation that read a role this way hit its `continue`,
 * and the whole measure-and-correct layer quietly did nothing.
 *
 * It was invisible because it *degrades to the declared default*, which is a plausible colour. And
 * it worked in exactly the cases somebody would spot-check: a role pinned to a literal parses, so
 * a theme that hand-pinned its way out of a problem measured correctly, while the parametric
 * defaults the derivations exist to correct never got corrected. `contrast.test.ts` resolves those
 * expressions arithmetically itself, so it modelled derivations that were not running and went
 * green over it.
 *
 * ## Why a probe element
 *
 * The only thing that evaluates a `var()`/`calc()` chain is the browser, and it will only do it for
 * a property that has a type. So assign the role to a real colour property on a real element and
 * read *that* back: `backgroundColor` computes to an `rgb()` string whatever the chain contained.
 *
 * The probe lives inside `root` so it inherits the theme being applied — a probe on `document.body`
 * would read the ambient theme when a scoped theme is what is being measured. It is inert: no size,
 * no paint, no pointer, and `position: absolute` keeps it out of layout.
 */
function readRoles(
  root: HTMLElement,
  roles: readonly ThemeRole[],
): { colours: Map<ThemeRole, Rgba>; neutralHue: string } {
  /*
    One child per role, every one written before anything is read.

    Reading a role meant writing the probe's background and asking for its computed value, and that
    write-then-read is a style recalculation each time round — not of the probe alone, but of every
    element whose style could have depended on it, which with the theme's own writes still pending
    is the whole document. Thirty-odd roles were thirty-odd recalculations: 900 ms a frame on a
    5,700-element page, which is what made a colour slider crawl. Written first and read after, the
    first read pays for one recalculation and the rest answer from it.
  */
  const doc = root.ownerDocument;
  const probe = doc.createElement('div');
  probe.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden;pointer-events:none';
  const cells = roles.map((role) => {
    const cell = doc.createElement('div');
    cell.style.backgroundColor = `var(${roleVar(role)})`;
    probe.appendChild(cell);
    return cell;
  });
  root.appendChild(probe);
  const view = doc.defaultView;
  const colours = new Map<ThemeRole, Rgba>();
  cells.forEach((cell, i) => {
    const colour = parseColor((view?.getComputedStyle(cell).backgroundColor ?? '').trim());
    if (colour) colours.set(roles[i], colour);
  });
  // Read before the probe goes: removing it is a mutation, and a read after it a second recalculation.
  const neutralHue = view?.getComputedStyle(root).getPropertyValue('--we-color-neutral-hue').trim() || '264';
  probe.remove();
  return { colours, neutralHue };
}

/**
 * Every role's parametric default, as custom properties.
 *
 * The tokens CSS declares these at :root, which is enough for the document theme and not enough for
 * a theme applied anywhere else. A custom property containing var() is substituted where it is
 * *declared*, so `--we-role-surface: var(--we-color-neutral-0)` computes against :root's colours and
 * inherits downward as a finished value — a scoped space theme could redeclare every colour token on
 * its wrapper and its unpinned roles would still be painted from the personal theme's scale. It is
 * the same hazard `themeParametersToStyle` already re-declares the colour formulas for, and the same one that
 * put an explicit `color:` on the scoped wrapper in TemplateLayout.
 */
const ROLE_DEFAULT_VARS: Record<string, string> = Object.fromEntries(
  Object.entries<string>({ ...role, ...(supportsRelativeColor() ? {} : ROLE_RELATIVE_FALLBACK) }).map(
    ([name, value]) => [roleVar(name as ThemeRole), value],
  ),
);

/**
 * Whether the elevation stack can be expressed as a relationship, or has to fall back to the scale.
 *
 * The tokens CSS carries an `@supports` fallback of its own, but these are written as *inline*
 * custom properties on the theme root, and an inline declaration beats any stylesheet — so without
 * the same test here the fallback would be overwritten by the thing it exists to replace.
 *
 * Unknown counts as supported. Off a browser — a test, a build step — there is no rendering to be
 * wrong about, and answering "unsupported" there would mean every unit test measured the fallback
 * rather than what ships.
 */
function supportsRelativeColor(): boolean {
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return true;
  return CSS.supports('color', 'oklch(from red calc(l + 0.1) c h)');
}

/** Maps shadowIntensity preset to the CSS box-shadow value emitted as --we-theme-shadow. */
/**
 * What `shadowIntensity` writes: how strong every shadow step is, and which step a surface rests at.
 *
 * The strength scales the alpha of all four steps (see shadow.ts in @we/tokens), so `shadow: 'md'`
 * anywhere follows the setting; the resting step is what a Card wears by default.
 */
const SHADOW_INTENSITY_VALUES: Record<NonNullable<ThemeOverrides['shadowIntensity']>, Record<string, string>> = {
  flat: { '--we-theme-shadow-strength': '0', '--we-theme-shadow': 'none' },
  subtle: { '--we-theme-shadow-strength': '0.6', '--we-theme-shadow': 'var(--we-shadow-sm)' },
  elevated: { '--we-theme-shadow-strength': '1', '--we-theme-shadow': 'var(--we-shadow-md)' },
  dramatic: { '--we-theme-shadow-strength': '1.8', '--we-theme-shadow': 'var(--we-shadow-xl)' },
};

/** What `glowIntensity` writes: how bright and how wide `shadow: 'glow'` is. */
const GLOW_INTENSITY_VALUES: Record<NonNullable<ThemeOverrides['glowIntensity']>, Record<string, string>> = {
  none: { '--we-theme-glow-strength': '0', '--we-theme-glow-size': `${GLOW_REACH.none}px` },
  subtle: { '--we-theme-glow-strength': '0.2', '--we-theme-glow-size': `${GLOW_REACH.subtle}px` },
  medium: { '--we-theme-glow-strength': '0.35', '--we-theme-glow-size': `${GLOW_REACH.medium}px` },
  strong: { '--we-theme-glow-strength': '0.55', '--we-theme-glow-size': `${GLOW_REACH.strong}px` },
};

/** Maps animationSpeed preset to the --we-transition-N overrides applied globally. */
const ANIMATION_SPEED_VARS: Record<NonNullable<ThemeOverrides['animationSpeed']>, Record<string, string>> = {
  none: {
    '--we-transition-100': '0ms',
    '--we-transition-200': '0ms',
    '--we-transition-300': '0ms',
    '--we-transition-400': '0ms',
    '--we-transition-500': '0ms',
  },
  fast: {
    '--we-transition-100': '25ms',
    '--we-transition-200': '75ms',
    '--we-transition-300': '125ms',
    '--we-transition-400': '250ms',
    '--we-transition-500': '500ms',
  },
  normal: {},
  slow: {
    '--we-transition-100': '100ms',
    '--we-transition-200': '300ms',
    '--we-transition-300': '500ms',
    '--we-transition-400': '1000ms',
    '--we-transition-500': '2000ms',
  },
};

/**
 * The variable each direct setting writes — from the settings registry (`themeSettings.ts`), kept under
 * this name because `themeFamily.test.ts` cross-checks the shape and density groups against it.
 */
export const THEME_CSS_MAP: Record<DirectSetting, string> = THEME_SETTING_VARIABLES;

/** The saturation variable each family's ramp reads: neutral its own, every other family its own. */
const familySatVar = (family: ColorHueToken): string =>
  family === 'neutral' ? '--we-color-neutral-saturation' : familySaturationVar(family);

const LIGHTNESS_STEPS = Object.keys(color.lightness) as ColorLightnessToken[];
/** Every family with a ramp, neutral included. */
const RAMP_FAMILIES = Object.keys(color.hues) as ColorHueToken[];

/** Whether a theme sets anything that moves a colour family's ramp. */
function movesColour(theme: ThemeOverrides): boolean {
  return (Object.keys(theme) as (keyof ThemeOverrides)[]).some(
    (key) => key === 'palette' || key === 'saturation' || /(Hue|Saturation)$/.test(key),
  );
}

/**
 * A theme's **parameters** as CSS custom properties — its inputs and its role defaults, and nothing
 * that has to be measured.
 *
 * ## This is not how you put a theme on an element
 *
 * Use `applyThemeVars` for that. The difference is not cosmetic and it is not discoverable from a
 * return type: everything derived — the per-hue chroma ceilings, a fill moved until some label fits
 * on it, the label chosen against where that fill landed, the corrected foregrounds, the direction a
 * hover travels — is *measured* at apply time, because resolving a var()/calc() chain to a colour is
 * something only a browser can do. None of it can come out of a function that returns an object.
 *
 * Left out, those variables do not go missing. Custom properties inherit, so an element carrying
 * only these renders through **the ambient theme's** measurements — a green theme inside a violet
 * app drawn with a violet's chroma ceilings, looking plausible and being wrong. It was written this
 * way in six places before the distinction was understood: the document root, the scoped template
 * wrapper, the theme editor's preview strip, its role swatches, its colour picker, and both of the
 * renderer's themed-node wrappers. Every one of them looked correct until the ambient theme differed
 * from the one being shown.
 *
 * What it is legitimately for: reading a theme's *parameters* back — the sliders' starting values,
 * the palette a picker offers — where the derived half is not wanted.
 *
 * The old name was `themeToStyle`, which read as "turn this theme into a style you can apply", and
 * six people-shaped decisions followed that reading.
 *
 * CSS custom properties are resolved at the element where they are DEFINED,
 * not where they are inherited.  :root defines derived tokens like
 *   --we-color-accent-500: hsl(var(--we-color-accent-hue) ...)
 * which are computed once using :root's values.  Children inherit the computed
 * color, so overriding --we-color-accent-hue on a descendant has no effect
 * unless we ALSO re-declare the derived token formulas on that descendant.
 *
 * When a named theme is used (themeName), the CSS theme file sets the input
 * variables via [data-we-theme] selectors. We unconditionally re-declare ALL
 * derived formulas so they resolve locally against whatever inputs the theme sets.
 */
/**
 * Where a theme named on a node finds its settings, beyond the built-ins.
 *
 * `{ themeName: 'x' }` on a schema node resolved its parameters only when `x` was a built-in preset;
 * a theme somebody installed or wrote got its stylesheet (the store injects that by name) and none
 * of its settings, so it rendered as its CSS over whatever theme was ambient. The app knows its
 * installed themes and this package does not, so the app registers how to look one up. Read inside
 * the renderer's effect, so a lookup that reads reactive state re-applies the theme when it arrives.
 */
type NamedThemeLookup = (name: string) => ThemeOverrides | undefined;
/*
  Every lookup registered and not yet taken away, oldest first; the newest is the one asked. A stack
  rather than one slot because more than one app composition can be alive in a process, and they do
  not end in the order they began: one ending takes away its own lookup and leaves a newer one's.
*/
const namedThemeLookups: NamedThemeLookup[] = [];

/** Register how a theme named on a node is found. Returns the taking away, which removes this lookup and no other. */
export function registerNamedThemes(lookup: NamedThemeLookup): () => void {
  namedThemeLookups.push(lookup);
  let registered = true;
  return () => {
    // Once: a second call must not take away another registration of the same lookup.
    if (!registered) return;
    registered = false;
    const at = namedThemeLookups.lastIndexOf(lookup);
    if (at >= 0) namedThemeLookups.splice(at, 1);
  };
}

let presetComponentVars: Record<string, string> | undefined;
/**
 * Every component variable a built-in theme writes, with no value: what a theme starts from before it
 * writes its own. One applied inside another otherwise kept the overrides of the theme around it, and a
 * space in a light theme drew its headings in the dark app's lilac. Only the built-ins' are known here,
 * so an override in a theme somebody wrote still reaches a theme inside it that does not set the same.
 */
function clearedComponentVars(): Record<string, string> {
  if (!presetComponentVars) {
    const written: Record<string, string> = {};
    for (const preset of Object.values(THEME_PRESETS)) writeComponentOverrides(preset.parameters, written);
    presetComponentVars = Object.fromEntries(Object.keys(written).map((name) => [name, 'initial']));
  }
  return presetComponentVars;
}

/** A named theme's settings: a built-in preset's, else whatever the app registered. */
function namedThemeParameters(name: string): ThemeOverrides | undefined {
  if (isThemeName(name)) return THEME_PRESETS[name].parameters;
  return namedThemeLookups[namedThemeLookups.length - 1]?.(name);
}

/**
 * The body type, declared where a theme applies — the document and every scoped wrapper.
 *
 * Text inherits it from here, which is what lets a type role set on a component reach the words
 * inside it. Declared on the theme's element rather than once at `:root`, because a custom property
 * is resolved where it is declared: a space theme's own `--we-font-family` has to be read on the
 * space's wrapper, or its text would inherit a face resolved against the document's theme.
 */
/** What a theme that states a body size sets its running text in. */
const BODY_FONT_SIZE = 'var(--we-type-body-size)';

/** The documents whose `<body>` this module sized, so a later theme with no body size can undo it. */
const sizedBodies = new WeakSet<Document>();

export const BODY_TYPE: Record<string, string> = {
  'font-family': 'var(--we-type-body-family, var(--we-font-family))',
  'font-weight': 'var(--we-type-body-weight, normal)',
  'letter-spacing': 'var(--we-type-body-letter-spacing, var(--we-theme-letter-spacing, normal))',
  'line-height': 'var(--we-type-body-line-height, var(--we-theme-line-height, normal))',
  'text-transform': 'var(--we-type-body-text-transform, none)',
  'font-stretch': 'var(--we-type-body-stretch, normal)',
  color: 'var(--we-type-body-color, var(--we-role-text))',
};

/** Drop absent keys so a spread cannot blank a preset value with an explicit `undefined`. */
function stripUndefined(theme: ThemeOverrides): ThemeOverrides {
  return Object.fromEntries(Object.entries(theme).filter(([, value]) => value !== undefined));
}

/**
 * A theme with its unpinned roles taken out: a role a theme states as `''` is not pinned by it, and
 * not by its base preset either.
 *
 * The one way to undo a preset's pin. Roles merge key by key, so leaving a role out of a theme keeps
 * the preset's — right almost always, and wrong when somebody has just picked a new accent on a fork
 * of `dark`, whose own accent is a formula of the accent settings scaled to its identity colour. An
 * empty value drops the pin, so the role is the parametric one and the corrections reach it.
 */
export function withoutUnpinned(theme: ThemeOverrides): ThemeOverrides {
  if (!theme.roles || !Object.values(theme.roles).includes('')) return theme;
  const roles = Object.fromEntries(Object.entries(theme.roles).filter(([, value]) => value !== ''));
  return { ...theme, roles };
}

export function themeParametersToStyle(
  overrides: ThemeOverrides,
  /** Restate the lightness steps and every ramp whatever the theme sets: below the document, where they are otherwise inherited from the theme around it. */
  scoped = false,
): Record<string, string> {
  /*
    A named theme brings its own parameters.

    `{ themeName: 'cyberpunk' }` used to re-declare the colour *formulas* while leaving their
    *inputs* — multiplier, subtractor, saturation — inherited from whatever theme was ambient. So a
    scoped cyberpunk inside a light app got cyberpunk's shapes over light's lightness curve: the
    section looked wrong in a way that was hard to name, and right only when the app already
    happened to be on that theme.

    Resolving the preset here rather than duplicating the numbers into each theme's CSS keeps the
    design system owning theme parameters as data — and it means every built-in works immediately,
    with no per-theme edit. Explicit overrides still win, so `{ themeName: 'cyberpunk', accentHue:
    320 }` is cyberpunk with a different accent, which is what it reads as.
  */
  // Widened to the vocabulary: `THEME_PRESETS` is `as const`, so its inferred union only carries
  // `roles` on the members that happen to pin one, and reading it off the union does not typecheck.
  const preset: ThemeOverrides | undefined = overrides.themeName
    ? namedThemeParameters(overrides.themeName)
    : undefined;
  /*
    `roles` merges key by key; every other override replaces.

    A shallow spread was clobbering: pinning one role on a preset that pins its own discarded all of
    them. Editing the accent on `channels` dropped the twelve measured surface and text pins that
    make it look like `channels` at all, and the theme fell apart from a single colour click. The
    user's pin still wins per role — it is the *unpinned* ones that keep the preset's value now,
    which is what "override" means everywhere else in this object.
  */
  const explicit = stripUndefined(overrides);
  const merged: ThemeOverrides = preset
    ? {
        ...preset,
        ...explicit,
        ...(preset.roles || explicit.roles ? { roles: { ...preset.roles, ...explicit.roles } } : {}),
      }
    : overrides;
  const theme = withoutUnpinned(merged);

  // Role defaults first, so an explicit pin below overwrites its own default rather than sitting
  // beside it. See ROLE_DEFAULT_VARS for why they are re-declared at all.
  const style: Record<string, string> = { ...ROLE_DEFAULT_VARS };
  // A theme drawn with washed tints: every family's, as defaults, so its pins below still win.
  for (const [name, value] of Object.entries(washRoles(theme))) style[roleVar(name as ThemeRole)] = value;
  const hasNamedTheme = !!theme.themeName;

  /*
    The variables the token CSS works out on `:root` from a setting — border and ring width, every
    spacing and font-size step — restated here, because a custom property is settled where it is
    declared. Without them a theme applied anywhere but the document set its inputs on its own
    element and changed nothing below it. Always written, like the aliases further down: cheap to
    over-apply, and a theme that leaves them unset gets exactly the document's values.
  */
  Object.assign(style, THEME_DERIVED_VARIABLES);

  // 1. Every direct setting, as the settings registry says to write it.
  writeThemeSettings(theme, style);

  // The lightness bounds are authored as percentages and written unitless — see the registry entry:
  // the chroma taper divides by them, and `calc()` cannot divide a percentage into a chroma.

  // `polarity` is the one authored key that is a word rather than a value; it expands to the two
  // numbers the ramp formula multiplies by. See RAMP in @we/tokens for why those are not authored.
  if (theme.polarity !== undefined) {
    style['--we-color-ramp-offset'] = String(RAMP[theme.polarity].offset);
    style['--we-color-ramp-direction'] = String(RAMP[theme.polarity].direction);
    // Which way a hover moves is polarity's business too: away from the page, and the page is at
    // the opposite end in each.
    style['--we-state-hover'] = String(STATE_STEPS[theme.polarity].hover);
    style['--we-state-active'] = String(STATE_STEPS[theme.polarity].active);
  }
  // A design's own step strength, after polarity's, whichever direction that chose.
  if (theme.stateSteps?.hover !== undefined) style['--we-state-hover'] = String(-Math.abs(theme.stateSteps.hover));
  if (theme.stateSteps?.active !== undefined) style['--we-state-active'] = String(-Math.abs(theme.stateSteps.active));

  // shadowIntensity → --we-theme-shadow (used by Card and other surface components)
  if (theme.shadowIntensity) Object.assign(style, SHADOW_INTENSITY_VALUES[theme.shadowIntensity]);
  if (theme.glowIntensity) Object.assign(style, GLOW_INTENSITY_VALUES[theme.glowIntensity]);
  // A design's own shadows, after the intensity, so its resting `surface` wins over the preset's.
  writeShadows(theme, style);
  // How far anything the theme draws paints past its box: the room a scrolling box keeps. See paintRoom.
  style[PAINT_ROOM_VAR] = `${paintRoom(theme)}px`;

  // animationSpeed → override --we-transition-N tokens consumed by all primitives
  if (theme.animationSpeed) {
    Object.assign(style, ANIMATION_SPEED_VARS[theme.animationSpeed]);
  }
  writeMotion(theme, style);

  // Type roles and component overrides: plain variables, read by chains where components draw.
  Object.assign(style, BODY_TYPE);
  writeScales(theme, style);
  writeTypeStyles(theme, style);
  Object.assign(style, clearedComponentVars());
  writeComponentOverrides(theme, style);

  /*
    Surface images: gradients, and images the theme carries as `data:` URLs, since a theme comes
    from other people and any other URL would report who opened it. Anything else is dropped.

    Every role is written, `none` where this theme has no image for it. A theme applied below the
    document — a card drawn in the theme it shows — otherwise inherited the images of the theme
    around it, and a plain light theme inside a glowing app was drawn wearing the app's glow.
  */
  for (const role of SURFACE_IMAGE_ROLES) {
    const image = theme.surfaceImages?.[role];
    style[surfaceImageVar(role)] = image && isImageList(image) ? image : 'none';
  }

  // The texture over everything: variables the token stylesheet's texture layer reads. A texture with
  // a problem writes none, so a root carries a layer only when there is something to draw in it.
  Object.assign(style, textureVars(theme.texture));

  /*
    Semantic roles → pin individual --we-role-* variables. Roles not listed keep their parametric
    defaults over the scale (declared in the tokens CSS). A name that is no built-in role is a colour
    the theme adds, written the same way, so a template's `bg: 'wash'` reads it. A value may name a
    role, one of the theme's own colours or a ramp position (`roleValueCss`).
  */
  if (theme.roles) {
    const named = namedColours(theme);
    for (const [role, value] of Object.entries(theme.roles)) {
      if (value === undefined) continue;
      if (!isBuiltInRole(role) && namedColourProblem(role)) continue;
      style[roleVar(role as ThemeRole)] = roleValueCss(String(value), named);
    }
  }

  /*
    Tell the browser which way round its own widgets go.

    Everything the UA draws itself — the popup behind a time input's showPicker(), scrollbars,
    a <select>'s native dropdown — is coloured for `color-scheme`, not for any token, and no CSS
    reaches it. A dark theme that never says so gets light-scheme widgets: a white time picker over
    a dark panel. Darkness here is not a separate flag to keep in sync — it is read from `polarity`,
    which is the same thing said once. A theme that does not state a polarity inherits the ambient
    scheme, which is also right: it did not change one.
  */
  if (theme.polarity !== undefined) {
    style['color-scheme'] = theme.polarity;
  }

  // 2. Re-declare neutral-hue linkage when the accent's hue is explicitly overridden
  if (theme.accentHue !== undefined && theme.neutralHue === undefined) {
    style['--we-color-neutral-hue'] = 'var(--we-color-accent-hue)';
  }

  // 2b. The palette, as a set and per hue.
  if (theme.palette) {
    const { saturation, lightness, hues } = theme.palette;
    if (saturation !== undefined) style['--we-color-palette-saturation'] = String(saturation);
    if (lightness !== undefined) style['--we-color-palette-lightness'] = String(lightness);
    for (const [hue, own] of Object.entries(hues ?? {}) as [
      PaletteHue,
      { hue?: number; lightness?: number; saturation?: number },
    ][]) {
      if (own?.hue !== undefined) style[`--we-color-${hue}-hue`] = String(own.hue);
      if (own?.lightness !== undefined) style[`--we-${hue}-lightness`] = String(own.lightness);
      // Ahead of the palette's own saturation, which the hue otherwise falls back to.
      if (own?.saturation !== undefined) style[familySaturationVar(hue)] = String(own.saturation);
    }
  }

  // 3. Re-declare lightness scale
  // A named theme may move the ramp from its own CSS, so always re-declare.
  const affectsLightness =
    scoped ||
    hasNamedTheme ||
    theme.polarity !== undefined ||
    theme.lightnessFloor !== undefined ||
    theme.lightnessCeiling !== undefined;
  if (affectsLightness) {
    for (const step of LIGHTNESS_STEPS) {
      const base = parseFloat(color.lightness[step]);
      style[`--we-color-lightness-${step}`] =
        `calc(var(--we-color-lightness-floor) + (${base / 100} - var(--we-color-ramp-offset)) * ` +
        `var(--we-color-ramp-direction) * (var(--we-color-lightness-ceiling) - var(--we-color-lightness-floor)))`;
    }
  }

  // 4. Re-declare every family's ramp when anything moving colour or lightness is set. Named themes:
  // always (their CSS may change any input, and duplicating the theme's values here is not worth it).
  const affectsRamps = hasNamedTheme || affectsLightness || movesColour(theme);
  for (const family of RAMP_FAMILIES) {
    if (!affectsRamps) break;
    const satVar = familySatVar(family);
    for (const step of LIGHTNESS_STEPS) {
      // The taper reads the step's *rendered* lightness, exactly as the generated CSS does — baked
      // from the base lightness it inverts along the ramp. See the note in generate-css.ts.
      const l = `var(--we-color-lightness-${step})`;
      style[`--we-color-${family}-${step}`] =
        `oklch(${l} ` +
        `calc(var(${satVar}) / 100 * var(--we-color-${family}-chroma-max, ${CHROMA_CEILING}) * ` +
        `2 * max(0, min(${l}, 1 - ${l}))) ` +
        `var(--we-color-${family}-hue))`;
    }
  }

  /*
    4b. The aliases other stylesheets declare at `:root` in terms of a role.

    A custom property is substituted where it is *declared*. `--we-ring-color: var(--we-role-focus)`
    lives at `:root` in the tokens CSS, so it resolves against documentElement's focus role and
    inherits downward as a finished colour — which is correct for the document theme and wrong for
    every scoped one. A space theme could move its primary hue, watch `--we-role-focus` follow on its
    own wrapper, and still paint every avatar ring in the *personal* theme's colour, because the
    alias had already been resolved a level up.

    That is the same hazard `TemplateLayout` re-declares `color` for, and the same one this function
    already re-declares the colour formulas for. These are the rest of the family: an alias is only
    safe if it is restated wherever the theme is.

    Cheap to over-apply and expensive to miss, so they go out with every theme rather than being
    gated on which parameters changed.
  */
  for (const [prop, value] of Object.entries(ROLE_ALIASES)) style[prop] = value;
  // Its own token rather than an alias entry — see the note on ROLE_ALIASES for why it is not there.
  // The scrollbar, every variable of it — see `writeScrollbar`.
  writeScrollbar(theme, style);

  // 5. Re-declare the accent gradient when its hue, saturation or the ramp may have changed.
  if (affectsRamps) {
    style['--we-gradient-accent'] =
      `linear-gradient(135deg, ` +
      `oklch(var(--we-color-lightness-500) calc(min(var(--we-color-accent-saturation) * ${CHROMA_PER_SATURATION}, ${CHROMA_CEILING}) * ${TAPER_500}) calc(var(--we-color-accent-hue) - 30)) 0%, ` +
      `oklch(var(--we-color-lightness-500) calc(min(var(--we-color-accent-saturation) * ${CHROMA_PER_SATURATION}, ${CHROMA_CEILING}) * ${TAPER_500}) calc(var(--we-color-accent-hue) + 30)) 100%)`;
  }
  /*
    The theme's own gradients by name, `--we-gradient-<name>`, which `bg: 'gradient-<name>'`, a
    component's `fill` and a `we-text`'s `gradient` draw. A design's own accent gradient wins over the
    one drawn from the hue. Roles, the theme's own colours (in either spelling) and ramp positions
    named inside are the theme's colours (`themeColourWords`); one that would fetch is dropped.
  */
  for (const [name, value] of Object.entries(theme.gradients ?? {})) {
    if (!value || !GRADIENT_NAME.test(name) || fetchesRemotely(value)) continue;
    style[`--we-gradient-${name}`] = themeColourWords(value);
  }

  /*
    The font scale, two ways at once, and `applyThemeVars` keeps whichever the element needs.

    At the document it sets the root font size, which every `rem` follows. Below the document `rem`
    cannot move — it is the root's — so the scoped variable carries it instead and the font-size and
    spacing steps restated above multiply by it. Never both on one element: they would compound.
  */
  if (theme.fontScale !== undefined) {
    style['font-size'] = `${theme.fontScale * 16}px`;
    style[SCOPED_FONT_SCALE_VAR] = String(theme.fontScale);
  }
  /*
    The body's size only where a theme states one. Unstated, text keeps the size it inherits, as it
    always has; stated, the theme's running text is that size wherever the theme applies, which is
    what a design's body size means. Without this the role's size reached only `we-text variant="body"`.
    After the font scale: below the document the steps carry the scale themselves, so the scope's own
    size is the body's. At the document `applyThemeVars` moves it to the body (see there).
  */
  if (theme.typeStyles?.body?.size !== undefined) style['font-size'] = BODY_FONT_SIZE;

  /*
    No parameter may fetch.

    A space's theme and a template's scoped theme come from other people, and a role pinned to
    `url(https://…)` lands in every `background: var(--we-role-…)`: a beacon that reports who
    opened the space, from where and when. `sanitiseCss` closes that for stylesheets; parameters
    become custom properties without ever being one, so the same check runs here.
  */
  for (const [property, value] of Object.entries(style)) {
    if (fetchesRemotely(value)) delete style[property];
  }

  // The accent this root draws, held where a tone cannot re-point it, for `tone: 'accent'` to read
  // back — see HELD_ACCENT_VARS in @we/tokens.
  Object.assign(style, HELD_ACCENT_VARS);

  return style;
}

/**
 * Write a theme's variables onto an element, removing exactly the ones the previous theme set.
 *
 * The removal bookkeeping is the whole reason this is a function rather than a loop at each call
 * site. Clearing with `style.cssText = ''` is the obvious shortcut and is wrong: the root is shared,
 * and a host publishes layout variables there too. Doing that deleted `--we-chrome-right` and
 * `--we-chrome-transition` along with the old theme, so every piece of chrome positioned against a
 * docked panel snapped to the window edge and stayed there until something happened to recompute it.
 * Dragging the panel healed it, which was the tell — a repaint fixing a value nobody had recalculated.
 *
 * State is per element, so two roots (a page and a space-scoped subtree) do not clear each other's
 * variables.
 */
const appliedThemeVars = new WeakMap<HTMLElement, Set<string>>();

/**
 * Remove every variable a previous `applyThemeVars` put on this element.
 *
 * The counterpart to applying, and needed because "no theme here" is a real state rather than a
 * theme of its own: a scoped space theme is applied to the template wrapper, and turning scoping off
 * has to leave that wrapper *inheriting* from the document root again. Writing the default theme
 * onto it instead would declare a whole palette there and cut it off from the document — which
 * looks like it works, until the document theme changes underneath and the template does not follow.
 *
 * Only what was applied is removed. The wrapper carries layout variables the shell publishes on the
 * same element, and clearing `style.cssText` would take those with it — the same hazard
 * `applyThemeVars` documents for the root.
 */
export function clearThemeVars(root: HTMLElement): void {
  const previous = appliedThemeVars.get(root);
  if (!previous) return;
  for (const prop of previous) root.style.removeProperty(prop);
  appliedThemeVars.delete(root);
  // No longer a theme root, so a change of display preferences leaves it alone, and the faces its
  // theme carried go unless another theme on screen carries them too.
  appliedThemes.delete(root);
  applyFontFaces(root, {});
  root.removeAttribute?.(TEXTURE_ATTRIBUTE);
  clearRoleScope(root);
}

/**
 * How long the switch itself cross-fades for, and how long the window stays open.
 *
 * The window has to outlast the fade or the duration is withdrawn mid-flight and everything jumps to
 * its new colour. The margin is generous because it costs nothing: while it is open the only
 * difference is that a colour change would animate, and no colour is changing.
 */
const SWITCH_DURATION_MS = 250;
const SWITCH_WINDOW_MS = 400;
const switchTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

export interface ApplyThemeOptions {
  /**
   * Whether this application is a *switch* — one theme replacing another — or a continuous edit.
   *
   * A switch cross-fades. An edit must not: the editor re-applies on every frame of a slider drag,
   * and each application was re-arming a 250ms fade, so anything whose background animates spent the
   * whole drag chasing a colour it never caught up with. The primary button lagged visibly behind
   * the text and the focus ring beside it, which do not animate, and it read as the derivations
   * being slow when it was the fade.
   *
   * Defaults to true, so every existing caller keeps the behaviour it had.
   */
  crossFade?: boolean;
}

/*
  Every root a theme is applied to, with what was asked for, so a change of display preferences can
  redo them all. Held weakly: a wrapper that unmounts is collected, and is skipped when it no longer
  answers.
*/
const appliedRoots = new Set<WeakRef<HTMLElement>>();
const appliedThemes = new WeakMap<HTMLElement, { theme: ThemeOverrides; options?: ApplyThemeOptions }>();

/*
  A live edit — a slider being dragged — and the roots themed while it lasted.

  Measuring a theme costs two whole-document style recalculations (the chroma ceilings read the hues
  the theme resolved to; the contrast derivation reads the roles), and a drag re-applies the theme
  every frame. While one is under way each apply writes the theme's settings and keeps the ceilings
  and corrections the root already had, which are a frame stale at worst; when it ends, every root
  themed during it is applied once in full.
*/
let liveEdit = false;
const liveRoots = new Set<HTMLElement>();
const appliedDerived = new WeakMap<HTMLElement, Map<string, string>>();

/** A family's own role, which a held slider may be moving: `--we-role-teal-text`, `--we-role-on-accent`. */
const FAMILY_ROLE_VAR = new RegExp(`^--we-role-(on-)?(${[...CHROMATIC_FAMILIES, 'neutral'].join('|')})(-|$)`);

/**
 * Say a theme is being changed continuously — while a slider is held — or that it has stopped. See
 * above. Ending a live edit re-applies, measured, every root a theme reached while it lasted.
 */
export function setThemeLive(live: boolean): void {
  if (liveEdit === live) return;
  liveEdit = live;
  if (live) return;
  for (const root of [...liveRoots]) {
    const applied = appliedThemes.get(root);
    if (applied && root.isConnected) applyThemeVars(root, applied.theme, applied.options);
  }
  liveRoots.clear();
}

/*
  Re-apply every themed root when the person's display needs change. Registered on the first apply,
  not at load: display.ts measures contrast through this module, so the two load each other.
*/
let followingDisplay = false;
function followDisplay(): void {
  if (followingDisplay) return;
  followingDisplay = true;
  onDisplayChange(reapplyAll);
}

function reapplyAll(): void {
  for (const ref of appliedRoots) {
    const root = ref.deref();
    const applied = root && appliedThemes.get(root);
    if (!root || !applied || !root.isConnected) {
      appliedRoots.delete(ref);
      continue;
    }
    applyThemeVars(root, applied.theme, applied.options);
  }
}

/*
  What a theme below the document leaves unset, reset to WE's defaults rather than inherited.

  A theme writes only what it states, and a custom property it does not write is inherited. At the
  document that inheritance is from the token CSS, which is the defaults. Below it, it is from the
  theme around it: a card in the Look section drawn in a theme that does not state its saturation, a
  shadow or a polarity took the space's, so choosing a theme for the space changed the other cards,
  and a library preview looked different in every space. Each variable here is written only when the
  theme has not written it.
*/
const SCOPED_RESETS: Record<string, string> = {
  ...SETTING_DEFAULTS,
  // `polarity`'s two numbers and the hover steps that follow it, at the light defaults the token CSS has.
  '--we-color-ramp-offset': String(RAMP.light.offset),
  '--we-color-ramp-direction': String(RAMP.light.direction),
  '--we-state-hover': String(STATE_STEPS.light.hover),
  '--we-state-active': String(STATE_STEPS.light.active),
  'color-scheme': 'light',
  // Shadow and glow strength, the palette and the font scale, none of them declared on `:root`.
  ...Object.fromEntries(Object.keys(SHADOW_INTENSITY_VALUES.flat).map((name) => [name, 'initial'])),
  ...Object.fromEntries(Object.keys(GLOW_INTENSITY_VALUES.none).map((name) => [name, 'initial'])),
  [PAINT_ROOM_VAR]: 'initial',
  '--we-color-palette-saturation': 'initial',
  '--we-color-palette-lightness': 'initial',
  [SCOPED_FONT_SCALE_VAR]: 'initial',
};

function startFromDefaults(styles: Record<string, string>): void {
  for (const [name, value] of Object.entries(SCOPED_RESETS)) if (!(name in styles)) styles[name] = value;
}

export function applyThemeVars(root: HTMLElement, asked: ThemeOverrides, options?: ApplyThemeOptions): void {
  // The person's display needs over whatever was asked for — here, so no caller can leave them out.
  // See display.ts.
  followDisplay();
  if (!appliedThemes.has(root) && typeof WeakRef === 'function') appliedRoots.add(new WeakRef(root));
  appliedThemes.set(root, { theme: asked, options });
  const display = currentDisplay();
  const theme = withDisplay(asked, display);
  // The document says whether motion is reduced, for the rules and timers a theme's tokens do not
  // reach — see MOTION_ATTRIBUTE in @we/tokens.
  if (root === root.ownerDocument?.documentElement) root.setAttribute?.(MOTION_ATTRIBUTE, display.motion);
  applyFontFaces(root, theme);
  const scoped = root !== root.ownerDocument?.documentElement;
  const styles = themeParametersToStyle(theme, scoped);
  // The layer the texture is drawn in exists only where a theme has one: see `texture.ts`.
  if (styles[TEXTURE_VARS.image]) root.setAttribute?.(TEXTURE_ATTRIBUTE, '');
  else root.removeAttribute?.(TEXTURE_ATTRIBUTE);
  // The font scale: the root font size at the document, the scoped variable anywhere below it.
  if (root === root.ownerDocument?.documentElement) delete styles[SCOPED_FONT_SCALE_VAR];
  else startFromDefaults(styles);
  /*
    The body's size, at the document, on <body> rather than <html>. Every rem is the root's font
    size, so a body size written there moved every step a theme or template names: under a 17px body,
    text set at '250' drew at 16px rather than 15, and every space step grew with it. The root keeps
    the font scale's size, which is meant to move them.
  */
  const page = root === root.ownerDocument?.documentElement ? root.ownerDocument : undefined;
  if (page) {
    const sizesBody = styles['font-size'] === BODY_FONT_SIZE;
    if (sizesBody) {
      if (theme.fontScale !== undefined) styles['font-size'] = `${theme.fontScale * 16}px`;
      else delete styles['font-size'];
    }
    if (sizesBody && page.body) {
      page.body.style.setProperty('font-size', BODY_FONT_SIZE);
      sizedBodies.add(page);
    } else if (sizedBodies.has(page)) {
      page.body?.style.removeProperty('font-size');
      sizedBodies.delete(page);
    }
  }
  const previous = appliedThemeVars.get(root);

  /*
    Open the cross-fade window before writing anything.

    Components animate their colours from `var(--we-theme-switch-duration, 0s)`, which is `0s` at all
    other times — deliberately, because that same declaration is what governs a hover *exit*, and a
    duration there is what made a fast pass across a list of buttons leave a trail of decaying
    highlights behind the pointer (see the note in @we/primitives `shared/helpers.ts`). Raising it
    around the switch and lowering it again gives the theme change its cross-fade without a hover exit
    ever inheriting one.

    A `<style>` rule could not do this: primitives paint inside shadow roots, and a custom property is
    the one thing that crosses that boundary, so setting it on the root is what reaches them.
  */
  // Only when there is something to cross-fade *from*. The first application is the initial paint,
  // not a switch, and opening the window for it left every component running a 250ms departure
  // transition for the first fraction of a second of the page's life — long enough to be sampled by a
  // diagnostic reading the value at load, and to report the exact behaviour this is designed to avoid.
  if (previous && options?.crossFade !== false) {
    root.style.setProperty('--we-theme-switch-duration', `${SWITCH_DURATION_MS}ms`);
    const running = switchTimers.get(root);
    // Switching again mid-fade restarts the window rather than letting the first timer close it early.
    if (running) clearTimeout(running);
    switchTimers.set(
      root,
      setTimeout(() => {
        root.style.removeProperty('--we-theme-switch-duration');
        switchTimers.delete(root);
      }, SWITCH_WINDOW_MS),
    );
  }

  // While a live edit lasts, the root keeps what was last measured for it; see `setThemeLive`.
  const keep = liveEdit && previous ? appliedDerived.get(root) : undefined;
  if (previous) {
    for (const prop of previous) {
      if (!(prop in styles) && !keep?.has(prop)) root.style.removeProperty(prop);
    }
  }
  // Inline, so a theme beats any stylesheet — including a component's own defaults.
  for (const [prop, value] of Object.entries(styles)) root.style.setProperty(prop, value);
  // Its colours stated as roles, re-declared where a tone or an inverted surface re-points them.
  writeRoleScope(root, styles);
  /*
    The kept corrections, written back over the defaults just written — or the text dims for the
    length of a drag: muted and faint text are corrected for contrast when measured, and their
    defaults are what a drag would otherwise show. A family's own roles are left to their defaults
    instead, since the slider may be moving that family and a kept value would hold it still.
  */
  if (keep) for (const [prop, value] of keep) if (!FAMILY_ROLE_VAR.test(prop)) root.style.setProperty(prop, value);
  // For what a variable cannot reach by itself: an icon's weight picks which drawing it fetches, so
  // the icons under this root have to be told to read it again (see we-icon).
  const doc = root.ownerDocument;
  if (typeof doc?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    doc.dispatchEvent(new CustomEvent('we-theme-change', { detail: { root } }));
  }

  if (keep) {
    liveRoots.add(root);
    appliedThemeVars.set(root, new Set([...Object.keys(styles), ...keep.keys()]));
    return;
  }

  // Tracked alongside the rest, so the next theme clears them: a derived value from the old theme
  // outliving it would be worse than never deriving one.
  const ceilings = applyChromaCeilings(root, theme);

  /*
    One read of the browser, then all the maths, then one round of writes.

    Everything below needs to know what a role *renders as*, and only the browser can answer that
    (see `readRoles`). The catch is that a write to `root.style` invalidates the whole
    document, so the next `getComputedStyle` forces a synchronous recalculation of it — and reading
    a role, computing, writing it, then reading the next one pays that recalc every time round.

    Measured on a 583-node document: thirty reads interleaved with writes cost 71.8 ms; the same
    thirty reads with a single write in front of them cost 0.1 ms. The reads were never the cost.
    Interleaving them was, and the four derivations between them managed about nineteen recalcs per
    theme change — which is what made dragging a colour slider unusable, since a drag re-applies the
    theme on every frame.

    Batching each derivation internally took that to four recalcs and 10.1 ms. This takes it to one.
    What makes that possible is that the *only* thing needing the browser is resolving the declared
    role expressions to colours; every step afterwards is arithmetic on those numbers, and arithmetic
    is nearly free — the whole pipeline (four fill searches, six foreground searches, nine gamut
    bisections) measures 0.24 ms. So the browser is asked once, and the stages that used to read
    each other's output through computed style now read it out of `resolved`.

    They are still sequential, and must be: a fill settles, the label is chosen against where it
    landed, the states move away from that label. That order is now expressed by mutating one map
    rather than by bouncing off the DOM between steps.
  */
  const measurable = typeof getComputedStyle === 'function' && root?.nodeType === 1 && root.isConnected;
  if (!measurable) {
    appliedDerived.set(root, new Map(ceilings.map((p) => [p, root.style.getPropertyValue(p)])));
    appliedThemeVars.set(root, new Set([...Object.keys(styles), ...ceilings]));
    return;
  }

  const { colours: resolved, neutralHue: hue } = readRoles(root, ROLES_TO_RESOLVE);
  const derivedVars = deriveRoleVars(resolved, withoutUnpinned(theme), hue);
  for (const [prop, value] of Object.entries(derivedVars)) root.style.setProperty(prop, value);

  const derived = [...Object.keys(derivedVars), ...ceilings];
  appliedDerived.set(root, new Map(derived.map((p) => [p, root.style.getPropertyValue(p)])));
  appliedThemeVars.set(root, new Set([...Object.keys(styles), ...derived]));
}

/**
 * How much chroma each family may use, given the hue this theme actually chose.
 *
 * A flat ceiling made `saturation` mean different things at different hues, because chroma is
 * absolute where HSL saturation was relative: at mid lightness a violet reaches 0.259 and a teal
 * 0.103, so 100 gave the violet 70% of its range and stopped doing anything to the teal at about
 * 29. Normalising against what the hue can actually hold makes the slider mean one thing —
 * "this fraction of as colourful as this hue gets" — which is what it always read as.
 *
 * Computed here rather than in CSS because the sRGB boundary in OKLCH has no closed form worth
 * writing, and because this is the same shape as the contrast derivation: measure once when the
 * theme is applied, publish a variable, let the ramp use it.
 *
 * Measured at the lightness where chroma peaks, so one number serves the whole ramp; the per-step
 * taper then scales it down toward both ends exactly as before.
 */
function applyChromaCeilings(root: HTMLElement, theme: ThemeOverrides): string[] {
  const written: string[] = [];
  // Same guard as the contrast derivation: nothing to measure off a stub, and asking anyway throws.
  if (typeof getComputedStyle !== 'function' || root?.nodeType !== 1 || !root.isConnected) return written;
  const computed = getComputedStyle(root);

  /*
    The display's gamut, asked once.

    A wide-gamut screen holds meaningfully more chroma — 36% more for a green, 34% for a teal — and
    because the ceiling is already measured at runtime, honouring that is a question of which
    boundary to measure against rather than a second colour pipeline. sRGB stays the answer when the
    display does not say otherwise, and when `matchMedia` is absent altogether: nothing is lost on an
    older screen, the ceiling is simply where it always was.

    Deliberately not a `@media (color-gamut: p3)` block in the stylesheet. The ceiling depends on the
    theme's hue, which CSS cannot compute, so a static block could only carry a flat number — the
    exact thing per-hue normalisation exists to remove.
  */
  const gamut: Gamut = typeof matchMedia === 'function' && matchMedia('(color-gamut: p3)').matches ? 'p3' : 'srgb';

  /*
    Every hue read before anything is written. `computed` is live: a read after a write to the root
    is a whole-document style recalculation, and reading a hue, writing its ceiling and reading the
    next paid that once per family — fifteen of them once the palette arrived, about 55 ms each on
    a 5,700-element page, and the bulk of what a theme slider cost a frame.
  */
  const hues = new Map(
    RAMP_FAMILIES.map((family) => [family, parseFloat(computed.getPropertyValue(`--we-color-${family}-hue`))]),
  );
  for (const family of RAMP_FAMILIES) {
    const hue = hues.get(family)!;
    if (Number.isNaN(hue)) continue;
    const prop = `--we-color-${family}-chroma-max`;
    root.style.setProperty(prop, maxChromaFor(CHROMA_PEAK_LIGHTNESS, hue, gamut).toFixed(4));
    written.push(prop);

    /*
      A second ceiling, measured where that family's *fill* sits.

      The one above serves the ramp, and is measured at L 0.6 because that is where the ramp's
      chroma peaks. A fill does not live on the ramp — it sits at its own lightness (see
      FILL_LIGHTNESS in @we/tokens) — and how much chroma a hue can hold moves a long way with
      lightness: green holds 0.19 at L 0.6 and 0.22 at L 0.75, yellow 0.12 and 0.16. Scaling the
      ramp's ceiling would have asked green and gold for more than they have at 0.6 and less than
      they have where they actually are, which is how a warning fill ends up looking like a stone.
    */
    /*
      The accent's ceiling follows the accent's own lightness, which a theme can move.

      How much chroma a hue can hold changes a long way with lightness — a green holds 0.17 at L 0.55
      and 0.24 at L 0.75 — so a theme that brightens its accent and kept the L 0.55 ceiling would be
      told it had less colour available than it does, and a bright green would come out muted at
      exactly the point somebody had asked for it to be bright.
    */
    if (family === 'neutral') continue;
    const fillLightness = familyFillLightness(theme, family);
    if (fillLightness === undefined) continue;
    const fillProp = `--we-color-${family}-fill-chroma-max`;
    root.style.setProperty(fillProp, maxChromaFor(fillLightness, hue, gamut).toFixed(4));
    written.push(fillProp);
  }
  return written;
}

/**
 * Where a family's fill sits for this theme, 0–1: the theme's own setting for it if there is one,
 * else the family's default — a palette hue's shifted by the palette's lightness setting. The same
 * answer the fill role's CSS gives, worked out here because the chroma ceiling has to be measured at
 * it.
 */
function familyFillLightness(theme: ThemeOverrides, family: ChromaticFamily): number {
  if (COLOR_FAMILIES[family].kind === 'palette') {
    const own = theme.palette?.hues?.[family as PaletteHue]?.lightness;
    if (own !== undefined) return own / 100;
    return FILL_LIGHTNESS[family] + (theme.palette?.lightness ?? 0) / 100;
  }
  const declared = theme[`${family}Lightness` as 'accentLightness'];
  return declared !== undefined ? declared / 100 : FILL_LIGHTNESS[family];
}

/** Where chroma peaks on the ramp, and so where the family's ceiling is measured. */
const CHROMA_PEAK_LIGHTNESS = 0.6;

/**
 * Fills that move until a label can sit on them.
 *
 * The mirror of the foreground derivation, and the reason it is needed: a filled control near the
 * middle of its theme's ramp has *no* readable label, because both candidates — near-white and
 * near-black — are equidistant from it. No choice of foreground rescues that; the fill has to move.
 *
 * Where "the middle" falls depends on the theme's range, which is why this cannot be a step chosen
 * once. `black` runs the full 0–100 and put the shared step at 58%; `channels` put it at 64%. Both
 * had to pin their way out before this existed, and a theme author would have had to learn the rule
 * to author a dark theme at all.
 *
 * Runs before the label derivation, which then chooses against the fill this settled on.
 */
/**
 * The lightness steps a fill's hover and pressed states sit at, relative to the fill.
 *
 * Shared with `accentHover`/`accentActive` in @we/tokens rather than restated: a fill is only
 * legible if a label works across all three states, so the derivation has to know where the other
 * two land. Moving the fill until the *rest* state clears is not enough — that was `channels`,
 * whose rest state reached Lc 45 and whose pressed state pulled the choice back to 40.
 */
export const FILL_STATE_DELTAS = [0, -0.05, -0.09];

/** The same, for a given polarity — the derivation has to check the states this theme will render. */
export const fillStateDeltas = (polarity: 'light' | 'dark' = 'light', steps?: ThemeStateSteps) => [
  0,
  steps?.hover !== undefined ? -Math.abs(steps.hover) : STATE_STEPS[polarity].hover,
  steps?.active !== undefined ? -Math.abs(steps.active) : STATE_STEPS[polarity].active,
];

/** Every family's fill, from the family registry. */
export const DERIVED_FILLS: ThemeRole[] = [...CHROMATIC_FAMILIES];

/**
 * Move a fill until some label can sit on it, or report that none can.
 *
 * Pure, and exported, because this is the piece the contrast suite was *reimplementing* — and a
 * reimplementation drifts. It drifted while this was being written: the copy in the test checked
 * only the rest state and kept chroma constant, so it disagreed with what the runtime did and the
 * suite went green over a theme the browser rendered differently. One implementation, two callers:
 * the runtime feeds it colours read from computed style, the test feeds it colours it resolved
 * arithmetically, and neither can invent its own idea of what deriving a fill means.
 *
 * Returns null when nothing in range works, which is the honest answer for a hue whose whole track
 * is too close to both labels.
 */
export function deriveFill(fill: Rgba, labels: Rgba[], minimum: number, deltas = FILL_STATE_DELTAS): Rgba | null {
  const { c, h, l: start } = rgbToOklch(fill);

  /*
    Chroma is clamped to what each lightness can hold.

    Carrying the original chroma toward white pushes the colour out of sRGB, where it clips — and a
    clipped colour's luminance barely moves, so the search walks its whole range and finds nothing.
    A saturated accent cannot stay that saturated as it approaches white.
  */
  const at = (l: number): Rgba => ({ ...oklchToRgb(l, Math.min(c, maxChromaFor(l, h)), h), a: fill.a });

  /** The best any label manages across a fill and both of its derived states. */
  const best = (candidate: Rgba): number => {
    const { c: cc, h: hh, l: ll } = rgbToOklch(candidate);
    const states = deltas.map((d) => {
      const l = Math.min(1, Math.max(0, ll + d));
      return { ...oklchToRgb(l, Math.min(cc, maxChromaFor(l, hh)), hh), a: candidate.a };
    });
    return Math.max(...labels.map((label) => Math.min(...states.map((state) => apcaContrast(label, state)))));
  };

  if (best(fill) >= minimum) return fill;

  for (let step = 1; step <= 100; step++) {
    // Both directions: a light theme's fill escapes downward and a dark theme's upward, and which
    // is which is precisely the thing that depends on the theme rather than on the role.
    for (const l of [start + step * 0.01, start - step * 0.01]) {
      if (l < 0 || l > 1) continue;
      const moved = at(l);
      if (best(moved) >= minimum) return moved;
    }
  }
  return null;
}

/** The two labels any fill has to carry — the full range, hue-tinted so they still belong. */
export function labelCandidates(hue: string): string[] {
  /*
    The full range, not the ends of the theme's neutral ramp.

    A label on a fill is the one place a theme's own lightness bounds should not apply: the fill is
    arbitrary, and clipping the label to a 98/10 window throws away the few points of contrast that
    decide whether a mid-range fill is usable at all.
  */
  return [`oklch(100% 0 ${hue})`, `oklch(0% 0 ${hue})`];
}

/**
 * Which label sits on which fill — and so, below, which way that fill's states move.
 *
 * One label per fill — see the note on `onDanger` in @we/tokens for why the three status fills
 * stopped sharing one.
 */
export const FILL_LABELS: { fill: ThemeRole; label: ThemeRole }[] = [
  ...CHROMATIC_FAMILIES.map((family) => ({ fill: family, label: `on${capitalise(family)}` as ThemeRole })),
  // Neutral's fill is the inverse surface, whose label is chosen below; this entry only decides which
  // way a solid neutral's hover and pressed states move.
  { fill: 'neutral', label: 'onNeutral' },
];

/**
 * How far, and which way, one interaction state moves a fill — given the label that sits on it.
 *
 * Pure and exported for the same reason `deriveFill` is: the contrast suite has to know what the
 * states will render as, and the last time it kept its own copy of a derivation the copy drifted
 * and the suite went green over a theme the browser drew differently. The runtime feeds this
 * colours read off computed style and the test feeds it colours resolved arithmetically; the
 * decision itself is shared and cannot disagree.
 *
 * Away from the label: a label darker than its fill means the fill brightens under the pointer, a
 * lighter one means it deepens. Equal lightness cannot arise in practice — a label matching its
 * fill would be invisible at rest — and deepening is the safe default if it ever did.
 */
export function stateDelta(fill: Rgba, label: Rgba, state: 'hover' | 'active', steps?: ThemeStateSteps): number {
  const sign = rgbToOklch(label).l < rgbToOklch(fill).l ? 1 : -1;
  return sign * Math.abs(steps?.[state] ?? STATE_STEPS.light[state]);
}

/**
 * Walk a colour's lightness away from its background until it clears, keeping hue and chroma.
 *
 * Both directions are tried and the one that gets there first wins, because which way is "away"
 * depends on the theme: muted text darkens on a light card and lightens on a dark one, and that is
 * the whole reason a fixed step could not do this job. Exported for the tests, which have to model
 * what actually renders rather than what is declared.
 */
export function deriveLegible(fg: Rgba, bg: Rgba, minimum: number, wcagMinimum: number): string | null {
  const { c, h } = rgbToOklch(fg);
  const start = rgbToOklch(fg).l;
  for (let step = 0; step <= 100; step++) {
    for (const direction of [1, -1]) {
      const l = start + direction * step * 0.01;
      if (l < 0 || l > 1) continue;
      const candidate = { ...oklchToRgb(l, c, h), a: fg.a };
      if (apcaContrast(candidate, bg) >= minimum && contrastRatio(candidate, bg) >= wcagMinimum)
        return `oklch(${(l * 100).toFixed(1)}% ${c.toFixed(4)} ${h.toFixed(1)})`;
    }
  }
  return null;
}

/**
 * Foregrounds that keep their hue and move their lightness until they are legible.
 *
 * The other derivation picks between two candidates — near-white or near-black — which is right for
 * a label on a fill. It is wrong for these: `dangerText` must stay *red*, so choosing black would
 * lose the thing it is for. What moves is the lightness alone.
 *
 * They are here because a fixed step cannot serve both polarities. A dark theme's background is
 * near its floor, and WCAG 2's flat 0.05 makes every ratio there look better than it reads — which
 * is how this branch came to pin `black`'s muted text and lift `dark`'s floor, both of which moved
 * the score and not the legibility. Measured against APCA instead, every dark built-in failed:
 * muted text at Lc 32–36 against a threshold of 60. No choice of step fixes that, because the step
 * that works in the dark is wrong in the light. Deriving does.
 */
// Exported so the contrast suite can assert it is *covered* — every foreground corrected here has
// to be measured by a pair there, or the correction could stop working and nothing would say so.
// That check found `textFaint` and `accentText` unasserted the first time it ran.
/**
 * A background as text sees it: a translucent one (a family's tint as a wash of its fill) is whatever
 * shows through it, and a tint is drawn on a card, so it is composited over `card` as the browser
 * would. Measured as it stood, a 16% wash reads as the solid hue under it, and the text "corrected"
 * against that comes out dark on a dark card.
 */
export function overCard(colour: Rgba, card: Rgba | undefined): Rgba {
  if (colour.a >= 1 || !card) return colour;
  const mix = (top: number, under: number) => top * colour.a + under * (1 - colour.a);
  return { r: mix(colour.r, card.r), g: mix(colour.g, card.g), b: mix(colour.b, card.b), a: 1 };
}

export const LEGIBLE_FOREGROUNDS: { fg: ThemeRole; on: ThemeRole[]; level: ContrastLevel }[] = [
  { fg: 'textMuted', on: ['surface'], level: 'body' },
  { fg: 'textFaint', on: ['surface'], level: 'ui' },
  { fg: 'accentText', on: ['surface'], level: 'body' },
  /*
    Two backgrounds each, and the worst one governs.

    These named only the tint, on the reading that a status colour belongs on its own panel. It does
    not: an error under a form field, a "connected" tick in a settings row, a warning icon beside a
    label — all of those sit on an ordinary card, and that is the *more* common placement of the
    three. Correcting against the tint alone left the commoner case uncorrected, and in a dark theme
    the card is the harder background of the two, so it landed just short every time: `dark`'s danger
    text measured Lc 58.5 on a card against 60.4 on its tint, `cyberpunk`'s 58.6 against 61.1, and
    `black`'s 59.9 and 59.5 for danger and success. Near-misses, which is why they survived — a theme
    editor reporting "Lc 60, needs Lc 60" reads as a rounding artefact rather than a real shortfall,
    and it was one, but the shortfall was real too.

    `textMuted` and the rest keep a single background because they have one: muted text on a tint is
    not a thing the vocabulary offers.
  */
  // Every family other than the accent, from the registry: its text on its own tint and on a card.
  ...CHROMATIC_FAMILIES.filter((family) => family !== 'accent').map((family) => ({
    fg: `${family}Text` as ThemeRole,
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- this callback's return has no contextual type, so without it 'surface' widens to string
    on: [`${family}Soft` as ThemeRole, 'surface' as ThemeRole],
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- likewise, 'body' would widen to string
    level: 'body' as ContrastLevel,
  })),
];

/**
 * Foregrounds whose colour is a *consequence* of the fill they sit on, not a separate decision.
 *
 * Each entry is a foreground role and the fills it has to stay readable against.
 *
 * ## Rest states only, and why that is now sufficient
 *
 * This used to list every hover and pressed variant too — nine fills for `onStatus` — on the rule
 * that "the worst of the fills wins the vote", because a label chosen against the rest state alone
 * went unreadable halfway through a click. That was true while the states moved in a fixed
 * direction: a label could be picked for the rest fill and then have the fill slide underneath it.
 *
 * `applyStateDirection` removes the possibility. A state now moves *away* from whatever label
 * landed on the fill, so hover and pressed are strictly higher contrast than rest, and rest is the
 * worst case by construction. Listing the states as well does not make the choice safer — it makes
 * it wrong, because they are read here *before* the direction has been decided, so they still hold
 * the default deepening. On `timeline`, whose accent is pinned to a sky blue, that mattered: the
 * label was chosen against three fills that were about to move the other way, and it picked white
 * (2.85:1, failing AA) over the near-black that is correct for the fill as it actually renders.
 *
 * The ordering constraint is now one-way and simple. Fills settle, the label is chosen against
 * them, and the states follow from the label.
 */
export const AUTO_CONTRAST: { fg: ThemeRole; against: ThemeRole[] }[] = [
  // One label per family, against the fill it actually sits on — see `familyRoles.ts` in @we/tokens.
  ...CHROMATIC_FAMILIES.map((family) => ({
    fg: `on${capitalise(family)}` as ThemeRole,
    against: [family as ThemeRole],
  })),
  { fg: 'onInverse', against: ['surfaceInverse'] },
];

/**
 * Of the candidate foregrounds, the one that stays readable against *every* fill it must sit on.
 *
 * The weakest pairing decides rather than the average: a primary button's label has to work at
 * rest, on hover and while pressed, and one chosen against the rest state alone goes unreadable
 * halfway through a click. Ties and unparseable candidates fall back to the first, which is the
 * light one — the conventional default, and the one a designed theme is most likely to want.
 *
 * Separated from the DOM work so the decision can be tested without a browser; `applyAutoContrast`
 * is only the part that measures and writes.
 */
export function pickReadableForeground(candidates: string[], fills: Rgba[]): string {
  let best = candidates[0];
  let bestScore = -1;
  for (const candidate of candidates) {
    const colour = parseColor(candidate);
    if (!colour) continue;
    /*
      Scored against *both* metrics, as a fraction of what each one asks for.

      This used to score with WCAG 2 alone while `contrast.test.ts` graded the outcome with APCA as
      well, so the label was chosen by one standard and marked by two. On a mid-tone fill the two
      disagree outright — a red at L 0.62 is Lc 72 under white and Lc 38 under near-black, while
      WCAG's flat +0.05 compresses the light end and hands the win to near-black — so the derivation
      picked the label that scored worse by the standard it would be judged on, and reported a
      failure it had caused. Scoring with APCA alone just moves the problem: `timeline`'s sky blue
      takes white at Lc 59 and 2.85:1, which passes APCA and fails AA.

      Normalising each measurement by its own threshold puts them on one scale, and taking the worse
      of the two picks the candidate that comes closest to satisfying both. It reproduces every
      hand-pinned label the built-ins had arrived at independently, which is the check that it is
      the right rule rather than a rule that happens to pass today.

      `ui` thresholds, because this is always a label on a fill — a short interface string, which is
      what that level is for.
    */
    const score = Math.min(
      ...fills.map((fill) =>
        Math.min(apcaContrast(colour, fill) / APCA_MINIMUM.ui, contrastRatio(colour, fill) / CONTRAST_MINIMUM.ui),
      ),
    );
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

/**
 * The surfaces whose meaning depends on polarity, and so the pins a change of polarity drops.
 *
 * There was a stack of dark pins here (`DARK_SURFACES`) that a flip to dark wrote: page, surface,
 * wells and chrome at fixed lightnesses of 7–14%. It predated the stack being stated as offsets
 * from the chrome (`role.ts`), which is right in both polarities — the built-in dark preset pins
 * none of them and is drawn from it. So a fork of `dark` turned light and back again was pinned to
 * that older, much darker stack, and looked black beside the theme it was forked from. A flip now
 * leaves the stack to the same formula every preset uses, in either direction.
 */
const POLARITY_SURFACES: ThemeRole[] = ['chrome', 'page', 'surface', 'surfaceRaised', 'surfaceSunken'];

export function surfacesForPolarity(
  _polarity: 'light' | 'dark',
  current: Partial<Record<ThemeRole, string>> | undefined,
): Partial<Record<ThemeRole, string>> | undefined {
  const next = { ...(current ?? {}) };
  for (const role of POLARITY_SURFACES) delete next[role];
  return Object.keys(next).length ? next : undefined;
}

export const isDarkPolarity = (overrides: Pick<ThemeOverrides, 'polarity'>) => overrides.polarity === 'dark';

/**
 * The roles to keep when a theme changes base preset.
 *
 * Carrying the author's own pins across a preset change is right for almost all of them — a
 * hand-picked accent should survive. It is wrong for the four surfaces, which are the ones whose
 * *meaning* depends on the polarity, so those are reconciled and everything else is left alone.
 *
 * Only on an actual change of polarity: re-picking within the same one must leave a tuned stack
 * where it is, or choosing between two dark presets would silently discard the author's work.
 */
export function reconcileSurfaces(
  existing: ThemeOverrides,
  preset: Pick<ThemeOverrides, 'polarity'>,
): Partial<Record<ThemeRole, string>> | undefined {
  if (isDarkPolarity(existing) === isDarkPolarity(preset)) return existing.roles;
  return surfacesForPolarity(isDarkPolarity(preset) ? 'dark' : 'light', existing.roles);
}

/**
 * Every role the derivation pipeline needs resolved before it can start.
 *
 * Built from the tables rather than listed, so a fill, a label pairing or a foreground added later
 * is read without anyone remembering to add it here — the failure mode otherwise is silent, since a
 * missing entry just means that role is skipped.
 */
const ROLES_TO_RESOLVE: ThemeRole[] = [
  ...new Set<ThemeRole>([
    ...DERIVED_FILLS,
    ...FILL_LABELS.flatMap(({ fill, label }) => [fill, label]),
    ...AUTO_CONTRAST.flatMap(({ fg, against }) => [fg, ...against]),
    ...LEGIBLE_FOREGROUNDS.flatMap(({ fg, on }) => [fg, ...on]),
  ]),
];

/**
 * The whole measure-and-correct layer, as arithmetic over colours that have already been resolved.
 *
 * Pure: takes what the roles currently render as and returns the custom properties to write. That
 * is what lets `applyThemeVars` ask the browser once instead of between every step — see the note
 * there — and it is also the shape the contrast suite has been *modelling* rather than calling. It
 * is a good candidate for the suite to adopt outright, which would end that class of drift; the
 * suite resolves its base colours arithmetically instead of from a DOM, but from there the pipeline
 * is identical.
 *
 * `resolved` is mutated as it goes, and the order is the point:
 *
 * 1. **Fills** move until some label can sit on them. A label the theme has *stated* constrains the
 *    search to itself rather than switching it off.
 * 2. **Labels** are chosen against where the fills landed — which is why step 1 writes back into
 *    `resolved` rather than only into the output.
 * 3. **States** move away from the label chosen in step 2, so the rest state is the worst case and
 *    hover and pressed are strictly better.
 * 4. **Foregrounds** on ordinary surfaces, which depend on none of the above.
 */
export function deriveRoleVars(
  resolved: Map<ThemeRole, Rgba>,
  theme: ThemeOverrides,
  neutralHue: string,
): Record<string, string> {
  const out: Record<string, string> = {};
  const free = labelCandidates(neutralHue)
    .map((css) => parseColor(css))
    .filter((c): c is Rgba => !!c);

  // 1. Fills that no label can sit on move until one can.
  for (const role of DERIVED_FILLS) {
    if (theme.roles?.[role] !== undefined) continue;
    const fill = resolved.get(role);
    if (!fill) continue;

    /*
      A stated label is a *constraint on this search*, not a reason to abandon it.

      This used to offer both candidates regardless, so a theme that stated a near-black label could
      still have its fill moved somewhere only white worked — and then have the near-black label
      dropped on top of it. The pin and the derivation were solving for different things and neither
      knew it. Where the author has stated the fill too, we skip above and nothing is derived, which
      is the whole design intact rather than overruled.
    */
    const labelRole = FILL_LABELS.find((entry) => entry.fill === role)?.label;
    const stated = labelRole && theme.roles?.[labelRole] !== undefined ? resolved.get(labelRole) : null;
    const labels = stated ? [stated] : free;
    if (!labels.length) continue;

    const moved = deriveFill(fill, labels, APCA_MINIMUM.ui, fillStateDeltas(theme.polarity, theme.stateSteps));
    if (!moved || moved === fill) continue;

    const { l, c, h } = rgbToOklch(moved);
    out[roleVar(role)] = `oklch(${(l * 100).toFixed(1)}% ${c.toFixed(4)} ${h.toFixed(1)})`;
    resolved.set(role, moved);
  }

  // 2. The label each fill carries, chosen against where that fill ended up.
  for (const { fg, against } of AUTO_CONTRAST) {
    if (theme.roles?.[fg] !== undefined) continue;
    const fills = against.map((role) => resolved.get(role)).filter((c): c is Rgba => !!c);
    if (!fills.length) continue;

    // The hue follows the theme's neutral so the label still belongs to it; only the lightness is
    // being decided, and it is allowed the full range — see `labelCandidates`.
    const chosen = pickReadableForeground(labelCandidates(neutralHue), fills);
    out[roleVar(fg)] = chosen;
    const parsed = parseColor(chosen);
    if (parsed) resolved.set(fg, parsed);
  }

  // 3. Which way each fill's hover and pressed states move — away from the label above.
  for (const { fill, label } of FILL_LABELS) {
    const fillColor = resolved.get(fill);
    const labelColor = resolved.get(label);
    if (!fillColor || !labelColor) continue;
    // The four fill roles are single lowercase words, so the role name *is* the variable suffix.
    for (const state of ['hover', 'active'] as const) {
      out[`--we-state-${state}-${fill}`] = String(stateDelta(fillColor, labelColor, state, theme.stateSteps));
    }
  }

  // 4. Foregrounds on ordinary surfaces, which keep their hue and move their lightness.
  for (const { fg, on, level } of LEGIBLE_FOREGROUNDS) {
    // A pin is the author overruling the derivation, which they are entitled to do.
    if (theme.roles?.[fg] !== undefined) continue;
    const text = resolved.get(fg);
    const card = resolved.get('surface');
    const backgrounds = on
      .map((role) => resolved.get(role))
      .filter((c): c is Rgba => !!c)
      .map((c) => overCard(c, card));
    if (!text || !backgrounds.length) continue;
    /*
      The worst background wins, the same rule the fills use.

      A foreground corrected against one of the surfaces it appears on is legible on that one, which
      is not what the role promises. Picking the hardest and satisfying it satisfies the rest by
      construction — and which is hardest depends on the theme, so it has to be measured rather than
      declared: in a light theme the tint is the harder of the two, in a dark one the plain card is.
    */
    const background = backgrounds.reduce((worst, candidate) =>
      apcaContrast(text, candidate) < apcaContrast(text, worst) ? candidate : worst,
    );
    /*
      Both metrics, because the suite grades on both and this used to satisfy only one.

      `textFaint` on a card measured 2.84:1 in `light` and 2.83 in `retro` — comfortably past APCA's
      Lc 45, a hair short of WCAG's 3:1 — so the correction ran, declared itself finished, and left
      two built-in themes failing a floor the suite enforces. Stopping at the first metric to clear
      is not a lighter reading of the rule, it is a foreground that satisfies whichever measure it
      happened to be handed. The cost of requiring both is about two points of lightness on a
      placeholder.
    */
    if (
      apcaContrast(text, background) >= APCA_MINIMUM[level] &&
      contrastRatio(text, background) >= CONTRAST_MINIMUM[level]
    )
      continue;

    const fixed = deriveLegible(text, background, APCA_MINIMUM[level], CONTRAST_MINIMUM[level]);
    if (fixed) out[roleVar(fg)] = fixed;
  }

  return out;
}
