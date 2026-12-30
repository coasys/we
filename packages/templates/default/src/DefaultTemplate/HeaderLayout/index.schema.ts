import type { TemplateSchema } from '@we/schema-shared';
import { VIEWS_MARKER } from '@we/schema-shared';

import { homeRoute } from '../routes/HomeRoute/index.ts';
import { NAV_BAR_HEIGHT, spaceHeader, spaceNavBar } from './SpaceHeader.ts';

export const headerLayout: TemplateSchema = {
  schemaVersion: 2,
  meta: {
    name: 'Default',
    description: 'Welcome screen with datasets and spaces overview',
    icon: 'layout',
    // A header across the top, and the page.
    thumbnail: [
      { x: 8, y: 9, width: 134, height: 14, rx: 4 },
      { x: 8, y: 28, width: 134, height: 63, rx: 4 },
    ],
    requires: {
      operations: { 'core.setSpaceImage': 'we://operations/setSpaceImage' },
      catalogs: { core: '^1' },
      contracts: { navigation: '^0.5', presence: '^0.2', identity: '^0.5', 'space-settings': '^0.6' },
      optionalContracts: { shell: '^0.9' },
    },
  },
  type: 'Column',
  // `minHeight` rather than `height`: fills the viewport when a route is short, and grows with a
  // long one. A fixed 100% clips the box at the fold, so this node's own background stops there.
  props: { bg: 'chrome', minHeight: '100%' },
  children: [{ type: '$routes' }],
  routes: [
    homeRoute,
    {
      // Layout route: all space views live under /space/:spaceId/*. The header is rendered here so
      // it shares the same $nav context as the sub-routes, making ./home, ./globe etc. relative
      // navigation work correctly. No gate: a space this person has not joined, or a dataset that is
      // not a WE space, never reaches this route — the host draws its own gate at the address instead.
      path: '/space/:spaceId',
      children: [
        {
          type: 'Column',
          children: [
            spaceHeader,
            spaceNavBar,
            /*
              The route fills the viewport below the sticky bar, so that once the header
              has scrolled away the section on screen is exactly a screenful.

              The subtrahend comes from the bar itself rather than being restated here. It
              was a literal `70px` against a bar that measures 73 — the button height, its
              padding and the border, none of which this file can see — and a theme raising
              control heights moved the real one without moving this. There is no CSS way
              to say "the viewport minus that sibling", so the bar sets the height and this
              subtracts the same expression.
            */
            {
              type: 'Column',
              props: { width: '100%', height: `calc(100dvh - (${NAV_BAR_HEIGHT}))` },
              children: [{ type: '$routes' }],
            },
          ],
        },
      ],
      /*
        The space's sections go here, whatever they turn out to be.

        This was a written-out list of routes with a nav strip beside it repeating the same names,
        and the two had drifted. Now the marker expands to one route per section from the space's own
        list, and the nav reads that list too — so "what sections does this space have" has one
        answer instead of three. The index redirect comes with the expansion rather than being
        written here: it has to follow the list, or a community that turns off whichever section this
        template happened to name would land on a 404 in their own space.
      */
      routes: [{ path: VIEWS_MARKER }],
    },
  ],
};
