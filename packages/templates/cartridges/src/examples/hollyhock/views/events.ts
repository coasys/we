/**
 * Events: what is coming up as a list or a month (`?view=month`), and one event opened (`?id=`) —
 * its picture, when and where, what it is, what to bring, the comments, and the reader's answer.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import {
  coverOf,
  EVENT_QUERIES,
  eventRow,
  goingOf,
  hostsOf,
  maybeOf,
  myAnswer,
  sayAbout,
  timeRange,
  topicChip,
  topicPicker,
  UPCOMING,
  whenOf,
} from '../parts.ts';
import {
  $,
  avatar,
  card,
  CHANNELS,
  col,
  each,
  go,
  icon,
  labelled,
  ME,
  PEOPLE_QUERIES,
  press,
  profile,
  reactions,
  row,
  secondary,
  SIGNAL_QUERIES,
  t,
  topicOf,
  topicTone,
  when,
} from '../ui.ts';

/**
 * The event on screen, read by the id in the address. In a handler `event` is what was emitted, which
 * hides a loop variable of that name, so a handler on the event page reads the event through this.
 */
const HERE = 'find(local.events, { id: navigation.params.id })';

const segmented = (label: string, iconName: string, value: string): SchemaNode =>
  press(
    { $setLocal: 'view', value },
    {
      gap: 'related',
      height: '34px',
      /* pinned: pill tab's inset */ px: '300',
      flex: '0 0 auto',
      r: 'pill',
      bg: $(`local.view == '${value}' ? 'surface' : 'transparent'`),
      shadow: $(`local.view == '${value}' ? 'sm' : 'none'`),
      hoverProps: { bg: $(`local.view == '${value}' ? 'surface' : 'item-hover'`) },
    },
    [
      icon(iconName, { size: 'sm', color: $(`local.view == '${value}' ? 'text' : 'text-muted'`) }),
      t(
        { fontSize: '200', fontWeight: 'semibold', color: $(`local.view == '${value}' ? 'text' : 'text-muted'`) },
        label,
      ),
    ],
  );

const head: SchemaNode = row(
  { ax: 'between', ay: 'end', gap: 'group', wrap: true },
  col(
    { gap: 'tight' },
    t(
      { fontSize: '200', color: 'text-muted' },
      $(
        `count(${UPCOMING}) + ' coming up · ' + count(${UPCOMING}.filter(e, ${myAnswer('e')} == 'going')) + ' you’re going to'`,
      ),
    ),
    t({ variant: 'heading-lg', fontSize: '600', tag: 'h1', mdUpProps: { fontSize: '700' } }, 'Events'),
  ),
  row(
    { gap: 'peers', ay: 'center', wrap: true },
    row(
      { p: '50', gap: 'lines', r: 'pill', flex: '0 0 auto', bg: 'surface-sunken', border: '1px solid border' },
      segmented('List', 'list-bullets', 'list'),
      segmented('Month', 'squares-four', 'month'),
    ),
    {
      type: 'we-button',
      props: { variant: 'solid', size: 'md', onClick: { $setLocal: 'creating', value: true } },
      children: [icon('plus', { size: 'sm' }), 'New event'],
    },
  ),
);

const list: SchemaNode = col(
  { gap: 'peers' },
  t(
    {
      variant: 'overline',
      fontSize: '100',
      color: 'text-muted',
      px: '100',
      /* pinned: space above a section label */ pt: '300',
    },
    'Coming up',
  ),
  when(
    `count(${UPCOMING}) > 0`,
    each(UPCOMING, 'event', eventRow('event')),
    card(
      { p: '800', ax: 'center', gap: 'related' },
      icon('calendar-blank', { size: 'xl', color: 'accent-text' }),
      t({ fontSize: '400', fontWeight: 'semibold' }, 'Nothing planned yet'),
      t({ fontSize: '200', color: 'text-muted' }, 'When somebody plans something, it shows up here.'),
    ),
  ),
);

