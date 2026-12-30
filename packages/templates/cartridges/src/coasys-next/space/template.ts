import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { CLOSE_INSPECTOR, INSPECTOR_PANEL } from '../../coasys/space/paths.ts';
import { coasysSpace } from '../../coasys/space/template.ts';
import { spaceRoutes } from '../../coasys/space/views.ts';
import { callNextPage } from './call.ts';
import { canvasRoute } from './canvas.ts';
import { feedRoute } from './feed.ts';
import { RECORD_INSPECTED, recordInspector } from './recordInspector.ts';
import { sidebar } from './sidebar.ts';
import { workRoute } from './work.ts';

/** The redesign's lane widths: the sidebar at 272px, where the old tree took 280, and the inspector at 400, where it took 340. */
const LANE_WIDTHS: Record<string, string> = { tree: '272px', inspector: '400px' };

/** The lanes' `$panels`, wherever they sit in the frame, at the redesign's widths. */
function sizeLanes(node: SchemaNode): SchemaNode {
  const lane = node.props?.lane;
  const width = node.type === '$panels' && typeof lane === 'string' ? LANE_WIDTHS[lane] : undefined;
  if (width) return { ...node, props: { ...node.props, width } };
  return Array.isArray(node.children)
    ? {
        ...node,
        children: node.children.map((child) =>
          typeof child === 'object' && child && 'type' in child ? sizeLanes(child) : child,
        ),
      }
    : node;
}

/**
 * The inspector's lane, looking into any record with the redesign's one inspector, and into a line
 * between two cards, or nothing chosen, as before.
 */
function withRecordInspector(node: SchemaNode): SchemaNode {
  return {
    ...node,
    children: [
      {
        type: '$if',
        props: {
          condition: { $: RECORD_INSPECTED },
          then: recordInspector(CLOSE_INSPECTOR),
          else: { type: 'Column', props: { width: '100%', flex: '1', minHeight: '0' }, children: node.children },
        },
      },
    ],
  };
}

/**
 * The Coasys space, redesigned: the same space as `coasysSpace` — the view beside the sidebar, the
 * inspector and WE's space panel taking turns on the right, every page and the call's — with the
 * sidebar the redesign drew, a flow's page that is its board, and the canvas as the redesign draws it.
 *
 * Built from the old template rather than beside it, so the two Coasys apps draw a space's pages the
 * same way and differ where the redesign does: the left lane, and Work.
 */
export const coasysNextSpace: TemplateSchema & { id: string } = {
  ...coasysSpace,
  id: 'coasys-next-space',
  meta: {
    ...coasysSpace.meta,
    description: 'A space as its conversation, its calls, its canvas and the work going through its flows.',
    icon: 'chats-circle',
    /*
      What the redesign reads that the old template did not: who is here now, for the sidebar's card,
      and the boards catalog (`arrangedBoard`), for Work's flow boards.
    */
    requires: {
      ...coasysSpace.meta.requires,
      // `we://app/apps` for opening the Library, which closes the app open over the space first.
      contracts: { ...coasysSpace.meta.requires?.contracts, presence: '^0.2', 'we://app/apps': '^0.1' },
      // `calendar` for the Feed's days: where one begins, and whether a line is today's.
      functions: { ...coasysSpace.meta.requires?.functions, boards: '^0.1', calendar: '^0.3' },
    },
    // It fills the window, and its views scroll inside themselves: no room kept for a page scrollbar.
    scrollsWithin: true,
    /*
      The parts it offers new views for. It reuses the old template's pages, so it carries their slots too
      (channels, calls, people, Social DNA, flows), which it does not lead anybody to: those stay drawn but
      are not offered. The main page, where Views' rows open, comes first, under the name it has here.
    */
    viewSlots: [{ id: 'plan', label: 'Main view' }, { id: 'canvas' }, { id: 'inspector' }, { id: 'person' }],
    // A call's page as the redesign draws it.
    recordViews: { ...coasysSpace.meta.recordViews, 'CollectionBlock:call': callNextPage },
    // The lane keeps its id and home, so the views' bars still fold and show it (`layout.setLaneCollapsed('tree', …)`).
    panels: coasysSpace.meta.panels?.map((panel) =>
      panel.id === 'tree'
        ? { ...panel, node: sidebar, title: 'This space' }
        : panel.id === INSPECTOR_PANEL && panel.node
          ? { ...panel, node: withRecordInspector(panel.node) }
          : panel,
    ),
  },
  // The redesign's own Feed, Work and canvas, in place of the old template's.
  routes: spaceRoutes.map(
    (route) => [workRoute, feedRoute, canvasRoute].find((own) => own.path === route.path) ?? route,
  ),
  // The lanes at the redesign's widths.
  children: coasysSpace.children?.map((child) =>
    typeof child === 'object' && child && 'type' in child ? sizeLanes(child) : child,
  ),
};
