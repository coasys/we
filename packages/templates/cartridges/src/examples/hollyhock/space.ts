/**
 * Hollyhock's chrome: the space's own sidebar — its banner and crest, who is here, the pages, the
 * channels and the conversations — and the page beside it. On a phone the sidebar goes and a tab
 * bar along the bottom takes its place.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';
import { VIEWS_MARKER } from '@we/schema-shared';

import { bannerSvg, CREST_SVG } from './art.ts';
import { $, avatar, col, each, go, icon, PEOPLE_QUERIES, press, profile, row, t, when } from './ui.ts';

/** The pages in the nav: every view but the profile, which is reached from a face. */
const PAGES = "navigation.viewNav.filter(v, v.segment != 'profile')";
const HERE = (segment: string) => `navigation.templateSegments[0] == ${segment}`;
const UNREAD_NOTICES = 'count(local.notices.filter(n, !n.read && n.recipient in identity.ownDids))';

/** One line of the sidebar: an icon or a mark, a label, and what is waiting there. */
function navItem(opts: {
  onClick: unknown;
  current: string;
  lead: SchemaNode;
  label: SchemaNode;
  trail?: SchemaNode;
  small?: boolean;
}): SchemaNode {
  return press(
    opts.onClick,
    {
      width: '100%',
      gap: opts.small ? '200' : '300',
      minHeight: opts.small ? '32px' : '38px',
      px: '300',
      r: '400',
      bg: $(`${opts.current} ? 'surface' : 'transparent'`),
      border: $(`${opts.current} ? '1px solid border' : '1px solid transparent'`),
      shadow: $(`${opts.current} ? 'sm' : 'none'`),
      hoverProps: { bg: $(`${opts.current} ? 'surface' : 'item-hover'`) },
      activeProps: { bg: 'surface-active' },
    },
    [
      opts.lead,
      col({ flex: '1', minWidth: '0', ax: 'start', ay: 'center' }, opts.label),
      ...(opts.trail ? [opts.trail] : []),
    ],
  );
}

/** A count in a dark pill (the mock's unread count) or the signal colour (something for me). */
const countPill = (count: string, signal = false): SchemaNode =>
  when(
    `${count} > 0`,
    row(
      {
        minWidth: '20px',
        height: '20px',
        px: '6px',
        r: 'pill',
        ax: 'center',
        ay: 'center',
        bg: signal ? 'warning' : 'surface-inverse',
      },
      t({ fontSize: '11px', fontWeight: 'bold', color: signal ? 'on-warning' : 'on-inverse' }, $(count)),
    ),
  );

const overline = (label: string): SchemaNode =>
  t({ variant: 'overline', fontSize: '100', color: 'text-faint', px: '300', pt: '500', pb: '200' }, label);

const sidebar: SchemaNode = col(
  {
    width: '268px',
    flex: '0 0 auto',
    height: '100%',
    bg: 'chrome',
    borderRight: '1px solid border',
    overflowY: 'auto',
    scrollbarWidth: 'none',
    px: '300',
    pt: '300',
    pb: '400',
    display: 'none',
    mdUpProps: { display: 'flex' },
  },
  // The banner, and the crest overlapping it.
  col(
    { height: '76px', r: '500', overflow: 'hidden', flex: '0 0 auto' },
    { type: 'we-html', props: { content: bannerSvg(3), width: '100%', height: '100%' } },
  ),
  row(
    { ax: 'between', ay: 'end', mt: '-26px', px: '200' },
    col(
      { width: '52px', height: '52px', r: '500', overflow: 'hidden', border: '3px solid chrome', flex: '0 0 auto' },
      { type: 'we-html', props: { content: CREST_SVG, width: '100%', height: '100%' } },
    ),
    icon('caret-down', { size: 'sm', color: 'text-muted' }),
  ),
  col(
    { px: '200', pt: '200', gap: '100' },
    t(
      { variant: 'heading-sm', fontSize: '500', letterSpacing: 'tight', lineHeight: 'tight' },
      $('spaceSettings.currentSpace.name'),
    ),
    row(
      { gap: '6px', ay: 'center' },
      row({ width: '7px', height: '7px', r: 'full', bg: 'success' }),
      t(
        { fontSize: '100', color: 'text-muted' },
        $('`${count(presence.online) + 1} here now · ${count(identity.memberDids)} members`'),
      ),
    ),
  ),
  // Search.
  row(
    {
      mt: '400',
      mb: '300',
      gap: '200',
      height: '38px',
      px: '300',
      r: '400',
      bg: 'surface',
      border: '1px solid border',
      ay: 'center',
      hoverProps: { borderColor: 'border-hover' },
    },
    icon('magnifying-glass', { size: 'xs', color: 'text-faint' }),
    t({ fontSize: '200', color: 'text-faint', flex: '1' }, 'Search the commons'),
    row(
      { px: '6px', height: '20px', ay: 'center', r: '200', border: '1px solid border' },
      t({ fontSize: '11px', color: 'text-faint' }, '⌘K'),
    ),
  ),
  // The pages.
  col(
    { gap: '2px' },
    each(
      PAGES,
      'page',
      navItem({
        onClick: go($('`~/${page.segment}`')),
        current: HERE('page.segment'),
        lead: icon($('page.icon'), { size: 'sm', color: $(`${HERE('page.segment')} ? 'accent-text' : 'text-muted'`) }),
        label: t(
          {
            fontSize: '200',
            fontWeight: $(`${HERE('page.segment')} ? 'semibold' : 'medium'`),
            color: $(`${HERE('page.segment')} ? 'text' : 'text-muted'`),
          },
          $('page.label'),
        ),
        trail: when("page.segment == 'notifications'", countPill(UNREAD_NOTICES, true)),
      }),
    ),
  ),
  // The channels.
  overline('Channels'),
  each(
    'local.channels',
    'channel',
    navItem({
      small: true,
      onClick: go('~/chat', '{ id: channel.id }'),
      current: `${HERE("'chat'")} && navigation.params.id == channel.id`,
      lead: t({ width: '18px', textAlign: 'center', color: 'text-faint', fontSize: '300' }, '#'),
      label: t({ fontSize: '300', color: 'text-muted', truncate: true }, $('channel.title')),
    }),
  ),
  // The conversations.
  overline('Direct'),
  each(
    'local.dms',
    'dm',
    navItem({
      small: true,
      onClick: go('~/chat', '{ id: dm.id }'),
      current: `${HERE("'chat'")} && navigation.params.id == dm.id`,
      lead: {
        type: 'AvatarStack',
        props: {
          avatars: $(
            'dm.participants.filter(p, !(p in identity.ownDids)).map(p, { image: find(identity.profiles, { did: p }).avatar, hash: p })',
          ),
          size: 'xs',
          max: 2,
        },
      },
      label: t(
        { fontSize: '300', color: 'text-muted', truncate: true },
        $(
          "join(dm.participants.filter(p, !(p in identity.ownDids)).map(p, first(split(find(identity.profiles, { did: p }).name, ' '))), ', ')",
        ),
      ),
    }),
  ),
  // Me.
  row({ flex: '1' }),
  press(
    go('~/profile', '{ id: first(identity.ownDids) }'),
    {
      width: '100%',
      gap: '300',
      p: '200',
      mt: '400',
      r: '500',
      hoverProps: { bg: 'item-hover' },
    },
    [
      avatar('first(identity.ownDids)', 'sm'),
      col(
        { flex: '1', minWidth: '0' },
        t({ fontSize: '200', fontWeight: 'semibold' }, $(`${profile('first(identity.ownDids)')}.name`)),
        t(
          { fontSize: '100', color: 'text-muted', truncate: true },
          $('find(local.gardeners, { agent: first(identity.ownDids) }).status'),
        ),
      ),
      icon('gear-six', { size: 'sm', color: 'text-faint' }),
    ],
  ),
);

