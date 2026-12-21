/**
 * How a theme's colours measure against the contrast floors, without a browser.
 *
 * A theme is a few numbers and a lightness ramp, so the arithmetic the CSS does gives each role's
 * colour here too. The contrast tests use it to hold every built-in theme to the floors, and the app
 * uses it to find which of any theme's own pinned roles fall below them: those are what the theme
 * list marks as quieter contrast, and what recommended contrast takes away. Nothing has to be
 * declared, so a theme made in the editor or by an agent is measured like a built-in one.
 */
import {
  APCA_MINIMUM,
  apcaContrast,
  CONTRAST_MINIMUM,
  type ContrastLevel,
  contrastRatio,
  maxChromaFor,
  oklchToRgb,
  parseColor,
  type Rgba,
  rgbToOklch,
  roleValueCss,
} from '@we/design-utils';
import { capitalise, chromaTaper, color, FILL_LIGHTNESS, PALETTE_HUES, type PaletteHue, RAMP, role } from '@we/tokens';

import { namedColours } from './componentStyles';
import type { ThemeOverrides, ThemeRole } from './overrides';
import { themeSides, withThemeSide } from './sides';
import { deriveRoleVars, FILL_LABELS, overCard, stateDelta } from './themeStyles';
import { washRoles } from './tints';

export const PAIRS: { fg: ThemeRole; bg: ThemeRole; level: ContrastLevel; what: string }[] = [
  { fg: 'text', bg: 'page', level: 'body', what: 'body text on the page' },
  { fg: 'text', bg: 'surface', level: 'body', what: 'body text on a card' },
  { fg: 'text', bg: 'surfaceSunken', level: 'body', what: 'body text in a well' },
  { fg: 'textMuted', bg: 'surface', level: 'body', what: 'muted text on a card' },
  /*
    `ui`, not `body`. `textFaint` is placeholders, disabled labels and decorative icons — none of
    which is a paragraph, and holding them to Lc 60 would mean a "faint" that is not faint.

    Added because the coverage check below asked for it: it is corrected at apply time like every
    other foreground, and until now nothing measured the result, so the correction could have
    stopped working and no test would have said so.
  */
  { fg: 'textFaint', bg: 'surface', level: 'ui', what: 'placeholder text on a card' },
  { fg: 'accentText', bg: 'surface', level: 'body', what: 'an accented heading on a card' },
  /*
    `ui`, not `body`. APCA separates body copy from interface text, and a button label is the latter:
    a short, semibold string at 14–16px, which its guidance puts at Lc 45. Holding a control label to
    the 60 that a paragraph needs is not a stricter reading of the same rule, it is the wrong rule.
  */
  { fg: 'onAccent', bg: 'accent', level: 'ui', what: 'a primary button label' },
  { fg: 'onInverse', bg: 'surfaceInverse', level: 'body', what: 'tooltip text' },
  // `ui`, as `textFaint` is: a footnote or a hint on a dark band, never its paragraphs.
  { fg: 'onInverseMuted', bg: 'surfaceInverse', level: 'ui', what: 'secondary text on an inverse surface' },
  { fg: 'onChecked', bg: 'checked', level: 'body', what: 'the words on a checked row' },
  // The pair nothing named, which is how a dark theme shipped a near-white label on a light red.
  { fg: 'onDanger', bg: 'danger', level: 'ui', what: 'a destructive button label' },
  { fg: 'onSuccess', bg: 'success', level: 'ui', what: 'a success fill label' },
  { fg: 'onWarning', bg: 'warning', level: 'ui', what: 'a warning fill label' },
  { fg: 'dangerText', bg: 'dangerSoft', level: 'body', what: 'danger text on its tint' },
  { fg: 'successText', bg: 'successSoft', level: 'body', what: 'success text on its tint' },
  { fg: 'warningText', bg: 'warningSoft', level: 'body', what: 'warning text on its tint' },
  /*
    And on an ordinary card, which is where a status message usually is — an error under a form
    field, a tick in a settings row. Only the tint was asserted, and in a dark theme the card is the
    harder of the two, so three built-ins sat just under the floor on the commoner placement:
    `dark` 58.5, `cyberpunk` 58.6, `black` 59.9 and 59.5.
  */
  { fg: 'dangerText', bg: 'surface', level: 'body', what: 'danger text on a card' },
  { fg: 'successText', bg: 'surface', level: 'body', what: 'success text on a card' },
  { fg: 'warningText', bg: 'surface', level: 'body', what: 'warning text on a card' },
  // The palette, from the family registry: each hue's label on its fill, and its text on its tint
  // and on a card — the same three a status family is held to.
  ...PALETTE_HUES.flatMap((hue) => [
    {
      fg: `on${capitalise(hue)}` as ThemeRole,
      bg: hue as ThemeRole,
      level: 'ui' as const,
      what: `a ${hue} fill label`,
    },
    {
      fg: `${hue}Text` as ThemeRole,
      bg: `${hue}Soft` as ThemeRole,
      level: 'body' as const,
      what: `${hue} text on its tint`,
    },
    {
      fg: `${hue}Text` as ThemeRole,
      bg: 'surface' as ThemeRole,
      level: 'body' as const,
      what: `${hue} text on a card`,
    },
  ]),
];

