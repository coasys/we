import { evaluateExpression, getFunction, parseExpression } from '@we/schema-shared';
import { hostModeTemplate } from '@we/template-shell';
import { describe, expect, it } from 'vitest';

/** The Wallet page's schedule sentence leaves out the "waits for you above" clause when no maximum is set. */
function scheduleExpression(): string {
  let found = '';
  const walk = (node: unknown) => {
    if (found || !node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    const expr = (node as { $?: unknown }).$;
    if (typeof expr === 'string' && expr.startsWith("'Every day at '")) found = expr;
    else Object.values(node).forEach(walk);
  };
  walk(hostModeTemplate);
  return found;
}

const sentence = (maxAmount: string) =>
  evaluateExpression(parseExpression(scheduleExpression()), {
    root: (name: string) =>
      name === 'weApp'
        ? {
            bound: true,
            value: {
              runtime: { hostingPayout: { timesLocal: '02:00', keepBalance: '2.00', minAmount: '5.00', maxAmount } },
            },
          }
        : { bound: false, value: undefined },
    call: (name: string, args: unknown[]) => getFunction(name)?.impl(args, {} as never),
  });

describe('host mode payout schedule sentence', () => {
  it('names the maximum when one is set', () => {
    expect(sentence('50.00')).toBe(
      'Every day at 02:00 (your time). Keeps 2.00 on the node, skips payouts under 5.00, and waits for you above 50.00.',
    );
  });
  it('leaves the clause out when no maximum is set', () => {
    expect(sentence('')).toBe('Every day at 02:00 (your time). Keeps 2.00 on the node, skips payouts under 5.00.');
  });
});
