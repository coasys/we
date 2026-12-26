/**
 * Horizontal bands, one for each kind of thing, with the lines running between them.
 *
 * A node says which band it is in (`data.band`) and how big it is (`data.width`, `data.height`). The
 * bands stack in the order they are listed, each wrapping onto more rows past `maxWidth`, and each is
 * named by a region behind it — its label and how many things are in it.
 *
 * `anchor` names the band the others are read against. Its nodes with a line to a band above come
 * first and those with a line to a band below come last, so that on a wrapped band a line stops at the
 * nearest row rather than running behind another card; otherwise they keep the order they came in.
 * The nodes of every other band are sorted by where their neighbours in it landed, which is what keeps
 * the lines between two bands from crossing. A node marked `data.placeholder` — a card that stands for
 * "make a new one" — goes last in its band and is not counted.
 *
 * A line between cards of a band that are not side by side is routed through the clear space under the
 * upper one's row, so it does not run behind a card. A line between bands with a wrapped row in its way
 * goes through a gap in that row. A line within a band across more than one row is not routed round.
 *
 * The layout frames itself so that it is never zoomed out past what its cards can be read at; a graph
 * too large for that starts at its top left and is panned through.
 */
import type {
  EdgeSide,
  GraphNode,
  Layout,
  LayoutInput,
  LayoutRegion,
  LayoutResult,
  LayoutRoute,
  Placement,
  Point,
} from '@we/graph-protocol';

export interface BandsLayoutOptions {
  bands?: { id: string; label?: string }[];
  anchor?: string;
  /** How wide a band runs before it wraps — how tall, for columns. */
  maxWidth?: number;
  /**
   * `rows` (the default): the bands one under another. `columns`: side by side, left to right in the
   * order listed, each a column of cards with its caption over it — a panel's map, read across.
   */
  direction?: 'rows' | 'columns';
  /**
   * The least box every node takes, whatever its `data.width` and `data.height` say: for the same
   * graph drawn as marks (a round icon and its name) rather than as the cards those sizes are for. A
   * node drawn bigger than it (a card whose words run long) takes the size it is drawn at, so the
   * cards beside it and the lines past it keep clear of it.
   */
  nodeSize?: { width: number; height: number };
  /** Clear space between bands, where the lines run. 80 unless set. */
  bandGap?: number;
  /** Clear space between the nodes of a band, along it. 40 unless set. */
  gap?: number;
  /**
   * How a band is named. `regions` (the default): a box behind it, captioned with its label and how
   * many things are in it. `heads`: its label alone over it, with no box and no count — a map whose
   * columns are read by where they stand.
   */
  captions?: 'regions' | 'heads';
  /**
   * Each node of a band other than the anchor set level with the anchor nodes it has lines to, rather
   * than packed from the band's start: a flow beside the shapes it moves. Where two would overlap the
   * later moves along; a band that wraps onto more rows is packed as before.
   */
  follow?: boolean;
  /**
   * The least zoom a fit goes to (0.92 unless set): below it the graph starts at its top left and is
   * panned. Lower for marks whose labels keep their size on screen.
   */
  minZoom?: number;
}

/** Clear space between nodes along a row. */
const GAP = 40;
/** Clear space between the rows of one band, where lines run in two lanes. */
const ROW_GAP = 60;
/** How far apart the lines leaving one face of a node are set, where it is wide enough. */
const PORT_GAP = 28;
/** Clear space between bands, where the lines run. */
const BAND_GAP = 80;
/** The room a region's caption takes above it. */
const CAPTION = 28;
/** The least zoom the layout is framed at: 12px text stays at 11px. */
const READABLE_ZOOM = 0.92;
/** How far into the clear space off a row a line turns. */
const TURN = ROW_GAP / 3;
/** Where the first lane of lines within a row runs, off the row's edge, and how far apart the next ones are. */
const LANE_START = 12;
const LANE_STEP = 9;
/** The box of a node that names none. */
const SIZE = { width: 200, height: 64 };
/** Room inside a band's region around its nodes. Its caption sits above the region, in the gap between bands. */
const INSET = 24;

