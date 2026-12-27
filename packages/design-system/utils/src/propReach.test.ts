/**
 * Every layout prop reaches CSS on both paths.
 *
 * There are two implementations of "a DS prop becomes a style", and a prop added to `layoutKeys`
 * is only live if BOTH of them know about it:
 *
 * - **The Solid components** (`Column`/`Row`/`Grid`) go through `buildLayoutStyles`, which returns
 *   an object applied as inline style.
 * - **The Lit primitives** (`we-*`) set a custom property per prop and ship a generated stylesheet
 *   whose declarations read those properties. The declarations come from the `PropSpec` tables.
 *
 * `flexShrink` was in `layoutKeys` and in `buildLayoutStyles` and in neither of the primitives'
 * halves, so it worked on a `Column` and did nothing at all on a `we-icon` — 217 places across the
 * composed templates asked something not to shrink and were ignored. Nothing reported it: the prop
 * is declared, so it type-checks; it is a recognised key, so the schema validator accepts it; and
 * the component path works, so testing it on a `Row` proves nothing about a primitive.
 *
 * The point of this test is the silence, as it is for `offsets.test.ts` next door. It compares the
 * two implementations against each other rather than against a list of expected CSS, so it keeps
 * holding as props are added — which is the failure mode, since the hazard is a prop reaching one
 * path and not the other.
 */
import { describe, expect, it } from 'vitest';

import {
  BASE_FLEX_SPECS,
  BASE_LAYOUT_SPECS,
  BASE_TYPOGRAPHY_SPECS,
  BASE_VISUAL_SPECS,
  buildLayoutStyles,
  flexKeys,
  HOST_LAYOUT_SPECS,
  layoutKeys,
  typographyKeys,
  visualKeys,
} from './index';

/** Every CSS property the primitives' generated stylesheet declares, from the spec tables. */
const DECLARED = new Set(
  [...HOST_LAYOUT_SPECS, ...BASE_LAYOUT_SPECS, ...BASE_FLEX_SPECS, ...BASE_TYPOGRAPHY_SPECS, ...BASE_VISUAL_SPECS].map(
    ([cssProp]) => cssProp,
  ),
);

/**
 * A value each layout prop can plausibly hold, so `buildLayoutStyles` emits something for it.
 *
 * Written out rather than generated: the point is to drive the real function with real values, and
 * a prop whose value shape is wrong here would be silently skipped — which is the bug this is
 * supposed to catch.
 */
const SAMPLE: Record<string, unknown> = {
  flex: '1',
  flexShrink: 0,
  alignSelf: 'center',
  width: '100px',
  height: '100px',
  minWidth: '0',
  minHeight: '0',
  maxWidth: '100px',
  maxHeight: '100px',
  aspectRatio: '16 / 9',
  containerUnits: true,
  position: 'absolute',
  top: '400',
  right: '400',
  bottom: '400',
  left: '400',
  zIndex: 'modal',
  // Not 'flex', which is what the baseline below already emits for a column — a sample equal to
  // the baseline value cannot show that the prop reached anything.
  display: 'grid',
  overflow: 'hidden',
  overflowX: 'auto',
  overflowY: 'auto',
  scrollbarWidth: 'none',
  scrollbarGutter: 'stable',
  zoom: '0.7',
  gridColumn: '1 / 3',
  gridRow: 'span 2',
  gridArea: 'main',
  scrollSnap: 'x mandatory',
  scrollSnapAlign: 'start',
  verticalAlign: 'middle',
  userSelect: 'none',
  m: '400',
  mx: '400',
  my: '400',
  mt: '400',
  mr: '400',
  mb: '400',
  ml: '400',
};

/*
  What `buildLayoutStyles` emits for no props at all — its own structural baseline for a flex
  container (`display`, `flex-direction`, `flex-wrap`).

  Compared by VALUE rather than subtracted by key, because `display` is both a baseline property
  and a prop in its own right: dropping it by name made the one prop that collides with the
  baseline look as though it reached nothing.
*/
const BASELINE: Record<string, unknown> = buildLayoutStyles({}, 'column');

describe('layout props reach CSS on both paths', () => {
  it('has a sample value for every layout key', () => {
    // Otherwise a key added to `layoutKeys` would be skipped below and the test would pass blind.
    expect(layoutKeys.filter((k) => !(k in SAMPLE))).toEqual([]);
  });

  for (const key of layoutKeys) {
    it(`${key} is emitted by the components path and declared for primitives`, () => {
      const styles = buildLayoutStyles({ [key]: SAMPLE[key] } as never, 'column') as Record<string, unknown>;
      const emitted = Object.keys(styles).filter((p) => styles[p] !== BASELINE[p]);

      expect(emitted, `buildLayoutStyles emits nothing for ${key}`).not.toEqual([]);
      for (const cssProp of emitted) {
        expect(DECLARED, `no PropSpec declares ${cssProp}, so ${key} does nothing on a we-* element`).toContain(
          cssProp,
        );
      }
    });
  }
});

