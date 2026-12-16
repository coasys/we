/**
 * A graph given whole: nodes and edges written out in the seed's options, read from nowhere.
 *
 * Every other seed reads records — a type's instances, a dataset's shapes, a canvas's cards — so a map
 * of anything that is not records (a diagram, a family of documents, a system's parts) had nowhere to
 * start but a dataset somebody would have to fill first. This one draws what it is told, as it is told.
 *
 * Each node is a cluster address under its own `type`, so two static nodes of different types never
 * meet, and a style rule matches on `type` and `data` as on any node. An edge whose ends are not both
 * among the nodes is dropped rather than drawn to nowhere: an interface filtering the nodes (showing
 * fewer, for a reader who asked for fewer) need not filter the edges to match.
 */
import type { GraphEdge, GraphNode, GraphValue, SeedSource } from '@we/graph-protocol';
import { clusterAddress } from '@we/graph-protocol';

import { edgeId } from './nodes';

/** The node type a static node takes when it names none. */
export const STATIC_TYPE = 'static';

export interface StaticNode {
  /** Unique within its `type`; part of the node's address, so it must not change between loads. */
  id: string;
  label?: string;
  /** What the node is, for style rules. Default `static`. */
  type?: string;
  /** Scalars a style rule matches on and a template reads from the click. Anything else is dropped. */
  data?: Record<string, unknown>;
  /** Nothing to open. Default true: a static graph has no expander behind it. */
  leaf?: boolean;
}

export interface StaticEdge {
  /** The `id` of the node it leaves, and of the one it reaches. */
  source: string;
  target: string;
  /** What relates them, for style rules. Default `static`. */
  type?: string;
  label?: string;
  data?: Record<string, unknown>;
}

export interface StaticSeedOptions {
  nodes: StaticNode[];
  edges?: StaticEdge[];
}

const scalars = (data: Record<string, unknown> | undefined): Record<string, GraphValue> | undefined => {
  if (!data) return undefined;
  const out: Record<string, GraphValue> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) out[key] = value as GraphValue;
  }
  return out;
};

export function staticSeed(): SeedSource {
  return {
    id: 'static',
    description: 'Draws the nodes and edges given in its options, as given — a graph of something other than records.',
    // eslint-disable-next-line @typescript-eslint/require-await -- a seed answers a promise; this one has nothing to wait for
    async seed(rawOptions) {
      const options = (rawOptions ?? { nodes: [] }) as Partial<StaticSeedOptions>;
      const given = Array.isArray(options.nodes) ? options.nodes : [];
      /** A node's address by the id the options name it by; the first of two with one id wins. */
      const addresses = new Map<string, string>();
      const nodes: GraphNode[] = [];
      for (const node of given) {
        if (!node || typeof node.id !== 'string' || addresses.has(node.id)) continue;
        const type = node.type ?? STATIC_TYPE;
        const id = clusterAddress(type, node.id);
        addresses.set(node.id, id);
        const data = scalars(node.data);
        nodes.push({
          id,
          kind: 'cluster',
          type,
          label: node.label ?? node.id,
          ...(data ? { data } : {}),
          leaf: node.leaf ?? true,
          source: 'static',
        });
      }
      const edges: GraphEdge[] = [];
      for (const edge of Array.isArray(options.edges) ? options.edges : []) {
        const source = edge && addresses.get(edge.source);
        const target = edge && addresses.get(edge.target);
        if (!source || !target) continue;
        const type = edge.type ?? STATIC_TYPE;
        const data = scalars(edge.data);
        edges.push({
          id: edgeId(source, type, target),
          source,
          target,
          type,
          ...(edge.label !== undefined ? { label: edge.label } : {}),
          ...(data ? { data } : {}),
        });
      }
      return { nodes, edges, total: nodes.length };
    },
  };
}
