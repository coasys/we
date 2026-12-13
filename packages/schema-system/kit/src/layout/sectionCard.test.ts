import type { SchemaNode } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { sectionCard } from './sectionCard.ts';

describe('sectionCard with an aside', () => {
  it('lets the aside drop below the heading rather than squeeze it', () => {
    const card = sectionCard({ title: 'T', description: 'D', aside: { type: 'we-button' }, children: [] });
    const header = card.children![0] as SchemaNode;
    expect(header.props).toMatchObject({ wrap: true });
    expect((header.children![0] as SchemaNode).props).toMatchObject({ flex: '1 1 240px' });
  });
});