/*
  The token defaults, read rather than restated.

  These were hardcoded, and they were *wrong* — 220/142/38/4 against the tokens' own
  250/130/45/350 — so the suite had been checking a palette the app never rendered. It went
  unnoticed because being thirty degrees out on a hue rarely changes whether a pair clears AA. The
  fix is to stop keeping a second copy: `color.hues` is the source, and a change there now reaches
  the tests that are supposed to be guarding it.
*/
const HUE_DEFAULTS: Record<string, number> = color.hues;

/** Whether a pair clears both floors, under this theme. */
export function clearsFloors(theme: ThemeOverrides, pair: (typeof PAIRS)[number]): boolean {
  const fg = roleColor(pair.fg, theme);
  // On its ground, as the per-pair checks measure it: a tint is translucent, so alone it says nothing.
  const bg = groundColor(pair.bg, theme);
  if (!fg || !bg) return false;
  return (
    Number(contrastRatio(fg, bg).toFixed(2)) >= CONTRAST_MINIMUM[pair.level] &&
    Math.round(apcaContrast(fg, bg)) >= APCA_MINIMUM[pair.level]
  );
}

/** The lightness the CSS would compute for one step, given the theme's polarity, floor and ceiling. */
export function lightness(step: string, theme: ThemeOverrides): number {
  const floor = parseFloat(theme.lightnessFloor ?? '0%');
  const ceiling = parseFloat(theme.lightnessCeiling ?? '100%');
  const { offset, direction } = RAMP[theme.polarity ?? 'light'];
  const t = (parseFloat(color.lightness[step as keyof typeof color.lightness]) / 100 - offset) * direction;
  return Math.min(100, Math.max(0, floor + t * (ceiling - floor)));
}

const isPalette = (family: string): family is PaletteHue => (PALETTE_HUES as readonly string[]).includes(family);

function hueOf(family: string, theme: ThemeOverrides): number {
  if (isPalette(family)) return theme.palette?.hues?.[family]?.hue ?? HUE_DEFAULTS[family];
  const key = family === 'neutral' ? 'neutralHue' : (`${family}Hue` as const);
  // Neutral follows primary unless a theme separates them — the same linkage the tokens CSS has.
  return (
    (theme[key as keyof ThemeOverrides] as number | undefined) ??
    (family === 'neutral' ? (theme.accentHue ?? HUE_DEFAULTS.neutral) : HUE_DEFAULTS[family])
  );
}

/** Mirrors the family saturation variables: a family's own, then the palette's, then the theme's. */
function saturationOf(family: string, theme: ThemeOverrides): number {
  if (family === 'neutral') return theme.neutralSaturation ?? 50;
  if (isPalette(family)) return theme.palette?.saturation ?? theme.saturation ?? 50;
  return (theme[`${family}Saturation` as keyof ThemeOverrides] as number | undefined) ?? theme.saturation ?? 50;
}

/** A palette fill's default lightness, with the theme's palette shift applied, as the CSS computes it. */
function withPaletteShift(value: string, theme: ThemeOverrides): string {
  return value.replace(/calc\(([\d.]+) \+ var\(--we-color-palette-lightness, 0\)\)/, (_, base: string) =>
    String(parseFloat(base) + (theme.palette?.lightness ?? 0)),
  );
}

