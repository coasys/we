import type { SchemaNode } from '@we/schema-shared';
import { evaluateExpression, listFunctions, parseExpression } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { cameFromLine } from './inspector.ts';

const run = (source: string, roots: Record<string, unknown>) =>
  evaluateExpression(parseExpression(source), {
    root: (name: string) => ({ bound: name in roots, value: roots[name] }),
    call: (name: string, args: unknown[]) =>
      listFunctions()
        .find((f) => f.name === name)
        ?.impl(args, {} as never),
  } as never);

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

const line = cameFromLine({
  callPath: (id) => `'/space/record/CollectionBlock?kind=call&id=' + (${id})`,
  messagePath: { $: "'/space?channel=root'" },
});
const buttons = findAll(line, (n) => n.type === 'we-button');
const [callButton, messageButton] = buttons;
const label = (button: SchemaNode) => ((button.children as SchemaNode[])[0].children as { $: string }[])[0].$;
const target = (button: SchemaNode, roots: Record<string, unknown>) => {
  const arg = (button.props as { onClick: { args: { $: string }[] } }).onClick.args[0];
  return run(arg.$, roots);
};
const gate = (line.props as { condition: { $: string } }).condition.$;

describe('the "From" line in the inspector', () => {
  it('reads the call’s title and opens that call’s page', () => {
    const roots = { local: { fromCall: [{ id: 'c1', title: 'Monday sync' }], fromMessage: [] } };
    expect(run(label(callButton), roots)).toBe('From Monday sync');
    expect(target(callButton, roots)).toBe('/space/record/CollectionBlock?kind=call&id=c1');
  });

  it('names an untitled call "the call"', () => {
    expect(run(label(callButton), { local: { fromCall: [{ id: 'c1', title: '' }], fromMessage: [] } })).toBe(
      'From the call',
    );
  });

  it('reads "a message by" its author and opens the Feed', () => {
    expect(run(label(messageButton), { sender: { name: 'Nico' } })).toBe('From a message by Nico');
    expect(target(messageButton, {})).toBe('/space?channel=root');
  });

  it('asks for the call and the message by the record’s extractedFrom, only the fields it reads', () => {
    const queries = (findAll(line, (n) => Boolean(n.$queries))[0].$queries ?? {}) as Record<
      string,
      Record<string, unknown>
    >;
    expect(queries.fromCall).toMatchObject({
      entity: 'CollectionBlock',
      where: { kind: 'call' },
      select: ['id', 'title'],
    });
    expect(queries.fromMessage).toMatchObject({ entity: 'TextBlock', select: ['id', 'author'] });
    expect(queries.fromCall.when).toEqual({ $: 'row.extractedFrom' });
  });

  it('draws nothing for a record with no origin', () => {
    expect(run(gate, { row: { extractedFrom: undefined }, navigation: {}, local: {} })).toBeFalsy();
    expect(run(gate, { row: {}, navigation: {}, local: {} })).toBeFalsy();
  });

  it('is drawn for a record with one', () => {
    expect(
      run(gate, { row: { extractedFrom: 'c1', id: 'n1' }, navigation: { params: { cardType: 'TaskBlock' } } }),
    ).toBeTruthy();
  });
});
