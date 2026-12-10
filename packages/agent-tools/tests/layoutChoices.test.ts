/**
 * Layout cards: a change to the space's layout offered as a card the person sees drawn. Each is
 * checked by applying it as `template_update` would, unsaved, before any card is shown; the card
 * carries the template as it would be and the node to draw; and the one picked is saved as an
 * ordinary template write, at the version the cards were made from.
 */
import { decodeTemplateFile, encodeTemplateFile } from '@we/entities';
import { ensureNodeIds, findNodeById, type TemplateSchema } from '@we/schema-shared';
import { describe, expect, it, vi } from 'vitest';

import { assistantToolsets } from '../src/assistant/assistant';
import type { RecordHost } from '../src/core/conversation';
import type { RecordInput } from '../src/core/toolset';
import { prepareForModel } from '../src/records/template/nodeAliases';
import { type Choice, OFFER_CHOICES } from '../src/session/choices';

const schema = ensureNodeIds({
  type: 'Column',
  meta: { name: 'Books', description: '', icon: 'book' },
  children: [
    { type: 'we-text', props: { variant: 'heading' }, children: ['Our books'] },
    { type: 'Row', props: { gap: '200' }, children: [{ type: 'we-text', children: ['A book'] }] },
  ],
} as unknown as TemplateSchema) as TemplateSchema;

function space(version = 3) {
  let stored: RecordInput = {
    id: 'template-1',
    className: 'Template',
    properties: {
      name: 'Books',
      version,
      schema: `data:application/json;base64,${encodeTemplateFile(schema).data_base64}`,
    },
  };
  const records: RecordHost = {
    read: () => Promise.resolve(stored),
    write: vi.fn((_entity: string, _id: string, properties: Record<string, unknown>) => {
      stored = {
        ...stored,
        properties: {
          ...stored.properties,
          ...properties,
          schema: `data:application/json;base64,${(properties.schema as { data_base64: string }).data_base64}`,
        },
      };
      return Promise.resolve();
    }),
    create: () => Promise.resolve('new'),
  };
  const shown: Choice[][] = [];
  const pick = { index: 0 as number | null };
  const tools = assistantToolsets({
    data: { dataset: {}, invoker: 'did:test:me', invoke: () => Promise.resolve({}) } as never,
    records,
    templateRecordId: 'template-1',
    choices: { choose: (_q, choices) => (shown.push(choices), Promise.resolve(pick.index)) },
    may: { template: true, theme: false, models: false, flows: false, policy: false },
  });
  const choices = tools.find((t) => t.tools.some((tool) => tool.name === OFFER_CHOICES))!;
  const offer = (args: Record<string, unknown>) => choices.call(OFFER_CHOICES, args);
  const current = () => decodeTemplateFile<TemplateSchema>(stored.properties.schema)!;
  return { records, shown, pick, offer, current, version: () => Number(stored.properties.version) };
}

// The aliases the model reads the template by: n1 the root, n2 the heading, n3 the row of books.
const tree = prepareForModel(schema);
const rowAlias = 'n3';
const wrap = (gap: string) => [{ targetId: rowAlias, node: { props: { gap } } }];

describe('layout cards', () => {
  it('draws each card as the template its patches would make, at the node they change', async () => {
    const { offer, shown, pick } = space();
    pick.index = null;
    await offer({
      question: 'How should the books sit?',
      version: 3,
      choices: [
        { label: 'Close together', patches: wrap('100') },
        { label: 'Spread out', patches: wrap('600') },
      ],
    });
    const [cards] = shown;
    expect(cards).toHaveLength(2);
    const realRow = tree.realId(rowAlias)!;
    for (const [i, gap] of ['100', '600'].entries()) {
      const layout = cards![i]!.layout!;
      expect(layout.node).toBe(realRow);
      expect((findNodeById(layout.template, realRow)!.node.props as { gap: string }).gap).toBe(gap);
    }
  });

  it('refuses a card that could not be saved, and shows none', async () => {
    const { offer, shown } = space();
    const answer = await offer({
      question: 'Which?',
      version: 3,
      choices: [
        { label: 'Fine', patches: wrap('100') },
        { label: 'Broken', patches: [{ targetId: 'n99', node: { props: { gap: '100' } } }] },
      ],
    });
    expect(answer.text).toMatch(/^Error: The card "Broken" cannot be made: .*n99/);
    expect(shown).toHaveLength(0);
  });

  it('refuses cards written against a version the template has moved on from', async () => {
    const { offer, shown } = space(4);
    const answer = await offer({
      question: 'Which?',
      version: 3,
      choices: [
        { label: 'A', patches: wrap('100') },
        { label: 'B', patches: wrap('600') },
      ],
    });
    expect(answer.text).toContain('has changed since it was read');
    expect(shown).toHaveLength(0);
  });

  it('saves exactly the card picked, as a template write Undo can take back', async () => {
    const { offer, pick, current, version } = space();
    pick.index = 1;
    const answer = await offer({
      question: 'Which?',
      version: 3,
      choices: [
        { label: 'Close together', patches: wrap('100') },
        { label: 'Spread out', patches: wrap('600') },
      ],
    });
    expect(answer.text).toContain('The person picked "Spread out", and it is saved.');
    // With what it was before, which is what Undo puts back.
    expect(answer.wrote).toEqual([
      expect.objectContaining({
        entity: 'Template',
        id: 'template-1',
        change: 'updated',
        before: expect.objectContaining({ version: 3 }),
      }),
    ]);
    expect(version()).toBe(4);
    expect((findNodeById(current(), tree.realId(rowAlias)!)!.node.props as { gap: string }).gap).toBe('600');
  });

  it('allows at most three layout cards', async () => {
    const { offer } = space();
    const answer = await offer({
      question: 'Which?',
      version: 3,
      choices: ['1', '2', '3', '4'].map((g) => ({ label: g, patches: wrap(`${g}00`) })),
    });
    expect(answer.text).toBe('Error: At most 3 cards may be layouts.');
  });

  it('says whose a found thing is on its card, theirs or the marketplace’s', async () => {
    const { offer, shown, pick } = space();
    pick.index = null;
    await offer({
      question: 'Which list?',
      version: 3,
      choices: [
        { label: 'Your ideas list', from: 'mine', patches: wrap('300') },
        { label: 'Shelf grid', from: 'marketplace', patches: wrap('500') },
        { label: 'Something new', from: 'somewhere', patches: wrap('100') },
      ],
    });
    expect(shown[0]!.map((c) => c.from)).toEqual(['mine', 'marketplace', undefined]);
  });
});
