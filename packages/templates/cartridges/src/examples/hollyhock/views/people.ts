/**
 * The people pages: Members (everyone, searchable, by role), a member's Profile (`?id=` their
 * DID), and Notifications (what happened that the reader should hear about).
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { markSeen, NOTICE_QUERIES, noticeRow, NOTICES, SEEN } from '../notices.ts';
import {
  dateTile,
  EVENT_QUERIES,
  goingOf,
  handleLine,
  hostsOf,
  interestsOf,
  memberCard,
  POST_INCLUDE,
  POST_QUERIES,
  POST_STATE,
  postCard,
  UPCOMING,
  whenOf,
} from '../parts.ts';
import {
  $,
  card,
  chip,
  col,
  each,
  go,
  HERE_NOW,
  icon,
  introOf,
  labelled,
  ME,
  menu,
  PEOPLE_QUERIES,
  press,
  profile,
  roleBadge,
  row,
  secondary,
  spaceCover,
  t,
  TODAY,
  when,
} from '../ui.ts';

const pageHead = (kicker: string, title: string, action?: SchemaNode): SchemaNode =>
  row(
    { ax: 'between', ay: 'end', gap: 'group' },
    col(
      { gap: 'tight' },
      t({ fontSize: '200', color: 'text-muted' }, $(kicker)),
      t({ variant: 'heading-lg', fontSize: '600', tag: 'h1', mdUpProps: { fontSize: '700' } }, title),
    ),
    ...(action ? [action] : []),
  );

const PAGE = {
  width: '100%',
  maxWidth: '1064px',
  mx: 'auto',
  px: 'gutter',
  /* pinned: page body's top inset */ pt: '500',
  pb: '800',
  gap: 'region',
  mdUpProps: { px: '700', pt: '700' },
};

// ------------------------------------------------------------------------------------ members

/** Everybody in the space, those who have introduced themselves first, narrowed by a search and a role. */
const MEMBERS = `concat(
    identity.memberDids.filter(d, ${introOf('d')}),
    identity.memberDids.filter(d, !${introOf('d')})
  )
  .filter(d, local.role == 'all' || local.grants.exists(x, x.agent == d && x.role == local.role))
  .filter(d, !local.search || contains(${profile('d')}.name ?? '', local.search) || contains(${introOf('d')}.interests ?? '', local.search))`.replace(
  /\n\s*/g,
  ' ',
);

/** Everyone, then the space's own roles that somebody holds. */
const ROLES =
  "concat([{ slug: 'all', name: 'Everyone' }], local.roles.filter(r, r.slug != 'muted' && local.grants.exists(x, x.role == r.slug)))";

/** How many faces are drawn before somebody asks for more. */
const FACES = 48;

export const membersView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'hollyhock-members',
  meta: { name: 'Members', description: 'Everyone in the space', icon: 'users', role: 'view', segment: 'members' },
  type: 'Column',
  props: PAGE,
  $localState: {
    search: { type: 'string', initial: '', syncParam: 'q' },
    role: { type: 'string', initial: 'all', syncParam: 'role' },
    faces: { type: 'number', initial: FACES },
  },
  $queries: { ...PEOPLE_QUERIES },
  children: [
    pageHead(
      `count(identity.memberDids) + ' ' + plural(count(identity.memberDids), 'member', 'members') + ' · ' + count(${HERE_NOW}) + ' here now'`,
      'Members',
      secondary('Invite', { $invoke: 'shell.openSpaceSettings', args: ['people'] }, 'user-plus'),
    ),
    col(
      { gap: 'peers' },
      row(
        {
          gap: 'related',
          height: '44px',
          /* pinned: pill search field's inset */ px: '400',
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
              placeholder: 'Search by name or interest',
              value: $('local.search'),
              onInput: { $setLocal: 'search', value: $('arg.detail') },
              bg: 'transparent',
              border: 'none',
            },
          },
        ),
      ),
      when(
        `count(${ROLES}) > 1`,
        row(
          { gap: 'related', wrap: true },
          each(ROLES, 'r', chip($('r.name'), 'local.role == r.slug', { $setLocal: 'role', value: $('r.slug') })),
        ),
      ),
    ),
    when(
      `count(${MEMBERS}) > 0`,
      col(
        { gap: 'group', width: '100%' },
        {
          type: 'Grid',
          props: { minChildWidth: '220px', gap: 'peers' },
          children: [each(`slice(${MEMBERS}, 0, local.faces)`, 'person', memberCard('person'))],
        },
        when(
          `count(${MEMBERS}) > local.faces`,
          row(
            { ax: 'center' },
            secondary($(`'Show ' + min(${FACES}, count(${MEMBERS}) - local.faces) + ' more'`), {
              $setLocal: 'faces',
              value: $(`local.faces + ${FACES}`),
            }),
          ),
        ),
      ),
      card(
        { p: '800', ax: 'center', gap: 'related' },
        icon('magnifying-glass', { size: 'xl', color: 'text-faint' }),
        t({ fontSize: '400', fontWeight: 'semibold' }, 'Nobody matches'),
        t({ fontSize: '200', color: 'text-muted' }, 'Try a first name, or something they are into.'),
      ),
    ),
  ],
};

