/**
 * Hollyhock's chrome: the space's own sidebar — its cover and picture, who is here, the pages and the
 * channels — and the page beside it. On a phone the sidebar goes and a tab
 * bar along the bottom takes its place.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';
import { VIEWS_MARKER } from '@we/schema-shared';

import { NOTICE_QUERIES, openNotices, UNSEEN } from './notices.ts';
import {
  $,
  addChannel,
  avatar,
  col,
  each,
  go,
  HERE_NOW,
  icon,
  introOf,
  ME,
  menu,
  PEOPLE_QUERIES,
  press,
  profile,
  row,
  spaceCover,
  spaceMark,
  t,
  when,
} from './ui.ts';

/** The pages in the nav: every view but the profile, which is reached from a face. */
const PAGES = "navigation.viewNav.filter(v, v.segment != 'profile')";
const HERE = (segment: string) => `navigation.templateSegments[0] == ${segment}`;
const UNREAD_NOTICES = `count(${UNSEEN})`;

/** Opens a page. Opening the notifications is also what marks them seen. */
const OPEN_PAGE = {
  $if: {
    condition: $("page.segment == 'notifications'"),
    then: openNotices,
    // Its own front, not the post or event last open there.
    else: go($('`~/${page.segment}`'), '{}'),
  },
};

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
      px: 'item',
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
        px: '150',
        r: 'pill',
        ax: 'center',
        ay: 'center',
        bg: signal ? 'warning' : 'surface-inverse',
      },
      t({ fontSize: '50', fontWeight: 'bold', color: signal ? 'on-warning' : 'on-inverse' }, $(count)),
    ),
  );

const overline = (label: string): SchemaNode =>
  t(
    {
      variant: 'overline',
      fontSize: '100',
      color: 'text-faint',
      /* pinned: nav section label's inset */ px: '300',
      /* pinned: nav section label's space above */ pt: '500',
      /* pinned: nav section label's space below */ pb: '200',
    },
    label,
  );