const widthOf = (node: GraphNode) => Number(node.data?.width) || SIZE.width;
const heightOf = (node: GraphNode) => Number(node.data?.height) || SIZE.height;

/** Nodes in rows no wider than `maxWidth`; a node wider than that has a row to itself. */
function wrap(nodes: GraphNode[], maxWidth: number, gap = GAP) {
  const rows: { nodes: GraphNode[]; width: number }[] = [];
  for (const node of nodes) {
    const row = rows.at(-1);
    if (row && row.width + gap + widthOf(node) <= maxWidth) {
      row.nodes.push(node);
      row.width += gap + widthOf(node);
    } else rows.push({ nodes: [node], width: widthOf(node) });
  }
  return rows;
}

/** A placed row: its upper and lower edge, and what each of its cards covers across. */
interface Row {
  top: number;
  bottom: number;
  spans: { left: number; right: number }[];
}

/**
 * The points that take a line from the top row to the bottom one through a gap in each row between, or
 * nothing when no card of those rows lies between its two ends.
 */
function detour(rows: Row[], from: number, to: number): Point[] | undefined {
  const [first, ...rest] = rows;
  const last = rest.pop()!;
  const covered = (row: Row, left: number, right: number) =>
    row.spans.some((span) => span.left <= right && span.right >= left);
  if (!rest.some((row) => covered(row, Math.min(from, to), Math.max(from, to)))) return undefined;
  const past = rest.flatMap((row) => {
    let x = to;
    if (covered(row, x, x)) {
      // The middle of each gap, and just outside either end; the one nearest where the line is going.
      const gaps = [row.spans[0].left - GAP / 2, ...row.spans.map((span) => span.right + GAP / 2)];
      x = gaps.reduce((best, gap) => (Math.abs(gap - to) < Math.abs(best - to) ? gap : best));
    }
    return [
      { x, y: row.top - TURN },
      { x, y: row.bottom + TURN },
    ];
  });
  return [{ x: from, y: first.bottom + TURN }, ...past, { x: to, y: last.top - TURN }];
}

/**
 * Give each line routed through points a point of its own on the faces it leaves and arrives at,
 * set out in the order of where the lines go so that they do not cross on the way off the node.
 */
function spreadEnds(input: LayoutInput, routes: Map<string, LayoutRoute>, positions: Map<string, Placement>) {
  const faces = new Map<string, { node: string; to: string; edge: string; end: 'source' | 'target' }[]>();
  for (const edge of input.edges) {
    const route = routes.get(edge.id);
    if (!route?.through) continue;
    route.shift = { source: 0, target: 0 };
    for (const end of ['source', 'target'] as const) {
      const key = `${edge[end]} ${route[end]}`;
      const to = edge[end === 'source' ? 'target' : 'source'];
      faces.set(key, [...(faces.get(key) ?? []), { node: edge[end], to, edge: edge.id, end }]);
    }
  }
  const widths = new Map(input.nodes.map((node) => [node.id, widthOf(node)]));
  for (const ends of faces.values()) {
    ends.sort((a, b) => positions.get(a.to)!.x - positions.get(b.to)!.x);
    ends.forEach(({ node, edge, end }, index) => {
      const route = routes.get(edge)!;
      const step = Math.min(PORT_GAP, (widths.get(node)! * 0.8) / ends.length);
      const shift = (index - (ends.length - 1) / 2) * step;
      route.shift![end] = shift;
      // The leg off this end runs straight up or down from the point it now has.
      const point = route.through!.at(end === 'source' ? 0 : -1)!;
      point.x += shift;
    });
  }
}

/** The other way round: a face of a node turned with it. */
const TRANSPOSED_FACE: Record<string, EdgeSide> = { n: 'w', s: 'e', w: 'n', e: 's' };

/**
 * Bands as columns: the rows' arithmetic, turned. Every point is mirrored across the diagonal, so the
 * first band is the leftmost column and a band's first card its top one, and each route's faces turn
 * with it. The captions stand over the columns, so the room kept for them moves from the left to the
 * top.
 */
