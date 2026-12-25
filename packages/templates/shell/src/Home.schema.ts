/**
 * Home: the person's own page across every space they are in, where WE opens.
 *
 * A template with the `dashboard` role, made of cards that each read across spaces: what is waiting
 * on the person (Activity's `needs`), what is new in each space (Activity's `items` and
 * `unseenSpaces`), their jobs and the week's events (a `$query` over `weApp.spaces.orderedDatasets`,
 * every row carrying the space it came from), a note only they see (the notes module's part), and
 * their spaces. Nothing here is a store of its own: each card is drawn from what the host already
 * answers, so a dashboard a person designs can place the same cards.
 */
import type { SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';

import { panelCard, words } from './spaces/panelParts.ts';

const ME = 'identity.ownProfile';
const MY_ID = 'last(identity.ownDids)';
const NEEDS = 'weApp.activity.needs';
const SPACES = "filter(shell.spaces, { kind: ['personal', 'shared'] })";
/** The space a row read across spaces came from, by the field naming its dataset. */
const spaceOf = (row: string, field = '$dataset'): string => `find(shell.spaces, { id: ${row}.${field} })`;

/** A space's tile, small, in its own colour: how every row says which space it is about. */
const spaceChip = (image: string, name: string, id: string, hue: string, size = '600'): SchemaNode => ({
  type: 'we-avatar',
  props: {
    image: { $: image },
    initials: { $: name },
    hash: { $: id },
    hue: { $: hue },
    size,
    shape: 'tile',
    fill: 'vivid',
    flexShrink: '0',
  },
});

/** A row in a card's list: pressable, a chip at its start, two lines, something small at its end. */
function row(opts: {
  chip: SchemaNode;
  title: { $: string };
  sub: { $: string };
  end?: SchemaNode;
  onClick: SchemaProp;
  muted?: string;
}): SchemaNode {
  return {
    type: 'Row',
    props: {
      role: 'button',
      tabindex: 0,
      cursor: 'pointer',
      onClick: opts.onClick,
      gap: '250',
      ay: 'center',
      px: '200',
      py: 'item',
      r: 'item',
      minWidth: '0',
      hoverProps: { bg: 'item-hover' },
      transition: 'background-color 150',
      ...(opts.muted ? { opacity: { $: `${opts.muted} ? '600' : '1'` } } : {}),
    },
    children: [
      opts.chip,
      {
        type: 'Column',
        props: { gap: '0', flex: '1', minWidth: '0' },
        children: [
          words([opts.title], { fontSize: '200', truncate: true }),
          words([opts.sub], { fontSize: '100', color: 'text-muted', truncate: true }),
        ],
      },
      ...(opts.end ? [opts.end] : []),
    ],
  };
}

/** What a card says while it has nothing to show. */
const quiet = (when: string, text: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: when },
    then: words([text], { fontSize: '100', color: 'text-muted', px: '200', py: 'item' }),
  },
});

/** A card's title, with a count beside it while there is one. */
const titled = (icon: string, title: string, count?: string): SchemaNode => ({
  type: 'Row',
  props: { gap: 'related', ay: 'center' },
  children: [
    { type: 'we-icon', props: { name: icon, size: '400', color: 'text-muted' } },
    words([title], { variant: 'body', fontWeight: 'medium', tag: 'h2' }),
    ...(count
      ? [
          {
            type: '$if',
            props: {
              condition: { $: `${count} > 0` },
              then: { type: 'we-badge', props: { size: 'xs', tone: 'accent' }, children: [{ $: `${count}` }] },
            },
          } as SchemaNode,
        ]
      : []),
  ],
});

/** A card with its own title row and, at the right, a link. */
const card = (head: SchemaNode, body: SchemaNode[], link?: SchemaNode): SchemaNode =>
  panelCard({
    children: [
      {
        type: 'Row',
        props: { gap: 'peers', ay: 'center', ax: 'between', width: '100%', mb: '200' },
        children: [head, ...(link ? [link] : [])],
      },
      ...body,
    ],
  });

const linkButton = (label: string, onClick: SchemaProp): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'ghost', size: 'sm', onClick, color: 'accent-text' },
  children: [label],
});

// ─── The cards ────────────────────────────────────────────────────────────────

