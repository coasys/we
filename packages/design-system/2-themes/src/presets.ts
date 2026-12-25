/**
 * The built-in themes, as parameters.
 *
 * A theme in WE is not a stylesheet — it is a handful of numbers. Colours are generated from a hue,
 * a saturation and a lightness ramp, which `polarity` and the floor and ceiling place: `polarity:
 * 'dark'` inverts the whole ramp and every token in the system goes dark at once, including tokens
 * that did not exist when the theme was written. That is what makes a theme something a community can author, share and install as data
 * rather than as two hundred hand-picked colours.
 *
 * ## Why these live here
 *
 * They lived in `@we/app-shell`, which meant the design system could not theme itself: importing
 * `@we/themes` and setting `data-we-theme="dark"` looked like it should work and did nothing, because
 * the CSS files carry only the few rules that *cannot* be parametric — a modal shadow, a tooltip
 * inversion — and everything else came from parameters the app applied. Any second host (a
 * playground, an embed, a future React shell) hit the same wall.
 *
 * The definitions belong to the design system. Persisting a choice, editing one, scoping one to a
 * space — those are host concerns and stay in the app.
 */

import { CHROMA_CEILING } from '@we/tokens';

import { THEME_SCHEMA_VERSION } from './migrate';
import type { ThemeOverrides } from './overrides';
import { VT323 } from './retro/vt323';

/**
 * @deprecated One vocabulary, one declaration: `ThemeParameters` was the deliberately-narrow subset
 * the built-in presets used, while `ThemeOverrides` (then in `@we/schema-shared`) was the full
 * vocabulary — two declarations of the same thing, drifting apart. `ThemeOverrides` now lives here
 * and is the single type; this alias remains for compatibility.
 */
export type ThemeParameters = ThemeOverrides;

export interface ThemePreset {
  name: string;
  /** Phosphor icon name, for a theme picker. */
  icon: string;
  parameters: ThemeOverrides;
}

/*
  Two helpers for stating a role, and one rule behind both.

  A theme states a role by putting a value in `roles: {}` — that is all "pinning" means, and it says
  nothing about how *fixed* the result is. What decides that is how much of the value is written as
  a literal: a colour written out in full freezes hue, chroma and lightness together, so moving any
  slider repaints everything around it and leaves that one role behind, and the theme comes apart.

  So a pin should be literal only where the design decision actually is, and read a variable
  everywhere else. `neutral()` fixes a lightness on the neutral ramp; `fill()` fixes a lightness and
  a saturation *fraction* for the accent. Both leave the hue to the theme.

  Note the unpinned defaults have exactly this shape too — `accent`'s default fixes its lightness at
  55% and takes chroma and hue from variables. A pin is not a different kind of thing from a
  default; it is the same kind of expression, written by the theme instead of by the system.
*/

/**
 * A pinned neutral at an exact lightness, in OKLCH.
 *
 * The chroma is derived the same way the ramp derives it — the theme's saturation, tapered by how
 * close the lightness sits to either end — so a pin picks up a theme's neutral tint instead of
 * going flat grey. Written out here rather than read from a variable because `calc()` cannot take
 * `min()` over a percentage and divide it into the unitless number a chroma has to be.
 */
const neutral = (lightness: number) => {
  const taper = 2 * Math.min(lightness / 100, 1 - lightness / 100);
  // The same chroma expression the ramp uses — a pin that computes its colour a different way is a
  // second model, and the two drift. This one was 1.5× more chromatic than the ramp at the same
  // saturation, which is why the modal scrim came out violet.
  return `oklch(${lightness}% calc(var(--we-color-neutral-saturation) / 100 * var(--we-color-neutral-chroma-max, ${CHROMA_CEILING}) * ${taper.toFixed(4)}) var(--we-color-neutral-hue))`;
};

/**
 * A pinned *fill* at an exact lightness — `neutral()`'s counterpart for the accent.
 *
 * Same principle and it had to be learned twice. Three themes stated their accent as a fully
 * literal colour (`oklch(55.3% 0.16 288)`, `hsl(203 89% 53%)`), which froze the hue along with
 * everything else — so moving the primary-hue slider repainted the whole ramp, the focus ring and
 * every accent-coloured icon, and left the primary button exactly where it was. The one control
 * a person reaches for first was the one control that could not respond.
 *
 * `chromaFactor` is the fraction of what the theme's own `saturation` would give at this hue. That
 * is the part of an accent that is genuinely a design decision — "a little calmer than the rest of
 * my palette" — where the absolute chroma is just that decision with the slider baked in. 1 means
 * "exactly as saturated as this theme says it is".
 *
 * The ceiling is the fill one, published at FILL_LIGHTNESS.primary, so a pin at some other
 * lightness is scaled against that rather than against its own maximum. The factor absorbs the
 * difference, and reading a single published number keeps this the same expression the unpinned
 * default uses.
 */