function transpose(result: LayoutResult): LayoutResult {
  const turn = ({ x, y }: Point): Point => ({ x: y, y: x });
  const box = (b: LayoutRegion['bounds']) => ({ minX: b.minY, minY: b.minX, maxX: b.maxY, maxY: b.maxX });
  const positions = new Map<string, Placement>();
  for (const [id, at] of result.positions) positions.set(id, { ...at, ...turn(at) });
  const routes = new Map<string, LayoutRoute>();
  for (const [id, route] of result.routes ?? []) {
    routes.set(id, {
      ...route,
      ...(route.source ? { source: TRANSPOSED_FACE[route.source] } : {}),
      ...(route.target ? { target: TRANSPOSED_FACE[route.target] } : {}),
      ...(route.through ? { through: route.through.map(turn) } : {}),
    });
  }
  const frame = result.frame
    ? (() => {
        const bounds = box(result.frame.bounds);
        return { ...result.frame, bounds: { ...bounds, minX: bounds.minX + CAPTION, minY: bounds.minY - CAPTION } };
      })()
    : undefined;
  return {
    ...result,
    positions,
    routes,
    ...(result.regions ? { regions: result.regions.map((region) => ({ ...region, bounds: box(region.bounds) })) } : {}),
    ...(frame ? { frame } : {}),
  };
}

export function bandsLayout(rawOptions?: Record<string, unknown>): Layout {
  const declared = rawOptions as BandsLayoutOptions | undefined;
  const options = { maxWidth: 1200, ...declared };
  const sized = options.nodeSize;
  const base = rowsLayout(options, 'centre');
  if (options.direction !== 'columns') return sized ? resized(base, sized) : base;
  // On its side, as every card is below.
  // Each column's cards from its top rather than centred down it, so a short column reads from where
  // the captions are.
  const start = rowsLayout(options, 'start');
  const rows = sized ? resized(start, { width: sized.height, height: sized.width }, true) : start;
  return {
    id: 'bands',
    description: 'Bands side by side, one column per kind of thing, each named and counted.',
    init(input: LayoutInput): LayoutResult {
      // Laid out as rows of the same cards on their sides, then turned.
      const nodes = input.nodes.map((node) => ({
        ...node,
        data: { ...node.data, width: heightOf(node), height: widthOf(node) },
      }));
      return transpose(rows.init({ ...input, nodes }));
    },
  };
}

/**
 * Every node given at least the one box, for a layout that reads a node's size from its data; one
 * drawn bigger keeps its drawn size. `turned`: the layout runs on its side, so a drawn width is a height.
 */
function resized(layout: Layout, size: { width: number; height: number }, turned = false): Layout {
  return {
    ...layout,
    init: (input) =>
      layout.init({
        ...input,
        nodes: input.nodes.map((node) => {
          const drawn = input.sizes?.get(node.id);
          const width = Math.max(size.width, (turned ? drawn?.height : drawn?.width) ?? 0);
          const height = Math.max(size.height, (turned ? drawn?.width : drawn?.height) ?? 0);
          return { ...node, data: { ...node.data, width, height } };
        }),
      }),
  };
}

/**
 * The lane each line within a row takes, counted out from the row's edge. A short line runs nearer
 * the row than a long one it lies inside, so the lines nest rather than run along one track; lines
 * whose stretches of the row do not overlap share a lane.
 */
function lanesWithinRows(spans: { id: string; row: number; from: number; to: number }[]): Map<string, number> {
  const lanes = new Map<string, number>();
  const taken = new Map<string, { from: number; to: number }[]>();
  const sorted = [...spans].sort((a, b) => a.to - a.from - (b.to - b.from) || a.from - b.from);
  for (const span of sorted) {
    let lane = 0;
    // Two lines meeting at one card still take different lanes, so they do not run into each other there.
    while ((taken.get(`${span.row} ${lane}`) ?? []).some((other) => other.from <= span.to && other.to >= span.from))
      lane += 1;
    const key = `${span.row} ${lane}`;
    taken.set(key, [...(taken.get(key) ?? []), span]);
    lanes.set(span.id, lane);
  }
  return lanes;
}