// ------------------------------------------------------------------------------------ profile

const WHO = `navigation.params.id ? navigation.params.id : ${ME}`;
const INTRO = introOf('who');

const stat = (value: string, label: string, last = false): SchemaNode =>
  col(
    {
      flex: '1 1 0',
      minWidth: '0',
      /* pinned: stat tile's inset */ px: '500',
      py: '400',
      gap: 'tight',
      ...(last ? {} : { borderRight: '1px solid border' }),
    },
    t({ fontSize: '600', fontWeight: 'bold', letterSpacing: 'tight' }, $(value)),
    t({ fontSize: '100', color: 'text-muted' }, label),
  );

const INTRO_WRITTEN =
  '{ pronouns: trim(local.pronouns), interests: trim(local.interests), status: trim(local.status) }';

/** The reader introducing themselves: what this space knows about them beyond their name. */
const INTRO_FIELDS = [
  ['pronouns', 'Pronouns', 'she/her, they/them…'],
  ['interests', 'What you are into', 'Separated by commas'],
  ['status', 'Right now', 'What you are up to'],
] as const;
const introduce: SchemaNode = when('local.introducing', {
  type: 'we-modal',
  props: { size: 'sm', close: [{ $setLocal: 'introducing', value: false }] },
  children: [
    col(
      { gap: 'group', width: '100%' },
      t({ variant: 'heading-md' }, 'Introduce yourself'),
      t(
        { fontSize: '200', color: 'text-muted' },
        'Your name, picture and bio come with you from your own profile. These are for the people here.',
      ),
      ...INTRO_FIELDS.map(([name, label, placeholder]) =>
        labelled(label, {
          type: 'we-input',
          props: { placeholder, value: $(`local.${name}`), onInput: { $setLocal: name, value: $('arg.detail') } },
        }),
      ),
      row(
        { gap: 'related', ax: 'end', width: '100%' },
        {
          type: 'we-button',
          props: { variant: 'ghost', onClick: { $setLocal: 'introducing', value: false } },
          children: ['Cancel'],
        },
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            onClick: {
              $if: {
                condition: $(introOf(ME)),
                then: {
                  $invoke: 'record.update',
                  args: ['Introduction', $(`${introOf(ME)}.id`), $(INTRO_WRITTEN)],
                  onSuccess: [{ $setLocal: 'introducing', value: false }],
                },
                else: {
                  $invoke: 'record.create',
                  args: ['Introduction', $(`merge({ agent: ${ME} }, ${INTRO_WRITTEN})`)],
                  onSuccess: [{ $setLocal: 'introducing', value: false }],
                },
              },
            },
          },
          children: ['Save'],
        },
      ),
    ),
  ],
});

/** The DIDs whose posts the page reads: all of the reader's own devices, or the one person named. */
const AUTHORS =
  'navigation.params.id && !(navigation.params.id in identity.ownDids) ? [navigation.params.id] : identity.ownDids';

const BOTH_GOING = `${UPCOMING}.filter(e, who in ${goingOf('e')} && identity.ownDids.exists(me, me in ${goingOf('e')}))`;