const fill = (lightness: number, chromaFactor: number) =>
  `oklch(calc(var(--we-accent-lightness, ${lightness}) * 1%) calc(var(--we-color-accent-saturation, var(--we-color-saturation)) / 100 * var(--we-color-accent-fill-chroma-max, 0.2663) * ${chromaFactor}) var(--we-color-accent-hue))`;

/*
  Stating a colour a design drew, without freezing it.

  A design hands over finished colours: a card at L 0.205, text at L 0.95, an accent at chroma
  0.155. Written as those numbers they are exact and dead: no control in the editor reaches them.
  Written as arithmetic on the theme's own settings they are exact *at the settings they were drawn
  at*, and move with every control from there. That is the difference between a theme and a
  screenshot of one. `slate` is written this way throughout; see "Writing a preset" in
  docs/architecture/theming.md.

  Chroma is scaled from the saturation setting directly rather than from the measured chroma
  ceiling `fill()` and `neutral()` use: the ceiling is measured per display gamut, so a colour
  stated against it would come out differently on a P3 screen than on the screen it was drawn on.
*/

/** A number for a CSS expression: no more digits than matter, and no float noise. */
const num = (n: number) => String(Number(n.toFixed(6)));

/** The settings a design's colours were drawn at, which the stated colours are exact at. */
interface DrawnAt {
  /** The lightness range, 0–1, as `lightnessFloor` and `lightnessCeiling` give it. */
  floor: number;
  ceiling: number;
  saturation: number;
  neutralSaturation: number;
  /** The accent fill's lightness, 0–100, as `accentLightness` gives it. */
  accentLightness: number;
}

/**
 * A neutral drawn at lightness `l` and chroma `c`: at the same place between the theme's floor and
 * ceiling (as a ramp step sits), its chroma scaled by the neutral saturation, in the neutral hue.
 */
const neutralAt =
  (at: DrawnAt) =>
  (l: number, c: number, alpha?: number): string => {
    const share = (l - at.floor) / (at.ceiling - at.floor);
    const lightness = `calc(var(--we-color-lightness-floor) + ${num(share)} * (var(--we-color-lightness-ceiling) - var(--we-color-lightness-floor)))`;
    const chroma = c === 0 ? '0' : `calc(var(--we-color-neutral-saturation) * ${num(c / at.neutralSaturation)})`;
    return `oklch(${lightness} ${chroma} var(--we-color-neutral-hue)${alpha === undefined ? '' : ` / ${alpha}`})`;
  };

/**
 * The accent, or a colour beside it, drawn at lightness `l` and chroma `c`: that far from the
 * accent's fill lightness, its chroma scaled by the accent's saturation, in the accent's hue.
 */
const accentAt =
  (at: DrawnAt) =>
  (l: number, c: number): string => {
    const step = num(l * 100 - at.accentLightness);
    const fill = `var(--we-accent-lightness, ${num(at.accentLightness)})`;
    const lightness = step === '0' ? `calc(${fill} * 1%)` : `calc((${fill} + ${step}) * 1%)`;
    return `oklch(${lightness} calc(var(--we-color-accent-saturation) * ${num(c / at.saturation)}) var(--we-color-accent-hue))`;
  };

/** Slate's two sides: where its colours were drawn. */
const SLATE_DARK: DrawnAt = { floor: 0.2, ceiling: 1.21, saturation: 60, neutralSaturation: 10, accentLightness: 67 };
const SLATE_LIGHT: DrawnAt = { ...SLATE_DARK, floor: 0, ceiling: 1, accentLightness: 55 };
const darkNeutral = neutralAt(SLATE_DARK);
const darkAccent = accentAt(SLATE_DARK);
const lightNeutral = neutralAt(SLATE_LIGHT);
const lightAccent = accentAt(SLATE_LIGHT);

