/**
 * A suggestion to remove a record, on the surfaces that carry suggestions beside the panel: the
 * inspector's block, the canvas's seed, its card's edge and its toolbar. Each is checked by evaluating
 * the real template expressions, as the renderer does, over what the transcribe module publishes.
 */
import { resolveStyle } from '@we/graph-core';
import { evaluateExpression, listFunctions, parseExpression } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { canvasEditing, canvasSeedOptions, SUGGESTION_STYLES } from './canvas.ts';
import { inspectorPanel } from './inspector.ts';
import { removalReason, REMOVING, suggestedRemoval } from './suggestions.ts';

type Node = Record<string, unknown>;

const evaluate = (source: string, roots: Record<string, unknown>) =>
  evaluateExpression(parseExpression(source), {
    root: (name) => ({ bound: name in roots, value: roots[name] }),
    call: (name, args) =>
      listFunctions()
        .find((f) => f.name === name)
        ?.impl(args, { context: {}, stores: {} }),
  });

/** What the transcribe module publishes while a pass suggests removing one record. */
const transcribe = {
  removalIds: ['task-1'],
  pendingProposals: [
    { id: 'task-1', kind: 'remove', reason: 'Said to be a duplicate.' },
    { id: 'task-2', kind: 'update', reason: '' },
  ],
};
const roots = (row: { id: string }) => ({ row, modules: { transcribe } });

/** Every object in a tree, depth first. */
function* walk(value: unknown): Generator<Node> {
  if (Array.isArray(value)) for (const entry of value) yield* walk(entry);
  else if (value && typeof value === 'object') {
    yield value as Node;
    for (const entry of Object.values(value)) yield* walk(entry);
  }
}
const props = (node: Node) => (node.props ?? {}) as Node;

describe('the suggested removal block', () => {
  const block = suggestedRemoval({ record: 'row' });
  const gate = (props(block).condition as { $: string }).$;

  it('is there for a record a pass suggests removing, and for no other', () => {
    expect(evaluate(gate, roots({ id: 'task-1' }))).toBe(true);
    expect(evaluate(gate, roots({ id: 'task-2' }))).toBe(false);
    expect(evaluate(REMOVING, roots({ id: 'x' }))).toEqual(['task-1']);
  });

  it('reads the reason of that record, and nothing of another', () => {
    expect(evaluate(removalReason('row'), roots({ id: 'task-1' }))).toBe('Said to be a duplicate.');
    expect(evaluate(removalReason('row'), roots({ id: 'task-2' }))).toBeFalsy();
  });

  it('says Suggested: remove, with the reason under it, and offers Keep and Remove', () => {
    const json = JSON.stringify(block);
    expect(json).toContain('"text":"Suggested: remove"');
    expect(json).toContain(`"text":{"$":${JSON.stringify(removalReason('row'))}}`);
    const buttons = [...walk(block)].filter((n) => n.type === 'we-button');
    expect(buttons.map((b) => (b.children as string[])[0])).toEqual(['Keep', 'Remove']);
  });

  it('keeps with the reject of the record and removes with its accept', () => {
    const [keep, remove] = [...walk(block)].filter((n) => n.type === 'we-button');
    expect(props(keep).onClick).toEqual({ $invoke: 'modules.transcribe.rejectProposal', args: [{ $: 'row.id' }] });
    expect(props(remove).onClick).toEqual({ $invoke: 'modules.transcribe.acceptProposal', args: [{ $: 'row.id' }] });
  });
});

describe('the inspector', () => {
  it('carries the block for the record it is open on', () => {
    const json = JSON.stringify(inspectorPanel());
    expect(json).toContain('"text":"Suggested: remove"');
    expect(json).toContain('modules.transcribe.removalIds');
  });
});

describe('the canvas', () => {
  it('marks, in its seed, the cards a pass suggests removing', () => {
    const seed = canvasSeedOptions({ canvas: { $: 'canvas.id' } });
    expect(seed.removing).toEqual({ $: REMOVING });
    expect(REMOVING).toBe('modules.transcribe.removalIds');
  });

  it('draws such a card whole, with a red edge, and not as a faded draft', () => {
    const rules = [{ style: { opacity: 1 } }, ...SUGGESTION_STYLES];
    const card = (data: Record<string, boolean>) =>
      resolveStyle({ id: 'a', kind: 'entity', type: 'TaskBlock', data } as never, rules as never) as Node;

    expect(card({ removing: true })).toMatchObject({ opacity: 1, borderColor: 'danger-text', borderWidth: 2 });
    expect(card({ removing: true }).borderStyle).toBeUndefined();
    expect(card({ pending: true })).toMatchObject({ opacity: 0.5 });
    expect(card({})).toEqual({ opacity: 1 });
  });

  const editing = canvasEditing({ canvas: { $: 'canvas.id' }, onReview: [] });
  const actions = editing.nodeActions as Node[];

  it('offers Remove and Keep on the card, only while it is suggested for removal', () => {
    const remove = actions.find((a) => a.id === 'removeRecord');
    const keep = actions.find((a) => a.id === 'keepRecord');
    expect(remove).toMatchObject({ title: 'Remove', when: { 'data.removing': true }, tone: 'danger' });
    expect(keep).toMatchObject({ title: 'Keep', when: { 'data.removing': true }, tone: 'positive' });
    // The ids are their own: a removal is not mistaken for accepting or rejecting a new card.
    expect(new Set(actions.map((a) => a.id)).size).toBe(actions.length);
  });

  it('answers each with the proposal verb that deletes or keeps the record', () => {
    const handlers = JSON.stringify(editing.onNodeAction);
    expect(handlers).toContain(
      `"condition":{"$":"event.action == 'removeRecord'"},"then":{"$invoke":"modules.transcribe.acceptProposal","args":[{"$":"event.recordId"}]}`,
    );
    expect(handlers).toContain(
      `"condition":{"$":"event.action == 'keepRecord'"},"then":{"$invoke":"modules.transcribe.rejectProposal","args":[{"$":"event.recordId"}]}`,
    );
  });
});