/** What is waiting on the person, in every space: votes, assignments. Activity's `needs`. */
const waitingOnYou = card(
  titled('hand-pointing', 'Waiting on you', `count(${NEEDS})`),
  [
    {
      type: '$each',
      props: { items: { $: `slice(${NEEDS}, 0, 5)` }, as: 'need' },
      children: [
        row({
          chip: spaceChip('need.spaceAvatar', 'need.spaceName', 'need.spaceId', `${spaceOf('need', 'spaceId')}.hue`),
          title: { $: "need.kind == 'assigned' ? 'Assigned: ' + need.about : need.about" },
          sub: { $: "need.kind == 'step' ? need.note : need.spaceName" },
          end: {
            type: 'we-icon',
            props: { name: { $: "need.kind == 'assigned' ? 'check-circle' : 'flag'" }, color: 'text-faint' },
          },
          onClick: { $invoke: 'weApp.activity.openItem', args: [{ $: 'need.id' }] },
        }),
      ],
    },
    quiet(`count(${NEEDS}) == 0`, 'Nothing is waiting on you.'),
  ],
  linkButton('Open Activity', { $invoke: 'shell.openView', args: ['activity'] }),
);

/** What happened in each space since the person last looked: the latest line, and how many. */
const newInYourSpaces = card(titled('chats-circle', 'New in your spaces'), [
  {
    type: '$each',
    props: { items: { $: SPACES }, as: 'space' },
    children: [
      {
        type: '$each',
        props: {
          items: { $: '[first(filter(weApp.activity.items, { spaceId: space.id }))]' },
          as: 'latest',
        },
        children: [
          row({
            chip: spaceChip('space.avatar', 'space.name', 'space.id', 'space.hue'),
            title: { $: 'space.name' },
            sub: { $: "latest ? latest.author + ': ' + (latest.text ? latest.text : latest.about) : 'Nothing new'" },
            end: {
              type: '$if',
              props: {
                condition: { $: 'space.id in weApp.activity.unseenSpaces' },
                then: { type: 'we-badge', props: { size: 'xs' }, children: ['New'] },
              },
            },
            onClick: { $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.id' }] },
            muted: '!(space.id in weApp.activity.unseenSpaces)',
          }),
        ],
      },
    ],
  },
  quiet(`count(${SPACES}) == 0`, 'You are not in any spaces yet.'),
]);

/*
  The week's events, chosen on this side. A date range in a `$query` compares two strings, and a
  backend that compares number bounds only refuses it, which left the card empty there. So the query
  asks for the latest-starting events and this keeps the ones in the coming week, soonest first.
*/
const WEEK =
  "slice(sortBy(filter(local.week, { startDate: { gte: today(), lt: today({ days: 8 }) } }), 'startDate'), 0, 6)";

/** The week's events across every space, soonest first. */
const thisWeek = card(titled('calendar-blank', 'This week'), [
  {
    type: '$each',
    props: { items: { $: WEEK }, as: 'when' },
    children: [
      row({
        chip: spaceChip(
          `${spaceOf('when')}.avatar`,
          `${spaceOf('when')}.name`,
          'when.$dataset',
          `${spaceOf('when')}.hue`,
        ),
        title: { $: 'when.title' },
        sub: { $: `${spaceOf('when')}.name` },
        end: {
          type: 'we-timestamp',
          props: { value: { $: 'when.startDate' }, glance: true, fontSize: '100', color: 'text-muted' },
        },
        onClick: { $invoke: 'navigation.navigateToSpace', args: [{ $: 'when.$dataset' }] },
      }),
    ],
  },
  quiet(`answered(local.weekStatus) && count(${WEEK}) == 0`, 'Nothing on this week.'),
]);

/** The person's jobs in every space, by when they are due. */
const yourJobs = card(titled('check-circle', 'Your jobs', "count(local.jobs.filter(x, x.status != 'done'))"), [
  {
    type: '$each',
    props: { items: { $: 'local.jobs' }, as: 'job' },
    children: [
      row({
        chip: spaceChip(
          `${spaceOf('job')}.avatar`,
          `${spaceOf('job')}.name`,
          'job.$dataset',
          `${spaceOf('job')}.hue`,
          '500',
        ),
        title: { $: 'job.title' },
        sub: { $: `${spaceOf('job')}.name + (job.dueDate ? ' · due ' + job.dueDate : '')` },
        end: {
          type: 'we-icon',
          props: {
            name: { $: "job.status == 'done' ? 'check-square' : 'square'" },
            color: { $: "job.status == 'done' ? 'accent-text' : 'text-faint'" },
          },
        },
        onClick: { $invoke: 'navigation.navigateToSpace', args: [{ $: 'job.$dataset' }] },
        muted: "job.status == 'done'",
      }),
    ],
  },
  quiet('answered(local.jobsStatus) && count(local.jobs) == 0', 'No jobs are yours right now.'),
]);

/** A note only the person sees: the notes module's own, where notes are installed. */
const quickNote: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: '!!modules.notes' },
    then: card(titled('note-pencil', 'Quick note'), [{ type: '$part', props: { id: 'notes.quickNote' } }]),
  },
};