export const THEME_PRESETS = {
  light: {
    name: 'Light',
    icon: 'sun',
    parameters: {
      schemaVersion: THEME_SCHEMA_VERSION,
      // Links in running text are underlined: their colour alone is under 3:1 against the words.
      proseLinkUnderline: true,
      polarity: 'light',
      lightnessFloor: '0%',
      lightnessCeiling: '100%',
      saturation: 97,
      neutralSaturation: 16,
    },
  },
  dark: {
    name: 'Dark',
    icon: 'moon',
    // 112 rather than 100 so the darkest step lands short of pure black — and further short than
    // the 108 it used to be. WCAG adds a constant 0.05 to both sides of a contrast ratio, which
    // compresses every ratio measured against a near-black background: at 108 the muted text on a
    // card came to 4.41:1, and no choice of *step* fixes that, because the step above is far darker
    // than muted text should be in a light theme. Lifting the floor is what the ratio responds to.
    // The role override is the first step past that approximation: in dark, a raised surface gets
    // *lighter* instead of casting a shadow — a relationship the uniform inversion cannot express.
    /*
      The four numbers, fitted rather than guessed.

      The ramp move to OKLCH changed how every step lands, and this theme came out noticeably darker
      and less blue than it had been. Rather than nudge until it looked right, the old theme's
      rendered colours were measured and the parameters solved for: a least-squares fit of floor and
      ceiling over eight neutral roles lands within 0.7 lightness points across all of them, and the
      saturations are fitted the same way against what the tint and the accent used to be.

      `neutralSaturation` was refitted once the chroma taper was corrected — the first fit was made
      against a ramp whose colour was inverted end for end, so it came out half again too high. The
      weighting is by how much of a screen each step paints: an unweighted fit treats `neutral-900`,
      a few pixels of text, as equal to `neutral-50`, which is the entire background.

      The ceiling is constrained so that no step *clips*. At 125% the top of the ramp ran past white
      and `text` landed on pure #ffffff — which costs almost nothing in a least-squares fit and is
      the thing somebody notices, because a clipped step is not "one point brighter", it is the same
      colour as every step above it. Every label, icon and ghost-button glyph in the app inherits
      `text`, so the whole interface read as harsher than it had been.
    */
    parameters: {
      schemaVersion: THEME_SCHEMA_VERSION,
      // Links in running text are underlined: their colour alone is under 3:1 against the words.
      proseLinkUnderline: true,
      polarity: 'dark',
      lightnessFloor: '20%',
      lightnessCeiling: '121%',
      saturation: 75,
      neutralSaturation: 26,
      /*
        Two statements. Everything else in this theme is derived from them and from the four
        numbers above, which is the whole of what a preset should be.

        It reached eight pins while being brought back to the appearance it had, and seven of those
        turned out to be compensating for two defects rather than saying anything: fills defaulted
        to step 700, which inverts to a pale lavender in a dark theme, and a stated label switched
        the fill derivation off instead of constraining it. Both are fixed in the layers below, and
        the pins that were working around them are gone.
      */
      roles: {
        /*
          The identity colour, stated exactly.

          The default now sits at its own lightness rather than on the ramp (see FILL_LIGHTNESS in
          @we/tokens), which lands at rgb(127,114,206) — about twenty units off the indigo this
          theme is known by. So it is worth stating; it is not worth deriving something close and
          calling it the same colour. This is the one thing a theme really does have to say.
        */
        accent: fill(55.3, 0.801),
        /*
          A near-black label on the accent, which is this theme's character.

          Left to choose, `applyAutoContrast` picks white here — white measures Lc 80 on this indigo
          against near-black's 29 — and it would be right on the numbers and wrong about the theme.
          A mid-tone fill carrying dark text is what makes this read as itself rather than as a
          generic dark theme.

          Deliberate and measured: Lc 29 against a UI floor of 45, so the theme list marks the theme
          and somebody who turns on recommended contrast gets the white label the derivation picks. The editor shows the measure live per pair.

          Note this covers the *accent* only. The status labels are left to derive, and pick white on the
          status fills — which is what keeps the destructive button a true red. Stating dark there
          too would be consistent-looking and would cost the colour: a fill has to climb to about
          L 0.75 to carry near-black at the floor, and a red that light is pink. Consistency between
          the primary and destructive buttons is not worth a destructive button that does not read
          as destructive.
        */
        onAccent: 'oklch(17.9% 0.0165 296.2)',
        /*
          Not stated here, and each for a reason worth keeping:

          - **The status fills.** At step 500 they are already the mid-tones this theme wants, and
            they now follow the ramp rather than a pin — so moving `saturation` moves them.
          - **The elevation stack.** This theme used to pin four lightnesses and the formula in
            role.ts reproduces them to within a couple of units, which is what suggested the formula.
            A theme that states its whole stack cannot be tuned, only rewritten.
          - **The status labels, `accentHover`, `accentActive`.** All derived from what is above.
        */
      },
      // The middle heading in the accent's text colour — one variant of one component, which is
      // what the component tier is for. It was a selector in this theme's CSS.
      components: {
        text: { variants: { 'heading-md': { text: 'accent-text' } } },
        // A faint halo in the accent's hue around a dialog, where a dark theme's shadow cannot show.
        modal: {
          shadow:
            '0 0 40px 20px oklch(20% calc(min(var(--we-color-accent-saturation, var(--we-color-saturation)) * 0.0035, 0.18) * 0.4) var(--we-color-accent-hue) / 5%)',
        },
      },
    },
  },
  /*
    Blue-grey chrome and a bright blue accent carrying a dark label: the look the Dec 2026 space
    panel, messaging and create-space designs were drawn in.

    Those designs were written against WE's own role names, so this preset states their roles as
    they were drawn rather than fitting a ramp to approximate them. The surface stack is stated the
    way `role.ts` derives it, each plane relative to the one below, so the whole stack still moves
    with `chrome`. Borders and text are stated too: the ramp's grey at this hue lands a few points
    off each, and the designs are the specification.
  */
  slate: {
    name: 'Slate',
    icon: 'drop',
    parameters: {
      schemaVersion: THEME_SCHEMA_VERSION,
      // Links in running text are underlined: their colour alone is under 3:1 against the words.
      proseLinkUnderline: true,
      /*
        The settings first: the hues, how saturated, how light the accent sits, the lightness range.
        Every colour below is stated against these (see the note above `neutralAt`), so each control
        in the editor moves it, and at these values it comes out exactly as the designs drew it.
      */
      polarity: 'dark',
      lightnessFloor: '20%',
      lightnessCeiling: '121%',
      neutralHue: 258,
      accentHue: 255,
      successHue: 155,
      saturation: 60,
      neutralSaturation: 10,
      accentLightness: 67,
      // Tints, borders and coloured text as see-through washes of each family's fill, every family
      // alike, rather than the ramp's solid steps. See `tints.ts`.
      tints: 'wash',
      controlRadius: '9px',
      inputRadius: '9px',
      surfaceRadius: '14px',
      // The designs' control heights, as the theme's own steps rather than an offset from WE's, so
      // a person's density preference still moves them.
      scales: { componentHeight: { xs: '18px', sm: '26px', md: '34px', lg: '42px', xl: '50px' } },
      typeStyles: {
        body: { size: '200' },
        control: { size: '200' },
        heading: { weight: 500 },
        title: { weight: 600 },
        badge: { size: { xs: '50' }, weight: 600 },
      },
      controlPaddingX: '0.75rem',
      /*
        What the settings alone do not reach: the surface stack, borders and text as the designs drew
        them (the ramp's grey at this hue lands a few points off each), and the accent with its
        states. The stack is stated as `role.ts` derives it, each plane relative to the one below,
        so the whole of it moves with `chrome`.
      */
      roles: {
        chrome: darkNeutral(0.205, 0.017),
        page: 'oklch(from var(--we-role-chrome) calc(l + 0.025) c h)',
        surfaceRaised: 'oklch(from var(--we-role-surface) calc(l + 0.03) c h)',
        surfaceSunken: 'oklch(from var(--we-role-chrome) calc(l - 0.02) c h)',
        surfaceHover: 'oklch(from var(--we-role-surface) calc(l + 0.02) c h)',
        itemHover: 'color-mix(in srgb, var(--we-role-text) 7%, transparent)',
        border: darkNeutral(0.33, 0.02),
        borderHover: darkNeutral(0.42, 0.025),
        borderStrong: darkNeutral(0.5, 0.025),
        text: darkNeutral(0.95, 0.008),
        /*
          Muted and faint text as the designs draw them, at L 0.74 and 0.58: Lc 54 and Lc 29 on a card,
          under the floors of 60 and 45. Measured below them, so the theme list says so and
          a person who turns on recommended contrast gets the ramp's values, the dimmest that clear.
        */
        textMuted: darkNeutral(0.74, 0.018),
        textFaint: darkNeutral(0.58, 0.02),
        accent: darkAccent(0.67, 0.155),
        accentHover: darkAccent(0.72, 0.15),
        accentActive: darkAccent(0.62, 0.15),
        // A near-black label on the accent, which is this theme's character.
        onAccent: darkNeutral(0.16, 0.03),
        selected: 'var(--we-role-accent-soft)',
        onSelected: 'var(--we-role-accent-text)',
        overlay: darkNeutral(0.12, 0.02, 0.72),
        shadowColor: darkNeutral(0.08, 0.02),
      },
      /*
        A chosen chip or segment says so in the accent's text colour; a chosen row of a tree keeps
        ordinary text on its tint, since a whole label in the accent reads as a link.
      */
      components: {
        tree: { selected: { text: 'text' } },
        // A light knob on the track, as in the designs, though the label on the accent is dark: the
        // page's own text, near-white here.
        switch: { text: 'text' },
        // A field's magnifier at the size of its words, as the designs draw it, not a step larger.
        input: { iconSize: 'xs' },
        // The designs' pill: a role, a state. 18px tall, a little more room after the words than before.
        badge: { sizes: { xs: { padding: '0 0.5rem 0 0.375rem', iconSize: '0.6875rem' } } },
      },
      // What differs in light. Groups merge with the above key by key (see `sides.ts`).
      light: {
        polarity: 'light',
        lightnessFloor: '0%',
        lightnessCeiling: '100%',
        accentLightness: 55,
        // The switch's knob keeps the default here: its label on the accent is white.
        components: { switch: {} },
        roles: {
          textMuted: lightNeutral(0.45, 0.02),
          textFaint: lightNeutral(0.6, 0.015),
          chrome: lightNeutral(0.955, 0.006),
          page: 'oklch(from var(--we-role-chrome) calc(l + 0.025) c h)',
          surfaceRaised: lightNeutral(1, 0),
          surfaceSunken: 'oklch(from var(--we-role-chrome) calc(l - 0.012) c h)',
          surfaceHover: lightNeutral(0.985, 0.004),
          itemHover: 'color-mix(in srgb, var(--we-role-text) 6%, transparent)',
          border: lightNeutral(0.89, 0.008),
          borderHover: lightNeutral(0.8, 0.012),
          borderStrong: lightNeutral(0.7, 0.015),
          text: lightNeutral(0.22, 0.02),
          accent: lightAccent(0.55, 0.19),
          accentHover: lightAccent(0.5, 0.19),
          accentActive: lightAccent(0.46, 0.18),
          /*
            The one tint pinned: the accent's words, which links and chosen chips are drawn in, are
            more saturated in the designs than the wash gives any family's text on this side.
          */
          accentText: lightAccent(0.47, 0.19),
          onAccent: lightNeutral(0.99, 0),
          overlay: lightNeutral(0.25, 0.02, 0.45),
          shadowColor: lightNeutral(0.3, 0.04),
        },
      },
    },
  },
  black: {
    name: 'Black',
    icon: 'square',
    /*
      Fitted against what this theme used to render — see the note on `cyberpunk` for the defect.

      Measured before: 12.7 lightness points of mean error across the neutral ramp, up to 14.9 at
      step 700. The page had gone to literal `#000000` where it used to be rgb(11,10,15).

      That difference is why the pins below are gone. This theme carried four of them, on the
      reasoning that "its page is pure black, and a +0.045 OKLCH step from there rounds to the same
      8-bit sRGB value" — true, and only true because the floor had been mistranslated to 0%. Dev
      pinned nothing here; the stack came off the ramp like every other theme's. With the floor back
      where it belongs there is room for the relationship again, so the derived stack works and the
      pins that were compensating for the mistranslation go with it.

      Worth keeping as a warning: a pin written to work around a defect reads exactly like a pin
      written to express a design, and the comment justifying it was perfectly convincing.
    */
    parameters: {
      schemaVersion: THEME_SCHEMA_VERSION,
      // Links in running text are underlined: their colour alone is under 3:1 against the words.
      proseLinkUnderline: true,
      polarity: 'dark',
      lightnessFloor: '10.5%',
      lightnessCeiling: '116%',
      saturation: 78,
      neutralSaturation: 31,
    },
  },
  retro: {
    name: 'Retro',
    icon: 'floppy-disk',
    parameters: {
      schemaVersion: THEME_SCHEMA_VERSION,
      // Links in running text are underlined: their colour alone is under 3:1 against the words.
      proseLinkUnderline: true,
      accentHue: 271,
      polarity: 'light',
      lightnessFloor: '0%',
      lightnessCeiling: '100%',
      saturation: 97,
      neutralSaturation: 16,
      // The face is carried by the theme itself (`fontFaces`); choosing it is a setting.
      fontFamily: "'VT323', monospace",
      fontFaces: [VT323],
      components: { tooltip: { radius: '0' } },
    },
  },
  cyberpunk: {
    name: 'Cyberpunk',
    icon: 'cpu',
    /*
      Fitted against what this theme used to render, the same way `dark` was.

      Everything else came across by arithmetic: `subtractor: 110%` became floor 10% / ceiling 110%,
      which reads an HSL lightness as though it were an OKLCH one. They are not the same quantity —
      the conversion is the reason a pin of 13% came out at half the lightness it should have — so
      every theme carried over that way renders darker than it did. Measured here: 13.7 lightness
      points of mean error across the neutral ramp, up to 15.9 at step 500, on a theme with no pins
      to hide it.

      Solved by least squares over the neutral steps, weighted by how much of a screen each one
      paints, and rejecting any ramp that clips a step to white. The same script reproduces `dark`'s
      hand-fitted 20% / 121% from its measurements, which is what says the method is sound.
    */
    parameters: {
      schemaVersion: THEME_SCHEMA_VERSION,
      // Links in running text are underlined: their colour alone is under 3:1 against the words.
      proseLinkUnderline: true,
      polarity: 'dark',
      lightnessFloor: '23.5%',
      lightnessCeiling: '120%',
      saturation: 92,
      neutralSaturation: 15,
      /*
        No pins, and the one it used to carry is worth recording as a warning.

        It pinned `onAccent` to near-black, on the note "a bright accent needs a dark label: white
        measures 3.5:1 on it, near-black 4.8". Both figures were true and both were about a *fill
        that no longer exists*: with fills defaulting to step 700 this theme's accent inverted to a
        pale lavender, and a pale lavender does need a dark label.

        Fills now sit at their own lightness, so the accent is the vivid violet the theme is named
        for — and white on it measures Lc 82. Keeping the pin would have held a dark label on a
        saturated violet and, worse, dragged the fill back up to pale: a stated label constrains the
        fill derivation now, so the pin was actively pulling the accent toward the colour it was
        written to compensate for. Measured: chroma 0.12 with the pin, 0.26 without it.

        The general lesson: a pin written against a defect outlives the defect. This one was three
        role-layer changes stale and nothing but a measurement would have said so.
      */
      fontFamily: 'monospace',
      // Headings in the accent itself — a fill colour used as text, which is this theme's look.
      typeStyles: { heading: { color: 'accent' } },
      components: { tooltip: { radius: '0' }, menu: { border: 'accent-border' } },
    },
  },
} as const satisfies Record<string, ThemePreset>;

