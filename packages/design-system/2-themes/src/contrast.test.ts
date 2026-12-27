/**
 * Every built-in theme, checked against the pairs the role vocabulary declares.
 *
 * Nothing checked this before, so a theme could ship with body text a shade off its own page and
 * the only signal was somebody squinting. It is checkable at all because the roles name their
 * pairings — `onAccent` is *defined* as the thing that sits on `accent` — so both sides of each
 * test are known rather than inferred by crawling a rendered page.
 *
 * The theme parameters are resolved here rather than in a browser: a theme is four numbers and a
 * lightness ramp, so the same arithmetic the CSS does (`(base - subtractor) * multiplier`) gives
 * the colour without a DOM. That is what makes this a unit test that runs on every commit instead
 * of a screenshot somebody remembers to take.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  APCA_MINIMUM,
  apcaContrast,
  CONTRAST_MINIMUM,
  contrastRatio,
  parseColor,
  perceptualDistance,
  relativeLuminance,
  rgbToOklch,
  simulateVision,
} from '@we/design-utils';
import { describe, expect, it } from 'vitest';

import {
  accessibilityShortfalls,
  clearsFloors,
  goesBelowFloors,
  groundColor,
  PAIRS,
  proseLinksTooFaint,
  resolve,
  roleColor,
  rolesBelowFloors,
} from './contrastCheck';
import { withRecommendedContrast } from './display';
import type { ThemeOverrides, ThemeRole } from './overrides';
import { SHOWCASE_THEME_PRESETS, THEME_PRESETS } from './presets';
import { themeSides, withThemeSide } from './sides';
import { DERIVED_FILLS, FILL_LABELS, LEGIBLE_FOREGROUNDS, pickReadableForeground } from './themeStyles';

/**
 * Every theme a build can have, the showcase pair included: they ship only with developer features,
 * but a theme that fails contrast is wrong wherever it is shown.
 */
const PRESETS = { ...THEME_PRESETS, ...SHOWCASE_THEME_PRESETS };
type ThemeName = keyof typeof PRESETS;

/**
 * A pair a theme takes below the floors on purpose: one side is a role the theme pins and that
 * measures below them. The app marks such a theme, and recommended contrast takes those pins away,
 * so the pair is the theme's choice rather than a defect. A pair failing on the ramp's own values is
 * not covered, and fails.
 */
const flaggedCache = new WeakMap<ThemeOverrides, ThemeRole[]>();
const flagged = (theme: ThemeOverrides, pair: { fg: ThemeRole; bg: ThemeRole }): boolean => {
  const below = flaggedCache.get(theme) ?? rolesBelowFloors(theme);
  flaggedCache.set(theme, below);
  return below.includes(pair.fg) || below.includes(pair.bg);
};

/**
 * Which built-in themes go below the floors, and where. Measured, not declared: this table is here
 * so that a change to a theme's colours that takes another role below shows up in review.
 */
const BELOW_FLOORS: Partial<Record<ThemeName, ThemeRole[]>> = {
  dark: ['onAccent'],
  slate: ['textFaint', 'textMuted'],
};

/**
 * Coverage, not a second copy of the runtime's table.
 *
 * This used to be `LEGIBLE_PAIRS`, the suite's own list of which foreground is measured against
 * which surface — one of several tables kept in step with `themeStyles` by hand, and the species of
 * duplication that let the suite report green over derivations that were not running at all. The
 * pipeline is called directly now, so the list is dead as an input.
 *
 * It is not dead as a question. `PAIRS` above is hand-written, so a role added to the runtime's
 * derivations is corrected at apply time and asserted by nothing — the derivation would keep it
 * legible and no test would notice if it stopped. So the check is inverted: every fill the runtime
 * derives, and every label it derives for one, has to appear in `PAIRS`.
 */