/** Resolve a role's value — a token reference, a pinned lightness, or a literal — to RGB. */
export function resolve(value: string, theme: ThemeOverrides): Rgba | null {
  value = withPaletteShift(value, theme);
  const token = /^var\(--we-color-([a-z]+)-(\d+)\)$/.exec(value.trim());
  if (token) {
    const [, family, step] = token;
    /*
      The same expression the generated CSS builds: a step's lightness, the theme's saturation scaled
      by the taper *at that lightness*, and the family's hue.

      "At that lightness" is the part this had wrong. It tapered from the raw table entry while the
      CSS tapers from the post-ramp value, so the two agreed only where the ramp is the identity —
      `light` and `retro` — and diverged 2.3× on `dark`'s step 200. Against Chrome the post-ramp form
      is exact and the raw one was 12 rgb out on blue.
    */
    const l = lightness(step, theme);
    const chroma = (saturationOf(family, theme) / 100) * maxChromaFor(0.6, hueOf(family, theme)) * chromaTaper(l / 100);
    return parseColor(`oklch(${l}% ${chroma.toFixed(4)} ${hueOf(family, theme)})`);
  }
  // A pin at an exact lightness: `oklch(13% calc(var(--we-color-neutral-saturation) * k) var(…hue))`
  /*
    A pin at an exact lightness, e.g. `oklch(13% calc(min(var(--we-…-saturation) * k, ceil) * t) var(--we-…-hue))`.

    The chroma is recomputed rather than parsed out of the string. Everything inside that `calc` is
    derivable from the lightness — it is the same taper the ramp applies — so reading it back would
    only be re-deriving it through a regex that has to be kept in step with the generator. A bare
    number is used as-is: that is the form at the very ends, where the taper reaches zero.
  */
  /*
    The lightness is either a literal (`55%`) or a fill's own variable with the theme's value as its
    fallback (`calc(var(--we-accent-lightness, 55) * 1%)`, and the same for danger/success/warning).
    The second form is what lets an author brighten a fill without pinning the role — which would
    discard the label and state derivations that keep it usable. It resolves to the theme's setting
    when it has one, or to the fallback the preset wrote.

    The variable is captured rather than spelt out, so a fourth one added to `role.ts` is read here
    by existing instead of silently falling through to the literal branch and being measured at the
    wrong lightness.
  */
  const pinned =
    /^oklch\((?:([\d.]+)%|calc\(var\(--we-([a-z]+)-lightness,\s*([\d.]+)\)\s*\*\s*1%\))\s+(.+?)\s+var\(--we-color-([a-z]+)-hue\)\s*(?:\/\s*([\d.%]+))?\)$/.exec(
      value.trim(),
    );
  // Only the chroma forms the generators write; any other arithmetic is evaluated below, as written.
  if (pinned && (/chroma-max/.test(pinned[4]) || /^[\d.]+$/.test(pinned[4]))) {
    const [, literalL, lightnessVar, fallbackL, chromaExpr, hueFamily, alpha] = pinned;
    const declaredL = !lightnessVar
      ? undefined
      : isPalette(lightnessVar)
        ? theme.palette?.hues?.[lightnessVar]?.lightness
        : (theme[`${lightnessVar}Lightness` as keyof ThemeOverrides] as number | undefined);
    const l = literalL ?? String(declaredL ?? parseFloat(fallbackL));
    const lightnessFraction = parseFloat(l) / 100;
    const hue = hueOf(hueFamily, theme);

    /*
      A *fill* is untapered, and scaled against the ceiling published for its family.

      The taper exists to make the neutral ramp converge on white and black at its ends, which is
      the one thing a fill must not do — a warning that fades toward the background as the theme
      gets lighter has stopped being a warning. So the fill roles name a `-fill-chroma-max`
      variable, and that name is what tells the two forms apart here.

      Two details, both of which this got wrong first time and the recorded-value assertion caught:

      - The ceiling is measured at `FILL_LIGHTNESS[family]`, not at the role's own lightness. That
        is what `applyChromaCeilings` publishes, and a theme pinning its accent at some other
        lightness is still scaled against that one number.
      - A pin may carry a trailing `* <factor>` — the fraction of the theme's saturation it wants
        (see `fill()` in presets.ts). Ignoring it modelled `dark`'s accent at chroma 0.20 where the
        browser paints 0.16.
    */
    const isFill = chromaExpr.includes('-fill-chroma-max');
    const factor = parseFloat(/\*\s*([\d.]+)\s*\)?\s*$/.exec(chromaExpr)?.[1] ?? '1');
    const taper = 2 * Math.min(lightnessFraction, 1 - lightnessFraction);
    const chroma = /^[\d.]+$/.test(chromaExpr)
      ? parseFloat(chromaExpr)
      : isFill
        ? (saturationOf(hueFamily, theme) / 100) *
          // Mirrors applyChromaCeilings: a fill's ceiling follows its own lightness where the theme
          // moved it, and the family's shared FILL_LIGHTNESS where it did not.
          maxChromaFor(
            declaredL !== undefined
              ? declaredL / 100
              : FILL_LIGHTNESS[hueFamily as keyof typeof FILL_LIGHTNESS] !== undefined
                ? FILL_LIGHTNESS[hueFamily as keyof typeof FILL_LIGHTNESS] +
                  (isPalette(hueFamily) ? (theme.palette?.lightness ?? 0) / 100 : 0)
                : lightnessFraction,
            hue,
          ) *
          factor
        : (saturationOf('neutral', theme) / 100) * maxChromaFor(0.6, hueOf('neutral', theme)) * taper;
    return parseColor(`oklch(${l}% ${chroma.toFixed(4)} ${hue}${alpha ? ` / ${alpha}` : ''})`);
  }

  /*
    Anything else: a colour written as arithmetic on the theme's settings, such as
    `oklch(calc((var(--we-accent-lightness, 67) + 5) * 1%) calc(var(--we-color-accent-saturation) * 0.0025) var(--we-color-accent-hue))`.
    Each setting is read as this theme sets it, as the browser reads it, and the arithmetic done.
  */
  return parseColor(withSettings(value, theme));
}

