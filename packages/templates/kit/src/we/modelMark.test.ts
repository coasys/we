import { evaluateExpression, listFunctions, parseExpression } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { modelMark } from './modelMark.ts';

/**
 * The mark, checked by running its expressions: a record with a `generatedBy`, as an id or as the
 * included run, was made by a run, and the mark asks that of the right record.
 */
const run = (source: string, roots: Record<string, unknown>) =>
  evaluateExpression(parseExpression(source), {
    root: (name: string) => ({ bound: name in roots, value: roots[name] }),
    call: (name: string, args: unknown[]) =>
      listFunctions()
        .find((f) => f.name === name)
        ?.impl(args, {} as never),
  } as never);

type Node = { props: Record<string, { $: string }> & { then: unknown } };

const condition = (opts: Parameters<typeof modelMark>[0]) => (modelMark(opts) as unknown as Node).props.condition.$;
const words = (as: string) => {
  const text = JSON.stringify(modelMark({ as })).match(/"text":\{"\$":"((?:[^"\\]|\\.)*)"\}/);
  return JSON.parse(`"${text![1]}"`) as string;
};

// The run was started on another of my devices: `$agent` answers its author as my person, which is
// one of the DIDs that are me.
const identity = { ownDids: ['did:key:this-computer', 'did:me'] };
const author = { did: 'did:me', name: 'Me' };

describe('the model mark', () => {
  it('is on a record a run made, and not on one a person made', () => {
    expect(run(condition({ as: 'card' }), { card: { generatedBy: 'run-1' } })).toBeTruthy();
    expect(run(condition({ as: 'card' }), { card: {} })).toBeFalsy();
    expect(run(condition({ as: 'event' }), { event: { generatedBy: 'run-1' } })).toBeTruthy();
    expect(run(condition({ as: 'card' }), { card: { generatedBy: { id: 'run-1' } } })).toBeTruthy();
    expect(run(condition({ as: 'card' }), { card: { generatedBy: '' } })).toBeFalsy();
  });

  it('takes a caller’s wider reading too, for what came out of a conversation with no run on it', () => {
    const wide = condition({ as: 'card', extracted: 'card.extractedFrom' });
    expect(run(wide, { card: { extractedFrom: 'call-1' } })).toBe(true);
    expect(run(wide, { card: { generatedBy: 'run-1' } })).toBe(true);
    expect(run(wide, { card: {} })).toBe(false);
  });

  it('says it was interpreted where the record came out of a conversation, and written by AI otherwise', () => {
    expect(run(words('card'), { card: { extractedFrom: 'call-1' }, author, identity })).toBe(
      'Interpreted from the conversation · run by you',
    );
    expect(run(words('card'), { card: {}, author: { did: 'did:sam', name: 'Sam' }, identity })).toBe(
      'Written by AI · run by Sam',
    );
  });
});
