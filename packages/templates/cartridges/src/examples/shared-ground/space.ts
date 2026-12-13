/**
 * Shared Ground's space template: no chrome of its own. Each page draws its own rail, because the
 * rail is part of the reading (it follows the reader through the page), not a frame around it.
 */
import type { TemplateSchema } from '@we/schema-shared';
import { VIEWS_MARKER } from '@we/schema-shared';

export const sharedGroundSpace: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'shared-ground',
  meta: {
    name: 'Shared Ground',
    description: 'A declaration: principles over living drawings, a sign-on form and its signatories',
    icon: 'scroll',
    requires: { catalogs: { core: '^1' }, contracts: { navigation: '^0.5', 'view-state': '^0.2' } },
  },
  type: 'Column',
  props: { bg: 'page', minHeight: '100%', width: '100%' },
  children: [{ type: '$routes' }],
  routes: [
    {
      path: '/space/:spaceId',
      children: [
        {
          type: '$if',
          props: {
            condition: { $: 'currentDataset' },
            then: { type: 'Column', props: { width: '100%', minHeight: '100%' }, children: [{ type: '$routes' }] },
          },
        },
      ],
      routes: [{ path: VIEWS_MARKER }],
    },
  ],
};