/** The value a setting variable has under `theme`, or undefined where it is unset (its fallback applies). */
function settingValue(name: string, theme: ThemeOverrides): string | undefined {
  const hue = /^--we-color-([a-z]+)-hue$/.exec(name);
  if (hue) return String(hueOf(hue[1], theme));
  if (name === '--we-color-saturation') return String(theme.saturation ?? 60);
  if (name === '--we-color-neutral-saturation') return String(theme.neutralSaturation ?? 10);
  if (name === '--we-color-palette-saturation') return theme.palette?.saturation?.toString();
  if (name === '--we-color-palette-lightness') return theme.palette?.lightness?.toString();
  const saturation = /^--we-color-([a-z]+)-saturation$/.exec(name);
  if (saturation) {
    const family = saturation[1];
    const own = isPalette(family)
      ? theme.palette?.hues?.[family]?.saturation
      : (theme[`${family}Saturation` as keyof ThemeOverrides] as number | undefined);
    if (own !== undefined) return String(own);
    return isPalette(family)
      ? String(theme.palette?.saturation ?? theme.saturation ?? 60)
      : String(theme.saturation ?? 60);
  }
  const fill = /^--we-([a-z]+)-lightness$/.exec(name);
  if (fill) {
    const family = fill[1];
    const own = isPalette(family)
      ? theme.palette?.hues?.[family]?.lightness
      : (theme[`${family}Lightness` as keyof ThemeOverrides] as number | undefined);
    return own?.toString();
  }
  if (name === '--we-color-lightness-floor') return String(parseFloat(theme.lightnessFloor ?? '0%') / 100);
  if (name === '--we-color-lightness-ceiling') return String(parseFloat(theme.lightnessCeiling ?? '100%') / 100);
  return undefined;
}

/** A plain `calc()`, `min()` or `max()` of numbers, worked out; a percentage counts as a hundredth. */
function evaluate(fn: string, body: string): string {
  const tokens = body.match(/[\d.]+%?|[-+*/(),]/g) ?? [];
  let at = 0;
  const number = (): number => {
    const token = tokens[at++];
    if (token === '(') {
      const inner = sum();
      at++;
      return inner;
    }
    if (token === '-') return -number();
    return token.endsWith('%') ? parseFloat(token) / 100 : parseFloat(token);
  };
  const product = (): number => {
    let value = number();
    while (tokens[at] === '*' || tokens[at] === '/') value = tokens[at++] === '*' ? value * number() : value / number();
    return value;
  };
  const sum = (): number => {
    let value = product();
    while (tokens[at] === '+' || tokens[at] === '-')
      value = tokens[at++] === '+' ? value + product() : value - product();
    return value;
  };
  const args = [sum()];
  while (tokens[at] === ',') {
    at++;
    args.push(sum());
  }
  const result = fn === 'min' ? Math.min(...args) : fn === 'max' ? Math.max(...args) : args[0];
  return String(Number(result.toFixed(6)));
}