// ------------------------------------------------------------------------------------ the month

const DAYS = 'calendarMonth({ offset: local.month, weekStartsOn: 1 })';
const ON_DAY = `local.events.filter(e, startsWith(${whenOf('e')}.startDate, day.date))`;

const month: SchemaNode = card(
  { overflow: 'hidden' },
  row(
    {
      ax: 'between',
      ay: 'center',
      /* pinned: month header's inset, wider than a bar */ px: '500',
      py: 'bar',
      borderBottom: '1px solid border',
    },
    row(
      { gap: 'peers', ay: 'center' },
      t({ variant: 'heading-sm', fontSize: '500' }, $('monthLabel({ offset: local.month })')),
      {
        type: 'we-button',
        props: {
          variant: 'outline',
          size: 'sm',
          square: true,
          label: 'Previous month',
          onClick: { $setLocal: 'month', value: $('local.month - 1') },
        },
        children: [icon('caret-left', { size: 'sm' })],
      },
      secondary('Today', { $setLocal: 'month', value: 0 }),
      {
        type: 'we-button',
        props: {
          variant: 'outline',
          size: 'sm',
          square: true,
          label: 'Next month',
          onClick: { $setLocal: 'month', value: $('local.month + 1') },
        },
        children: [icon('caret-right', { size: 'sm' })],
      },
    ),
    row(
      { gap: 'related', display: 'none', mdUpProps: { display: 'flex' } },
      each('local.topics', 'topic', topicChip('topic')),
    ),
  ),
  {
    type: 'Grid',
    props: { template: 'repeat(7, minmax(0, 1fr))', gap: '0' },
    children: [
      each(
        "['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']",
        'name',
        row(
          { px: 'item', py: 'item', borderBottom: '1px solid border' },
          t({ variant: 'overline', fontSize: '100', color: 'text-muted' }, $('name')),
        ),
      ),
      each(
        DAYS,
        'day',
        col(
          {
            minHeight: '112px',
            p: '200',
            gap: 'tight',
            borderRight: '1px solid border',
            borderBottom: '1px solid border',
            bg: $("day.inMonth ? 'surface' : 'surface-sunken'"),
            hoverProps: { bg: $("day.inMonth ? 'surface-hover' : 'surface-sunken'") },
          },
          row(
            {
              width: '28px',
              height: '28px',
              r: 'full',
              ax: 'center',
              ay: 'center',
              bg: $("day.isToday ? 'accent' : 'transparent'"),
            },
            t(
              {
                fontSize: '200',
                fontWeight: 'semibold',
                color: $("day.isToday ? 'on-accent' : day.inMonth ? 'text' : 'text-faint'"),
              },
              $('day.day'),
            ),
          ),
          each(
            ON_DAY,
            'event',
            press(
              go('~/events', '{ id: event.id }'),
              {
                width: '100%',
                direction: 'column',
                ay: 'start',
                px: '200',
                py: '100',
                r: '300',
                bg: $(
                  `${myAnswer('event')} == 'going' ? ${topicTone(topicOf('event'))} : ${topicTone(topicOf('event'))} + '-soft'`,
                ),
                borderLeft: $(`'3px solid ' + ${topicTone(topicOf('event'))}`),
                hoverProps: { filter: 'brightness(0.97)' },
              },
              [
                {
                  type: 'we-timestamp',
                  props: {
                    value: $(`${whenOf('event')}.startDate`),
                    hour: '2-digit',
                    minute: '2-digit',
                    hourCycle: 'h23',
                    fontSize: '50',
                    color: $(`${myAnswer('event')} == 'going' ? 'white' : ${topicTone(topicOf('event'))} + '-text'`),
                  },
                },
                t(
                  {
                    fontSize: '100',
                    fontWeight: 'semibold',
                    truncate: true,
                    maxWidth: '100%',
                    color: $(`${myAnswer('event')} == 'going' ? 'white' : ${topicTone(topicOf('event'))} + '-text'`),
                  },
                  $('event.title'),
                ),
              ],
            ),
          ),
        ),
      ),
    ],
  },
);