/** On a phone: the space's name at the top and the pages along the bottom. */
const phoneBar: SchemaNode = row(
  {
    width: '100%',
    flex: '0 0 auto',
    height: '64px',
    px: '200',
    bg: 'chrome',
    borderTop: '1px solid border',
    ax: 'around',
    ay: 'center',
    mdUpProps: { display: 'none' },
  },
  each(
    PAGES,
    'page',
    press(
      go($('`~/${page.segment}`')),
      { direction: 'column', gap: '2px', ay: 'center', px: '300', py: '100', r: '400' },
      [
        row(
          { position: 'relative' },
          icon($('page.icon'), {
            weight: $(`${HERE('page.segment')} ? 'fill' : 'regular'`),
            color: $(`${HERE('page.segment')} ? 'accent-text' : 'text-muted'`),
          }),
          when(
            `page.segment == 'notifications' && ${UNREAD_NOTICES} > 0`,
            row({
              position: 'absolute',
              top: '-2px',
              right: '-4px',
              width: '8px',
              height: '8px',
              r: 'full',
              bg: 'warning',
            }),
          ),
        ),
        t(
          {
            fontSize: '10px',
            truncate: true,
            maxWidth: '64px',
            fontWeight: 'medium',
            color: $(`${HERE('page.segment')} ? 'accent-text' : 'text-muted'`),
          },
          $('page.label'),
        ),
      ],
      $('page.label'),
    ),
  ),
);

const phoneHead: SchemaNode = row(
  {
    width: '100%',
    flex: '0 0 auto',
    gap: '300',
    px: '400',
    py: '300',
    ay: 'center',
    bg: 'chrome',
    borderBottom: '1px solid border',
    mdUpProps: { display: 'none' },
  },
  col(
    { width: '32px', height: '32px', r: '400', overflow: 'hidden', flex: '0 0 auto' },
    { type: 'we-html', props: { content: CREST_SVG, width: '100%', height: '100%' } },
  ),
  t({ variant: 'heading-sm', fontSize: '400', flex: '1' }, $('spaceSettings.currentSpace.name')),
  avatar('first(identity.ownDids)', 'sm'),
);

export const hollyhockSpace: TemplateSchema & { id: string } = {
  schemaVersion: 1,
  id: 'hollyhock',
  meta: {
    name: 'Hollyhock Commons',
    description: 'A community garden’s social space: a feed, chat, events and the people in it.',
    icon: 'flower',
    requires: { contracts: ['navigation', 'identity', 'presence', 'space-settings'] },
  },
  type: 'Column',
  props: { bg: 'page', width: '100%', height: '100dvh' },
  children: [{ type: '$routes' }],
  routes: [
    {
      path: '/space/:spaceId',
      children: [
        when(
          'currentDataset',
          row(
            { width: '100%', height: '100%', minHeight: '0' },
            sidebar,
            col(
              { flex: '1', minWidth: '0', height: '100%' },
              phoneHead,
              col(
                { flex: '1', minHeight: '0', width: '100%', overflowY: 'auto', scrollbarGutter: 'stable' },
                { type: '$routes' },
              ),
              phoneBar,
            ),
          ),
        ),
      ],
      routes: [{ path: VIEWS_MARKER }],
    },
  ],
  $queries: {
    ...PEOPLE_QUERIES,
    channels: { entity: 'CollectionBlock', where: { kind: 'channel' }, order: { createdAt: 'asc' } },
    dms: { entity: 'CollectionBlock', where: { kind: 'dm' }, order: { createdAt: 'asc' } },
    notices: { entity: 'Notice' },
  },
};
