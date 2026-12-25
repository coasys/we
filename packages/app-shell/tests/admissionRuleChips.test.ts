import { evaluateExpression, getFunction, parseExpression } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { spaceAdmissionCard } from '../../templates/shell/src/spaces/SpaceAdmissionCard.ts';

/**
 * The chips in "Who can join" show the rule that is set: the count and the context of a vouches rule
 * are drawn solid, the others soft. They once all drew soft, because the choice was written
 * `(minCount || 2) == 3` and `||` answers a boolean in the expression language, so `true == 3` held
 * for no chip.
 */

type Node = { type?: string; props?: Record<string, unknown>; children?: unknown[] };

/** Every `we-button` in the tree, found by its label. */
function buttonsByLabel(node: unknown, found = new Map<string, Node>()): Map<string, Node> {
  if (Array.isArray(node)) for (const child of node) buttonsByLabel(child, found);
  else if (node && typeof node === 'object') {
    const n = node as Node;
    if (n.type === 'we-button' && typeof n.children?.[0] === 'string') found.set(n.children[0], n);
    for (const value of Object.values(node)) buttonsByLabel(value, found);
  }
  return found;
}

const variantOf = (button: Node, rule: unknown): unknown => {
  const source = (button.props?.variant as { $: string }).$;
  return evaluateExpression(parseExpression(source), {
    root: (name: string) =>
      name === 'weApp'
        ? { bound: true, value: { people: { rule, canSetRule: true } } }
        : { bound: false, value: undefined },
    call: (name: string, args: unknown[]) => getFunction(name)?.impl(args, {} as never),
  });
};

describe('the rule chips of a space', () => {
  const buttons = buttonsByLabel(spaceAdmissionCard);
  const chip = (label: string) => {
    const found = buttons.get(label);
    if (!found) throw new Error(`no chip "${label}"`);
    return found;
  };

  it('draws the count and the context of the rule as chosen, and the rest as not', () => {
    const rule = { kind: 'vouches', minCount: 3, context: 'friend' };
    expect(variantOf(chip('Vouches from members'), rule)).toBe('solid');
    expect(variantOf(chip('Anyone with the link'), rule)).toBe('soft');
    expect(variantOf(chip('3'), rule)).toBe('solid');
    for (const other of ['1', '2', '5']) expect(variantOf(chip(other), rule)).toBe('soft');
    expect(variantOf(chip('Friend'), rule)).toBe('solid');
    for (const other of ['Neighbour', 'Colleague', 'Family']) expect(variantOf(chip(other), rule)).toBe('soft');
  });

  it('follows the rule when it changes', () => {
    const rule = { kind: 'vouches', minCount: 5, context: 'family' };
    expect(variantOf(chip('5'), rule)).toBe('solid');
    expect(variantOf(chip('3'), rule)).toBe('soft');
    expect(variantOf(chip('Family'), rule)).toBe('solid');
    expect(variantOf(chip('Friend'), rule)).toBe('soft');
  });

  it('chooses "Anyone with the link" for an open rule', () => {
    const rule = { kind: 'open' };
    expect(variantOf(chip('Anyone with the link'), rule)).toBe('solid');
    expect(variantOf(chip('Vouches from members'), rule)).toBe('soft');
  });
});
