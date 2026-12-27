/**
 * The two ways a view is narrowed beside it: a segmented control, one of a few; and a toggle chip,
 * one filter on or off. What they must get right is that each says it is pressed, so a reader hears
 * the state a sighted person sees, and that choosing hands the caller the value it stands for.
 */
import { describe, expect, it } from 'vitest';

import { segmented, toggleChip } from './choiceControls.ts';

type Node = { type: string; props?: Record<string, unknown>; children?: unknown[] };

describe('a segmented control', () => {
  const control = segmented({
    value: { $: 'local.view' },
    onChoose: (value) => ({ $setLocal: 'view', value }),
    options: [
      { value: 'tree', icon: 'tree-structure', hint: 'As a tree' },
      { value: 'list', label: 'List' },
    ],
  }) as Node;
  const segments = control.children as Node[];

  it('is a group of one pressable segment per option', () => {
    expect(control.props?.role).toBe('group');
    expect(segments).toHaveLength(2);
    expect(segments.every((s) => s.type === 'we-button')).toBe(true);
  });

  it('says which segment is pressed by comparing the value with each', () => {
    expect(segments[0].props?.pressed).toEqual({ $: "(local.view) == 'tree'" });
    expect(segments[1].props?.pressed).toEqual({ $: "(local.view) == 'list'" });
  });

  it('compares a number as a number, so a count of steps can be chosen', () => {
    const steps = segmented({
      value: { $: 'local.depth' },
      onChoose: (value) => ({ $setLocal: 'depth', value }),
      options: [
        { value: 1, label: '1 step' },
        { value: 2, label: '2 steps' },
      ],
    }) as Node;
    const [one] = steps.children as Node[];
    expect(one.props?.pressed).toEqual({ $: '(local.depth) == 1' });
    expect(one.props?.onClick).toEqual({ $setLocal: 'depth', value: 1 });
  });

  it('chooses by handing the caller the segment’s value', () => {
    expect(segments[1].props?.onClick).toEqual({ $setLocal: 'view', value: 'list' });
  });

  it('names a segment that is only a glyph by its hint', () => {
    expect(segments[0].props).toMatchObject({ title: 'As a tree', label: 'As a tree' });
    expect(segments[1].props).not.toHaveProperty('label');
    expect(segments[1].children).toEqual(['List']);
  });
});

describe('a toggle chip', () => {
  it('is pressed while on, and drawn as chosen then', () => {
    const chip = toggleChip({
      label: 'Chores',
      on: { $: "local.kind == 'Chore'" },
      onClick: { $setLocal: 'kind', value: 'Chore' },
    }) as Node;
    expect(chip.props?.pressed).toEqual({ $: "local.kind == 'Chore'" });
    expect(chip.props?.bg).toEqual({ $: "(local.kind == 'Chore') ? 'selected' : 'transparent'" });
    expect(chip.children).toEqual(['Chores']);
  });

  it('reads a literal on as one', () => {
    const chip = toggleChip({ label: 'All', on: true, onClick: { $setLocal: 'kind', value: '' } }) as Node;
    expect(chip.props?.color).toEqual({ $: "(true) ? 'on-selected' : 'text-muted'" });
  });
});

describe('a toggle chip that ticks', () => {
  it('draws the tick only while on, in place of a glyph', () => {
    const chip = toggleChip({
      label: 'Chores',
      on: { $: "'Chore' in local.kinds" },
      onClick: { $setLocal: 'kinds', value: [] },
      icon: 'tag',
      checked: true,
    }) as Node;
    const [tick, label] = chip.children as [Node, string];
    expect(tick).toEqual({
      type: '$if',
      props: {
        condition: { $: "'Chore' in local.kinds" },
        then: { type: 'we-icon', props: { name: 'check', size: 'xs' } },
      },
    });
    expect(label).toBe('Chores');
    expect(chip.children).toHaveLength(2);
    expect(chip.props).not.toHaveProperty('disabled');
  });

  it('passes on whether it can be pressed', () => {
    const chip = toggleChip({
      label: 'Chores',
      on: true,
      onClick: {},
      disabled: { $: '!space.canAdminister' },
    }) as Node;
    expect(chip.props?.disabled).toEqual({ $: '!space.canAdminister' });
  });
});
