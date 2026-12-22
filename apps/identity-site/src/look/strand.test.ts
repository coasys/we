import { describe, expect, it } from 'vitest';

import { devicesAfter, type LogLine, paintStrand, readLines } from './strand';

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

  it('reads its lines from the list, draws one ring for each and replaces the drawing', () => {
    const list = document.createElement('ol');
    for (const { kind, icon } of LINES) {
      const item = document.createElement('li');
      item.dataset.kind = kind;
      if (icon) item.dataset.icon = icon;
      list.append(item);
    }
    const lines = readLines(list);
    expect(lines.map((l) => l.kind)).toEqual(LINES.map((l) => l.kind));
    paintStrand(list, lines);
    paintStrand(list, lines, { at: 1 });
    expect(list.querySelectorAll(':scope > svg')).toHaveLength(1);
    // Five rings and the one petal between line 0 and line 1; the later rings are dotted.
    expect(list.querySelectorAll(':scope > svg > g')).toHaveLength(6);
    expect(list.querySelectorAll('circle[opacity="0.55"]')).toHaveLength(3);
  });
});
