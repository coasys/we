import { evaluateExpression, listFunctions, parseExpression } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { viewSwitcher } from './viewSwitcher.ts';

/** The switcher's menu entries, for a slot and an address. */
function entries(slots: unknown[], params: Record<string, string>) {
  const node = viewSwitcher('flow') as {
    props: { condition: { $: string }; then: { props: { items: { $: string } } } };
  };
  const scope: Record<string, unknown> = { spaceSettings: { viewSlots: slots }, navigation: { params }, shell: {} };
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
    items: evaluate(node.props.then.props.items.$) as {
      id?: string;
      type?: string;
      label?: string;
      selected?: boolean;
    }[],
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
  it('is drawn wherever the slot is, so a view can be made for it even before any exists', () => {
    expect(entries([], {}).shown).toBe(false);
    const empty = entries([{ ...slot, options: [] }], {});
    expect(empty.shown).toBe(true);
    expect(empty.items.map((i) => i.id ?? i.type)).toEqual(['$default', 'divider', '$new']);
    expect(empty.items[2].label).toBe('New view for Flow…');
  });

  it('lists the space’s default first, then each view, marking the one showing', () => {
    const { items } = entries([slot], {});
    expect(items.filter((i) => i.type !== 'divider' && i.id !== '$new').map((i) => [i.id, i.selected])).toEqual([
      ['$default', true],
      ['flowchart', false],
      ['kanban', false],
    ]);
  });

  it('marks the reader’s choice, else the community’s', () => {
    expect(entries([slot], { 'view-flow': 'kanban' }).items.find((i) => i.selected)?.id).toBe('kanban');
    expect(entries([{ ...slot, chosen: 'flowchart' }], {}).items.find((i) => i.selected)?.id).toBe('flowchart');
  });

  it('writes the choice to the address, takes it out for the default, and makes a new view from its entry', () => {
    const select = (viewSwitcher('flow') as { props: { then: { props: { onSelect: unknown } } } }).props.then.props
      .onSelect;
    expect(select).toEqual({
      $if: {
        condition: { $: "arg.id == '$new'" },
        then: { $invoke: 'shell.startView', args: [{ $: "find(spaceSettings.viewSlots, { id: 'flow' })" }] },
        else: { $invoke: 'navigation.setParam', args: ['view-flow', { $: "arg.id == '$default' ? null : arg.id" }] },
      },
    });
  });
});
