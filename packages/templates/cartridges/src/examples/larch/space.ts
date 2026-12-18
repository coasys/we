/** Larch House's chrome: the enamel number, the pages and you. */
import { type TemplateSchema, VIEWS_MARKER } from '@we/schema-shared';

import { $, avatar, button, col, each, invoke, ME, row, when } from '../everyday/ui.ts';
import { plate } from './blocks.ts';

const HERE = 'navigation.templateSegments[0] == page.segment';

const bar = row(
  { width: '100%', flex: '0 0 auto', bg: 'page' },
  row(
    {
      width: '100%',
      maxWidth: '1240px',
      mx: 'auto',
      height: '68px',
      px: '16px',
      gap: '12px',
      ay: 'center',
      mdUpProps: { px: '40px', gap: '26px' },
    },
    plate(),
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
            height: '36px',
            fontSize: '15px',
            fontWeight: 'semibold',
            bg: $(`${HERE} ? 'surface-sunken' : 'transparent'`),
            color: $(`${HERE} ? 'text' : 'text-muted'`),
          },
        }),
      ),
    ),
    avatar(ME, '32px'),
  ),
);

export const larchSpace: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'larch',
  meta: {
    name: 'Larch House',
    description: 'A house that decides together.',
    icon: 'buildings',
    // The bar, the house, and the question beside it.
    thumbnail: [
      { x: 8, y: 9, width: 134, height: 12, rx: 4 },
      { x: 8, y: 26, width: 62, height: 65, rx: 4 },
      { x: 76, y: 26, width: 66, height: 14, rx: 4 },
      { x: 76, y: 45, width: 66, height: 10, rx: 4 },
      { x: 76, y: 60, width: 40, height: 10, rx: 4 },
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
