/**
 * Every design-system prop writes a variable on a primitive.
 *
 * The other half of `propReach.test.ts` in @we/design-utils, which checks the components path emits
 * each prop and the primitives' sheet declares it. Declared is not enough: `whiteSpace`,
 * `overflowWrap` and `flexShrink` were each declared by the sheet and never written by
 * `updateCustomVars`, so they did nothing on every `we-*` element. This drives every key through a
 * real primitive and asks that something was written for it.
 */
import '../primitives/text';

import { flexKeys, layoutKeys, typographyKeys, visualKeys } from '@we/design-utils';
import { describe, expect, it } from 'vitest';

type DSEl = HTMLElement & Record<string, unknown> & { updateComplete: Promise<unknown> };

const SAMPLE: Record<string, unknown> = {
  flex: '1',
  flexShrink: 0,
  alignSelf: 'center',
  width: '100px',
  height: '100px',
  minWidth: '10px',
  minHeight: '10px',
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
  tone: 'danger',
  bg: 'surface',
  bgImage: 'linear-gradient(red, blue)',
  bgFit: 'contain',
  bgPosition: 'top',
  bgImageOpacity: 0.5,
  bgImageTint: 'red',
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

/** Keys that only mean something beside another: a picture's fit, place, fading and tint. */
const WITH: Record<string, Record<string, unknown>> = {
  bgFit: { bgImage: 'linear-gradient(red, blue)' },
  bgPosition: { bgImage: 'linear-gradient(red, blue)' },
  bgImageOpacity: { bgImage: 'linear-gradient(red, blue)' },
  bgImageTint: { bgImage: 'linear-gradient(red, blue)', bgImageOpacity: 0.5 },
};

const KEYS = [...new Set([...layoutKeys, ...flexKeys, ...visualKeys, ...typographyKeys])];

/** The element's own inline variables, name → value. */
function inlineVars(el: HTMLElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < el.style.length; i++) {
    const name = el.style.item(i);
    if (name.startsWith('--')) out[name] = el.style.getPropertyValue(name);
  }
  return out;
}

async function mount(props: Record<string, unknown>): Promise<DSEl> {
  const el = document.createElement('we-text') as DSEl;
  Object.assign(el, props);
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}

describe('every design-system prop writes a variable on a primitive', () => {
  it('has a sample for every key', () => {
    expect(KEYS.filter((k) => !(k in SAMPLE))).toEqual([]);
  });

  it.each(KEYS)('%s', async (key) => {
    const baseline = inlineVars(await mount({ ...WITH[key] }));
    const written = inlineVars(await mount({ ...WITH[key], [key]: SAMPLE[key] }));
    const changed = Object.keys(written).filter((name) => written[name] !== baseline[name]);
    expect(changed, `${key} wrote no variable on we-text`).not.toEqual([]);
  });
});
