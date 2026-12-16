/**
 * The graphs this module offers to place. Each lists `select` before `pan-zoom`, which claims a press on
 * anything that is not a card; behind it, a line could not be clicked and the background cleared
 * nothing. See `pan-zoom and select, in both orders` in the graph core's behaviour tests.
 */
import { describe, expect, it } from 'vitest';

import { contentTree, knowledgeMap, schemaMap, staticDiagram } from './fragments';

const names = (list: unknown): string[] =>
  (Array.isArray(list) ? list : []).map((b) => (typeof b === 'string' ? b : (b as { type: string }).type));

describe('the placeable graphs', () => {
  const graphs = { contentTree, knowledgeMap: knowledgeMap({ entity: 'Post' }), schemaMap, staticDiagram };
  for (const [name, node] of Object.entries(graphs)) {
    it(`${name}: select comes before pan-zoom`, () => {
      const order = names((node as { props?: { behaviours?: unknown } }).props?.behaviours);
      if (!order.includes('pan-zoom') || !order.includes('select')) return;
      expect(order.indexOf('select')).toBeLessThan(order.indexOf('pan-zoom'));
    });
  }
});
