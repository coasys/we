/**
 * A compact tree: the last rank stacked downwards under its parent instead of spread across.
 *
 * An organisation chart with many roles at the bottom rank, laid out as a plain tidy tree, is as wide
 * as its bottom rank is long — a dozen boxes side by side for two circles — and is shrunk to fit until
 * nothing on it can be read. Charts drawn by hand stack each parent's leaves in a short column under
 * it, which keeps the tree about as wide as its middle rank. `stack: 'leaves'` does that: a parent
 * whose children are all leaves is laid out with them as one taller box, and the leaves are then hung
 * beneath it, each a little indented, in their order.
 *
 * Wraps a downward layout (the forest), so the tree it stacks is still that layout's tree: the order of
 * siblings, the components side by side, the unattached zone.
 */
import type { Layout, LayoutInput, LayoutResult, Placement } from '@we/graph-protocol';

export function stacked(make: (options?: Record<string, unknown>) => Layout, id: string) {
  return (rawOptions?: Record<string, unknown>): Layout => {
    const { stack, ...rest } = (rawOptions ?? {}) as { stack?: 'leaves' } & Record<string, unknown>;
    if (stack !== 'leaves') return make(rest);
    const card = (rest.card as { width: number; height: number } | undefined) ?? { width: 160, height: 120 };
    let inner: Layout | undefined;
    return {
      id,
      description: 'A tidy forest with each parent of leaves holding them in a column beneath it.',
      init(input: LayoutInput): LayoutResult {
        const childrenOf = new Map<string, string[]>();
        for (const edge of input.edges)
          childrenOf.set(edge.source, [...(childrenOf.get(edge.source) ?? []), edge.target]);
        const isLeaf = (node: string) => !childrenOf.get(node)?.length;
        // A parent holds its leaves when every child it has is one.
        const held = new Map<string, string[]>();
        for (const [parent, kids] of childrenOf) if (kids.every(isLeaf)) held.set(parent, kids);
        const hung = new Set([...held.values()].flat());
        const deepest = Math.max(0, ...[...held.values()].map((kids) => kids.length));
        const pitch = card.height + 8;
        inner = make({ ...rest, card: { width: card.width, height: card.height + deepest * pitch } });
        const result = inner.init({
          ...input,
          nodes: input.nodes.filter((node) => !hung.has(node.id)),
          edges: input.edges.filter((edge) => !hung.has(edge.target)),
        });
        // Each box was given the height of the tallest column; a parent goes to the top of it, and its
        // leaves hang below, indented, one card apart. Nodes with no column are lifted to match.
        const lift = (deepest * pitch) / 2;
        const positions = new Map<string, Placement>();
        for (const [nodeId, at] of result.positions) positions.set(nodeId, { ...at, y: at.y - lift });
        for (const [parent, kids] of held) {
          const at = positions.get(parent);
          if (!at) continue;
          kids.forEach((kid, index) => {
            const width = input.sizes?.get(kid)?.width ?? card.width;
            const parentWidth = input.sizes?.get(parent)?.width ?? card.width;
            positions.set(kid, { x: at.x - parentWidth / 2 + 12 + width / 2, y: at.y + (index + 1) * pitch });
          });
        }
        return { ...result, positions };
      },
      stop: () => inner?.stop?.(),
    };
  };
}