/**
 * The two themes the showcase templates were built with, modelled on the products those templates
 * imitate, and named after them. Kept apart from `THEME_PRESETS` because they are not shipped: an
 * app adds them only to a build with developer features (`themeRegistry` in the shell), and
 * nothing a production build reaches refers to this, so it is left out of one. A theme built to be
 * a theme in its own right belongs in `THEME_PRESETS`; one of these that ships takes a descriptive
 * name and moves there.
 *
 * Their ids stay what the templates name in `themeId`. By name they resolve through the app's
 * registered lookup (`registerNamedThemes`), like any theme the app holds and this package does not.
 */
export const SHOWCASE_THEME_PRESETS = {
  /**
   * A near-neutral dark, for the Discord template. Built from measurements of a real chat client
   * rather than by eye — see `apps/we-preview/scripts/measure.mjs`.
   *
   * Two things it demonstrates about the theme system, one comfortable and one not.
   *
   * **The parameters carry most of it.** The reference's neutrals are barely tinted (about 5%
   * saturation on a blue hue) where WE's dark preset runs 20% on whatever the primary hue is,
   * which is why our render came out visibly purple against it. `neutralHue` + `neutralSaturation`
   * fix that outright, and the accent is one more number.
   *
   * **The lightness ramp cannot.** The scale steps evenly — 100%, 95%, 90%, 80% — so with any
   * single `subtractor` the gap from page to rail always equals the gap from page to raised
   * surface. The reference's gaps are 3.5 and 6. No parameter can express an uneven ramp, so the
   * three surfaces are pinned as roles instead. That is what roles are *for*, and this is the first
   * theme to need them for it — but it is worth naming as a limit rather than a feature: a theme
   * wanting a different rhythm between its surfaces has to leave the parametric system to get it.
   *
   * The pins stay parametric in hue and saturation, so changing `neutralHue` still moves the whole
   * theme together. Only the lightnesses are fixed, because the lightnesses are the design.
   */
  discord: {
    name: 'Discord',
    icon: 'hash',
    parameters: {
      accentHue: 266,
      neutralHue: 266,
      saturation: 100,
      neutralSaturation: 10,
      schemaVersion: THEME_SCHEMA_VERSION,
      // Links in running text are underlined: their colour alone is under 3:1 against the words.
      proseLinkUnderline: true,
      polarity: 'dark',
      lightnessFloor: '19%',
      lightnessCeiling: '121.5%',
      roles: {
        /*
          `page`, `surfaceSunken`, `surfaceHover` and `text` used to be pinned here too, at L 22.7,
          18.7, 27.0 and 100.0 — which is where this theme's own ramp already puts them, within half
          a point in every case. They were measured off the old build and frozen, and all four did
          nothing but stop the theme following its own floor and ceiling.

          `surface` is now stated as the page rather than as a number that happened to equal it. The
          design is that the channel list and the page are one sheet, and saying so means moving the
          page still moves both; the old spelling would have left a card floating at 22.7 over
          whatever the page became.
        */
        surface: 'var(--we-role-page)',
        surfaceRaised: neutral(29.0),
        /*
          Pinned, like 's. This theme's ramp puts the shared accent step in the band where
          no label reads — the derivation would move it, but a designed theme should say what its
          accent *is* rather than have it inferred. L 53% is the lightness that carries a label
          across rest, hover and pressed; the hue and chroma are the theme's own.
        */
        accent: fill(40, 0.725),
        // Same band, same reason — this theme's ramp puts the shared danger step where no label reads.
        danger: 'oklch(40% 0.16 27)',
        // A pressed tint and a border at the same lightness — this theme draws its separation with
        // the same grey it presses with, which is 2.8 points below where the ramp would put either.
        surfaceActive: neutral(32.1),
        border: neutral(32.1),
        // 22 points below neutral-500: an emphasised rule here is barely stronger than an ordinary
        // one, which is what keeps a dense channel list from turning into a grid.
        borderStrong: neutral(38.0),
        // `textFaint` was pinned here at L 62.4 and is not any more. It looked like a design — 11
        // points brighter than the ramp's neutral-400 — but it measured Lc 36 against this theme's
        // card, against a floor of 45, so it was a value somebody hand-picked off a screenshot that
        // happened to land short. A pin is the author overruling the derivation, which they are
        // entitled to do; this was not an author overruling anything, it was the derivation being
        // skipped. Unpinned, the same measure-and-correct pass every other theme gets applies.
        overlay:
          'oklch(4% calc(min(var(--we-color-neutral-saturation) * 0.0035, 0.18) * 0.08) var(--we-color-neutral-hue) / 72%)',
        shadowColor: neutral(11.6),
      },
      controlRadius: '4px',
      surfaceRadius: '8px',
      inputRadius: '8px',
      shadowIntensity: 'subtle',
    },
  },

  /**
   * A light, quiet theme for the Twitter template — the other reference, and the opposite problem.
   *
   * Almost the whole design is one flat white with hairline rules; there is no card, no elevation
   * and no shadow anywhere in the column. What carries it is the *accent* and the type, so the only
   * numbers that matter much are the blue and how faint a divider can get without vanishing.
   *
   * `shadowIntensity: 'flat'` is doing real work here: every surface primitive still wants to cast
   * something, and a timeline that shadows its rows stops reading as a single sheet.
   */
  twitter: {
    name: 'Twitter',
    icon: 'list-dashes',
    parameters: {
      accentHue: 245,
      neutralHue: 255,
      saturation: 100,
      neutralSaturation: 15,
      schemaVersion: THEME_SCHEMA_VERSION,
      // Links in running text are underlined: their colour alone is under 3:1 against the words.
      proseLinkUnderline: true,
      polarity: 'light',
      lightnessFloor: '0%',
      lightnessCeiling: '100%',
      roles: {
        /*
          No `page` pin: the parametric page is white. It was pinned `#ffffff` while the default
          carried the neutral's tint up to L 1, which is no sRGB colour (see `stepUp` in
          `@we/tokens`' role.ts); bounded, the default is the white the pin was saying.

          Both surfaces *are* the page. This theme has no card and no elevation — the whole column is
          one sheet, which is what `shadowIntensity: 'flat'` is also saying — so they are stated as
          the page rather than as a second and third `#ffffff`.

          The old spelling worked by accident: the parametric default is `page + 10%`, which at a
          white page is L 110% and clamps back to white. Relying on that meant a theme darkening its
          page would keep two pure-white surfaces floating on it. `surfaceSunken` was pinned too, at
          1.2 points from where the default puts it — a frozen measurement, and now dropped.
        */
        surface: 'var(--we-role-page)',
        surfaceRaised: 'var(--we-role-page)',
        surfaceHover: neutral(97.7),
        surfaceActive: neutral(95.4),
        border: neutral(95.4),
        borderStrong: neutral(88.5),
        text: neutral(17.0),
        textFaint: neutral(64.1),
        accent: fill(67.9, 1.172),
        /*
          `onAccent` is not pinned, and the pin that was here is a good illustration of why the two
          contrast metrics cannot be mixed.

          It held a near-black label, on the note that white measured 2.7:1 on this blue and
          near-black 6.2 — both correct WCAG 2 figures. Under APCA the order reverses: white is
          Lc 59 and near-black Lc 48, because WCAG's flat +0.05 penalises light-on-mid pairings in
          a way that does not match what a reader experiences. The derivation now scores with APCA,
          the same metric the suite grades with, and picks white.

          Which is also the right answer by eye — white on a bright blue is what this kind of
          timeline looks like everywhere it appears.
        */
      },
      controlRadius: 'var(--we-radius-pill)',
      surfaceRadius: '16px',
      inputRadius: 'var(--we-radius-pill)',
      shadowIntensity: 'flat',
    },
  },
} as const satisfies Record<string, ThemePreset>;