const sidebar: SchemaNode = col(
  {
    width: '268px',
    flex: '0 0 auto',
    height: '100%',
    bg: 'chrome',
    borderRight: '1px solid border',
    overflowY: 'auto',
    scrollbarWidth: 'none',
    /* pinned: sidebar rail's own inset */ px: '300',
    /* pinned: sidebar rail's own inset */ pt: '300',
    pb: '400',
    display: 'none',
    mdUpProps: { display: 'flex' },
  },
  // The cover, and the space's picture overlapping it.
  col({ height: '76px', r: '500', overflow: 'hidden', flex: '0 0 auto' }, spaceCover()),
  row(
    { ax: 'between', ay: 'end', mt: '-26px', px: '200' },
    col(
      { width: '52px', height: '52px', r: '500', overflow: 'hidden', border: '300 solid chrome', flex: '0 0 auto' },
      spaceMark('600'),
    ),
    menu(
      row(
        { width: '28px', height: '28px', ax: 'center', ay: 'center', r: 'full', hoverProps: { bg: 'item-hover' } },
        icon('caret-down', { size: 'sm', color: 'text-muted' }),
      ),
      [
        {
          label: 'Invite people',
          icon: 'user-plus',
          onSelect: { $invoke: 'shell.openSpaceSettings', args: ['people'] },
        },
        { label: 'Space settings', icon: 'gear-six', onSelect: { $invoke: 'shell.openSpaceSettings' } },
        { label: 'Your profile', icon: 'user', onSelect: go('~/profile', `{ id: ${ME} }`) },
      ],
      { label: 'Space menu' },
    ),
  ),
  col(
    { px: '200', /* pinned: space title block's inset */ pt: '200', gap: 'tight' },
    t(
      { variant: 'heading-sm', fontSize: '500', letterSpacing: 'tight', lineHeight: 'tight' },
      $('spaceSettings.currentSpace.name'),
    ),
    row(
      { gap: '150', ay: 'center' },
      row({ width: '7px', height: '7px', r: 'full', bg: 'success' }),
      t(
        { fontSize: '100', color: 'text-muted' },
        $(
          `count(${HERE_NOW}) + ' here now · ' + count(identity.memberDids) + ' ' + plural(count(identity.memberDids), 'member', 'members')`,
        ),
      ),
    ),
  ),
  // Search: the feed, for words in a post. The box shows what the address is searching for, and
  // what is being typed only while it is typed, so clearing the search on the page empties it too.
  row(
    { mt: '400', mb: '300', width: '100%' },
    {
      type: 'we-input',
      props: {
        size: 'sm',
        width: '100%',
        placeholder: 'Search posts',
        value: $("local.search ?? navigation.params.q ?? ''"),
        onInput: { $setLocal: 'search', value: $('arg.detail') },
        onKeyDown: {
          $if: {
            condition: $("arg.detail.key == 'Enter'"),
            then: [go('~/home', "{ q: trim(local.search ?? '') }"), { $setLocal: 'search', value: null }],
          },
        },
      },
      children: [{ ...icon('magnifying-glass', { size: 'xs', color: 'text-faint', mr: '200' }), slot: 'start' }],
    },
  ),
  // The pages.
  col(
    { gap: 'lines' },
    each(
      PAGES,
      'page',
      navItem({
        onClick: OPEN_PAGE,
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
  row(
    { ax: 'between', ay: 'end', pr: '100' },
    overline('Channels'),
    addChannel((open) =>
      press(
        open,
        {
          width: '24px',
          height: '24px',
          ax: 'center',
          ay: 'center',
          mb: '100',
          r: 'full',
          hoverProps: { bg: 'item-hover' },
        },
        [icon('plus', { size: 'xs', color: 'text-muted' })],
        'Add a channel',
      ),
    ),
  ),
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
  // Me.
  row({ flex: '1' }),
  press(
    go('~/profile', `{ id: ${ME} }`),
    {
      width: '100%',
      gap: 'peers',
      p: '200',
      mt: '400',
      r: '500',
      hoverProps: { bg: 'item-hover' },
    },
    [
      avatar(ME, 'sm'),
      col(
        { flex: '1', minWidth: '0' },
        t({ fontSize: '200', fontWeight: 'semibold' }, $(`${profile(ME)}.name`)),
        when(
          `${introOf(ME)}.status`,
          t({ fontSize: '100', color: 'text-muted', truncate: true }, $(`${introOf(ME)}.status`)),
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
      OPEN_PAGE,
      { direction: 'column', gap: 'lines', ay: 'center', px: 'item', py: '100', r: '400' },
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
              top: '-50',
              right: '-100',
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
    gap: 'peers',
    px: 'bar',
    py: 'bar',
    ay: 'center',
    bg: 'chrome',
    borderBottom: '1px solid border',
    mdUpProps: { display: 'none' },
  },
  col({ width: '32px', height: '32px', r: '400', overflow: 'hidden', flex: '0 0 auto' }, spaceMark('400')),
  t({ variant: 'heading-sm', fontSize: '400', flex: '1' }, $('spaceSettings.currentSpace.name')),
  avatar(ME, 'sm'),
);

export const hollyhockSpace: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'hollyhock',
  meta: {
    name: 'Hollyhock',
    description: 'A community’s social space: a feed, chat, events and the people in it.',
    icon: 'flower',
    // The space's own sidebar and the page beside it.
    thumbnail: [
      { x: 8, y: 9, width: 34, height: 82, rx: 4 },
      { x: 47, y: 9, width: 95, height: 20, rx: 4 },
      { x: 47, y: 34, width: 95, height: 57, rx: 4 },
    ],
    requires: {
      catalogs: { core: '^1' },
      contracts: { navigation: '^0.5', identity: '^0.5', presence: '^0.2', 'space-settings': '^0.6' },
    },
    // What is opened by its own address, from outside the space or from a link, is drawn as it is here.
    recordViews: {
      'CollectionBlock:post': 'hollyhock-home',
      'CollectionBlock:event': 'hollyhock-events',
      'CollectionBlock:channel': 'hollyhock-chat',
      'CollectionBlock:message': 'hollyhock-chat',
    },
  },
  type: 'Column',
  props: { bg: 'page', width: '100%', height: '100%' },
  $localState: { search: { type: 'string', initial: null } },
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
    ...NOTICE_QUERIES,
  },
};