describe('a typography token on a layout component', () => {
  it('resolves to its variable, as the primitives do, rather than being written as a word', () => {
    // `letterSpacing: 'wide'` was written as `letter-spacing: wide`, which is not a length, so the
    // browser dropped it and every overline drawn with a Column or Row had no tracking.
    expect(buildLayoutStyles({ letterSpacing: 'wide' }, 'column')['letter-spacing']).toBe(
      'var(--we-letter-spacing-wide)',
    );
    expect(buildLayoutStyles({ letterSpacing: '0.05em' }, 'column')['letter-spacing']).toBe('0.05em');
  });
});

/** A value for every key of the other layers, as `SAMPLE` is for the layout keys. */
const OTHER_SAMPLE: Record<string, unknown> = {
  direction: 'row',
  ax: 'center',
  ay: 'center',
  wrap: true,
  gap: '400',
  rowGap: '400',
  columnGap: '400',
  gridColumns: 3,
  gridRows: 'auto 1fr',
  gridAreas: ['head head', 'side main'],
  p: '400',
  px: '400',
  py: '400',
  pt: '400',
  pr: '400',
  pb: '400',
  pl: '400',
  bg: 'surface',
  color: 'text',
  opacity: 0.5,
  shadow: 'md',
  ring: '0 0 0 2px red',
  cursor: 'pointer',
  pointerEvents: 'none',
  visibility: 'hidden',
  transform: 'skewX(2deg)',
  x: 4,
  y: 4,
  rotate: 4,
  scale: 1.05,
  transformOrigin: 'top left',
  filter: 'grayscale(1)',
  blend: 'multiply',
  clip: 'circle(50%)',
  backdropFilter: 'blur(8px)',
  transition: 'opacity 200',
  border: '1px solid border',
  borderColor: 'border',
  borderTop: '1px solid border',
  borderRight: '1px solid border',
  borderBottom: '1px solid border',
  borderLeft: '1px solid border',
  borderWidth: '2px',
  r: '400',
  rr: '400',
  rt: '400',
  rb: '400',
  rl: '400',
  rtl: '400',
  rtr: '400',
  rbr: '400',
  rbl: '400',
  textAlign: 'center',
  fontFamily: 'heading',
  fontWeight: '600',
  fontSize: '400',
  lineHeight: '1.2',
  letterSpacing: 'wide',
  textDecoration: 'underline',
  textTransform: 'uppercase',
  fontStretch: '118%',
  whiteSpace: 'nowrap',
  overflowWrap: 'normal',
  fontStyle: 'italic',
  fontVariantNumeric: 'tabular-nums',
  textOverflow: 'ellipsis',
  lineClamp: 2,
};

/*
  Keys drawn by a mechanism of their own rather than a declaration from the spec tables: the
  background image (a composite with its own rules in the primitives) and the tone (variables).
  And `direction`, which a Solid layout component takes from what it is (`Row`, `Column`).
*/
const OWN_MECHANISM = new Set(['tone', 'bgImage', 'bgFit', 'bgPosition', 'bgImageOpacity', 'bgImageTint', 'direction']);

/*
  Declared by the primitives' sheet outside the spec tables: `background-image` by the bg-image
  block (a fill's surface image rides it), `transition` by the base rule and each state's.
*/
const DECLARED_ELSEWHERE = new Set(['background-image', 'transition']);

describe('every other prop reaches CSS on both paths', () => {
  const keys = [...flexKeys, ...visualKeys, ...typographyKeys].filter((k) => !OWN_MECHANISM.has(k));

  it('has a sample value for every key', () => {
    expect(keys.filter((k) => !(k in OTHER_SAMPLE))).toEqual([]);
  });

  for (const key of keys) {
    it(`${key} is emitted by the components path and declared for primitives`, () => {
      const styles = buildLayoutStyles({ [key]: OTHER_SAMPLE[key] } as never, 'column') as Record<string, unknown>;
      const emitted = Object.keys(styles).filter((p) => styles[p] !== BASELINE[p]);
      expect(emitted, `buildLayoutStyles emits nothing for ${key}`).not.toEqual([]);
      for (const cssProp of emitted) {
        if (DECLARED_ELSEWHERE.has(cssProp)) continue;
        expect(DECLARED, `no PropSpec declares ${cssProp}, so ${key} does nothing on a we-* element`).toContain(
          cssProp,
        );
      }
    });
  }
});
