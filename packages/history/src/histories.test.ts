import { describe, expect, it } from 'vitest';

import { createHistories, type KeyedEntry } from './index';

function signal<T>(initial: T): [() => T, (next: T) => void] {
  let value = initial;
  return [() => value, (next: T) => (value = next)];
}

/** An entry over a shared value, applying only while the world holds what it expects. */
function entry(world: { value: string }, from: string, to: string, extra: Partial<KeyedEntry> = {}): KeyedEntry {
  return {
    label: `set ${to}`,
    undo: () => (world.value === to ? ((world.value = from), true) : false),
    redo: () => (world.value === from ? ((world.value = to), true) : false),
    ...extra,
  };
}

describe('createHistories', () => {
  it('keeps one stack per key, and replays each on its own', async () => {
    const a = { value: 'a2' };
    const b = { value: 'b2' };
    const histories = createHistories(signal);
    histories.push('canvas:a', entry(a, 'a1', 'a2'));
    histories.push('canvas:b', entry(b, 'b1', 'b2'));

    expect(await histories.undo('canvas:a')).toEqual({ done: 'applied', label: 'set a2' });
    expect(a.value).toBe('a1');
    expect(b.value).toBe('b2');
    expect(histories.state('canvas:a')).toMatchObject({ canUndo: false, canRedo: true });
    expect(histories.state('canvas:b')).toMatchObject({ canUndo: true, canRedo: false });
    expect(Object.keys(histories.all()).sort()).toEqual(['canvas:a', 'canvas:b']);

    await histories.redo('canvas:a');
    expect(a.value).toBe('a2');
  });

  it('drops an entry that no longer applies, says so, and undoes nothing else on that press', async () => {
    const world = { value: 'c' };
    const histories = createHistories(signal);
    histories.push('k', entry(world, 'a', 'b'));
    histories.push('k', entry(world, 'b', 'c', { label: 'move 12 cards' }));
    world.value = 'peer';

    expect(await histories.undo('k')).toEqual({ done: 'skipped', label: 'move 12 cards' });
    expect(world.value).toBe('peer');
    expect(histories.state('k')).toMatchObject({ canUndo: true, undoLabel: 'set b' });
  });

  it('ends a key’s redo with a new act under it, and only under it', async () => {
    const one = { value: 'b' };
    const two = { value: 'y' };
    const histories = createHistories(signal);
    histories.push('one', entry(one, 'a', 'b'));
    histories.push('two', entry(two, 'x', 'y'));
    await histories.undo('one');
    await histories.undo('two');
    histories.push('two', entry(two, 'x', 'z'));
    expect(histories.state('one').canRedo).toBe(true);
    expect(histories.state('two').canRedo).toBe(false);
  });

  it('orders several keys by their latest act, and by when an entry was last replayed', async () => {
    const t = { value: 't2' };
    const h = { value: 'h2' };
    const histories = createHistories(signal);
    histories.push('template', entry(t, 't1', 't2'));
    histories.push('theme', entry(h, 'h1', 'h2'));
    expect(histories.latest(['template', 'theme'], 'undo')).toBe('theme');
    await histories.undo('theme');
    expect(histories.latest(['template', 'theme'], 'undo')).toBe('template');
    await histories.undo('template');
    // The last undone is the first redone.
    expect(histories.latest(['template', 'theme'], 'redo')).toBe('template');
    expect(histories.latest(['nowhere'], 'undo')).toBeUndefined();
  });

  it('renames records a replay made again in the key’s other entries', async () => {
    const named: string[] = [];
    const histories = createHistories(signal);
    histories.push('k', { label: 'older', undo: () => true, redo: () => true, rename: (ids) => named.push(ids.old) });
    histories.push('k', {
      label: 'remove card',
      undo: () => ({ applied: true, ids: { old: 'new' } }),
      redo: () => true,
    });
    await histories.undo('k');
    expect(named).toEqual(['new']);
  });

  it('holds its budgets: entries per key, bytes per key, and keys', () => {
    const histories = createHistories(signal, { limit: 2, keys: 2, bytesPerKey: 100, bytes: 1_000 });
    const noop = (size = 0): KeyedEntry => ({ label: 'x', undo: () => true, redo: () => true, size });
    for (let i = 0; i < 3; i++) histories.push('a', noop());
    histories.push('b', noop(60));
    histories.push('b', noop(60));
    expect(histories.state('b').canUndo).toBe(true);
    histories.push('c', noop());
    // The least recently used key went.
    expect(Object.keys(histories.all()).sort()).toEqual(['b', 'c']);
  });

  it('makes acts with the same coalesce one, until something is undone between them', async () => {
    const absorbed: string[] = [];
    const nudge = (n: string): KeyedEntry => ({
      label: `nudge ${n}`,
      undo: () => true,
      redo: () => true,
      coalesce: 'slider',
      absorb: (later) => (absorbed.push(later.label), true),
    });
    const histories = createHistories(signal);
    histories.push('k', nudge('1'));
    histories.push('k', nudge('2'));
    expect(absorbed).toEqual(['nudge 2']);
    await histories.undo('k');
    histories.push('k', nudge('3'));
    expect(absorbed).toEqual(['nudge 2']);
    expect(histories.state('k')).toMatchObject({ canUndo: true, undoLabel: 'nudge 3' });
  });

  it('forgets one key, or every key', () => {
    const histories = createHistories(signal);
    histories.push('a', entry({ value: 'b' }, 'a', 'b'));
    histories.push('b', entry({ value: 'b' }, 'a', 'b'));
    histories.clear('a');
    expect(Object.keys(histories.all())).toEqual(['b']);
    histories.clearAll();
    expect(histories.all()).toEqual({});
  });
});