// ------------------------------------------------------------------------------------ one event

const ANSWERS = `[
  { slug: 'going', label: 'Going' },
  { slug: 'maybe', label: 'Maybe' },
  { slug: 'not-going', label: 'Can’t go' }
]`;

const fact = (iconName: string | null, lead: SchemaNode | null, title: SchemaNode, sub: SchemaNode): SchemaNode =>
  row(
    {
      flex: '1 1 180px',
      gap: 'peers',
      ay: 'center',
      p: '300',
      r: 'surface',
      bg: 'surface',
      border: '1px solid border',
      minWidth: '0',
    },
    lead ??
      row(
        { width: '40px', height: '40px', r: '400', bg: 'accent-soft', ax: 'center', ay: 'center', flex: '0 0 auto' },
        icon(iconName!, { color: 'accent-text' }),
      ),
    col({ flex: '1', minWidth: '0', gap: 'lines' }, title, sub),
  );

/** Whether the reader is one of its hosts, who is coming without being asked. */
const HOSTING = `${hostsOf('event')}.exists(h, h in identity.ownDids)`;

const rsvpCard: SchemaNode = card(
  { p: 'surface', gap: 'surface', shadow: 'md' },
  t({ fontSize: '300', fontWeight: 'semibold' }, $(`${HOSTING} ? 'You’re hosting this' : 'Are you going?'`)),
  when(
    `!${HOSTING}`,
    row(
      { gap: 'related', wrap: true },
      each(ANSWERS, 'answer', {
        type: 'we-button',
        props: {
          variant: $(`${myAnswer('event')} == answer.slug ? 'solid' : 'outline'`),
          size: 'sm',
          // In a handler `event` is what was emitted, so the event on screen is read by the id in the address.
          onClick: {
            $invoke: 'ops.core.respond',
            args: [$(`{ node: navigation.params.id, kind: ${myAnswer(HERE)} == answer.slug ? '' : answer.slug }`)],
          },
        },
        children: [
          when(`${myAnswer('event')} == answer.slug && answer.slug == 'going'`, icon('check', { size: 'sm' })),
          $('answer.label'),
        ],
      }),
    ),
  ),
  t(
    { fontSize: '200', color: 'text-muted' },
    $(
      `${HOSTING} ? 'Everyone coming is listed below.' : ${myAnswer('event')} == 'going' ? 'You’re going. ' + first(split(${profile(`first(${hostsOf('event')})`)}.name, ' ')) + ' will say here if plans change.' : ${myAnswer('event')} == 'maybe' ? 'You might come. Say when you know.' : 'Let the hosts know if you can make it.'`,
    ),
  ),
  row(
    { gap: 'peers', pt: '400', borderTop: '1px solid border', wrap: true, ay: 'center' },
    {
      type: 'we-link',
      props: {
        href: $(
          `calendarFile({ title: event.title, start: ${whenOf('event')}.startDate, end: ${whenOf('event')}.endDate, location: find(local.places, { id: ${whenOf('event')}.location }).name, description: event.textContent, uid: event.id })`,
        ),
        download: $("slug(event.title) + '.ics'"),
        underline: 'none',
        color: 'text',
      },
      children: [secondary('Add to calendar', null, 'calendar-plus')],
    },
    when(
      'count(local.rooms) > 0',
      press(
        [
          {
            $invoke: 'ops.core.createPost',
            args: [
              $(
                `{ root: { kind: 'message', mode: 'document', textContent: 'Come along to ' + ${HERE}.title + '?' }, blocks: [{ key: 'event', entity: 'EmbedBlock', fields: { target: navigation.params.id, targetType: 'CollectionBlock', label: ${HERE}.title, displayMode: 'card' } }], container: first(local.rooms).id }`,
              ),
            ],
            onSuccess: [{ $setLocal: 'invited', value: $('navigation.params.id') }],
          },
        ],
        { gap: '150', px: '200', height: '32px', r: 'pill', hoverProps: { bg: 'item-hover' } },
        [
          icon($("local.invited == event.id ? 'check' : 'arrow-up-right'"), { size: 'sm', color: 'text-muted' }),
          t(
            { fontSize: '200', fontWeight: 'semibold', color: 'text-muted' },
            $(
              "local.invited == event.id ? 'Shared in #' + first(local.rooms).title : 'Invite in #' + first(local.rooms).title",
            ),
          ),
        ],
      ),
    ),
  ),
);