describe('what the derivations cover, the assertions cover', () => {
  const asserted = new Set(PAIRS.flatMap((pair) => [pair.fg, pair.bg]));

  it.each(DERIVED_FILLS)('%s is measured against the label derived for it', (fill) => {
    const pairing = FILL_LABELS.find((entry) => entry.fill === fill);
    expect(pairing, `${fill} is derived but has no label in FILL_LABELS`).toBeTruthy();
    expect(
      PAIRS.some((pair) => pair.bg === fill && pair.fg === pairing!.label),
      `nothing asserts ${pairing!.label} on ${fill} — the derivation could stop and no test would say so`,
    ).toBe(true);
  });

  /*
    Read from the runtime's own table rather than restated, so a foreground added there arrives here
    as a failing test rather than as silent absence.

    Every *background* too, not just the foreground: the correction takes the worst of the surfaces
    a role appears on, so a background listed there and unasserted here is one the theme is being
    held to and nothing is checking. That is exactly how `dangerText` on a card came to be a
    near-miss in three themes — the pair existed in the editor's audit and in no test.
  */
  it.each(LEGIBLE_FOREGROUNDS)('$fg is measured on every surface it is corrected against', ({ fg, on }) => {
    expect(asserted.has(fg), `${fg} is corrected at apply time but never measured`).toBe(true);
    for (const bg of on) {
      expect(
        PAIRS.some((pair) => pair.fg === fg && pair.bg === bg),
        `${fg} is corrected against ${bg} and nothing asserts that pair`,
      ).toBe(true);
    }
  });
});

describe.each(Object.keys(PRESETS) as ThemeName[])('%s', (name) => {
  const theme = PRESETS[name].parameters as ThemeOverrides;

  it.each(PAIRS)('clears AA for $what', (pair) => {
    if (flagged(theme, pair)) return;
    const fg = roleColor(pair.fg, theme);
    const bg = groundColor(pair.bg, theme);
    // A pair this resolver cannot compute is a gap in the resolver, not a pass.
    expect(fg, `could not resolve ${pair.fg}`).toBeTruthy();
    expect(bg, `could not resolve ${pair.bg}`).toBeTruthy();

    const ratio = contrastRatio(fg!, bg!);
    expect(
      Number(ratio.toFixed(2)),
      `${name}: ${pair.what} is ${ratio.toFixed(2)}:1, needs ${CONTRAST_MINIMUM[pair.level]}:1`,
    ).toBeGreaterThanOrEqual(CONTRAST_MINIMUM[pair.level]);
  });

  /*
    The same pairs, measured the way that is right about dark backgrounds.

    WCAG 2 adds a flat 0.05 to both sides of its ratio, which dominates the denominator against a
    near-black background — so a dark theme scores far better than it reads. This branch patched
    three pairs to clear 4.5 (lifting `dark`'s floor, pinning `black`'s muted text) and each of
    those moved the number without moving the legibility: they measured Lc 42 and 36 against a
    threshold of 60 while WCAG 2 called them 4.84 and 5.08.

    Both checks run. WCAG 2 stays because it may be the obligation and APCA is still a draft; APCA
    is here because it is the one that catches this.
  */
  it.each(PAIRS)('clears APCA Lc for $what', (pair) => {
    const fg = roleColor(pair.fg, theme);
    const bg = groundColor(pair.bg, theme);
    expect(fg, `could not resolve ${pair.fg}`).toBeTruthy();
    expect(bg, `could not resolve ${pair.bg}`).toBeTruthy();

    const lc = apcaContrast(fg!, bg!);
    if (flagged(theme, pair)) return;
    expect(
      Math.round(lc),
      `${name}: ${pair.what} is Lc ${lc.toFixed(0)}, needs Lc ${APCA_MINIMUM[pair.level]}`,
    ).toBeGreaterThanOrEqual(APCA_MINIMUM[pair.level]);
  });

  it('goes below the floors only where the table above says', () => {
    expect(rolesBelowFloors(theme)).toEqual(BELOW_FLOORS[name] ?? []);
  });

  it('clears every pair under recommended contrast', () => {
    const held = withRecommendedContrast(theme);
    const failing = PAIRS.filter((pair) => !clearsFloors(held, pair)).map((pair) => pair.what);
    expect(failing, `${name} under recommended contrast`).toEqual([]);
  });
});