/** `value` with every setting variable read under `theme` and every `calc()` over numbers worked out. */
function withSettings(value: string, theme: ThemeOverrides): string {
  // Inside out, a layer a pass: a fallback is read once what is inside it has been worked down.
  for (let pass = 0; pass < 20; pass++) {
    const next = workedOut(
      value
        .replace(/var\((--[a-z0-9-]+)(?:,\s*([^()]*?))?\)/g, (whole, name: string, fallback?: string) => {
          return settingValue(name, theme) ?? fallback?.trim() ?? whole;
        })
        .replace(/\b(calc|min|max)\(/g, '\u0000$1('),
    );
    if (next === value) break;
    value = next;
  }
  return value;
}

/** Each `calc()`, `min()` or `max()` (marked by a NUL before it) whose body is only numbers, evaluated. */
function workedOut(marked: string): string {
  let out = '';
  for (let i = 0; i < marked.length; i++) {
    if (marked[i] !== '\u0000') {
      out += marked[i];
      continue;
    }
    const open = marked.indexOf('(', i);
    let depth = 0;
    let close = open;
    for (; close < marked.length; close++) {
      if (marked[close] === '(') depth++;
      else if (marked[close] === ')' && --depth === 0) break;
    }
    const fn = marked.slice(i + 1, open);
    const body = marked.slice(open + 1, close);
    out += /^[\d.%\s+\-*/(),]*$/.test(body) ? evaluate(fn, body) : `${fn}(${body.replaceAll('\u0000', '')})`;
    i = close;
  }
  return out;
}
/**
 * `oklch(from var(…) calc(l ± n) c h)` — the elevation stack's relative form.
 *
 * Resolved with the same arithmetic the browser does, so the check stays a unit test: read what it
 * names, convert to OKLCH, move the lightness, convert back. Without this the resolver returns null
 * for three of the four surfaces and the elevation test asserts on nothing.
 *
 * What it steps from is either another **role** or a **scale position**, and both have to be here.
 * The second is what an anchor role uses — `chrome` has no role beneath it to step from — and
 * leaving it out is not a quiet gap: `chrome` resolved to null, `page` is measured from `chrome`, and
 * the stack is measured from `page`, so a single unhandled form took every surface in every theme
 * down with it.
 */
// The delta is a literal for the elevation stack and a variable for the interaction states, since
// which way a state moves depends on polarity and `oklch(from …)` cannot branch on it.
//
// The chroma is `c`, or — on a step up the stack — `c` bounded by how much sRGB holds at the
// lightness the step lands on, `min(c, max(0, calc((1 - l - n) * k)))` (`stepUp` in role.ts). The
// last group is `k`.
const RELATIVE =
  /^oklch\(from\s+var\((--we-(?:role|color)-[a-z0-9-]+)\)\s+calc\(l\s*([+-])\s*(?:([\d.]+)|var\(--we-state-(hover|active)-([a-z]+),\s*var\(--we-state-(?:hover|active)\)\))\)\s+(?:c|min\(c,\s*max\(0,\s*calc\(\(1\s*-\s*l\s*-\s*[\d.]+\)\s*\*\s*([\d.]+)\)\)\))\s+h\)$/;

/**
 * The same form with the step bounded at both ends — `surfaceInverse`, and so far only it.
 *
 * `clamp(lo, calc(l - n), hi)` is how a role says "this far off what I am measured from, but not
 * past either end of the ramp": the middle term carries the relationship and the bounds are the two
 * polarities stating what they need. A separate pattern rather than three optional groups bolted
 * onto `RELATIVE`, because a regex that matched either form would leave the caller unable to tell
 * which it had — and the bounds are the whole point of this one.
 */
const RELATIVE_CLAMPED =
  /^oklch\(from\s+var\((--we-role-[a-z0-9-]+)\)\s+clamp\(([\d.]+),\s*calc\(l\s*([+-])\s*([\d.]+)\),\s*([\d.]+)\)\s+c\s+h\)$/;

/**
 * `oklch(from var(--we-role-x) l c h / 0.75)`: a role at a share of its opacity, composited over
 * whatever it sits on — `onAccentMuted`, `onInverseMuted`. Followed after the labels are chosen, since
 * what it thins is a label.
 */
const THINNED = /^oklch\(from\s+var\((--we-role-[a-z0-9-]+)\)\s+l\s+c\s+h\s*\/\s*([\d.]+)\)$/;

/** `color-mix(in oklab, var(--we-role-a) 16%, var(--we-role-b))`: `a` at that share, the rest `b`. */
const MIX = /^color-mix\(in oklab,\s*var\((--we-role-[a-z0-9-]+)\)\s+([\d.]+)%,\s*var\((--we-role-[a-z0-9-]+)\)\)$/;

/** Mix two colours as `color-mix(in oklab, …)` does: straight lines in L, a and b. */
function mixOklab(a: Rgba, b: Rgba, share: number): Rgba {
  const lab = (c: Rgba) => {
    const { l, c: chroma, h } = rgbToOklch(c);
    const rad = (h * Math.PI) / 180;
    return [l, chroma * Math.cos(rad), chroma * Math.sin(rad)];
  };
  const [l1, a1, b1] = lab(a);
  const [l2, a2, b2] = lab(b);
  const l = l1 * share + l2 * (1 - share);
  const x = a1 * share + a2 * (1 - share);
  const y = b1 * share + b2 * (1 - share);
  const h = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return { ...oklchToRgb(l, Math.hypot(x, y), h), a: 1 };
}

/** `--we-role-surface-sunken` → `surfaceSunken`, the one spelling change between CSS and the tokens. */
const roleOf = (cssVar: string): ThemeRole =>
  cssVar.replace(/^--we-role-/, '').replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()) as ThemeRole;

