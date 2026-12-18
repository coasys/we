/** Everyday's chrome: one bar across the top with the space's mark, its name and its pages. */
import type { TemplateSchema } from '@we/schema-shared';
import { VIEWS_MARKER } from '@we/schema-shared';

import { $, avatar, button, col, display, each, invoke, ME, patch, row, when } from './ui.ts';

const SPACE = 'spaceSettings.currentSpace';
const HERE = 'navigation.templateSegments[0] == page.segment';

const bar = row(
  { width: '100%', flex: '0 0 auto', bg: 'page', borderBottom: '1px solid border' },
  row(
    {
      width: '100%',
      maxWidth: '1180px',
      mx: 'auto',
      height: '64px',
      px: '16px',
      gap: '14px',
      ay: 'center',
      mdUpProps: { px: '32px', gap: '28px' },
    },
    row(
      { gap: '10px', ay: 'center', flex: '0 0 auto' },
      col(
        {
          width: '28px',
          height: '28px',
          r: 'min(var(--we-theme-control-radius, var(--we-radius-400)), 8px)',
          overflow: 'hidden',
        },
        when(
          `${SPACE}.avatar`,
          {
            type: 'we-image',
            props: { src: $(`${SPACE}.avatar`), alt: '', fit: 'cover', width: '100%', height: '100%' },
          },
          patch(`${SPACE}.name`, { width: '100%', height: '100%' }),
        ),
      ),
      display(
        '20px',
        { letterSpacing: '-0.02em', whiteSpace: 'nowrap', display: 'none', mdUpProps: { display: 'block' } },
        $(`${SPACE}.name`),
      ),
    ),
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
            fontWeight: 'medium',
            bg: $(`${HERE} ? 'surface-sunken' : 'transparent'`),
            color: $(`${HERE} ? 'text' : 'text-muted'`),
          },
        }),
      ),
    ),
    avatar(ME, '32px'),
  ),
);

export const everydaySpace: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'everyday',
  meta: {
    name: 'Everyday',
    description: 'A hub for a group that runs something together.',
    icon: 'house-line',
    // One bar across the top, cards, and a wide row.
    thumbnail: [
      { x: 8, y: 9, width: 134, height: 14, rx: 4 },
      { x: 8, y: 29, width: 42, height: 28, rx: 4 },
      { x: 54, y: 29, width: 42, height: 28, rx: 4 },
      { x: 100, y: 29, width: 42, height: 28, rx: 4 },
      { x: 8, y: 61, width: 134, height: 30, rx: 4 },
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
            col(
              { flex: '1', minHeight: '0', width: '100%', overflowY: 'auto', scrollbarGutter: 'stable' },
              { type: '$routes' },
            ),
          ),
        ),
      ],
      routes: [{ path: VIEWS_MARKER }],
    },
  ],
};
