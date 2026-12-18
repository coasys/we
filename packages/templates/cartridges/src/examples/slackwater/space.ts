/** Slackwater's chrome: the name, the pages and you, on one line over the sea. */
import { type TemplateSchema, VIEWS_MARKER } from '@we/schema-shared';

import { $, avatar, button, col, display, each, invoke, ME, row, when } from '../everyday/ui.ts';

const HERE = 'navigation.templateSegments[0] == page.segment';

const bar = row(
  {
    width: '100%',
    flex: '0 0 auto',
    height: '64px',
    px: '16px',
    gap: '14px',
    ay: 'center',
    bg: 'page',
    mdUpProps: { px: '40px', gap: '28px' },
  },
  display('18px', { flex: '0 0 auto', whiteSpace: 'nowrap' }, $('spaceSettings.currentSpace.name')),
  row(
    { gap: '4px', flex: '1', minWidth: '0', overflowX: 'auto', scrollbarWidth: 'none' },
    each(
      'navigation.viewNav',
      'page',
      button('', invoke('navigation.navigate', $('`~/${page.segment}`')), {
        variant: 'ghost',
        props: {
          text: $('page.label'),
          flex: '0 0 auto',
          px: '12px',
          height: '40px',
          fontSize: '15px',
          fontWeight: 'semibold',
          color: $(`${HERE} ? 'text' : 'text-muted'`),
          borderBottom: $(`${HERE} ? '3px solid accent' : '3px solid transparent'`),
        },
      }),
    ),
  ),
  avatar(ME, '32px'),
);

export const slackwaterSpace: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'slackwater',
  meta: {
    name: 'Slackwater',
    description: 'A festival on an island, timed by its tide.',
    icon: 'waves',
    // The line over the sea, the tide, and two columns.
    thumbnail: [
      { x: 8, y: 9, width: 134, height: 12, rx: 4 },
      { x: 8, y: 26, width: 134, height: 22, rx: 4 },
      { x: 8, y: 53, width: 64, height: 38, rx: 4 },
      { x: 78, y: 53, width: 64, height: 38, rx: 4 },
    ],
    requires: {
      catalogs: { core: '^1' },
      contracts: { navigation: '^0.5', identity: '^0.5', 'space-settings': '^0.6' },
    },
  },
  type: 'Column',
  props: { bg: 'page', width: '100%', height: '100%' },
  children: [{ type: '$routes' }],
  routes: [
    {
      path: '/space/:spaceId',
      children: [
        when(
          'currentDataset',
          col(
            { width: '100%', height: '100%', minHeight: '0' },
            bar,
            col({ flex: '1', minHeight: '0', width: '100%', overflowY: 'auto' }, { type: '$routes' }),
          ),
        ),
      ],
      routes: [{ path: VIEWS_MARKER }],
    },
  ],
};