const person = (did: string, host: string): SchemaNode =>
  press(
    go('~/profile', `{ id: ${did} }`),
    { direction: 'column', ay: 'center', gap: 'tight', p: '100', r: '400', hoverProps: { bg: 'item-hover' } },
    [
      col(
        { position: 'relative' },
        avatar(did, 'md'),
        when(
          host,
          row(
            {
              position: 'absolute',
              bottom: '-100',
              left: '50%',
              x: '-50%',
              px: '100',
              r: 'pill',
              bg: 'surface-inverse',
            },
            t({ fontSize: '9px', fontWeight: 'bold', color: 'on-inverse', whiteSpace: 'nowrap' }, 'HOST'),
          ),
        ),
      ),
      t(
        { fontSize: '100', color: 'text-muted', truncate: true, maxWidth: '64px' },
        $(`first(split(${profile(did)}.name, ' '))`),
      ),
    ],
  );

const roster: SchemaNode = card(
  { p: '400', gap: 'surface' },
  row(
    { p: '50', r: 'pill', bg: 'surface-sunken', border: '1px solid border' },
    ...(['going', 'maybe'] as const).map((tab) =>
      press(
        { $setLocal: 'roster', value: tab },
        {
          flex: '1',
          width: '100%',
          ax: 'center',
          gap: 'related',
          height: '32px',
          r: 'pill',
          bg: $(`local.roster == '${tab}' ? 'surface' : 'transparent'`),
          shadow: $(`local.roster == '${tab}' ? 'sm' : 'none'`),
        },
        [
          t(
            { fontSize: '200', fontWeight: 'medium', color: $(`local.roster == '${tab}' ? 'text' : 'text-muted'`) },
            tab === 'going' ? 'Going' : 'Maybe',
          ),
          t(
            { fontSize: '100', color: 'text-muted' },
            $(`count(${tab === 'going' ? goingOf('event') : maybeOf('event')})`),
          ),
        ],
      ),
    ),
  ),
  {
    type: 'Grid',
    props: { template: 'repeat(4, minmax(0, 1fr))', gap: 'related' },
    children: [
      each(
        `local.roster == 'going' ? ${goingOf('event')} : ${maybeOf('event')}`,
        'who',
        person('who', `who in ${hostsOf('event')}`),
      ),
    ],
  },
);