/** `align`: each row centred on the middle line, or started from the widest row's left edge. */
function rowsLayout(options: BandsLayoutOptions & { maxWidth: number }, align: 'centre' | 'start'): Layout {
  const bandGap = options.bandGap ?? BAND_GAP;
  const gap = options.gap ?? GAP;
  const heads = options.captions === 'heads';
  // Room inside a band's box, across it. A band named by a head has no box, so none.
  const across = heads ? 0 : INSET;
  return {
    id: 'bands',
    description: 'Horizontal bands, one per kind of thing, each named and counted.',
    init(input: LayoutInput): LayoutResult {
      const declared = options.bands ?? [];
      const bandOf = (node: GraphNode) => String(node.data?.band ?? '');
      // A band nothing declared is drawn after the declared ones rather than losing its nodes.
      const extra = [...new Set(input.nodes.map(bandOf))].filter((id) => !declared.some((band) => band.id === id));
      const bands = [...declared, ...extra.map((id) => ({ id, label: undefined }))];
      const members = new Map(bands.map((band) => [band.id, input.nodes.filter((node) => bandOf(node) === band.id)]));

      const placeholdersLast = (nodes: GraphNode[]) =>
        [...nodes].sort((a, b) => Number(Boolean(a.data?.placeholder)) - Number(Boolean(b.data?.placeholder)));

      const byId = new Map(input.nodes.map((node) => [node.id, node]));
      /** The nodes a line joins this one to. */
      const neighbours = (node: GraphNode): GraphNode[] =>
        input.edges.flatMap((edge) => {
          const other = edge.source === node.id ? edge.target : edge.target === node.id ? edge.source : undefined;
          const found = other === undefined ? undefined : byId.get(other);
          return found ? [found] : [];
        });

      // 0 for an anchor node with a line to a band above, 2 for one with a line only to a band below.
      const order = new Map(bands.map((band, index) => [band.id, index]));
      const anchorAt = order.get(options.anchor ?? '') ?? 0;
      const side = (node: GraphNode): number => {
        const others = neighbours(node).map((other) => order.get(bandOf(other))!);
        if (others.some((at) => at < anchorAt)) return 0;
        return others.some((at) => at > anchorAt) ? 2 : 1;
      };
      const anchored = [...(members.get(options.anchor ?? '') ?? [])].sort((a, b) => side(a) - side(b));

      // Where each anchor node falls along its band, for the other bands to line up under or over.
      const along = new Map<string, number>();
      let x = 0;
      for (const row of wrap(placeholdersLast(anchored), options.maxWidth, gap)) {
        x = -row.width / 2;
        for (const node of row.nodes) {
          along.set(node.id, x + widthOf(node) / 2);
          x += widthOf(node) + gap;
        }
      }
      const pull = (node: GraphNode): number => {
        const near = neighbours(node).flatMap((other) => along.get(other.id) ?? []);
        // A node with no line to the anchor goes after those that have one.
        return near.length ? near.reduce((sum, at) => sum + at, 0) / near.length : Number.MAX_SAFE_INTEGER;
      };

      const rows = bands.map((band) => {
        const nodes = members.get(band.id) ?? [];
        const ordered = band.id === options.anchor ? anchored : [...nodes].sort((a, b) => pull(a) - pull(b));
        return { band, nodes, rows: wrap(placeholdersLast(ordered), options.maxWidth, gap) };
      });
      const widest = Math.max(0, ...rows.flatMap((band) => band.rows.map((row) => row.width)));

      const positions = new Map<string, Placement>();
      const regions: LayoutRegion[] = [];
      /** Every row of every band, top to bottom. */
      const placed: Row[] = [];
      /** Where each node was put: its band, its row among all of them and its place in that row. */
      const slots = new Map<string, { band: number; row: number; at: number }>();
      let top = 0;
      for (const [bandIndex, { band, nodes, rows: lines }] of rows.entries()) {
        if (!nodes.length) continue;
        let y = top + across;
        for (const row of lines) {
          const height = Math.max(...row.nodes.map(heightOf));
          const spans: Row['spans'] = [];
          let left = align === 'start' ? -widest / 2 : -row.width / 2;
          const following = options.follow && band.id !== options.anchor && lines.length === 1;
          for (const [at, node] of row.nodes.entries()) {
            const wanted = following && !node.data?.placeholder ? pull(node) : Number.MAX_SAFE_INTEGER;
            if (wanted !== Number.MAX_SAFE_INTEGER) left = Math.max(left, wanted - widthOf(node) / 2);
            // Tops level, so the cards of a row read as a row whatever each holds.
            positions.set(node.id, { x: left + widthOf(node) / 2, y: y + heightOf(node) / 2 });
            slots.set(node.id, { band: bandIndex, row: placed.length, at });
            spans.push({ left, right: left + widthOf(node) });
            left += widthOf(node) + gap;
          }
          placed.push({ top: y, bottom: y + height, spans });
          y += height + ROW_GAP;
        }
        const bottom = y - ROW_GAP + across;
        const counted = nodes.filter((node) => !node.data?.placeholder).length;
        regions.push({
          id: band.id,
          ...(band.label ? { label: heads ? band.label : `${band.label} ${counted}` } : {}),
          ...(heads ? { caption: 'head' as const } : {}),
          bounds: { minX: -widest / 2 - INSET, minY: top, maxX: widest / 2 + INSET, maxY: bottom },
        });
        top = bottom + bandGap;
      }

      // A node somebody is holding or has placed stays where it is.
      for (const [id, previous] of input.previous ?? []) {
        if (previous.fixed && positions.has(id)) positions.set(id, previous);
      }
      const routes = new Map<string, LayoutRoute>();
      const withinRows = lanesWithinRows(
        input.edges.flatMap((edge) => {
          const source = slots.get(edge.source);
          const target = slots.get(edge.target);
          if (!source || !target || edge.source === edge.target) return [];
          if (source.band !== target.band || source.row !== target.row) return [];
          if (Math.abs(source.at - target.at) === 1) return [];
          return [
            { id: edge.id, row: source.row, from: Math.min(source.at, target.at), to: Math.max(source.at, target.at) },
          ];
        }),
      );
      for (const edge of input.edges) {
        const source = slots.get(edge.source);
        const target = slots.get(edge.target);
        if (!source || !target || edge.source === edge.target) continue;
        const downward = source.row - target.row;
        const ends = [edge.source, edge.target].map((id) => positions.get(id)!.x);
        if (source.band !== target.band) {
          const down = downward < 0;
          const [from, to] = down ? ends : [...ends].reverse();
          const through = detour(
            placed.slice(Math.min(source.row, target.row), Math.max(source.row, target.row) + 1),
            from,
            to,
          );
          routes.set(edge.id, {
            source: down ? 's' : 'n',
            target: down ? 'n' : 's',
            ...(through ? { through: down ? through : through.reverse() } : {}),
          });
          continue;
        }
        // Side by side there is nothing in the way.
        if (!downward && Math.abs(source.at - target.at) === 1) continue;
        // Along the gap under the upper of the two rows. A line between rows takes the gap's far lane; a
        // line within a row one of the near lanes, by how much of the row it spans.
        const under = placed[Math.min(source.row, target.row)].bottom;
        const lane = downward ? under + 2 * TURN : under + LANE_START + (withinRows.get(edge.id) ?? 0) * LANE_STEP;
        routes.set(edge.id, {
          source: downward > 0 ? 'n' : 's',
          target: downward < 0 ? 'n' : 's',
          through: ends.map((x) => ({ x, y: lane })),
        });
      }
      spreadEnds(input, routes, positions);

      const frame = regions.length
        ? {
            bounds: {
              minX: -widest / 2 - INSET,
              minY: -CAPTION,
              maxX: widest / 2 + INSET,
              maxY: regions.at(-1)!.bounds.maxY,
            },
            minZoom: options.minZoom ?? READABLE_ZOOM,
          }
        : undefined;
      return { positions, regions, routes, ...(frame ? { frame } : {}) };
    },
  };
}