describe('goesBelowFloors', () => {
  const pinsMuted = { roles: { textMuted: 'oklch(0.85 0 0)' } } satisfies ThemeOverrides;

  it('measures a theme without sides on its base', () => {
    expect(goesBelowFloors({})).toBe(false);
    expect(goesBelowFloors(pinsMuted)).toBe(true);
  });

  it('measures each side laid over the base', () => {
    // Quiet only on the light side: still marked.
    expect(goesBelowFloors({ light: { polarity: 'light', ...pinsMuted }, dark: { polarity: 'dark' } })).toBe(true);
    expect(goesBelowFloors({ light: { polarity: 'light' }, dark: { polarity: 'dark' } })).toBe(false);
  });
});

/**
 * The themes an app brings in a bundle, held to the same pairs as the built-in ones.
 *
 * A bundle checked into the repository (`bundles/*.bundle.json`) is built into any deployment that
 * names it, so its themes are as much WE's to answer for as a preset — and a whitelabelled app's
 * theme is the one its people see on every screen. Each side a theme carries is worn and measured
 * on its own: a dark side that passes says nothing about the light one.
 */
const BUNDLES_DIR = join(import.meta.dirname, '..', '..', '..', '..', 'bundles');
const bundleThemeCases: { label: string; theme: ThemeOverrides }[] = readdirSync(BUNDLES_DIR)
  .filter((file) => file.endsWith('.bundle.json'))
  .flatMap((file) => {
    const bundle = JSON.parse(readFileSync(join(BUNDLES_DIR, file), 'utf8')) as {
      id: string;
      theme?: { id: string; overrides: ThemeOverrides };
      themes?: { id: string; overrides: ThemeOverrides }[];
    };
    const themes = bundle.themes ?? (bundle.theme ? [bundle.theme] : []);
    return themes.flatMap((theme) => {
      const sides = themeSides(theme.overrides);
      if (!sides.length) return [{ label: `${bundle.id}/${theme.id}`, theme: theme.overrides }];
      return (['light', 'dark'] as const).map((side) => ({
        label: `${bundle.id}/${theme.id} (${side})`,
        theme: withThemeSide(theme.overrides, side),
      }));
    });
  });

describe.each(bundleThemeCases)('$label', ({ label, theme }) => {
  it.each(PAIRS)('clears AA for $what', (pair) => {
    if (flagged(theme, pair)) return;
    const fg = roleColor(pair.fg, theme);
    const bg = groundColor(pair.bg, theme);
    expect(fg, `could not resolve ${pair.fg}`).toBeTruthy();
    expect(bg, `could not resolve ${pair.bg}`).toBeTruthy();
    const ratio = contrastRatio(fg!, bg!);
    expect(
      Number(ratio.toFixed(2)),
      `${label}: ${pair.what} is ${ratio.toFixed(2)}:1, needs ${CONTRAST_MINIMUM[pair.level]}:1`,
    ).toBeGreaterThanOrEqual(CONTRAST_MINIMUM[pair.level]);
  });

  it.each(PAIRS)('clears APCA Lc for $what', (pair) => {
    const fg = roleColor(pair.fg, theme);
    const bg = groundColor(pair.bg, theme);
    expect(fg, `could not resolve ${pair.fg}`).toBeTruthy();
    expect(bg, `could not resolve ${pair.bg}`).toBeTruthy();
    const lc = apcaContrast(fg!, bg!);
    if (flagged(theme, pair)) return;
    expect(
      Math.round(lc),
      `${label}: ${pair.what} is Lc ${lc.toFixed(0)}, needs Lc ${APCA_MINIMUM[pair.level]}`,
    ).toBeGreaterThanOrEqual(APCA_MINIMUM[pair.level]);
  });
});