const detail: SchemaNode = each(
  'local.events.filter(e, e.id == navigation.params.id)',
  'event',
  col(
    { gap: 'region', width: '100%' },
    press(
      go('~/events', '{}'),
      { gap: '150', px: '200', height: '32px', r: 'pill', hoverProps: { bg: 'item-hover' } },
      [
        icon('caret-left', { size: 'sm', color: 'text-muted' }),
        t({ fontSize: '200', fontWeight: 'medium', color: 'text-muted' }, 'Events'),
      ],
    ),
    when(
      `${coverOf('event')}.src`,
      col(
        {
          width: '100%',
          height: '160px',
          r: 'surface',
          overflow: 'hidden',
          border: '1px solid border',
          mdUpProps: { height: '260px' },
        },
        {
          type: 'we-image',
          props: { src: $(`${coverOf('event')}.src`), alt: '', fit: 'cover', width: '100%', height: '100%' },
        },
      ),
    ),
    row(
      { gap: '600', ay: 'start', wrap: true },
      col(
        { flex: '1 1 480px', minWidth: '0', gap: 'region' },
        col(
          { gap: 'peers', ax: 'start' },
          topicChip(topicOf('event')),
          t({ variant: 'heading-xl', fontSize: '800', tag: 'h1', lineHeight: 'tight' }, $('event.title')),
          row(
            { gap: 'related', ay: 'center' },
            {
              type: 'AvatarStack',
              props: {
                avatars: $(`${hostsOf('event')}.map(d, { image: ${profile('d')}.avatar, hash: d })`),
                size: 'xs',
              },
            },
            t({ fontSize: '200', color: 'text-muted' }, 'Hosted by'),
            t(
              { fontSize: '200', fontWeight: 'semibold' },
              $(`join(${hostsOf('event')}.map(d, ${profile('d')}.name), ' & ')`),
            ),
          ),
        ),
        row(
          { gap: 'peers', wrap: true },
          fact(
            null,
            col(
              {
                width: '40px',
                flex: '0 0 auto',
                r: '300',
                overflow: 'hidden',
                border: '1px solid border',
                ax: 'center',
              },
              row(
                { width: '100%', ax: 'center', bg: 'accent' },
                {
                  type: 'we-timestamp',
                  props: {
                    value: $(`${whenOf('event')}.startDate`),
                    month: 'short',
                    fontSize: '9px',
                    fontWeight: 'bold',
                    color: 'on-accent',
                    textTransform: 'uppercase',
                  },
                },
              ),
              {
                type: 'we-timestamp',
                props: {
                  value: $(`${whenOf('event')}.startDate`),
                  day: 'numeric',
                  fontSize: '400',
                  fontWeight: 'bold',
                },
              },
            ),
            {
              type: 'we-timestamp',
              props: {
                value: $(`${whenOf('event')}.startDate`),
                weekday: 'short',
                day: 'numeric',
                month: 'long',
                fontSize: '200',
                fontWeight: 'semibold',
              },
            },
            timeRange(whenOf('event'), { fontSize: '100', color: 'text-muted' }),
          ),
          fact(
            'map-pin',
            null,
            t(
              { fontSize: '200', fontWeight: 'semibold' },
              $(
                `find(local.places, { id: ${whenOf('event')}.location }) ? find(local.places, { id: ${whenOf('event')}.location }).name : 'Place to be decided'`,
              ),
            ),
            t({ fontSize: '100', color: 'text-muted' }, $('spaceSettings.currentSpace.name')),
          ),
          fact(
            'users',
            null,
            t(
              { fontSize: '200', fontWeight: 'semibold' },
              $(`count(${goingOf('event')}) + ' going · ' + count(${maybeOf('event')}) + ' maybe'`),
            ),
            t({ fontSize: '100', color: 'text-muted' }, 'Open to everyone here'),
          ),
        ),
        t({ fontSize: '400', lineHeight: 'relaxed', whiteSpace: 'pre-line' }, $('event.textContent')),
        when(
          'event.children.exists(c, c.status)',
          col(
            { gap: 'peers' },
            t({ variant: 'heading-sm', fontSize: '400' }, 'What to bring'),
            each(
              'event.children.filter(c, c.status)',
              'task',
              row(
                { gap: 'peers', ay: 'center' },
                {
                  type: 'we-checkbox',
                  props: {
                    checked: $("task.status == 'done'"),
                    onChange: {
                      $invoke: 'record.update',
                      args: ['TaskBlock', $('task.id'), $("{ status: arg.detail ? 'done' : 'todo' }")],
                    },
                  },
                },
                t(
                  {
                    fontSize: '300',
                    color: $("task.status == 'done' ? 'text-muted' : 'text'"),
                    textDecoration: $("task.status == 'done' ? 'line-through' : 'none'"),
                  },
                  $('task.title'),
                ),
              ),
            ),
          ),
        ),
        col(
          { gap: 'group', /* pinned: space below the block above */ pt: '300' },
          t(
            { variant: 'heading-sm', fontSize: '400' },
            $("count(event.responses) + ' ' + plural(count(event.responses), 'comment', 'comments')"),
          ),
          each(
            'local.comments.filter(c, event.responses.exists(x, x == c.id || x.id == c.id))',
            'c',
            row(
              { gap: 'peers', ay: 'start' },
              avatar('c.author', 'md'),
              col(
                { flex: '1', minWidth: '0', gap: 'tight' },
                row(
                  { gap: 'related', ay: 'baseline' },
                  t({ fontSize: '200', fontWeight: 'semibold' }, $(`${profile('c.author')}.name`)),
                  {
                    type: 'we-timestamp',
                    props: {
                      value: $('c.createdAt'),
                      relative: true,
                      relativeStyle: 'narrow',
                      fontSize: '100',
                      color: 'text-faint',
                    },
                  },
                ),
                t({ fontSize: '300' }, $('c.textContent')),
                reactions('c', { size: 'xs' }),
              ),
            ),
          ),
          row(
            { gap: 'peers', ay: 'center' },
            avatar(ME, 'md'),
            col(
              { flex: '1', minWidth: '0' },
              {
                type: 'we-textarea',
                props: {
                  placeholder: 'Ask a question or say you’re bringing something…',
                  autoGrow: true,
                  rows: 1,
                  r: '600',
                  fontSize: '200',
                  value: $('local.comment'),
                  onInput: { $setLocal: 'comment', value: $('arg.detail') },
                },
              },
            ),
            {
              type: 'we-button',
              props: {
                variant: 'solid',
                size: 'sm',
                disabled: $("trim(local.comment ?? '') == ''"),
                onClick: [
                  {
                    $invoke: 'ops.core.createPost',
                    args: [
                      $(
                        "{ root: { kind: 'reply', mode: 'document', textContent: trim(local.comment) }, blocks: [], respondsTo: navigation.params.id, thread: navigation.params.id, threadEntity: 'CollectionBlock' }",
                      ),
                    ],
                    onSuccess: [{ $setLocal: 'comment', value: '' }],
                  },
                ],
              },
              children: ['Post'],
            },
          ),
        ),
      ),
      col({ flex: '0 1 320px', minWidth: '280px', gap: 'group', position: 'sticky', top: '24px' }, rsvpCard, roster),
    ),
  ),
);

