import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { coasysSpace } from '../../coasys/space/template.ts';
import { spaceRoutes } from '../../coasys/space/views.ts';
import { callNextPage } from './call.ts';
import { feedRoute } from './feed.ts';
import { sidebar } from './sidebar.ts';
import { workRoute } from './work.ts';

/** The tree lane's `$panels`, wherever it sits in the frame, at 272px. */
function narrowSidebarLane(node: SchemaNode): SchemaNode {
  if (node.type === '$panels' && node.props?.lane === 'tree')
    return { ...node, props: { ...node.props, width: '272px' } };
  return Array.isArray(node.children)
    ? {
        ...node,
        children: node.children.map((child) =>
          typeof child === 'object' && child && 'type' in child ? narrowSidebarLane(child as SchemaNode) : child,
        ),
      }
    : node;
}

/**
 * The Coasys space, redesigned: the same space as `coasysSpace` — the view beside the sidebar, the
 * inspector and WE's space panel taking turns on the right, every page and the call's — with the
 * sidebar the redesign drew and a flow's page that is its board.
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
      contracts: { ...coasysSpace.meta.requires?.contracts, presence: '^0.2' },
      // `calendar` for the Feed's days: where one begins, and whether a line is today's.
      functions: { ...coasysSpace.meta.requires?.functions, boards: '^0.1', calendar: '^0.3' },
    },
    // A call's page as the redesign draws it.
    recordViews: { ...coasysSpace.meta.recordViews, 'CollectionBlock:call': callNextPage },
    // The lane keeps its id and home, so the views' bars still fold and show it (`layout.setLaneCollapsed('tree', …)`).
    panels: coasysSpace.meta.panels?.map((panel) =>
      panel.id === 'tree' ? { ...panel, node: sidebar, title: 'This space' } : panel,
    ),
  },
  // The redesign's own Feed and Work, in place of the old template's.
  routes: spaceRoutes.map((route) =>
    route.path === workRoute.path ? workRoute : route.path === feedRoute.path ? feedRoute : route,
  ),
  // The sidebar lane at the redesign's 272px, where the old tree took 280.
  children: coasysSpace.children?.map(narrowSidebarLane),
};
