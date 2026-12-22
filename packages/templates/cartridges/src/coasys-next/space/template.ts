import type { TemplateSchema } from '@we/schema-shared';

import { coasysSpace } from '../../coasys/space/template.ts';
import { spaceRoutes } from '../../coasys/space/views.ts';
import { sidebar } from './sidebar.ts';
import { workRoute } from './work.ts';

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
      functions: { ...coasysSpace.meta.requires?.functions, boards: '^0.1' },
    },
    // The lane keeps its id and home, so the views' bars still fold and show it (`layout.setLaneCollapsed('tree', …)`).
    panels: coasysSpace.meta.panels?.map((panel) =>
      panel.id === 'tree' ? { ...panel, node: sidebar, title: 'This space' } : panel,
    ),
  },
  routes: spaceRoutes.map((route) => (route.path === workRoute.path ? workRoute : route)),
};