/** Starting an event: what, when, where and a word about it. Whoever starts it hosts it. */
const NEW_RESET = ['newTitle', 'newStart', 'newEnd', 'newWhere', 'newAbout', 'topic'].map((name) => ({
  $setLocal: name,
  value: '',
}));
const newEvent: SchemaNode = when('local.creating', {
  type: 'we-modal',
  props: { size: 'md', close: [{ $setLocal: 'creating', value: false }, ...NEW_RESET] },
  children: [
    col(
      { gap: 'group', width: '100%' },
      t({ variant: 'heading-md' }, 'New event'),
      labelled('What', {
        type: 'we-input',
        props: {
          placeholder: 'What is happening',
          autofocus: true,
          value: $('local.newTitle'),
          onInput: { $setLocal: 'newTitle', value: $('arg.detail') },
        },
      }),
      row(
        { gap: 'peers', width: '100%', wrap: true },
        col(
          { flex: '1 1 200px' },
          labelled('Starts', {
            type: 'we-date-picker',
            props: {
              showTime: true,
              value: $('local.newStart'),
              onChange: { $setLocal: 'newStart', value: $('arg.detail') },
            },
          }),
        ),
        col(
          { flex: '1 1 200px' },
          labelled('Ends', {
            type: 'we-date-picker',
            props: {
              showTime: true,
              placeholder: 'Optional',
              value: $('local.newEnd'),
              onChange: { $setLocal: 'newEnd', value: $('arg.detail') },
            },
          }),
        ),
      ),
      labelled('Where', {
        type: 'we-input',
        props: {
          placeholder: 'A place, or a link',
          value: $('local.newWhere'),
          onInput: { $setLocal: 'newWhere', value: $('arg.detail') },
        },
      }),
      labelled('More about it', {
        type: 'we-textarea',
        props: {
          rows: 3,
          autoGrow: true,
          placeholder: 'What to expect, what to bring',
          value: $('local.newAbout'),
          onInput: { $setLocal: 'newAbout', value: $('arg.detail') },
        },
      }),
      labelled('Topic', topicPicker()),
      row(
        { gap: 'related', ax: 'end', width: '100%' },
        {
          type: 'we-button',
          props: { variant: 'ghost', onClick: [{ $setLocal: 'creating', value: false }, ...NEW_RESET] },
          children: ['Cancel'],
        },
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            disabled: $("trim(local.newTitle ?? '') == '' || !local.newStart"),
            onClick: [
              {
                $invoke: 'ops.core.createPost',
                args: [
                  $(
                    "{ root: { kind: 'event', mode: 'document', title: trim(local.newTitle), textContent: trim(local.newAbout ?? '') }, blocks: [], container: spaceSettings.currentSpace.root }",
                  ),
                ],
                onSuccess: [
                  // Its when, inside it, and where as a place of its own, made in the same write.
                  {
                    $invoke: 'ops.core.createRecord',
                    args: [
                      $(
                        "{ entity: 'EventBlock', fields: { title: trim(local.newTitle), startDate: local.newStart, endDate: local.newEnd ? local.newEnd : local.newStart }, relations: trim(local.newWhere ?? '') != '' ? [{ name: 'location', many: false, entries: [{ key: 'place', entity: 'LocationBlock', fields: { name: trim(local.newWhere) } }] }] : [], home: result }",
                      ),
                    ],
                  },
                  sayAbout,
                  { $setLocal: 'creating', value: false },
                  ...NEW_RESET,
                  { $invoke: 'navigation.navigate', args: ['~/events', $('{ query: { id: result } }')] },
                ],
              },
            ],
          },
          children: ['Create event'],
        },
      ),
    ),
  ],
});

