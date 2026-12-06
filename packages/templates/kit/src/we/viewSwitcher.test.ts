import { evaluateExpression, listFunctions, parseExpression } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { viewSwitcher } from './viewSwitcher.ts';

/** The switcher's menu entries, for a slot and an address. */
function entries(slots: unknown[], params: Record<string, string>) {
  const node = viewSwitcher('flow') as {
    props: { condition: { $: string }; then: { props: { items: { $: string } } } };
  };
  const scope: Record<string, unknown> = { spaceStore: { viewSlots: slots }, navigation: { params } };
  const evaluate = (source: string) =>
    evaluateExpression(parseExpression(source), {
      root: (name) => ({ bound: name in scope, value: scope[name] }),
      call: (name, args) =>
        listFunctions()
          .find((f) => f.name === name)
          ?.impl(args, { context: {}, stores: {} }),
    });
  return {
    shown: Boolean(evaluate(node.props.condition.$)),
    items: evaluate(node.props.then.props.items.$) as { id: string; label: string; checked: boolean }[],
  };
}

const slot = {
  id: 'flow',
  label: 'Flow',
  options: [
    { id: 'flowchart', name: 'Flowchart', icon: 'flow-arrow' },
    { id: 'kanban', name: 'Kanban', icon: 'kanban' },
  ],
  chosen: '',
};

describe('a view slot’s switcher', () => {
  it('is drawn only while the slot has a view to switch to', () => {
    expect(entries([{ ...slot, options: [] }], {}).shown).toBe(false);
    expect(entries([slot], {}).shown).toBe(true);
  });

  it('lists the space’s default first, then each view, ticking the one showing', () => {
    const { items } = entries([slot], {});
    expect(items.map((i) => [i.id, i.checked])).toEqual([
      ['', true],
      ['flowchart', false],
      ['kanban', false],
    ]);
  });

  it('ticks the reader’s choice, else the community’s', () => {
    expect(entries([slot], { 'view-flow': 'kanban' }).items.find((i) => i.checked)?.id).toBe('kanban');
    expect(entries([{ ...slot, chosen: 'flowchart' }], {}).items.find((i) => i.checked)?.id).toBe('flowchart');
  });

  it('writes the choice to the address, and takes it out for the default', () => {
    const select = (viewSwitcher('flow') as { props: { then: { props: { onSelect: unknown } } } }).props.then.props
      .onSelect;
    expect(select).toEqual({ $invoke: 'navigation.setParam', args: ['view-flow', { $: 'arg.id ? arg.id : null' }] });
  });
});