/** The person's spaces, as covers to go into. */
const yourSpaces = card(titled('squares-four', 'Your spaces'), [
  {
    type: 'Grid',
    props: { minChildWidth: '180px', gap: 'related', width: '100%' },
    children: [
      {
        type: '$each',
        props: { items: { $: SPACES }, as: 'space' },
        children: [
          {
            type: 'Column',
            props: {
              role: 'button',
              tabindex: 0,
              cursor: 'pointer',
              onClick: { $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.id' }] },
              r: 'surface',
              overflow: 'hidden',
              border: '1px solid border',
              bg: 'page',
              hoverProps: { borderColor: 'border-hover' },
              transition: 'border-color 150',
              minWidth: '0',
            },
            children: [
              {
                type: 'Column',
                props: {
                  position: 'relative',
                  height: '56px',
                  bgImage: { $: 'space.coverImage ? space.coverImage : seededCover(space.id, space.hue)' },
                  bgFit: 'cover',
                },
              },
              {
                type: 'Column',
                props: { gap: 'related', p: '300', minWidth: '0' },
                children: [
                  spaceChip('space.avatar', 'space.name', 'space.id', 'space.hue', '700'),
                  words([{ $: 'space.name' }], { fontSize: '200', fontWeight: 'medium', truncate: true }),
                ],
              },
            ],
          },
        ],
      },
    ],
  },
]);

/** No spaces yet: where to start, rather than an empty dashboard. */
const start: SchemaNode = panelCard({
  title: 'Start with a space',
  sub: 'A space is where a group keeps what it shares. Make one, or join one you were invited to.',
  children: [
    {
      type: 'Row',
      props: { gap: 'related', wrap: true },
      children: [
        {
          type: 'we-button',
          props: { variant: 'solid', onClick: { $invoke: 'shell.openCreateSpace' } },
          children: [{ type: 'we-icon', props: { name: 'plus' } }, 'Make a space'],
        },
        {
          type: 'we-button',
          props: { variant: 'outline', onClick: { $invoke: 'shell.openJoinSpace' } },
          children: [{ type: 'we-icon', props: { name: 'link' } }, 'Join with a link'],
        },
      ],
    },
  ],
});

/** A column of cards. */
const column = (children: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props: { gap: 'peers', minWidth: '0' },
  children,
});

const dashboard: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', width: '100%' },
  $queries: {
    jobs: {
      entity: 'TaskBlock',
      dataset: 'weApp.spaces.orderedDatasets',
      where: { assignee: { $: MY_ID } },
      order: { dueDate: 'asc' },
      limit: 6,
    },
    week: {
      entity: 'EventBlock',
      dataset: 'weApp.spaces.orderedDatasets',
      order: { startDate: 'desc' },
      limit: 60,
    },
  },
  children: [
    {
      type: 'Grid',
      props: { columns: 1, mdUpProps: { columns: 3 }, gap: 'peers', width: '100%', ay: 'start' },
      children: [column([waitingOnYou, quickNote]), column([thisWeek, yourJobs]), column([newInYourSpaces])],
    },
    yourSpaces,
  ],
};

export const homeTemplate: TemplateSchema = {
  schemaVersion: 2,
  meta: { name: 'Home', description: 'Your page across every space you are in', icon: 'house', role: 'page' },
  type: 'Column',
  props: { width: '100%', minHeight: '100%', bg: 'chrome', ax: 'center' },
  children: [
    {
      type: 'Column',
      props: { gap: 'group', width: '100%', maxWidth: '1320px', px: 'gutter', py: '700' },
      children: [
        {
          type: 'Column',
          props: { gap: 'related' },
          children: [
            words([{ $: `${ME}.firstName ? 'Hello, ' + ${ME}.firstName : 'Hello'` }], {
              fontSize: '700',
              fontWeight: 'medium',
              tag: 'h1',
            }),
            words(
              [
                {
                  $: `count(${NEEDS}) == 1 ? 'One thing is waiting on you.' : count(${NEEDS}) > 1 ? count(${NEEDS}) + ' things are waiting on you.' : 'Nothing is waiting on you.'`,
                },
              ],
              { fontSize: '200', color: 'text-muted' },
            ),
          ],
        },
        {
          type: '$if',
          props: { condition: { $: `count(${SPACES}) == 0` }, then: start, else: dashboard },
        },
      ],
    },
  ],
};
