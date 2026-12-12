import { shape, property, t } from '@ad4m-spec/core';
import { createMemoryScope } from '@ad4m-spec/memory-scope';
import { describe, expect, it } from 'vitest';

describe('ad4m-spec link deps', () => {
  it('resolve through the link: protocol into live TS sources', async () => {
    const scope = createMemoryScope({ agent: 'did:test:a' });
    await scope.send({
      symbol: 'EMIT',
      children: [
        { symbol: 'CREATE', children: [shape('Task', { properties: [property('title', 'string')] })] },
      ],
    });
    const answer = await scope.send({ symbol: 'ASK', children: [{ symbol: 'PATTERN', value: '/TASK' }] });
    expect(answer.symbol).toBe('MATCHES');
    void t;
  });
});