/**
 * Every role a theme resolves to, by running the *actual* derivation over resolved base colours.
 *
 * ## Why this stopped being modelled here
 *
 * The suite used to re-implement the pipeline: it found a fill that no label could sit on and moved
 * it, chose a label against where it landed, walked a foreground until it cleared. Each of those was
 * a second copy of a decision the runtime also makes, and the copies drifted — repeatedly, and once
 * catastrophically. `applyThemeVars` spent an entire round doing *nothing at all*, because every
 * derivation in it read a role through `getPropertyValue` and got back an unevaluated token stream;
 * this suite modelled the derivations it believed were running and reported green throughout. Two
 * smaller drifts followed (a chroma factor ignored, a ceiling read at the wrong lightness), each
 * caught only because a recorded value happened to move.
 *
 * So the split is now along the one line that is inherent: **resolving a declared value to a colour**
 * is done differently by necessity — the runtime asks a browser, this does the arithmetic — and
 * **everything decided from those colours** is the same call, `deriveRoleVars`. There is no second
 * implementation left to drift.
 *
 * The three passes mirror `applyThemeVars` exactly, and in the same order:
 *
 * 1. Resolve every role's declared value (a pin, or the vocabulary's default).
 * 2. Run the pipeline, which mutates the fills and labels in place and returns what to write.
 * 3. Resolve the interaction states, which could not be done in pass 1: which way a hover travels
 *    depends on the label chosen in pass 2.
 */
const themeColorCache = new WeakMap<ThemeOverrides, Map<ThemeRole, Rgba>>();

