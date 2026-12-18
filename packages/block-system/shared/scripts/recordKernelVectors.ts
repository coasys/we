/**
 * Record the block kernels' vectors — flattening a document, and planning an edit of one: each case's
 * input, run through the kernel, written beside it as JSON.
 *
 * A second host flattens a document and plans an edit against these, so they are the kernels'
 * contract as much as their code is. The tests replay them; a change that alters an answer fails there until this is run again
 * and the diff to the vectors is reviewed as the behaviour change it is.
 *
 *   pnpm --filter @we/block-shared record:kernels
 *
 * Run by Node directly (it strips the types), which is why the import names its extension.
 */
import { writeFileSync } from 'node:fs';

import { type BlockNode, flattenBlocks } from '../src/kernels/flattenBlocks.ts';
import { planPostEdit, type PostEditInput } from '../src/kernels/planPostEdit.ts';

const text = (value: string): BlockNode => ({ entity: 'TextBlock', fields: { text: value } });
const unknown: BlockNode = { fields: {} };

const cases: { name: string; input: BlockNode[] }[] = [
  { name: 'an empty document', input: [] },
  {
    name: 'top-level blocks in order',
    input: [text('one'), text('two'), { entity: 'ImageBlock', fields: { altText: 'a' } }],
  },
  {
    name: 'a collection and what is inside it',
    input: [
      text('intro'),
      { entity: 'CollectionBlock', fields: { kind: 'group' }, content: [text('inside'), text('also inside')] },
      text('outro'),
    ],
  },
  {
    name: 'collections nested two deep',
    input: [
      {
        entity: 'CollectionBlock',
        fields: {},
        content: [{ entity: 'CollectionBlock', fields: {}, content: [text('deep')] }, text('beside')],
      },
    ],
  },
  { name: 'an unknown block keeps its position, so the next key does not move', input: [unknown, text('after')] },
  {
    name: 'an unknown block takes what is under it with it',
    input: [{ fields: {}, content: [text('lost')] }, text('kept')],
  },
  { name: 'an empty collection', input: [{ entity: 'CollectionBlock', fields: { kind: 'group' }, content: [] }] },
];

writeFileSync(
  new URL('../src/kernels/vectors/flattenBlocks.json', import.meta.url),
  `${JSON.stringify(
    cases.map((c) => ({ name: c.name, input: c.input, output: flattenBlocks(c.input) })),
    null,
    2,
  )}\n`,
);
/*
  An edit of a post, against what is stored under it now. `p` is the post; its two paragraphs `a` and
  `b`, a group `g` holding `c`. Each case changes one thing, so its answer says what that one thing
  writes.
*/
const POST = 'p';
const STORED = [
  { id: 'a', entity: 'TextBlock', parent: POST, fields: { text: 'a' } },
  { id: 'b', entity: 'TextBlock', parent: POST, fields: { text: 'b' } },
  { id: 'g', entity: 'CollectionBlock', parent: POST, fields: { kind: 'group' } },
  { id: 'c', entity: 'TextBlock', parent: 'g', fields: { text: 'c' } },
];
const BASE = ['a', 'b', 'g', 'c'];
const as = (id: string, value: string) => ({ id, entity: 'TextBlock', fields: { text: value } });
const group = (content: PostEditInput['document']) => ({
  id: 'g',
  entity: 'CollectionBlock',
  fields: { kind: 'group' },
  content,
});
const edit = (document: PostEditInput['document'], over: Partial<PostEditInput> = {}): PostEditInput => ({
  post: POST,
  stored: STORED,
  base: BASE,
  document,
  ...over,
});

const edits: { name: string; input: PostEditInput }[] = [
  { name: 'nothing changed writes nothing', input: edit([as('a', 'a'), as('b', 'b'), group([as('c', 'c')])]) },
  {
    name: 'a changed paragraph is an upsert of the field that changed',
    input: edit([as('a', 'a, edited'), as('b', 'b'), group([as('c', 'c')])]),
  },
  {
    name: 'a new paragraph is made by its key, and the post is ordered',
    input: edit([as('a', 'a'), { entity: 'TextBlock', fields: { text: 'new' } }, as('b', 'b'), group([as('c', 'c')])]),
  },
  {
    name: 'a paragraph the author took out is removed',
    input: edit([as('a', 'a'), group([as('c', 'c')])]),
  },
  {
    name: 'a group taken out takes what is in it, the deepest first',
    input: edit([as('a', 'a'), as('b', 'b')]),
  },
  {
    name: 'two paragraphs swapped are an order, and no field changes',
    input: edit([as('b', 'b'), as('a', 'a'), group([as('c', 'c')])]),
  },
  {
    name: 'a paragraph moved into the group leaves the post for it',
    input: edit([as('a', 'a'), group([as('c', 'c'), as('b', 'b')])]),
  },
  {
    name: 'a new group is made with what is new in it, under its key',
    input: edit([
      as('a', 'a'),
      as('b', 'b'),
      group([as('c', 'c')]),
      {
        entity: 'CollectionBlock',
        fields: { kind: 'group' },
        content: [{ entity: 'TextBlock', fields: { text: 'in' } }],
      },
    ]),
  },
  {
    name: 'a block somebody else added while the author was editing is left where it is',
    input: edit([as('a', 'a'), as('b', 'b'), group([as('c', 'c')])], {
      stored: [...STORED, { id: 'theirs', entity: 'TextBlock', parent: POST, fields: { text: 'theirs' } }],
    }),
  },
  {
    name: 'an edit and a removal of blocks the person may not edit are withheld, and the rest is written',
    input: edit([as('a', 'a, edited'), group([as('c', 'c, edited')])], {
      stored: STORED.map((block) => (block.id === 'a' || block.id === 'b' ? { ...block, editable: false } : block)),
    }),
  },
  {
    name: 'a block nothing can write stays where it was stored, and is dropped where it was not',
    input: edit([{ id: 'a', fields: {} }, { fields: {} }, as('b', 'b'), group([as('c', 'c')])]),
  },
  {
    name: 'a cleared field is the same as one never written',
    input: edit([as('a', 'a'), as('b', 'b'), group([as('c', 'c')])], {
      stored: STORED.map((block) => (block.id === 'a' ? { ...block, fields: { text: 'a', note: null } } : block)),
      document: [
        { id: 'a', entity: 'TextBlock', fields: { text: 'a', note: '' } },
        as('b', 'b'),
        group([as('c', 'c')]),
      ],
    }),
  },
];

writeFileSync(
  new URL('../src/kernels/vectors/planPostEdit.json', import.meta.url),
  `${JSON.stringify(
    edits.map((c) => ({ name: c.name, input: c.input, output: planPostEdit(c.input) })),
    null,
    2,
  )}\n`,
);
console.log('kernel vectors recorded');