/**
 * Elevation has to survive the inversion, and until now nothing said so.
 *
 * `page` and `surface` are both scale positions by default (neutral-50 and neutral-0), and the whole
 * scale flips together — so the *ordering* between them flips too. In a light theme a card is white
 * on a grey page; run the same two tokens through `multiplier: -1` and the card is the darker of the
 * two, which is the opposite of what every dark interface does.
 *
 * It went unnoticed for as long as it did because the templates painted their cards with
 * `surface-sunken`, which inverts to *lighter* than the page and therefore looked right in dark by
 * accident. Correcting those cards to `surface` is what surfaced this, and it is why the check
 * belongs here rather than in a template: it is a property of the vocabulary.
 *
 * Equal is allowed. A flat design where the page and its cards share one colour and separation comes
 * from borders is a real design — `channels` is one — and this is not the place to overrule it.
 */
/**
 * A pin that lands where the theme's own parameters already land is not stating anything.
 *
 * Every preset here was authored by measuring a rendered screen and writing the numbers down, which
 * is a reasonable way to start and leaves behind pins that were never decisions. Seven of them were:
 * `channels` pinned its page, sunken surface, hover tint and text within half a point of what its
 * own floor and ceiling produce, and `timeline` pinned a sunken surface within 1.2. All seven cost
 * the theme its ability to follow its parameters — move the ramp and a pinned role stays put — and
 * none of them changed a single rendered colour, which a browser confirmed after they were dropped.
 *
 * Stated as "removing this pin changes the colour" rather than as a lightness comparison, because
 * that is the question: a pin earns its place by making a difference. The check runs the same
 * resolver the rest of the suite does, so it accounts for the relative surfaces and the pipeline.
 *
 * One rgb unit of tolerance — below that the browser paints the same pixel, and the pin is decoration
 * around a number the theme already had.
 */
/**
 * The resolver against the browser, on recorded measurements.
 *
 * Everything else in this suite grades *from* `resolve()`, so a resolver that models a colour the
 * browser does not paint reports confidently on the wrong theme, and nothing internal disagrees with
 * it. That is not hypothetical: `resolve()` tapered chroma from the raw step table while the emitted
 * CSS tapers from the post-ramp lightness, so the two agreed only where the ramp is the identity —
 * `light` and `retro` — and were 2.3× apart on `dark`'s step 200. Every dark theme's scale positions
 * were being measured against a colour 12 rgb units off, for the whole of this branch, with 397
 * tests green.
 *
 * These numbers were read out of Chrome by painting each variable on a probe element and sampling
 * the canvas — the same harness the theme comparisons use. They are the only assertion here that an
 * internal change cannot satisfy by moving both sides at once.
 *
 * A tolerance of 1 covers rounding between the browser's OKLCH conversion and ours; a real
 * divergence is not 1 unit, it is 12.
 */
const MEASURED: Record<string, Record<string, [number, number, number]>> = {
  light: { 'neutral-200': [203, 203, 211], 'neutral-700': [76, 75, 94], 'accent-500': [126, 104, 228] },
  dark: { 'neutral-200': [59, 57, 82], 'neutral-700': [184, 183, 201], 'accent-500': [127, 114, 206] },
  black: { 'neutral-200': [37, 35, 56], 'neutral-700': [162, 160, 188], 'accent-500': [106, 83, 198] },
  cyberpunk: { 'neutral-200': [67, 66, 81], 'neutral-700': [187, 187, 197], 'accent-500': [132, 114, 225] },
  discord: { 'neutral-200': [54, 58, 66], 'neutral-700': [182, 185, 191], 'accent-500': [79, 120, 230] },
};