function themeColors(theme: ThemeOverrides): Map<ThemeRole, Rgba> {
  const cached = themeColorCache.get(theme);
  if (cached) return cached;

  // A pin as the writer writes it: a role or a ramp position by name becomes its variable.
  const named = namedColours(theme);
  const washed = washRoles(theme);
  const declared = (name: ThemeRole): string | undefined => {
    const pin = theme.roles?.[name];
    return pin !== undefined ? roleValueCss(pin, named) : (washed[name] ?? (role as Record<string, string>)[name]);
  };

  /*
    A declared value to a colour, following `oklch(from var(--we-role-x) calc(l ± n) c h)` through
    whatever role it names. The state form is skipped here and handled in pass 3.
  */
  const resolveDeclared = (name: ThemeRole, seen: Set<string>): Rgba | null => {
    const value = declared(name);
    if (!value) return null;
    // A role stated as another role — `surface: var(--we-role-page)`, how a theme says "this has no
    // elevation" rather than freezing the page's lightness into three more places.
    const alias = /^var\(--we-role-([a-z-]+)\)$/.exec(value.trim());
    if (alias) {
      if (seen.has(name)) return null;
      const to = alias[1].replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()) as ThemeRole;
      return resolveDeclared(to, new Set([...seen, name]));
    }
    /*
      The bounded form, before the plain one — `clamp()` never matches `RELATIVE`, so the order is
      only about reading top to bottom, but an unhandled relative value falls through to `resolve`
      and comes back null, which takes every role measured against it down with it.
    */
    const clamped = RELATIVE_CLAMPED.exec(value.trim());
    if (clamped) {
      const [, base, lo, sign, amount, hi] = clamped;
      if (seen.has(name)) return null;
      const from = resolveDeclared(roleOf(base), new Set([...seen, name]));
      if (!from) return null;
      const { l, c, h } = rgbToOklch(from);
      const stepped = l + (sign === '-' ? -1 : 1) * parseFloat(amount);
      // CSS `clamp(a, b, c)` is `max(a, min(b, c))` — which is not the same as clamping in the other
      // order when the bounds cross, and a theme whose page sits below `lo` is exactly that case.
      const bounded = Math.max(parseFloat(lo), Math.min(stepped, parseFloat(hi)));
      return { ...oklchToRgb(Math.min(1, Math.max(0, bounded)), c, h), a: from.a };
    }

    // One role mixed into another — a tint drawn as a fill over the surface (Coasys Glow's).
    const mixed = MIX.exec(value.trim());
    if (mixed) {
      const [, a, share, b] = mixed;
      if (seen.has(name)) return null;
      const next = new Set([...seen, name]);
      const from = resolveDeclared(roleOf(a), next);
      const into = resolveDeclared(roleOf(b), next);
      return from && into ? mixOklab(from, into, parseFloat(share) / 100) : null;
    }

    /*
      A role at a share of another's opacity: a washed tint (`tints: 'wash'`) or a thinned label.
      Read here from what it names as declared, so the legibility pass can measure text against a
      tint; read again in pass 3 from where that landed, which is what the browser does.
    */
    const thinned = THINNED.exec(value.trim());
    if (thinned) {
      if (seen.has(name)) return null;
      const from = resolveDeclared(roleOf(thinned[1]), new Set([...seen, name]));
      return from ? { ...from, a: from.a * parseFloat(thinned[2]) } : null;
    }

    const relative = RELATIVE.exec(value.trim());
    if (!relative) return resolve(value, theme);

    const [, base, sign, amount, stateKey, , bound] = relative;
    if (stateKey) return null; // pass 3
    if (seen.has(name)) return null; // a role defined in terms of itself
    /*
      A scale position is resolved directly; another role is followed.

      An anchor steps from the ramp rather than from a role above it, so there is nothing to recurse
      into and nothing that a theme's pins could redirect — which is the property that makes it an
      anchor, and the reason it needs no cycle guard of its own.
    */
    const from = base.startsWith('--we-color-')
      ? resolve(`var(${base})`, theme)
      : resolveDeclared(roleOf(base), new Set([...seen, name]));
    if (!from) return null;
    const { l, c, h } = rgbToOklch(from);
    const stepped = l + (sign === '-' ? -1 : 1) * parseFloat(amount);
    const moved = Math.min(1, Math.max(0, stepped));
    const chroma = bound ? Math.min(c, Math.max(0, (1 - stepped) * parseFloat(bound))) : c;
    return { ...oklchToRgb(moved, chroma, h), a: from.a };
  };

  // ── 1. Declared values ────────────────────────────────────────────────────────────────────────
  const colors = new Map<ThemeRole, Rgba>();
  for (const name of Object.keys(role) as ThemeRole[]) {
    const c = resolveDeclared(name, new Set());
    if (c) colors.set(name, c);
  }

  // ── 2. The pipeline the runtime runs ──────────────────────────────────────────────────────────
  const written = deriveRoleVars(colors, theme, String(hueOf('neutral', theme)));
  const derived = new Set<ThemeRole>();
  for (const [prop, value] of Object.entries(written)) {
    if (!prop.startsWith('--we-role-')) continue;
    const name = prop.slice('--we-role-'.length).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()) as ThemeRole;
    const parsed = parseColor(String(value));
    if (parsed) {
      colors.set(name, parsed);
      derived.add(name);
    }
  }

  // ── 3. A role thinned, from where what it thins landed above: a label chosen, a fill moved ────
  for (const name of Object.keys(role) as ThemeRole[]) {
    if (derived.has(name)) continue;
    const thinned = THINNED.exec(declared(name)?.trim() ?? '');
    const from = thinned && colors.get(roleOf(thinned[1]));
    if (from) colors.set(name, { ...from, a: from.a * parseFloat(thinned[2]) });
  }

  // ── 4. Interaction states, which depend on the labels chosen above ────────────────────────────
  for (const name of Object.keys(role) as ThemeRole[]) {
    if (colors.has(name)) continue;
    const value = declared(name);
    const relative = value ? RELATIVE.exec(value.trim()) : null;
    if (!relative) continue;
    const [, base, , , stateKey, stateFamily] = relative;
    if (!stateKey) continue;
    const camel = base.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()) as ThemeRole;
    const from = colors.get(camel);
    const pairing = FILL_LABELS.find((entry) => entry.fill === stateFamily);
    const label = pairing ? colors.get(pairing.label) : undefined;
    if (!from || !label) continue;
    const { l, c, h } = rgbToOklch(from);
    const moved = Math.min(
      1,
      Math.max(0, l + stateDelta(from, label, stateKey as 'hover' | 'active', theme.stateSteps)),
    );
    colors.set(name, { ...oklchToRgb(moved, c, h), a: from.a });
  }

  /*
    ── 5. The theme's own colours ──────────────────────────────────────────────────────────────────
    Measured after the built-in roles, which they may name. Each is its pin, followed through the
    role or colour it names (dashed, as the writer writes it), to whatever that resolved to.
  */
  const byName = new Map<string, string>(
    Object.entries(theme.roles ?? {}).flatMap(([name, value]) =>
      value !== undefined && named.has(dashed(name)) ? [[dashed(name), roleValueCss(value, named)]] : [],
    ),
  );
  const ownColour = (name: string, seen: Set<string>): Rgba | null => {
    const value = byName.get(name);
    if (value === undefined || seen.has(name)) return null;
    const alias = /^var\(--we-role-([a-z0-9-]+)\)$/.exec(value);
    if (alias) {
      const to = alias[1];
      return byName.has(to) ? ownColour(to, new Set([...seen, name])) : (colors.get(roleOf(`--we-role-${to}`)) ?? null);
    }
    return resolve(value, theme);
  };
  for (const name of byName.keys()) {
    const c = ownColour(name, new Set());
    if (c) colors.set(camelOf(name) as ThemeRole, c);
  }

  themeColorCache.set(theme, colors);
  return colors;
}

const dashed = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const camelOf = (name: string) => name.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/**
 * The theme's own colours it sets words in: a type role's `color` or a component's `text` that names
 * one. Each is measured as body text on a card, the floor every other foreground is held to there.
 */
function namedColoursAsText(theme: ThemeOverrides): string[] {
  const named = namedColours(theme);
  const used = new Set<string>();
  const take = (value: string | undefined) => {
    const name = value && dashed(value.trim());
    if (name && named.has(name)) used.add(name);
  };
  for (const style of Object.values(theme.typeStyles ?? {})) take(style?.color);
  for (const override of Object.values(theme.components ?? {})) {
    take(override?.text);
    for (const variant of Object.values(override?.variants ?? {})) take(variant?.text);
  }
  return [...used];
}

