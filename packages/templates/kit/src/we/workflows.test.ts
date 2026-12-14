import type { SchemaNode } from '@we/schema-shared';
import { evaluateExpression, listFunctions, parseExpression } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { ADDRESS_FLOW, workflowsPage, workflowsSection } from './workflows.ts';

/** Every node under `root` that `match` accepts, depth first. */
function findAll(root: unknown, match: (node: SchemaNode) => boolean): SchemaNode[] {
  const found: SchemaNode[] = [];
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (match(node as SchemaNode)) found.push(node as SchemaNode);
    Object.values(node).forEach(walk);
  };
  walk(root);
  return found;
}

const run = (source: string, roots: Record<string, unknown>) =>
  evaluateExpression(parseExpression(source), {
    root: (name: string) => ({ bound: name in roots, value: roots[name] }),
    call: (name: string, args: unknown[]) =>
      listFunctions()
        .find((f) => f.name === name)
        ?.impl(args, {} as never),
  } as never);

const clicks = (node: SchemaNode): unknown[] =>
  [(node.props as { onClick?: unknown } | undefined)?.onClick].flat().filter(Boolean);

describe('a record going through a workflow, on the Flows page', () => {
  const page = workflowsPage({}, ADDRESS_FLOW);
  const rows = findAll(page, (n) => clicks(n).some((c) => JSON.stringify(c).includes('"rec.recordType"')));

  it('opens the record the way every other list does: its type, its id, and no canvas', () => {
    expect(rows).toHaveLength(1);
    const writes = clicks(rows[0]) as { $invoke: string; args: [string, unknown] }[];
    expect(writes.map((w) => [w.$invoke, w.args[0]])).toEqual([
      ['navigation.setParam', 'cardType'],
      ['navigation.setParam', 'card'],
      ['navigation.setParam', 'cardOn'],
      ['viewState.openTemplatePanel', 'inspector'],
    ]);
    expect(writes[0].args[1]).toEqual({ $: 'rec.recordType' });
    expect(writes[1].args[1]).toEqual({ $: 'rec.record' });
    expect(writes[2].args[1]).toBe('');
  });

  it('still marks the chosen row by the card parameter', () => {
    expect(JSON.stringify(page)).toContain('rec.record == navigation.params.card');
  });
});

describe('"Open" beside a flow in the inspector', () => {
  const section = workflowsSection({
    type: 'navigation.params.cardType',
    open: { field: 'workflowsOpen' },
    workflowsPath: { $: '`${navigation.spacePath}/workflows`' },
  });
  const open = findAll(section, (n) =>
    clicks(n).some((c) => (c as { $invoke?: string }).$invoke === 'navigation.navigate'),
  );

  it('keeps the record, so the Flows page opens with it chosen and the inspector still on it', () => {
    expect(open).toHaveLength(1);
    const [, query] = (clicks(open[0])[0] as { args: [unknown, { $: string }] }).args;
    expect(
      run(query.$, {
        inWorkflow: { workflow: 'review' },
        navigation: { params: { card: 'n1', cardType: 'TaskBlock' } },
      }),
    ).toEqual({ query: { flow: 'review', card: 'n1', cardType: 'TaskBlock' } });
  });
});
