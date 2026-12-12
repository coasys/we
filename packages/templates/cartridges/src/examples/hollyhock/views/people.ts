/**
 * The people pages: Members (everyone, searchable, by role), a member's Profile (`?id=` their
 * DID), and Notifications (what happened that the reader should hear about).
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { bannerSvg } from '../art.ts';
import {
  dateTile,
  EVENT_QUERIES,
  goingOf,
  memberCard,
  noticeRow,
  POST_INCLUDE,
  POST_QUERIES,
  postCard,
  whenOf,
} from '../parts.ts';
import {
  $,
  card,
  chip,
  col,
  each,
  go,
  icon,
  menu,
  PEOPLE_QUERIES,
  press,
  profile,
  roleBadge,
  row,
  secondary,
  t,
  TODAY,
  when,
} from '../ui.ts';

const pageHead = (kicker: string, title: string, action?: SchemaNode): SchemaNode =>
  row(
    { ax: 'between', ay: 'end', gap: '400' },
    col(
      { gap: '100' },
      t({ fontSize: '200', color: 'text-muted' }, $(kicker)),
      t({ variant: 'heading-lg', fontSize: '600', tag: 'h1', mdUpProps: { fontSize: '700' } }, title),
    ),
    ...(action ? [action] : []),
  );

const PAGE = {
  width: '100%',
  maxWidth: '1064px',
  mx: 'auto',
  px: '400',
  pt: '500',
  pb: '800',
  gap: '500',
  mdUpProps: { px: '700', pt: '700' },
};

// ------------------------------------------------------------------------------------ members

/** Members: the gardeners, by role then name, narrowed by a search and a role. */
const MEMBERS = `local.gardeners
  .map(g, g.agent)
  .filter(d, local.role == 'all' || find(local.grants, { agent: d }).role == local.role)
  .filter(d, !local.search || contains(lower(${profile('d')}.name), lower(local.search)) || contains(lower(find(local.gardeners, { agent: d }).grows), lower(local.search)))`.replace(
  /\n\s*/g,
  ' ',
);

const ROLES = `[
  { slug: 'all', name: 'Everyone' },
  { slug: 'steward', name: 'Stewards' },
  { slug: 'organiser', name: 'Organisers' },
  { slug: 'member', name: 'Members' },
  { slug: 'new', name: 'New' }
]`;

export const membersView: TemplateSchema & { id: string } = {
  schemaVersion: 1,
  id: 'hollyhock-members',
  meta: { name: 'Members', description: 'Everyone in the garden', icon: 'users', role: 'view', segment: 'members' },
  type: 'Column',
  props: PAGE,
  $localState: {
    search: { type: 'string', initial: '', syncParam: 'q' },
    role: { type: 'string', initial: 'all', syncParam: 'role' },
  },
  $queries: { ...PEOPLE_QUERIES },
  children: [
    pageHead(
      "count(identity.memberDids) + ' members · ' + (count(presence.online) + 1) + ' here now'",
      'Members',
      secondary('Invite', { $invoke: 'shell.openSpaceSettings', args: ['people'] }, 'user-plus'),
    ),
    col(
      { gap: '300' },
      row(
        {
          gap: '200',
          height: '44px',
          px: '400',
          r: 'pill',
          bg: 'surface',
          border: '1px solid border',
          ay: 'center',
          hoverProps: { borderColor: 'border-hover' },
          maxWidth: '480px',
        },
        icon('magnifying-glass', { size: 'sm', color: 'text-faint' }),
        col(
          { flex: '1' },
          {
            type: 'we-input',
            props: {
              placeholder: 'Search by name or what they grow',
              value: $('local.search'),
              onInput: { $setLocal: 'search', value: $('arg.detail') },
              bg: 'transparent',
              border: 'none',
            },
          },
        ),
      ),
      row(
        { gap: '200', wrap: true },
        each(ROLES, 'r', chip($('r.name'), 'local.role == r.slug', { $setLocal: 'role', value: $('r.slug') })),
      ),
    ),
    when(
      `count(${MEMBERS}) > 0`,
      {
        type: 'Grid',
        props: { minChildWidth: '220px', gap: '300' },
        children: [each(MEMBERS, 'person', memberCard('person'))],
      },
      card(
        { p: '800', ax: 'center', gap: '200' },
        icon('magnifying-glass', { size: 'xl', color: 'text-faint' }),
        t({ fontSize: '400', fontWeight: 'semibold' }, 'Nobody by that name'),
        t({ fontSize: '200', color: 'text-muted' }, 'Try a first name, or a crop.'),
      ),
    ),
  ],
};

