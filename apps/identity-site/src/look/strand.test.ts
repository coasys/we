import { describe, expect, it } from 'vitest';

import { devicesAfter, type LogLine, paintStrand } from './strand';

const LINES: LogLine[] = [
  { kind: 'start', adds: 'phone' },
  { kind: 'add', adds: 'laptop', icon: 'laptop' },
  { kind: 'words' },
  { kind: 'remove', ends: ['phone'], icon: 'phone' },
  { kind: 'add', adds: 'new-phone', icon: 'phone' },
];

describe('the strand', () => {
  it('says which devices count after each line', () => {
    expect(LINES.map((_, i) => devicesAfter(LINES, i))).toEqual([
      ['phone'],
      ['phone', 'laptop'],
      ['phone', 'laptop'],
      ['laptop'],
      ['laptop', 'new-phone'],
    ]);
  });

  it('draws one ring for each line and replaces the drawing', () => {
    const list = document.createElement('ol');
    paintStrand(list, LINES.slice(0, 2));
    paintStrand(list, LINES);
    expect(list.querySelectorAll(':scope > svg')).toHaveLength(1);
    // Five rings, and a petal between two of them wherever no ring of the 12 words is.
    expect(list.querySelectorAll(':scope > svg > g')).toHaveLength(7);
  });
});