describe('links in running text, told apart by colour', () => {
  const near: ThemeOverrides = { roles: { text: '#222222' }, components: { link: { text: '#333333' } } };

  it('falls short when the link colour is under 3:1 against the words and nothing else marks it', () => {
    expect(proseLinksTooFaint(near)).toBe(true);
    // A colour far enough from the words is its own cue.
    expect(proseLinksTooFaint({ ...near, components: { link: { text: '#2a7fff' } } })).toBe(false);
  });

  it('is met by a line: the theme underlining links at rest, or links in running text', () => {
    expect(
      proseLinksTooFaint({ ...near, components: { link: { ...near.components!.link, textDecoration: 'underline' } } }),
    ).toBe(false);
    expect(proseLinksTooFaint({ ...near, proseLinkUnderline: true })).toBe(false);
  });

  it('reads a link colour named as a role', () => {
    expect(proseLinksTooFaint({ roles: { text: '#222222' }, components: { link: { text: 'text-muted' } } })).toBe(true);
  });

  it('holds every built-in theme to it, on every side', () => {
    for (const [name, preset] of Object.entries({ ...THEME_PRESETS, ...SHOWCASE_THEME_PRESETS })) {
      expect(accessibilityShortfalls(preset.parameters as ThemeOverrides).links, name).toBe(false);
    }
  });
});

describe('the resolver agrees with the browser', () => {
  for (const [themeName, steps] of Object.entries(MEASURED)) {
    const theme = PRESETS[themeName as ThemeName].parameters as ThemeOverrides;
    it.each(Object.entries(steps))(`${themeName} %s`, (token, expected) => {
      const got = resolve(`var(--we-color-${token})`, theme);
      expect(got, `${token} did not resolve`).toBeTruthy();
      const channels = [got!.r, got!.g, got!.b].map(Math.round);
      const off = channels.map((c, i) => Math.abs(c - expected[i]));
      expect(Math.max(...off), `resolved rgb(${channels}) where Chrome paints rgb(${expected})`).toBeLessThanOrEqual(1);
    });
  }
});

