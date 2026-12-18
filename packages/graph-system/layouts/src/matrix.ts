/**
 * Rows and columns read off the data: each node in the cell its two fields name.
 *
 * For a graph whose positions are already decided by what the nodes are — a week and a weekday, a
 * stage and a team, a quarter and a project — where the lines between them are the point and their
 * places are not up for negotiation. A force or tree layout would move the nodes to shorten the lines;
 * this keeps them where they belong and lets the lines run across.
 *
 * Each row is a band: a region behind it, named by its label, alternately shaded by the renderer's
 * region style. Column labels are regions too — a strip above the first row — so the grid is legible
 * without a single axis being drawn. Several nodes in one cell stack downwards in it, the row growing
 * to hold them.
 */
import type { GraphNode, Layout, LayoutInput, LayoutRegion, LayoutResult, Placement } from '@we/graph-protocol';

export interface MatrixAxis {
  /** Dotted path of the field whose value is the row or column: `data.week`. A number or a label. */
  field: string;
  /** The values in order, with what each is called. Absent: the distinct values, sorted. */
  labels?: string[];
  /** Room each row or column takes, in world units. */
  size?: number;
}

export interface MatrixLayoutOptions {
  rows: MatrixAxis;
  columns: MatrixAxis;
  /** Room left of the first column for the row labels. */
  gutter?: number;
  /** Clear space between nodes stacked in one cell. */
  gap?: number;
  /**
   * `start` lines each node's left edge up with its column's left edge (using its drawn width) rather
   * than centring it, so labels read down a column.
   */
  align?: 'centre' | 'start';
}

function readPath(node: GraphNode, path: string): unknown {
  let at: unknown = node;
  for (const key of path.split('.'))
    at = at && typeof at === 'object' ? (at as Record<string, unknown>)[key] : undefined;
  return at;
}

/** Which slot a value falls in: its index among the labels, a number used as an index, or its sorted place. */
function slotsOf(nodes: GraphNode[], axis: MatrixAxis): { slot: (node: GraphNode) => number; count: number } {
  const values = nodes.map((node) => readPath(node, axis.field));
  if (axis.labels) {
    const count = axis.labels.length;
    return {
      count,
      slot: (node) => {
        const value = readPath(node, axis.field);
        const named = axis.labels!.indexOf(String(value));
        return named >= 0 ? named : Math.min(count - 1, Math.max(0, Number(value) || 0));
      },
    };
  }
  const distinct = [...new Set(values.map(String))].sort((a, b) =>
    Number.isNaN(Number(a)) || Number.isNaN(Number(b)) ? a.localeCompare(b) : Number(a) - Number(b),
  );
  return { count: distinct.length, slot: (node) => distinct.indexOf(String(readPath(node, axis.field))) };
}

export function matrixLayout(rawOptions?: Record<string, unknown>): Layout {
  const options = rawOptions as unknown as MatrixLayoutOptions;
  return {
    id: 'matrix',
    description: 'Each node in the row and column two of its fields name, with the rows drawn as named bands.',
    init(input: LayoutInput): LayoutResult {
      const positions = new Map<string, Placement>();
      if (!options?.rows?.field || !options?.columns?.field) {
        return { positions, warnings: ['matrix needs `rows.field` and `columns.field`'] };
      }
      const rows = slotsOf(input.nodes, options.rows);
      const columns = slotsOf(input.nodes, options.columns);
      const columnWidth = options.columns.size ?? 120;
      const gutter = options.gutter ?? 100;
      const gap = options.gap ?? 10;
      const heightOf = (node: GraphNode) => input.sizes?.get(node.id)?.height ?? 24;
      const widthOf = (node: GraphNode) => input.sizes?.get(node.id)?.width ?? 0;

      // Stack each cell's nodes, then size each row to its fullest cell.
      const cells = new Map<string, GraphNode[]>();
      for (const node of input.nodes) {
        const key = `${rows.slot(node)}:${columns.slot(node)}`;
        cells.set(key, [...(cells.get(key) ?? []), node]);
      }
      const rowHeight = Array.from({ length: rows.count }, (_, row) => {
        let tallest = options.rows.size ?? 56;
        for (let column = 0; column < columns.count; column += 1) {
          const stack = cells.get(`${row}:${column}`) ?? [];
          const height =
            stack.reduce((sum, node) => sum + heightOf(node), 0) + gap * Math.max(0, stack.length - 1) + 24;
          tallest = Math.max(tallest, height);
        }
        return tallest;
      });
      const rowTop: number[] = [];
      let top = 28;
      for (const height of rowHeight) {
        rowTop.push(top);
        top += height + 8;
      }

      for (const [key, stack] of cells) {
        const [row, column] = key.split(':').map(Number) as [number, number];
        if (row < 0 || column < 0) continue;
        const total = stack.reduce((sum, node) => sum + heightOf(node), 0) + gap * (stack.length - 1);
        let y = rowTop[row] + (rowHeight[row] - total) / 2;
        for (const node of stack) {
          const left = gutter + column * columnWidth;
          const x = options.align === 'start' ? left + 8 + widthOf(node) / 2 : left + columnWidth / 2;
          positions.set(node.id, { x, y: y + heightOf(node) / 2 });
          y += heightOf(node) + gap;
        }
      }

      const regions: LayoutRegion[] = [];
      const right = gutter + columns.count * columnWidth;
      rowHeight.forEach((height, row) => {
        regions.push({
          id: `row:${row}`,
          caption: 'inside',
          ...(options.rows.labels?.[row] !== undefined ? { label: options.rows.labels[row] } : {}),
          bounds: { minX: 0, minY: rowTop[row], maxX: right, maxY: rowTop[row] + height },
        });
      });
      if (options.columns.labels) {
        options.columns.labels.forEach((label, column) => {
          const left = gutter + column * columnWidth;
          regions.push({
            id: `column:${column}`,
            label,
            bounds: { minX: left, minY: 26, maxX: left + columnWidth, maxY: 27 },
          });
        });
      }
      return { positions: keepPinned(positions, input), regions };
    },
  };
}

function keepPinned(positions: Map<string, Placement>, input: LayoutInput): Map<string, Placement> {
  for (const [id, at] of input.previous ?? []) if (at.fixed) positions.set(id, at);
  return positions;
}
