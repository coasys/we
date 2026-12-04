/**
 * Every read the first-party graph seeds make, planned on AD4M: none is refused.
 *
 * Graph reads go through `routeQuery` like a template's `$query`, so a read the planner cannot answer
 * is refused and the graph shows it, where the host's own translation used to send it with the part
 * dropped. That is right for a template's seed options, and wrong for the seeds WE ships: a canvas
 * that stopped drawing because the planner tightened would look like data loss. Each read here is the
 * shape a seed sends, named by where it is built, so a change to either side shows up as this test.
 */
import { createAd4mQueryAdapter } from '@we/backend-ad4m';
import { manifestEntries } from '@we/backend-shared';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { type FlatQuery, routeQuery } from '@we/query';
import { describe, expect, it } from 'vitest';

const adapter = createAd4mQueryAdapter(() => manifestEntries(CORE_MANIFEST));

const READS: Record<string, FlatQuery> = {
  // canvas.ts: placements, each card's own fields, counts and its source and maker by id.
  'canvas placements': {
    entity: 'Placement',
    limit: 3000,
    scope: { anchor: 'CollectionBlock', via: 'children', anchorId: 'canvas' },
    include: {
      node: {
        include: {
          extractedFrom: { select: ['id'] },
          generatedBy: { select: ['id'] },
          $signalsCount: { from: 'signals', count: true },
        },
      },
    },
  },
  // canvas.ts: the cards in the tray, drilled from the record the canvas collects.
  'canvas tray': {
    entity: 'TaskBlock',
    limit: 1000,
    scope: { anchor: 'CollectionBlock', via: 'children', anchorId: 'root' },
    include: { signals: true, $responsesCount: { from: 'responses', count: true }, extractedFrom: { select: ['id'] } },
  },
  // canvas.ts: the lines between the cards drawn.
  'canvas connections': { entity: 'Relationship', limit: 600, where: { source: ['a', 'b'] } },
  // relations.ts: a relation read forward, from the records that hold it.
  'relations forward': { entity: 'TaskBlock', where: { id: ['a', 'b'] }, include: { extractedFrom: true }, limit: 51 },
  // relations.ts: a relation read backward, from several anchors.
  'relations backward': {
    entity: 'TaskBlock',
    scope: { anchor: 'CollectionBlock', via: 'extractedFrom', anchorId: ['c1', 'c2'], direction: 'in' },
    limit: 51,
  },
  // collection.ts: a container and what is in it.
  collection: { entity: 'CollectionBlock', where: { id: 'c1' }, include: { children: true }, limit: 1 },
  // vocabulary.ts: what a word opens onto, through a relation that holds something.
  vocabulary: { entity: 'TaskBlock', where: { extractedFrom: { some: {} } }, order: { createdAt: 'desc' }, limit: 200 },
  // schema.ts: a page of a model's records.
  'schema records': { entity: 'TaskBlock', limit: 50, offset: 50 },
};

describe('the graph seeds’ reads, on AD4M', () => {
  for (const [name, read] of Object.entries(READS)) {
    it(`plans ${name} without refusing it`, () => {
      const routed = routeQuery(read, adapter);
      expect(routed.ok ? 'routed' : routed.error, name).toBe('routed');
    });
  }
});