const profileBody: SchemaNode = each(
  `[${WHO}]`,
  'who',
  col(
    { width: '100%' },
    // The space's cover, full width.
    col({ width: '100%', height: '120px', overflow: 'hidden', mdUpProps: { height: '200px' } }, spaceCover()),
    col(
      {
        width: '100%',
        maxWidth: '1064px',
        mx: 'auto',
        px: 'gutter',
        pb: '800',
        gap: 'region',
        mdUpProps: { px: '700' },
      },
      row(
        { gap: 'group', ay: 'end', mt: '-850', wrap: true },
        col(
          { r: 'full', border: '400 solid page', flex: '0 0 auto', bg: 'page' },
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
          // Wide enough for a name before anything else on the line, so on a phone the button goes beneath it.
          {
            flex: '1 1 180px',
            minWidth: '0',
            gap: 'tight',
            /* pinned: aligns the name block with the button row beside it */ pb: '200',
          },
          row(
            { gap: 'peers', ay: 'center', wrap: true },
            t(
              { variant: 'heading-lg', fontSize: '600', tag: 'h1', mdUpProps: { fontSize: '700' } },
              $(`${profile('who')}.name`),
            ),
            roleBadge('who'),
          ),
          t({ fontSize: '200', color: 'text-muted' }, $(handleLine('who'))),
        ),
        row(
          { gap: 'related', /* pinned: aligns the button row with the name block beside it */ pb: '200' },
          when(
            'who in identity.ownDids',
            secondary(
              $(`${INTRO} ? 'Edit introduction' : 'Introduce yourself'`),
              [
                ...INTRO_FIELDS.map(([name]) => ({ $setLocal: name, value: $(`${INTRO}.${name} ?? ''`) })),
                { $setLocal: 'introducing', value: true },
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
              },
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
          { flex: '1 1 520px', minWidth: '0', gap: 'region' },
          col(
            { gap: 'peers' },
            when(`${profile('who')}.bio`, t({ fontSize: '400', lineHeight: 'relaxed' }, $(`${profile('who')}.bio`))),
            when(
              `${INTRO}.status`,
              row(
                { gap: '150', ay: 'center' },
                icon('chat-circle-dots', { size: 'sm', color: 'text-muted' }),
                t({ fontSize: '200', color: 'text-muted' }, $(`${INTRO}.status`)),
              ),
            ),
          ),
          row(
            { r: 'surface', bg: 'surface', border: '1px solid border', overflow: 'hidden' },
            stat('count(local.posts)', 'Posts'),
            stat('count(local.replies)', 'Replies'),
            stat(`count(local.events.filter(e, who in ${hostsOf('e')}))`, 'Events hosted', true),
          ),
          row(
            { gap: 'region', borderBottom: '1px solid border' },
            ...(['posts', 'replies', 'photos'] as const).map((tab) =>
              press(
                { $setLocal: 'tab', value: tab },
                {
                  gap: '150',
                  ay: 'center',
                  /* pinned: tab button's inset */ py: '300',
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
                  ...(tab === 'posts' ? [t({ fontSize: '100', color: 'text-muted' }, $('count(local.posts)'))] : []),
                ],
              ),
            ),
          ),
          when(
            "local.tab == 'posts'",
            col({ gap: 'group' }, each('local.posts', 'post', postCard('post'))),
            when(
              "local.tab == 'photos'",
              {
                type: 'Grid',
                props: { minChildWidth: '160px', gap: 'related' },
                children: [
                  each(
                    'local.posts.map(p, p.children.filter(c, c.src)).filter(l, count(l) > 0)',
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
                { gap: 'peers' },
                each(
                  'local.replies',
                  'r',
                  card(
                    { p: '400', gap: 'tight' },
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
          { flex: '0 1 300px', minWidth: '260px', gap: 'group' },
          when(
            `count(${interestsOf('who')}) > 0`,
            card(
              { p: '400', gap: 'peers' },
              t({ fontSize: '200', fontWeight: 'semibold' }, 'Into'),
              row(
                { gap: '150', wrap: true },
                each(
                  interestsOf('who'),
                  'interest',
                  press(
                    go('~/members', '{ q: interest }'),
                    { px: '200', height: '24px', r: 'pill', bg: 'accent-soft' },
                    [t({ fontSize: '100', fontWeight: 'medium', color: 'accent-text' }, $('interest'))],
                  ),
                ),
              ),
            ),
          ),
          when(
            `count(${BOTH_GOING}) > 0 && !(who in identity.ownDids)`,
            card(
              { p: '400', gap: 'related' },
              t({ fontSize: '200', fontWeight: 'semibold' }, 'You’re both going'),
              each(
                BOTH_GOING,
                'event',
                press(
                  go('~/events', '{ id: event.id }'),
                  { width: '100%', gap: 'peers', py: 'item', r: '400', hoverProps: { bg: 'item-hover' } },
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
  introduce,
);

export const profileView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'hollyhock-profile',
  meta: { name: 'Profile', description: 'A member', icon: 'user', role: 'view', segment: 'profile' },
  type: 'Column',
  props: { width: '100%' },
  $localState: {
    tab: { type: 'string', initial: 'posts' },
    introducing: { type: 'boolean', initial: false },
    ...POST_STATE,
    pronouns: { type: 'string', initial: '' },
    interests: { type: 'string', initial: '' },
    status: { type: 'string', initial: '' },
  },
  $queries: {
    ...POST_QUERIES,
    ...EVENT_QUERIES,
    posts: {
      entity: 'CollectionBlock',
      where: { kind: 'post', author: $(AUTHORS) },
      include: POST_INCLUDE,
      order: { createdAt: 'desc' },
    },
    replies: { entity: 'CollectionBlock', where: { kind: 'reply', author: $(AUTHORS) }, order: { createdAt: 'desc' } },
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
const SHOWN = `${NOTICES}.filter(n, local.kind == 'all' || n.kind == local.kind || (local.kind == 'event' && n.kind in ['going', 'maybe']))`;

/**
 * How far the reader had looked before they opened the page. Opening it moves their marker, so the
 * way in says where it was; come to by a link, it is where the marker is now.
 */
const SINCE = `(!navigation.params.since ? ${SEEN} : navigation.params.since == '0' ? 0 : time(navigation.params.since))`;

const group = (label: string, filter: string): SchemaNode =>
  when(
    `count(${SHOWN}.filter(n, ${filter})) > 0`,
    col(
      { gap: 'related' },
      t({ variant: 'overline', fontSize: '100', color: 'text-muted', px: '100' }, label),
      col(
        { r: 'surface', bg: 'surface', border: '1px solid border', overflow: 'hidden', shadow: 'sm' },
        each(`${SHOWN}.filter(n, ${filter})`, 'notice', noticeRow('notice', `time(notice.at) > ${SINCE}`)),
      ),
    ),
  );

export const notificationsView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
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
  $queries: NOTICE_QUERIES,
  children: [
    pageHead(
      `count(${NOTICES}.filter(n, time(n.at) > ${SINCE})) + ' new'`,
      'Notifications',
      when(
        `count(${NOTICES}.filter(n, time(n.at) > ${SINCE})) > 0`,
        press(
          [{ $invoke: 'navigation.navigate', args: ['~/notifications', $('{ query: {} }')] }, markSeen],
          {
            gap: '150',
            /* pinned: pill button's inset */ px: '300',
            height: '32px',
            r: 'pill',
            hoverProps: { bg: 'item-hover' },
          },
          [
            icon('checks', { size: 'sm', color: 'text-muted' }),
            t({ fontSize: '200', fontWeight: 'semibold', color: 'text-muted' }, 'Mark all read'),
          ],
        ),
      ),
    ),
    row(
      { gap: 'related', wrap: true },
      each(FILTERS, 'f', chip($('f.label'), 'local.kind == f.id', { $setLocal: 'kind', value: $('f.id') })),
    ),
    when(
      `count(${SHOWN}) > 0`,
      col(
        { gap: 'region' },
        group('Today', `time(n.at) >= time(${TODAY})`),
        group('Earlier', `time(n.at) < time(${TODAY})`),
      ),
      card(
        { p: '800', ax: 'center', gap: 'related' },
        icon('bell-simple', { size: 'xl', color: 'text-faint' }),
        t({ fontSize: '400', fontWeight: 'semibold' }, 'All caught up'),
        t({ fontSize: '200', color: 'text-muted' }, 'Replies, mentions and who is coming to your events show up here.'),
      ),
    ),
  ],
};