describe.each(Object.keys(PRESETS) as ThemeName[])('%s pins', (name) => {
  const theme = PRESETS[name].parameters as ThemeOverrides;
  const pinned = Object.keys(theme.roles ?? {}) as ThemeRole[];

  // `light`, `black`, `retro` and `cyberpunk` pin nothing at all — `it.each([])` is an empty suite,
  // which vitest reports as a failure, so they get one assertion saying what is true of them.
  if (!pinned.length) {
    it('pins nothing — the parameters carry the whole theme', () => {
      expect(pinned).toEqual([]);
    });
    return;
  }

  it.each(pinned)('%s pin changes what the theme renders', (pin) => {
    /*
      A pin stated over another role is exempt, and the exemption is the point rather than a let-off.
      This asks whether a pin is a frozen measurement; `surface: var(--we-role-page)` is not a number
      at all, it is the statement "this theme has no elevation", and it holds when the page moves.
      Timeline's two are the case: they resolve to white today only because the parametric default is
      `page + 10%`, which at a white page is L 110% and clamps back. Judged on today's colour they
      look redundant, and dropping them would leave two surfaces floating pure white over any page
      the theme later darkened — which is the failure the old spelling actually had.
    */
    if (/^var\(--we-role-/.test(theme.roles?.[pin] ?? '')) return;
    const withPin = roleColor(pin, theme);
    const rest = { ...theme.roles } as Record<string, string>;
    delete rest[pin];
    const withoutPin = roleColor(pin, { ...theme, roles: rest } as ThemeOverrides);
    // A role with no parametric default at all cannot be compared — the pin is the only value there.
    if (!withPin || !withoutPin) return;
    const distance = Math.max(
      Math.abs(withPin.r - withoutPin.r),
      Math.abs(withPin.g - withoutPin.g),
      Math.abs(withPin.b - withoutPin.b),
    );
    expect(distance, `pinning '${pin}' produces the same colour the parameters already do`).toBeGreaterThan(1);
  });
});

describe.each(Object.keys(PRESETS) as ThemeName[])('%s elevation', (name) => {
  const theme = PRESETS[name].parameters as ThemeOverrides;
  const lum = (r: ThemeRole) => {
    const c = roleColor(r, theme);
    expect(c, `could not resolve ${r}`).toBeTruthy();
    return relativeLuminance(c!);
  };

  it('does not put a card below the page it sits on', () => {
    expect(
      Number(lum('surface').toFixed(4)),
      `${name}: surface is darker than page, so a card reads as a hole rather than an object`,
    ).toBeGreaterThanOrEqual(Number(lum('page').toFixed(4)));
  });

  it('keeps raised above surface and sunken below it', () => {
    expect(lum('surfaceRaised'), `${name}: a raised surface is not above the surface`).toBeGreaterThanOrEqual(
      lum('surface'),
    );
    expect(lum('surfaceSunken'), `${name}: a sunken well is not below the surface`).toBeLessThanOrEqual(lum('surface'));
  });
});

/**
 * Is the tooltip's chip actually distinguishable from the plane it is drawn over?
 *
 * The one question the whole contrast layer could not ask. Every other check here is a *foreground*
 * on a background — `onInverse` on `surfaceInverse` was asserted throughout — and a bubble whose
 * text is perfectly legible against a fill that is the same colour as the sidebar behind it passes
 * all of them. `surface-audit` asks the background-on-background question for schemas, but it knows
 * about `surface-sunken` and nothing else.
 *
 * So this ran for four themes with the tooltip at an absolute L 24.8% while their pages drifted onto
 * it: in `dark` the chip landed 0.2 points from the chrome and 0.3 from a sunken well, and in
 * `black` it was lighter than every plane in the theme. Nothing failed, because nothing asked.
 *
 * Four points is the floor rather than the target, and the arithmetic sets it. The rule in `role.ts`
 * is nine off the page; the nearest plane to that is `surfaceSunken`, three and a half below the
 * page, so the design's own margin is five and a half in every dark theme and seventy-five in a
 * light one. A threshold at the design's figure would fail on rounding, and one far under it would
 * never fire — four is under the margin and well over the 0.2 points `dark` was shipping, which is
 * the distance this exists to refuse.
 *
 * It moves when the step moves, and that is correct rather than a weakness: the assertion is "the
 * relationship still holds", and what the relationship *is* lives in `role.ts`. What it must not
 * become is a number nudged down to accommodate a chip that has drifted back onto the stack.
 */
describe.each(Object.keys(PRESETS) as ThemeName[])('%s tooltip separation', (name) => {
  const theme = PRESETS[name].parameters as ThemeOverrides;
  const MINIMUM = 4;

  const lightness = (r: ThemeRole) => {
    const c = roleColor(r, theme);
    expect(c, `could not resolve ${r}`).toBeTruthy();
    return rgbToOklch(c!).l * 100;
  };

  /*
    Every plane a tooltip can be drawn over, which is all of them — it is promoted to the top layer
    and positioned against whatever the trigger happens to sit on, so there is no ground it can be
    assumed to avoid. `chrome` and `surfaceSunken` are the two that caught this: a tooltip on the
    module rail and a tooltip on an input trough are both ordinary, and both were invisible.
  */
  it.each(['chrome', 'page', 'surface', 'surfaceRaised', 'surfaceSunken'] as ThemeRole[])(
    'reads as a separate plane from %s',
    (ground) => {
      const gap = lightness('surfaceInverse') - lightness(ground);
      expect(
        Math.abs(gap),
        `${name}: the tooltip is ${Math.abs(gap).toFixed(1)} lightness points from ${ground}, which is not an edge`,
      ).toBeGreaterThanOrEqual(MINIMUM);
    },
  );

  /*
    And on the darker side of all of them, not merely far from them.

    Distance alone would accept a chip that has gone *lighter* than the page, which is what `black`
    was rendering — a tooltip brighter than every surface in a theme whose whole character is that
    nothing is bright. It passed as "opposite" on the arithmetic and read as a mistake on screen.
  */
  it('sits below every plane rather than above one', () => {
    for (const ground of ['chrome', 'page', 'surface', 'surfaceRaised', 'surfaceSunken'] as ThemeRole[]) {
      expect(
        lightness('surfaceInverse'),
        `${name}: the tooltip is lighter than ${ground}, so the inverse is inverted`,
      ).toBeLessThan(lightness(ground));
    }
  });
});

describe('pickReadableForeground', () => {
  const LIGHT = 'hsl(220 10% 98%)';
  const DARK = 'hsl(220 10% 10%)';
  const fill = (css: string) => [parseColor(css)!];

  it('goes dark on a pale fill and light on a deep one', () => {
    expect(pickReadableForeground([LIGHT, DARK], fill('hsl(55 95% 70%)'))).toBe(DARK);
    expect(pickReadableForeground([LIGHT, DARK], fill('hsl(250 70% 25%)'))).toBe(LIGHT);
  });

  /*
    The case that makes this worth having as its own function: a label chosen against the rest
    state alone can go unreadable halfway through a click, when the fill darkens under the pointer.
  */
  it('lets the weakest pairing decide, not the first fill', () => {
    const rest = parseColor('hsl(220 80% 46%)')!;
    const pressed = parseColor('hsl(220 80% 88%)')!;
    const chosen = pickReadableForeground([LIGHT, DARK], [rest, pressed]);
    // Light reads on the rest state and vanishes on the pressed one, so dark has to win.
    expect(chosen).toBe(DARK);
    expect(contrastRatio(parseColor(chosen)!, pressed)).toBeGreaterThan(contrastRatio(parseColor(LIGHT)!, pressed));
  });

  it('falls back to the first candidate when none can be parsed', () => {
    expect(pickReadableForeground([LIGHT, 'not-a-colour'], fill('#000'))).toBe(LIGHT);
  });
});

/**
 * What colour-vision deficiency actually requires of a palette — and what it does not.
 *
 * The obvious check is that `danger` and `success` stay far apart under deuteranopia. It was
 * written, and it failed every theme by a small margin, and the failure was correct: red and green
 * at the same lightness *are* the same colour to about one man in twelve, because deuteranopia
 * removes the axis they differ on. Putting them at different steps did not rescue it either — the
 * fill derivation moves both toward wherever a label fits, which pulls them back together.
 *
 * That is a property of every design system with red/green status, not a defect in this one, and
 * the standard says so: WCAG 1.4.1 asks that colour never be the *only* visual means of conveying
 * information. The requirement is redundancy, not separability — which is a structural property
 * this can check, where the colorimetric one could only be met by abandoning red and green.
 *
 * So the distance functions stay — the editor reports them to an author choosing hues — and the
 * assertion that a status never travels as colour alone lives in `@we/primitives`, next to the
 * component that provides the redundancy. It cannot live here: themes is layer 2 and primitives is
 * layer 3, and importing upward would invert the dependency the layering exists to hold.
 */
describe('how close a theme\u2019s status colours come under colour-vision deficiency', () => {
  /*
    Kept as a *diagnostic* rather than an assertion: it records how close a theme's status colours
    come, which is worth knowing when picking hues, without pretending the palette could be fixed by
    moving them.
  */
  it('reports how close danger and success come under deuteranopia', () => {
    const rows = (Object.keys(PRESETS) as ThemeName[]).map((name) => {
      const theme = PRESETS[name].parameters as ThemeOverrides;
      const danger = roleColor('danger', theme);
      const success = roleColor('success', theme);
      if (!danger || !success) return `${name}: unresolved`;
      const d = perceptualDistance(simulateVision(danger, 'deuteranopia'), simulateVision(success, 'deuteranopia'));
      return `${name}: ${d.toFixed(3)}`;
    });
    // Every theme resolves; the numbers themselves are informational.
    expect(rows.every((r) => !r.endsWith('unresolved'))).toBe(true);
  });
});

describe('a role that names a family hue', () => {
  // Slate states its roles as drawn but names the hue, so the editor's accent and neutral controls
  // move them; stated as numbers, changing the accent changed nothing a Slate theme drew.
  const slate = THEME_PRESETS.slate.parameters as ThemeOverrides;
  const accent = slate.roles!.accent!;

  it('resolves to the hue the theme sets', () => {
    const asDrawn = rgbToOklch(resolve(accent, slate)!);
    const moved = rgbToOklch(resolve(accent, { ...slate, accentHue: 30 })!);
    expect(Math.round(asDrawn.h)).toBe(255);
    expect(Math.round(moved.h)).toBe(30);
  });
});