export type ThemeName = keyof typeof THEME_PRESETS;

export const THEME_NAMES = Object.keys(THEME_PRESETS) as ThemeName[];

export function isThemeName(value: string): value is ThemeName {
  return value in THEME_PRESETS;
}

/**
 * The side a theme is on before any light or dark block: its own polarity, else its base preset's,
 * else light — which is what the ramp does with neither.
 */
export function basePolarity(theme: ThemeOverrides): 'light' | 'dark' {
  if (theme.polarity) return theme.polarity;
  const preset =
    theme.themeName && isThemeName(theme.themeName)
      ? (THEME_PRESETS[theme.themeName].parameters as ThemeOverrides)
      : undefined;
  return preset?.polarity === 'dark' ? 'dark' : 'light';
}

/**
 * The lightness range a theme takes when it turns light or dark: its own base preset's, when that
 * preset is already on that side, else the built-in light or dark one's.
 *
 * The editor's light/dark switch wrote fixed numbers, which were not any preset's — so turning a
 * fork of `dark` light and back again left it at 12–112% where it had started at 20–121%, visibly
 * darker than the theme somebody forked.
 */
export function rangeForPolarity(
  polarity: 'light' | 'dark',
  base?: string,
): { lightnessFloor?: string; lightnessCeiling?: string } {
  const own = base && isThemeName(base) ? (THEME_PRESETS[base].parameters as ThemeOverrides) : undefined;
  const from = own?.polarity === polarity ? own : (THEME_PRESETS[polarity].parameters as ThemeOverrides);
  return { lightnessFloor: from.lightnessFloor, lightnessCeiling: from.lightnessCeiling };
}

