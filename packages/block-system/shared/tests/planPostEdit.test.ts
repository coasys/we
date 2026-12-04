/**
 * Planning an edit of a post: what `core.updatePost` writes, from the document saved, what is stored
 * now and what the author loaded. Replayed from its recorded vectors, the contract a second host plans
 * an edit against.
 */
import { describe, expect, it } from 'vitest';

import { planPostEdit, type PostEditInput } from '../src/kernels/planPostEdit';
import recorded from '../src/kernels/vectors/planPostEdit.json';

const vectors = recorded as unknown as { name: string; input: PostEditInput; output: unknown }[];

describe('planPostEdit', () => {
  it('removes only blocks the author loaded', () => {
    const plan = planPostEdit({
      post: 'p',
      stored: [
        { id: 'mine', entity: 'TextBlock', parent: 'p', fields: { text: 'mine' } },
        { id: 'theirs', entity: 'TextBlock', parent: 'p', fields: { text: 'theirs' } },
      ],
      base: ['mine'],
      document: [],
    });
    expect(plan.removes).toEqual([{ entity: 'TextBlock', id: 'mine' }]);
  });

  it('claims a pasted copy of a block once, and makes the second as new', () => {
    const plan = planPostEdit({
      post: 'p',
      stored: [{ id: 'a', entity: 'TextBlock', parent: 'p', fields: { text: 'a' } }],
      base: ['a'],
      document: [
        { id: 'a', entity: 'TextBlock', fields: { text: 'a' } },
        { id: 'a', entity: 'TextBlock', fields: { text: 'a' } },
      ],
    });
    expect(plan.upserts).toEqual([{ key: '1', entity: 'TextBlock', fields: { text: 'a' } }]);
    expect(plan.removes).toEqual([]);
  });
});

describe('the recorded vectors', () => {
  it.each(vectors.map((vector) => [vector.name, vector] as const))('%s', (_name, vector) => {
    expect(JSON.parse(JSON.stringify(planPostEdit(vector.input)))).toEqual(vector.output);
  });
});
