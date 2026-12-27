/**
 * A step path: what it must get right is one pill per step in its tone, and a chevron before every
 * pill but the first, travelling with it so a wrapped line never ends on one.
 */
import { describe, expect, it } from 'vitest';

import { stepPath } from './stepPath.ts';

type Node = { type: string; props?: Record<string, unknown>; children?: unknown[] };

describe('a step path', () => {
  const path = stepPath({
    items: { $: 'flow.steps' },
    label: { $: 'step.label' },
    tone: { $: "step.final ? 'success' : ''" },
  }) as Node;
  const each = (path.children as Node[])[0];
  const step = (each.children as Node[])[0];
  const [chevron, pill] = step.children as Node[];

  it('draws one step per item, bound as `step` unless told otherwise', () => {
    expect(path.props?.wrap).toBe(true);
    expect(each).toMatchObject({ type: '$each', props: { items: { $: 'flow.steps' }, as: 'step' } });
  });

  it('puts a chevron before every step but the first, in the same box as the step', () => {
    expect(chevron).toMatchObject({ type: '$if', props: { condition: { $: 'index > 0' } } });
    expect((chevron.props?.then as Node).props?.name).toBe('caret-right');
    expect(step.props?.flexShrink).toBe('0');
  });

  it('tints a toned step with its hue’s roles, and a plain one with the neutral', () => {
    expect(pill.children).toEqual([{ $: 'step.label' }]);
    expect(pill.props?.bg).toEqual({
      $: "(step.final ? 'success' : '') ? (step.final ? 'success' : '') + '-soft' : 'item-hover'",
    });
    expect(pill.props?.color).toEqual({
      $: "(step.final ? 'success' : '') ? (step.final ? 'success' : '') + '-text' : 'text'",
    });
  });

  it('draws every step plain without a tone, and binds the name it is given', () => {
    const plain = stepPath({ items: [{ label: 'A' }], as: 's', label: { $: 's.label' } }) as Node;
    const plainEach = (plain.children as Node[])[0];
    const plainPill = ((plainEach.children as Node[])[0].children as Node[])[1];
    expect(plainEach.props?.as).toBe('s');
    expect(plainPill.props?.bg).toEqual({ $: "('') ? ('') + '-soft' : 'item-hover'" });
  });
});
