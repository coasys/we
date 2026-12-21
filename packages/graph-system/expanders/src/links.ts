/**
 * The links expander — the links every record carries, whatever its type.
 *
 * A record is held in two ways that no class declares a target for: it is part of a collection
 * (`partOf`, the reverse of `children`) and it may answer another record (`respondsTo`, the reverse of
 * `responses`). Both are untyped because either end can be anything — a reply answers a post, a task
 * or another reply — so the entity expander, which follows typed relations only, never walks them, and
 * the collection expander walks `children` down from a collection only. A map grown outward from one
 * record ("what is this connected to?") needs all four directions on every type: what it holds, what
 * was said in answer to it, what it sits in and what it answers.
 *
 * One read per node: the record with each link relation its class declares included. The relations
 * are polymorphic, so every member comes back already classified, as in the collection expander. A
 * class that does not declare a relation is not asked for it, so a type outside the link vocabulary
 * is a read of nothing rather than a refused query.
 *
 * Every line is drawn from the holder to the held, typed by the forward relation (`children`,
 * `responses`), whichever end the walk started from — one link, one edge, the same edge both ways.
 */
import type { EntityShape, Expander, GraphEdge, GraphNode } from '@we/graph-protocol';
import { nodeTypeOf, parseAddress } from '@we/graph-protocol';

import { edgeId, rowToNode } from './nodes';

export interface LinksExpanderOptions {
  /**
   * The untyped links followed, each as its forward (holder → held) relation and the reverse that
   * reads it from the held end. Defaults to containment and response.
   */
  links?: { forward: string; reverse: string }[];
  /** Classes never drawn, beside `Placement`. */
  exclude?: string[];
}

const ID = 'links';

export const DEFAULT_LINKS = [
  { forward: 'children', reverse: 'partOf' },
  { forward: 'responses', reverse: 'respondsTo' },
];

/** `Placement` is a coordinate parented beside the card it positions, never content: see the collection expander. */
const NEVER = ['Placement'];

const declares = (shape: EntityShape | undefined, name: string) =>
  !!shape?.relations.some((relation) => relation.name === name);

export function linksExpander(options: LinksExpanderOptions = {}): Expander {
  const links = options.links ?? DEFAULT_LINKS;

  return {
    id: ID,
    kinds: ['entity'],
    description: 'Follows the untyped links every record carries — what it holds and answers, both ways.',
    async expand(request, context) {
      const address = parseAddress(request.id);
      if (!address || address.kind !== 'entity' || !address.type || !address.id) return { nodes: [], edges: [] };

      const dataset = address.dataset ?? context.defaultDataset() ?? '';
      const shapes = context.models(dataset);
      const shape = shapes.find((s) => s.name === address.type);
      /*
        Not the host's `bookkeeping` classes, unlike a typed walk: that list holds `CollectionBlock`,
        which is the furniture a typed relation should not wander into and also every post and reply —
        the very records these links join.
      */
      const skip = new Set([...NEVER, ...(options.exclude ?? [])]);
      if (skip.has(address.type)) return { nodes: [], edges: [] };

      const outward = request.direction !== 'in';
      const inward = request.direction !== 'out';
      const wanted = (name: string) => !request.edgeTypes || request.edgeTypes.includes(name);
      // Each followed link, as the relation read on this record and which way it points.
      const asked = links.flatMap((link) => [
        ...(outward && wanted(link.forward) && declares(shape, link.forward)
          ? [{ read: link.forward, type: link.forward, held: true }]
          : []),
        ...(inward && wanted(link.forward) && declares(shape, link.reverse)
          ? [{ read: link.reverse, type: link.forward, held: false }]
          : []),
      ]);
      if (!asked.length) return { nodes: [], edges: [] };

      const [row] = await context
        .query({
          entity: address.type,
          dataset,
          where: { id: address.id },
          include: Object.fromEntries(asked.map((a) => [a.read, true])),
          limit: 1,
          signal: request.signal,
        })
        .catch((error: unknown) => {
          context.warn(
            `cannot read the links of ${address.type}: ${error instanceof Error ? error.message : String(error)}`,
          );
          return [] as Record<string, unknown>[];
        });
      if (!row) return { nodes: [], edges: [] };

      const nodes: GraphNode[] = [];
      const edges: GraphEdge[] = [];
      const limit = request.limit ?? 50;
      let untyped = 0;

      for (const link of asked) {
        const value = row[link.read];
        const members = (Array.isArray(value) ? value : value ? [value] : []) as unknown[];
        for (const member of members.slice(0, limit)) {
          // A bare id, or a row the read did not classify, has no type to address it by.
          const type = nodeTypeOf(member);
          if (!type) {
            untyped += 1;
            continue;
          }
          if (skip.has(type)) continue;
          const node = rowToNode(
            member as Record<string, unknown>,
            type,
            dataset,
            shapes.find((s) => s.name === type),
            ID,
          );
          if (!node) continue;
          nodes.push(node);
          const [source, target] = link.held ? [request.id, node.id] : [node.id, request.id];
          edges.push({ id: edgeId(source, link.type, target), source, target, type: link.type });
        }
      }

      if (untyped) {
        context.warn(`${untyped} records linked to this ${address.type} came back without a type and were not drawn`);
      }
      return { nodes, edges, total: nodes.length };
    },
  };
}
