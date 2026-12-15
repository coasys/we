import { describe, expect, it } from 'vitest';

import { arrived, newHeading, pickRow, seeded, sidebarRows, stepPointer } from './devPeople';

describe('mock people', () => {
  it('reads the rows that exist, folded ones included, and skips headings', () => {
    const rows = [
      { value: 'knowledge|root' },
      { value: 'item|Note|n1' },
      { value: 'Section', heading: true },
      { value: '' },
    ];
    const root = { querySelectorAll: () => rows } as unknown as ParentNode;
    expect(sidebarRows(root)).toEqual(['knowledge|root', 'item|Note|n1']);
  });

  it('falls back to rows every space has when there is nothing to ask', () => {
    expect(sidebarRows({ querySelectorAll: () => [] } as unknown as ParentNode)).toContain('knowledge|root');
  });

  it('puts people on different rows, and moves them as the step changes', () => {
    const rows = Array.from({ length: 30 }, (_, i) => `item|Note|n${i}`);
    const at = (step: number) => [0, 1, 2, 3].map((index) => pickRow(rows, index, step));
    expect(new Set(at(0)).size).toBeGreaterThan(1);
    expect(at(1)).not.toEqual(at(0));
    expect(at(1)).toEqual(at(1));
  });

  it('wanders slowly toward a heading inside the region and picks another on arrival', () => {
    const region = { x: 100, y: 100, width: 400, height: 300 };
    let pointer = newHeading({ x: 300, y: 250, toX: 0, toY: 0 }, region, seeded(3));
    expect(pointer.toX).toBeGreaterThanOrEqual(region.x);
    expect(pointer.toX).toBeLessThanOrEqual(region.x + region.width);
    const before = Math.hypot(pointer.toX - pointer.x, pointer.toY - pointer.y);
    const next = stepPointer(pointer);
    expect(Math.hypot(next.x - pointer.x, next.y - pointer.y)).toBeLessThan(before * 0.2);
    for (let i = 0; i < 80; i++) pointer = stepPointer(pointer);
    expect(arrived(pointer)).toBe(true);
  });
});