export function roleColor(name: ThemeRole, theme: ThemeOverrides): Rgba | null {
  return themeColors(theme).get(name) ?? null;
}

/**
 * A background as text sees it. A translucent one — a family's tint, pinned as a wash of its hue — is
 * whatever shows through it, and it is drawn on a card, so it is measured composited over `surface`.
 * Measured as it stood, a 16% wash read as the solid hue under it and no text could clear it.
 */
export function groundColor(name: ThemeRole, theme: ThemeOverrides): Rgba | null {
  const colour = roleColor(name, theme);
  return colour ? overCard(colour, roleColor('surface', theme) ?? undefined) : null;
}

/**
 * The roles a theme pins that fall below the floors: from each pair that does not clear, its words
 * if the theme pins them, else its ground.
 *
 * Only pinned roles. A pair that fails on the ramp's own values is a defect in the ramp, not a
 * choice a theme made, and the contrast tests fail on it rather than marking it.
 */
export function rolesBelowFloors(theme: ThemeOverrides): ThemeRole[] {
  const pinned = new Set(Object.keys(theme.roles ?? {}) as ThemeRole[]);
  if (pinned.size === 0) return [];
  const below = new Set<ThemeRole>();
  for (const pair of PAIRS) {
    if (!pinned.has(pair.fg) && !pinned.has(pair.bg)) continue;
    if (clearsFloors(theme, pair)) continue;
    // The words, when the theme chose both: taking the label away lets the derivation pick one that
    // reads on the fill, while taking the fill away would change the theme's character for it.
    below.add(pinned.has(pair.fg) ? pair.fg : pair.bg);
  }
  // A colour the theme names and sets words in, held to the floor body text is on a card. Returned
  // by the name the theme wrote it under, so recommended contrast can find it.
  const written = new Map(Object.keys(theme.roles ?? {}).map((name) => [dashed(name), name]));
  for (const name of namedColoursAsText(theme)) {
    const pair = { fg: camelOf(name) as ThemeRole, bg: 'surface' as ThemeRole, level: 'body' as const, what: '' };
    if (!clearsFloors(theme, pair)) below.add((written.get(name) ?? name) as ThemeRole);
  }
  return [...below].sort();
}

/**
 * Whether a theme goes below the recommended contrast floors on any side it can be worn on: its base
 * when it has no sides, otherwise each side laid over the base. The theme list marks such a theme.
 */
export function goesBelowFloors(theme: ThemeOverrides): boolean {
  const sides = themeSides(theme);
  return (sides.length ? sides : [undefined]).some((side) => rolesBelowFloors(withThemeSide(theme, side)).length > 0);
}

/**
 * How far a link in running text has to stand from the words around it when colour is all that
 * marks it: 3:1, WCAG 1.4.1 by technique G183, with a line under the pointer and on focus as the
 * cue that is not colour (we-link and markdown draw one unless a theme turns it off).
 */
export const LINK_TEXT_MINIMUM = 3;

const camel = (name: string) => name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/** The colour a theme draws links in: its own `components.link.text`, else `accentText`. */
function linkColour(theme: ThemeOverrides): Rgba | null {
  const own = theme.components?.link?.text?.trim();
  if (!own) return roleColor('accentText', theme);
  const named = camel(own) as ThemeRole;
  if (named in role) return roleColor(named, theme);
  return resolve(own, theme) ?? parseColor(own);
}

/**
 * Whether a theme's links in running text are told from their words by colour alone, and too
 * faintly: below 3:1 against the text role, with no line at rest. A theme that underlines links at
 * rest (`components.link.textDecoration`) or in running text (`proseLinkUnderline`) has its cue.
 */
export function proseLinksTooFaint(theme: ThemeOverrides): boolean {
  if (theme.proseLinkUnderline) return false;
  if (/underline/.test(theme.components?.link?.textDecoration ?? '')) return false;
  const link = linkColour(theme);
  const text = roleColor('text', theme);
  if (!link || !text) return false;
  return Number(contrastRatio(link, text).toFixed(2)) < LINK_TEXT_MINIMUM;
}

/**
 * What the theme list marks: a theme short of the recommended accessibility on any side it can be
 * worn on, by its colours (below the contrast floors) or its links (told apart by colour alone,
 * too faintly). Recommended accessibility, the person's preference, mends both.
 */
export function accessibilityShortfalls(theme: ThemeOverrides): { contrast: boolean; links: boolean } {
  const sides = themeSides(theme);
  const worn = (sides.length ? sides : [undefined]).map((side) => withThemeSide(theme, side));
  return {
    contrast: worn.some((t) => rolesBelowFloors(t).length > 0),
    links: worn.some((t) => proseLinksTooFaint(t)),
  };
}
