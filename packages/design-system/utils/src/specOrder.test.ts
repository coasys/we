/**
 * No declaration in the spec tables undoes another.
 *
 * A declaration whose variable is unset is invalid at computed-value time, and that resets the
 * property to its initial value, every longhand of it if it is a shorthand. So within one block:
 *
 * - a shorthand after one of its longhands always resets that longhand: `grid-area` after
 *   `grid-column` put every grid child back at `auto` (found adding grid placement);
 * - a longhand after its shorthand resets the shorthand's value for that part unless it falls back
 *   to something: `overflow-x` after `overflow` discarded the `overflow` prop until it fell back to
 *   it, and `row-gap` after `gap` would have taken every element's gap away.
 *
 * The tables are checked in the order each block declares them.
 */
import { describe, expect, it } from 'vitest';

import {
  BASE_FLEX_SPECS,
  BASE_LAYOUT_SPECS,
  BASE_TYPOGRAPHY_SPECS,
  BASE_VISUAL_SPECS,
  HOST_LAYOUT_SPECS,
  type PropSpec,
} from './index';

/** Shorthands the tables could hold, and the longhands each resets. */
const SHORTHANDS: Record<string, string[]> = {
  gap: ['row-gap', 'column-gap'],
  'grid-area': ['grid-row', 'grid-column', 'grid-row-start', 'grid-row-end', 'grid-column-start', 'grid-column-end'],
  'grid-row': ['grid-row-start', 'grid-row-end'],
  'grid-column': ['grid-column-start', 'grid-column-end'],
  'grid-template': ['grid-template-rows', 'grid-template-columns', 'grid-template-areas'],
  overflow: ['overflow-x', 'overflow-y'],
  flex: ['flex-grow', 'flex-shrink', 'flex-basis'],
  margin: ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'],
  padding: ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'],
  background: ['background-color', 'background-image', 'background-size', 'background-position'],
  font: ['font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'font-stretch'],
  'scroll-snap': [],
};

/*
  Border longhands are drawn deliberately most-general-first with each side reading its own variable
  through the primitives' border sync (see the note on BASE_VISUAL_SPECS), so they are not checked
  here: a side's variable is written whenever the shorthand's is.
*/

/*
  Longhands the writer always restates with their shorthand, so they are never unset beside it:
  `flex-shrink` is written from `flex` whenever `flexShrink` is not (see `updateCustomVars` in
  @we/primitives).
*/
const RESTATED = new Set(['flex-shrink']);

function problems(block: PropSpec[]): string[] {
  const out: string[] = [];
  block.forEach(([prop, , fallback], i) => {
    const earlier = block.slice(0, i).map(([p]) => p);
    // A shorthand after one of its longhands.
    for (const longhand of SHORTHANDS[prop] ?? [])
      if (earlier.includes(longhand)) out.push(`${prop} is declared after ${longhand}, which it resets`);
    // A longhand after its shorthand, with nothing to fall back to.
    for (const [shorthand, longhands] of Object.entries(SHORTHANDS))
      if (longhands.includes(prop) && earlier.includes(shorthand) && !fallback && !RESTATED.has(prop))
        out.push(`${prop} is declared after ${shorthand} with no fallback, so unset it resets that part`);
  });
  return out;
}

describe('the spec tables', () => {
  it.each([
    ['host layout', HOST_LAYOUT_SPECS],
    ['base layout', BASE_LAYOUT_SPECS],
    ['flex', BASE_FLEX_SPECS],
    ['typography', BASE_TYPOGRAPHY_SPECS],
    ['visual', BASE_VISUAL_SPECS],
  ] as const)('%s: no declaration undoes another', (_, block) => {
    expect(problems(block as PropSpec[])).toEqual([]);
  });

  it('would have caught grid placement written as three declarations', () => {
    expect(
      problems([
        ['grid-column', 'gc'],
        ['grid-area', 'ga'],
      ]),
    ).toHaveLength(1);
    expect(
      problems([
        ['gap', 'gap'],
        ['row-gap', 'rg'],
      ]),
    ).toHaveLength(1);
    expect(
      problems([
        ['gap', 'gap'],
        ['row-gap', 'rg', 'var({p}gap)'],
      ]),
    ).toEqual([]);
  });
});
