import type { TemplateSchema } from '@we/schema-shared';
import { VIEWS_MARKER } from '@we/schema-shared';

import { homeRoute } from '../routes/HomeRoute/index.ts';
import { spaceSidebar } from './SpaceSidebar.ts';

export const sidebarLayout: TemplateSchema = {
  schemaVersion: 2,
  meta: {
    name: 'Default',
    description: 'Welcome screen with datasets and spaces overview',
    icon: 'layout',
    // A sidebar, a header and the page.
    thumbnail: [
      { x: 8, y: 9, width: 26, height: 82, rx: 4 },
      { x: 39, y: 9, width: 103, height: 14, rx: 4 },
      { x: 39, y: 28, width: 103, height: 63, rx: 4 },
    ],
    requires: {
      operations: { 'core.setSpaceImage': 'we://operations/setSpaceImage' },
      catalogs: { core: '^1' },
      contracts: { navigation: '^0.5', 'space-settings': '^0.6' },
      optionalContracts: { shell: '^0.7' },
    },
  },
  type: 'Row',
  // `minHeight` rather than `height`: a fixed viewport height clips the box at the fold, so a long
  // route scrolls past whatever this node paints. The scroll container behind it carries the space
  // theme's background, so nothing shows through either way — but the template's own is right too.
  props: { minHeight: '100dvh' },
  children: [{ type: '$routes' }],
  routes: [
    homeRoute,
    {
      path: '/space/:spaceId',
      /*
        No gate here. A space this person has not joined, or a dataset that is not a WE space, never
        reaches this route: the host draws its own gate at the address instead, and mounts no space
        template until the space can be drawn.
      */
      children: [
        {
          type: 'Row',
          props: { flex: '1', height: '100%' },
          children: [spaceSidebar, { type: '$routes' }],
        },
      ],
      // The space's sections — the same marker the header layout uses, expanding to the same list.
      // Two layouts of one template previously disagreed about what a space contains; they cannot
      // now, because neither of them says.
      routes: [{ path: VIEWS_MARKER }],
    },
  ],
};
