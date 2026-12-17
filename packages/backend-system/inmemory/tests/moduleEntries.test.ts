/** A module's kinds as entries: what says a Poll has a question, to anybody who asks what it holds. */
import { describe, expect, it } from 'vitest';

import { createInMemoryBackendPorts } from '../src/index';

describe('a manifest that names no predicates', () => {
  it('is projected with every field, named by whoever declares it', () => {
    const { schemas } = createInMemoryBackendPorts({ selfId: () => 'did:me' }, { datasets: [] });
    const [poll] = schemas!.entries(
      {
        version: '1',
        entities: {
          Poll: {
            extends: 'WeNode',
            properties: { question: { type: 'string' } },
            relations: { votes: { target: 'Vote', cardinality: 'many' } },
          },
        },
      },
      { moduleId: 'polls' },
    );
    const field = (name: string) => poll.properties.find((p) => p.name === name);
    expect(field('question')?.predicate).toBe('we://module/polls/question');
    expect(field('votes')).toMatchObject({ relatedEntity: 'Vote', isCollection: true });
    // What it inherits keeps the name WE gives it.
    expect(field('responses')?.predicate).not.toContain('polls');
  });
});
