/**
 * A graph read as an outline: each card under the one it came from, along one named relation — the
 * forest's spine — as rows a list can draw, one under the next.
 *
 * Where the forest places a card shared by two parents under the shallower, an outline lists it in
 * full where a reader meets it first, reading down, and as a reference ("also above") everywhere
 * after. A list is read top to bottom, so "first" is the order that answers where to find the card.
 */
import type { GraphEdge, GraphNode, GraphValue } from '@we/graph-protocol';
import { CONTAINMENT_EDGE_TYPES } from '@we/graph-protocol';

export interface OutlineOptions {
  /** The relation that makes a parent, as the forest's `spine`. Absent or empty, every line does. */
  spine?: { field: string; value: GraphValue } | null;
  /** The node field siblings are ordered by, ascending (`data.canvasRank`). Absent, by label. */
  sortBy?: string;
  /**
   * The node fields that hold a card's own box (`data.canvasWidth`, `data.canvasHeight`) — what a
   * reader laying the rows out needs where a card has been resized. Each row carries `width` and
   * `height` when both are positive numbers.
   */
  sizeFrom?: { width: string; height: string };
}

export interface OutlineRow {
  /** The node's id. */
  id: string;
  label: string;
  type: string;
  /** How many levels in: 0 for a card nothing led to. */
  depth: number;
  /** Listed in full further up: this row only says that it is here too. */
  ref: boolean;
  /** How many rows are listed under it. */
  children: number;
  /** The rows it is listed under, outermost first: what folding any of them hides. */
  within: string[];
  /** The card's own box, where `sizeFrom` named fields that hold one. */
  width?: number;
  height?: number;
}

const field = (item: GraphNode | GraphEdge, name: string): GraphValue | undefined => {
  if (name.startsWith('data.')) return item.data?.[name.slice(5)];
  const value = (item as unknown as Record<string, unknown>)[name];
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : undefined;
};

export function outlineOf(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  options: OutlineOptions = {},
): OutlineRow[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const spine = options.spine?.field && options.spine.value !== '' ? options.spine : undefined;
  const containment = new Set<string>(CONTAINMENT_EDGE_TYPES);
  const childrenOf = new Map<string, string[]>();
  const hasParent = new Set<string>();
  for (const edge of edges) {
    if (!byId.has(edge.source) || !byId.has(edge.target) || edge.source === edge.target) continue;
    if (spine && field(edge, spine.field) !== spine.value && !containment.has(edge.type)) continue;
    const list = childrenOf.get(edge.source) ?? [];
    if (!list.includes(edge.target)) list.push(edge.target);
    childrenOf.set(edge.source, list);
    hasParent.add(edge.target);
  }

  const sortKey = (id: string): GraphValue | undefined => {
    const node = byId.get(id)!;
    return options.sortBy ? field(node, options.sortBy) : node.label;
  };
  const order = (ids: string[]) =>
    [...ids].sort((a, b) => {
      const x = sortKey(a);
      const y = sortKey(b);
      if (x === y || x === undefined || y === undefined) return x === undefined && y !== undefined ? 1 : 0;
      return typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
    });

  const rows: OutlineRow[] = [];
  const listed = new Set<string>();
  const walk = (id: string, within: string[]) => {
    const node = byId.get(id)!;
    const row: OutlineRow = {
      id,
      label: node.label ?? '',
      type: node.type,
      depth: within.length,
      ref: listed.has(id),
      children: 0,
      within,
    };
    const width = options.sizeFrom ? field(node, options.sizeFrom.width) : undefined;
    const height = options.sizeFrom ? field(node, options.sizeFrom.height) : undefined;
    if (typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0) {
      row.width = width;
      row.height = height;
    }
    rows.push(row);
    if (row.ref) return;
    listed.add(id);
    const before = rows.length;
    for (const child of order(childrenOf.get(id) ?? [])) walk(child, [...within, id]);
    row.children = rows.length - before;
  };
  // Roots first, then whatever only a loop reaches, opened where the order meets it.
  for (const id of order(nodes.map((node) => node.id).filter((id) => !hasParent.has(id)))) walk(id, []);
  for (const id of order(nodes.map((node) => node.id))) if (!listed.has(id)) walk(id, []);
  return rows;
}