// The vocabulary and its mapping live beside the presets — one JS entry for the package.
// `role` comes through here too: the editor reads the defaults to work out which roles are derived
// from which, and parsing that out of the table is what keeps the answer from drifting away from it.
export { role } from '@we/tokens';
export type {
  ComponentOverride,
  ThemeOverrides,
  ThemeRole,
  ThemeRoles,
  ThemeSide,
  ThemeTypeStyles,
  TypeStyle,
} from './overrides';
export { COMPONENT_TYPE_PROPERTIES, writeComponentOverrides, writeScales, writeTypeStyles } from './componentStyles';
export { migrateOverrides, parseOverrides, THEME_SCHEMA_VERSION } from './migrate';
export { type ThemeSideName, themeSides, withThemeSide } from './sides';
export {
  accessibilityShortfalls,
  goesBelowFloors,
  LINK_TEXT_MINIMUM,
  proseLinksTooFaint,
  rolesBelowFloors,
} from './contrastCheck';
export { type ThemeNames, themeNames, type ThemeProblem, themeProblems } from './themeProblems';
export { fontFaceFamilies, fontFaceProblem, type FontFaceSetting, MAX_FONT_FACE_BYTES } from './fontFaces';
export {
  grainTile,
  MAX_TEXTURE_BYTES,
  TEXTURE_ATTRIBUTE,
  TEXTURE_BLENDS,
  TEXTURE_VARS,
  type TextureBlend,
  textureProblem,
  type TextureSetting,
  textureVars,
} from './texture';
export { themingReference } from './reference';
export { embedFontFiles } from './embedFontFiles';
export { themeFromDtcg } from './fromDtcg';
export { isShadcnCss, themeFromShadcnCss } from './fromShadcnCss';
export { themeFromTokensCss, type TokensCssTheme } from './fromTokensCss';
export {
  currentDisplay,
  DISPLAY_AXES,
  type DisplayPreferences,
  getDisplayPreferences,
  onDisplayChange,
  previewDisplay,
  type ResolvedDisplay,
  resolveDisplay,
  setDisplayPreferences,
  withDisplay,
} from './display';
export {
  type DirectSetting,
  readThemeSettings,
  SPECIAL_SETTING_DOCS,
  SPECIAL_SETTINGS,
  type ThemeSetting,
  THEME_SETTINGS,
  writeThemeSettings,
} from './themeSettings';
export {
  applyThemeVars,
  clearThemeVars,
  isDarkPolarity,
  reconcileSurfaces,
  registerNamedThemes,
  roleVar,
  setThemeLive,
  surfacesForPolarity,
  BODY_TYPE,
  themeParametersToStyle,
} from './themeStyles';