export const eventsView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'hollyhock-events',
  meta: {
    name: 'Events',
    description: 'What’s on, and who’s going',
    icon: 'calendar-blank',
    role: 'view',
    segment: 'events',
  },
  type: 'Column',
  props: {
    width: '100%',
    maxWidth: '1064px',
    mx: 'auto',
    px: 'gutter',
    /* pinned: page body's top inset */ pt: '500',
    pb: '800',
    gap: 'region',
    mdUpProps: { px: '700', pt: '700' },
  },
  $localState: {
    view: { type: 'string', initial: 'list', syncParam: 'view' },
    month: { type: 'number', initial: 0 },
    roster: { type: 'string', initial: 'going' },
    creating: { type: 'boolean', initial: false },
    comment: { type: 'string', initial: '' },
    invited: { type: 'string', initial: '' },
    newTitle: { type: 'string', initial: '' },
    newStart: { type: 'string', initial: '' },
    newEnd: { type: 'string', initial: '' },
    newWhere: { type: 'string', initial: '' },
    newAbout: { type: 'string', initial: '' },
    topic: { type: 'string', initial: '' },
    topicName: { type: 'string', initial: '' },
  },
  $queries: {
    ...PEOPLE_QUERIES,
    ...SIGNAL_QUERIES,
    ...EVENT_QUERIES,
    rooms: CHANNELS,
    comments: {
      entity: 'CollectionBlock',
      where: { kind: 'reply' },
      include: { signals: true },
      order: { createdAt: 'asc' },
    },
  },
  children: [
    when(
      'navigation.params.id',
      detail,
      col({ gap: 'region', width: '100%' }, head, when("local.view == 'month'", month, list)),
    ),
    newEvent,
  ],
};