// ------------------------------------------------------------------------------------ profile

const WHO = 'navigation.params.id ? navigation.params.id : first(identity.ownDids)';
const G = 'find(local.gardeners, { agent: who })';

const stat = (value: string, label: string): SchemaNode =>
  col(
    { flex: '1 1 0', minWidth: '0', px: '500', py: '400', gap: '100', borderRight: '1px solid border' },
    t({ fontSize: '600', fontWeight: 'bold', letterSpacing: 'tight' }, $(value)),
    t({ fontSize: '100', color: 'text-muted' }, label),
  );

/** The conversation the reader already has with this person alone, if there is one. */
const DM_WITH =
  "local.rooms.find(r, r.kind == 'dm' && count(r.participants) == 2 && who in r.participants && r.participants.exists(p, p in identity.ownDids))";

/** The reader's own garden profile — what the commons knows about them beyond their name. */
const editProfile: SchemaNode = when('local.editing', {
  type: 'we-modal',
  props: { size: 'sm', close: { $setLocal: 'editing', value: false } },
  children: [
    col(
      { gap: '400', width: '100%' },
      t({ variant: 'heading-md' }, 'Your garden profile'),
      t(
        { fontSize: '200', color: 'text-muted' },
        'Your name, picture and bio come with you from your WE profile. These are what the commons knows about you here.',
      ),
      ...(
        [
          ['pronouns', 'Pronouns', 'she/her, they/them…'],
          ['plot', 'Plot', 'Your plot number'],
          ['grows', 'What you grow', 'Comma-separated: garlic, chard, dahlias'],
          ['status', 'Right now', 'In the polytunnel, sorting seeds…'],
        ] as const
      ).map(([name, label, placeholder]) =>
        col({ gap: '100', width: '100%' }, t({ fontSize: '200', fontWeight: 'semibold' }, label), {
          type: 'we-input',
          props: { placeholder, value: $(`local.${name}`), onInput: { $setLocal: name, value: $('arg.detail') } },
        } as unknown as SchemaNode),
      ),
      row(
        { gap: '200', ax: 'end', width: '100%' },
        {
          type: 'we-button',
          props: { variant: 'ghost', onClick: { $setLocal: 'editing', value: false } },
          children: ['Cancel'],
        } as unknown as SchemaNode,
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            onClick: {
              $if: {
                condition: $(G),
                then: {
                  $invoke: 'record.update',
                  args: [
                    'Gardener',
                    $(`${G}.id`),
                    $(
                      `{ pronouns: trim(local.pronouns), plot: trim(local.plot) == '' ? null : round(0 + local.plot), grows: trim(local.grows), status: trim(local.status) }`,
                    ),
                  ],
                  onSuccess: [{ $setLocal: 'editing', value: false }],
                },
                else: {
                  $invoke: 'record.create',
                  args: [
                    'Gardener',
                    $(
                      `{ agent: who, pronouns: trim(local.pronouns), grows: trim(local.grows), status: trim(local.status) }`,
                    ),
                  ],
                  onSuccess: [{ $setLocal: 'editing', value: false }],
                },
              },
            },
          },
          children: ['Save'],
        } as unknown as SchemaNode,
      ),
    ),
  ],
} as unknown as SchemaNode);

