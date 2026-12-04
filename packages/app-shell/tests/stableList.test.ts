/**
 * stableList: a row whose content is unchanged keeps its object, matched by key, and a list whose
 * rows all read as they did is handed back as the same list — under every engine.
 */
import { describe, expect, it } from 'vitest';

import { stableList } from '../src/shared/stableList';
import { reactivityPorts } from './support/engines';

interface Row {
  id: string;
  label: string;
}

const sameRow = (a: Row, b: Row) => a.id === b.id && a.label === b.label;

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  it('keeps an unchanged row’s object and replaces a changed one', () => {
    const reactivity = makePort();
    const [rows, setRows] = reactivity.signal<Row[]>([
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
    ]);
    let list!: () => Row[];
    const dispose = reactivity.root(() => {
      list = stableList(reactivity, rows, (row) => row.id, sameRow);
    });
    const [a, b] = list();
    setRows([
      { id: 'a', label: 'A' },
      { id: 'b', label: 'Bee' },
    ]);
    const [a2, b2] = list();
    expect(a2).toBe(a);
    expect(b2).not.toBe(b);
    expect(b2.label).toBe('Bee');
    dispose();
  });

  it('hands back the same list when every row reads as it did, in the same order', () => {
    const reactivity = makePort();
    const [rows, setRows] = reactivity.signal<Row[]>([
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
    ]);
    let list!: () => Row[];
    const seen: Row[][] = [];
    const dispose = reactivity.root(() => {
      list = stableList(reactivity, rows, (row) => row.id, sameRow);
      reactivity.effect(() => void seen.push(list()));
    });
    const first = list();
    setRows([
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
    ]);
    expect(list()).toBe(first);
    // Reordered: the same rows, a different list.
    setRows([
      { id: 'b', label: 'B' },
      { id: 'a', label: 'A' },
    ]);
    const reordered = list();
    expect(reordered).not.toBe(first);
    expect(reordered[0]).toBe(first[1]);
    expect(reordered[1]).toBe(first[0]);
    expect(new Set(seen).size).toBe(2);
    dispose();
  });

  it('compares a list of names by value without being told how', () => {
    const reactivity = makePort();
    const [names, setNames] = reactivity.signal<string[]>(['x', 'y']);
    let list!: () => string[];
    const dispose = reactivity.root(() => {
      list = stableList(reactivity, names, (name) => name);
    });
    const first = list();
    setNames(['x', 'y']);
    expect(list()).toBe(first);
    setNames(['x']);
    expect(list()).toEqual(['x']);
    dispose();
  });

  it('forgets a row that left, so one coming back is the new object', () => {
    const reactivity = makePort();
    const [rows, setRows] = reactivity.signal<Row[]>([{ id: 'a', label: 'A' }]);
    let list!: () => Row[];
    const dispose = reactivity.root(() => {
      list = stableList(reactivity, rows, (row) => row.id, sameRow);
    });
    const [a] = list();
    setRows([]);
    expect(list()).toEqual([]);
    const back = { id: 'a', label: 'A' };
    setRows([back]);
    expect(list()[0]).toBe(back);
    expect(list()[0]).not.toBe(a);
    dispose();
  });
});