const profileBody: SchemaNode = each(
  `[${WHO}]`,
  'who',
  col(
    { width: '100%' },
    // The banner, full width.
    col(
      { width: '100%', height: '120px', overflow: 'hidden', mdUpProps: { height: '200px' } },
      { type: 'we-html', props: { content: bannerSvg(7), width: '100%', height: '100%' } },
    ),
    col(
      { width: '100%', maxWidth: '1064px', mx: 'auto', px: '400', pb: '800', gap: '500', mdUpProps: { px: '700' } },
      row(
        { gap: '400', ay: 'end', mt: '-56px', wrap: true },
        col(
          { r: 'full', border: '4px solid page', flex: '0 0 auto', bg: 'page' },
          {
            type: 'we-avatar',
            props: {
              image: $(`${profile('who')}.avatar`),
              hash: $('who'),
              size: 'xxl',
              width: '112px',
              height: '112px',
            },
          },
        ),
        col(
          { flex: '1', minWidth: '0', gap: '100', pb: '200' },
          row(
            { gap: '300', ay: 'center' },
            t(
              { variant: 'heading-lg', fontSize: '600', tag: 'h1', mdUpProps: { fontSize: '700' } },
              $(`${profile('who')}.name`),
            ),
            roleBadge('who'),
          ),
          t(
            { fontSize: '200', color: 'text-muted' },
            $(`'@' + ${profile('who')}.handle + ' · ' + ${G}.pronouns + ' · Plot ' + ${G}.plot`),
          ),
        ),
        row(
          { gap: '200', pb: '200' },
          when(
            '!(who in identity.ownDids)',
            {
              type: 'we-button',
              props: {
                variant: 'solid',
                size: 'md',
                onClick: {
                  $if: {
                    condition: $(`${DM_WITH}`),
                    then: go('~/chat', `{ id: ${DM_WITH}.id }`),
                    else: {
                      $invoke: 'ops.core.createRecord',
                      args: [
                        $(
                          "{ entity: 'CollectionBlock', fields: { kind: 'dm', mode: 'document', title: '', participants: [first(identity.ownDids), who] }, home: spaceSettings.currentSpace.root }",
                        ),
                      ],
                      onSuccess: [{ $invoke: 'navigation.navigate', args: ['~/chat', $('{ query: { id: result } }')] }],
                    },
                  },
                },
              },
              children: [icon('chat-circle', { size: 'sm' }), 'Message'],
            },
            secondary(
              'Edit profile',
              [
                { $setLocal: 'pronouns', value: $(`${G}.pronouns ?? ''`) },
                { $setLocal: 'plot', value: $(`${G}.plot ? '' + ${G}.plot : ''`) },
                { $setLocal: 'grows', value: $(`${G}.grows ?? ''`) },
                { $setLocal: 'status', value: $(`${G}.status ?? ''`) },
                { $setLocal: 'editing', value: true },
              ],
              'pencil-simple',
            ),
          ),
          when(
            '!(who in identity.ownDids)',
            menu(
              {
                type: 'Row',
                props: {
                  width: '40px',
                  height: '40px',
                  ax: 'center',
                  ay: 'center',
                  r: 'full',
                  border: '1px solid border',
                  hoverProps: { bg: 'item-hover' },
                },
                children: [icon('dots-three')],
              } as unknown as SchemaNode,
              [
                {
                  label: $(`'Mute ' + first(split(${profile('who')}.name, ' '))`),
                  icon: 'speaker-slash',
                  when: '!(who in identity.mutedDids)',
                  onSelect: { $invoke: 'ops.core.setAgentMuted', args: [$('{ did: who, muted: true }')] },
                },
                {
                  label: $(`'Unmute ' + first(split(${profile('who')}.name, ' '))`),
                  icon: 'speaker-high',
                  when: 'who in identity.mutedDids',
                  onSelect: { $invoke: 'ops.core.setAgentMuted', args: [$('{ did: who, muted: false }')] },
                },
              ],
              { label: 'More' },
            ),
          ),
        ),
      ),
      row(
        { gap: '600', ay: 'start', wrap: true },
        col(
          { flex: '1 1 520px', minWidth: '0', gap: '500' },
          col(
            { gap: '300' },
            t({ fontSize: '400', lineHeight: 'relaxed' }, $(`${profile('who')}.bio`)),
            row(
              { gap: '500', wrap: true },
              when(
                `${G}.status`,
                row(
                  { gap: '6px', ay: 'center' },
                  icon('leaf', { size: 'sm', color: 'text-muted' }),
                  t({ fontSize: '200', color: 'text-muted' }, $(`${G}.status`)),
                ),
              ),
              row(
                { gap: '6px', ay: 'center' },
                icon('calendar-blank', { size: 'sm', color: 'text-muted' }),
                t({ fontSize: '200', color: 'text-muted' }, 'Member since'),
                {
                  type: 'we-timestamp',
                  props: {
                    value: $(`${G}.joined`),
                    month: 'long',
                    year: 'numeric',
                    fontSize: '200',
                    color: 'text-muted',
                  },
                },
              ),
              row(
                { gap: '6px', ay: 'center' },
                icon('map-pin', { size: 'sm', color: 'text-muted' }),
                t({ fontSize: '200', color: 'text-muted' }, $(`'Plot ' + ${G}.plot + ', Alder Street'`)),
              ),
            ),
          ),
          row(
            { r: 'surface', bg: 'surface', border: '1px solid border', overflow: 'hidden' },
            stat(`${G}.posts`, 'Posts'),
            stat(`${G}.replies`, 'Replies'),
            stat(`${G}.events`, 'Events hosted'),
            stat(`${G}.swaps`, 'Seeds swapped'),
          ),
          row(
            { gap: '500', borderBottom: '1px solid border' },
            ...(['posts', 'replies', 'photos'] as const).map((tab) =>
              press(
                { $setLocal: 'tab', value: tab },
                {
                  gap: '6px',
                  ay: 'center',
                  py: '300',
                  borderBottom: $(`local.tab == '${tab}' ? '2px solid accent' : '2px solid transparent'`),
                },
                [
                  t(
                    {
                      fontSize: '300',
                      fontWeight: 'semibold',
                      color: $(`local.tab == '${tab}' ? 'text' : 'text-muted'`),
                    },
                    tab[0].toUpperCase() + tab.slice(1),
                  ),
                  ...(tab === 'posts'
                    ? [t({ fontSize: '100', color: 'text-muted' }, $('count(local.posts.filter(p, p.author == who))'))]
                    : []),
                ],
              ),
            ),
          ),
          when(
            "local.tab == 'posts'",
            col({ gap: '400' }, each('local.posts.filter(p, p.author == who)', 'post', postCard('post'))),
            when(
              "local.tab == 'photos'",
              {
                type: 'Grid',
                props: { minChildWidth: '160px', gap: '200' },
                children: [
                  each(
                    'local.posts.filter(p, p.author == who).map(p, p.children.filter(c, c.src)).filter(l, count(l) > 0)',
                    'pics',
                    each(
                      'pics',
                      'pic',
                      col(
                        { aspectRatio: '1', r: '400', overflow: 'hidden' },
                        {
                          type: 'we-image',
                          props: {
                            src: $('pic.src'),
                            alt: $('pic.altText'),
                            fit: 'cover',
                            width: '100%',
                            height: '100%',
                          },
                        },
                      ),
                    ),
                  ),
                ],
              },
              col(
                { gap: '300' },
                each(
                  'local.replies.filter(r, r.author == who)',
                  'r',
                  card(
                    { p: '400', gap: '100' },
                    {
                      type: 'we-timestamp',
                      props: { value: $('r.createdAt'), relative: true, fontSize: '100', color: 'text-faint' },
                    },
                    t({ fontSize: '300' }, $('r.textContent')),
                  ),
                ),
              ),
            ),
          ),
        ),
        col(
          { flex: '0 1 300px', minWidth: '260px', gap: '400' },
          card(
            { p: '400', gap: '300' },
            t({ fontSize: '200', fontWeight: 'semibold' }, 'Grows'),
            row(
              { gap: '6px', wrap: true },
              each(
                `split(${G}.grows, ', ')`,
                'crop',
                row(
                  { px: '200', height: '24px', ay: 'center', r: 'pill', bg: 'accent-soft' },
                  t({ fontSize: '100', fontWeight: 'medium', color: 'accent-text' }, $('crop')),
                ),
              ),
            ),
          ),
          when(
            `count(local.events.filter(e, ${whenOf('e')}.startDate >= ${TODAY} && who in ${goingOf('e')} && first(identity.ownDids) in ${goingOf('e')})) > 0 && !(who in identity.ownDids)`,
            card(
              { p: '400', gap: '200' },
              t({ fontSize: '200', fontWeight: 'semibold' }, 'You’re both going'),
              each(
                `local.events.filter(e, ${whenOf('e')}.startDate >= ${TODAY} && who in ${goingOf('e')} && first(identity.ownDids) in ${goingOf('e')})`,
                'event',
                press(
                  go('~/events', '{ id: event.id }'),
                  { width: '100%', gap: '300', py: '200', r: '400', hoverProps: { bg: 'item-hover' } },
                  [
                    dateTile(`${whenOf('event')}.startDate`),
                    col(
                      { flex: '1', minWidth: '0' },
                      t({ fontSize: '200', fontWeight: 'semibold', truncate: true }, $('event.title')),
                      {
                        type: 'we-timestamp',
                        props: {
                          value: $(`${whenOf('event')}.startDate`),
                          hour: '2-digit',
                          minute: '2-digit',
                          hourCycle: 'h23',
                          fontSize: '100',
                          color: 'text-muted',
                        },
                      },
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  ),
  editProfile,
);

export const profileView: TemplateSchema & { id: string } = {
  schemaVersion: 1,
  id: 'hollyhock-profile',
  meta: { name: 'Profile', description: 'A member', icon: 'user', role: 'view', segment: 'profile' },
  type: 'Column',
  props: { width: '100%' },
  $localState: {
    tab: { type: 'string', initial: 'posts' },
    editing: { type: 'boolean', initial: false },
    pronouns: { type: 'string', initial: '' },
    plot: { type: 'string', initial: '' },
    grows: { type: 'string', initial: '' },
    status: { type: 'string', initial: '' },
  },
  $queries: {
    ...POST_QUERIES,
    rooms: { entity: 'CollectionBlock', where: { kind: 'dm' } },
    ...EVENT_QUERIES,
    posts: { entity: 'CollectionBlock', where: { kind: 'post' }, include: POST_INCLUDE, order: { createdAt: 'desc' } },
    replies: { entity: 'CollectionBlock', where: { kind: 'reply' }, order: { createdAt: 'desc' } },
  },
  children: [profileBody],
};

// ------------------------------------------------------------------------------------ notifications

const FILTERS = `[
  { id: 'all', label: 'All' },
  { id: 'mention', label: 'Mentions' },
  { id: 'reply', label: 'Replies' },
  { id: 'event', label: 'Events' }
]`;
const MINE = 'local.notices.filter(n, n.recipient in identity.ownDids)';
const SHOWN = `${MINE}.filter(n, local.kind == 'all' || n.kind == local.kind)`;

const group = (label: string, filter: string): SchemaNode =>
  when(
    `count(${SHOWN}.filter(n, ${filter})) > 0`,
    col(
      { gap: '200' },
      t({ variant: 'overline', fontSize: '100', color: 'text-muted', px: '100' }, label),
      col(
        { r: 'surface', bg: 'surface', border: '1px solid border', overflow: 'hidden', shadow: 'sm' },
        each(`${SHOWN}.filter(n, ${filter})`, 'notice', noticeRow('notice')),
      ),
    ),
  );

export const notificationsView: TemplateSchema & { id: string } = {
  schemaVersion: 1,
  id: 'hollyhock-notifications',
  meta: {
    name: 'Notifications',
    description: 'What you should hear about',
    icon: 'bell',
    role: 'view',
    segment: 'notifications',
  },
  type: 'Column',
  props: { ...PAGE, maxWidth: '760px' },
  $localState: { kind: { type: 'string', initial: 'all', syncParam: 'show' } },
  $queries: { notices: { entity: 'Notice', order: { createdAt: 'desc' } } },
  children: [
    pageHead(
      `count(${MINE}.filter(n, !n.read)) + ' unread'`,
      'Notifications',
      press(
        {
          $invoke: 'ops.core.editRecords',
          args: [
            $(`{ records: ${MINE}.filter(n, !n.read).map(n, { entity: 'Notice', id: n.id, fields: { read: true } }) }`),
          ],
        },
        { gap: '6px', px: '300', height: '32px', r: 'pill', hoverProps: { bg: 'item-hover' } },
        [
          icon('checks', { size: 'sm', color: 'text-muted' }),
          t({ fontSize: '200', fontWeight: 'semibold', color: 'text-muted' }, 'Mark all read'),
        ],
      ),
    ),
    row(
      { gap: '200', wrap: true },
      each(FILTERS, 'f', chip($('f.label'), 'local.kind == f.id', { $setLocal: 'kind', value: $('f.id') })),
    ),
    when(
      `count(${SHOWN}) > 0`,
      col(
        { gap: '500' },
        group('Today', `startsWith(n.createdAt, ${TODAY})`),
        group('Earlier', `!startsWith(n.createdAt, ${TODAY})`),
      ),
      card(
        { p: '800', ax: 'center', gap: '200' },
        icon('bell-simple', { size: 'xl', color: 'text-faint' }),
        t({ fontSize: '400', fontWeight: 'semibold' }, 'All caught up'),
        t({ fontSize: '200', color: 'text-muted' }, 'Mentions, replies and invitations land here.'),
      ),
    ),
  ],
};
