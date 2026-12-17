/** What a member opens the space for: the week, the next thing on, the numbers, their jobs, what is coming. */
import type { Block } from '../part.ts';
import {
  $,
  adding,
  avatar,
  button,
  col,
  date,
  display,
  displayDate,
  each,
  faces,
  firstNameOf,
  grid,
  heading,
  icon,
  invoke,
  line,
  list,
  ME,
  meter,
  nameOf,
  nothing,
  number,
  press,
  row,
  set,
  small,
  strong,
  t,
  tag,
  TIME,
  WEEK,
  when,
} from '../ui.ts';

/** Everybody down as coming to an ev. */
const going = (event: string) =>
  `distinct(local.going.filter(g, g.node == ${event}.id && g.kind == 'going').map(g, g.agent))`;
const GOING = { entity: 'Involvement', where: { kind: 'going' } };
const EVENTS = { entity: 'EventBlock', order: { startDate: 'asc' as const } };
const UPCOMING = `local.events.filter(e, (e.endDate ? e.endDate : e.startDate) >= iso(time(today())))`;
const amGoing = (event: string) => `${going(event)}.exists(d, d in identity.ownDids)`;
const toggleGoing = (event: string) =>
  invoke('ops.core.setOwnInvolvement', $(`{ node: ${event}.id, kind: 'going', on: !${amGoing(event)} }`));

export const greeting: Block = {
  id: 'greeting',
  name: 'Greeting and week',
  description: 'Today’s date, a hello by name, and the week as a strip with a dot for each thing on.',
  icon: 'hand-waving',
  queries: { events: EVENTS },
  body: [
    col(
      { width: '100%', gap: '24px', mdUpProps: { direction: 'row', ax: 'between', ay: 'end' } },
      col(
        { gap: '8px', minWidth: '0' },
        date('today()', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          locale: 'en-GB',
          fontSize: '13px',
          fontWeight: 'semibold',
          color: 'text-muted',
        }),
        display('clamp(34px, 5vw, 56px)', { tag: 'h1' }, $(`\`Hello, \${${firstNameOf(ME)}}\``)),
      ),
      grid(
        { template: 'repeat(7, minmax(0, 1fr))', gap: '4px', mdUpProps: { width: '350px' } },
        each(
          WEEK,
          'day',
          col(
            {
              ax: 'center',
              gap: '2px',
              pt: '8px',
              pb: '10px',
              r: 'min(var(--we-theme-control-radius, var(--we-radius-400)), 18px)',
              bg: $("day.isToday ? 'surface-inverse' : 'transparent'"),
              color: $("day.isToday ? 'on-inverse' : 'text'"),
            },
            t(
              { fontSize: '13px', color: $("day.isToday ? 'on-inverse' : 'text-muted'"), lineHeight: '1.5' },
              $('day.label'),
            ),
            t({ fontSize: '19px', fontWeight: 'semibold', color: 'inherit', lineHeight: '1.5' }, $('day.day')),
            row(
              { gap: '3px', height: '5px' },
              each(
                'slice(local.events.filter(e, startsWith(iso(time(e.startDate)), day.date)), 0, 3)',
                'on',
                row({ width: '5px', height: '5px', r: 'full', bg: $("day.isToday ? 'warning' : 'accent'") }),
              ),
            ),
          ),
        ),
      ),
    ),
  ],
};

export const nextUp: Block = {
  id: 'next-up',
  name: 'Next up',
  description:
    'The next thing happening, in one band: the day as a big numeral, what it is, who is coming, and a button to say you are.',
  icon: 'megaphone-simple',
  queries: { events: EVENTS, going: GOING },
  body: [
    each(
      `slice(${UPCOMING}, 0, 1)`,
      'ev',
      col(
        {
          width: '100%',
          bg: 'accent',
          color: 'on-accent',
          r: 'surface',
          p: '22px',
          gap: '20px',
          mdUpProps: { p: '32px', direction: 'row', ay: 'center', gap: '32px' },
        },
        row(
          { gap: '20px', flex: '1', minWidth: '0', ay: 'stretch', mdUpProps: { gap: '32px' } },
          col(
            { gap: '12px', ay: 'center', flex: '0 0 auto' },
            displayDate('ev.startDate', { day: 'numeric' }, '64px', {
              lineHeight: '0.8',
              letterSpacing: '-0.05em',
              color: 'on-accent',
              mdUpProps: { fontSize: '92px' },
            }),
            col(
              { ay: 'center' },
              date('ev.startDate', { weekday: 'long', color: 'on-accent', fontWeight: 'semibold', fontSize: '16px' }),
              date('ev.startDate', { month: 'long', color: 'on-accent', opacity: 0.85, fontSize: '14px' }),
            ),
          ),
          row({ width: '1px', bg: 'on-accent', opacity: 0.35, flex: '0 0 auto' }),
          col(
            { gap: '6px', ay: 'center', flex: '1', minWidth: '0' },
            row(
              { gap: '5px', opacity: 0.85 },
              t({ fontSize: '14px', color: 'on-accent' }, 'Next up,'),
              date('ev.startDate', { relative: true, fontSize: '14px', color: 'on-accent' }),
            ),
            display('24px', { tag: 'h2', color: 'on-accent', mdUpProps: { fontSize: '32px' } }, $('ev.title')),
            row(
              { gap: '0', wrap: true, opacity: 0.9 },
              date('ev.startDate', { ...TIME, fontSize: '16px', color: 'on-accent' }),
              when('ev.endDate', t({ fontSize: '16px', color: 'on-accent', whiteSpace: 'pre' }, ' to ')),
              when('ev.endDate', date('ev.endDate', { ...TIME, fontSize: '16px', color: 'on-accent' })),
            ),
            when('ev.description', t({ fontSize: '16px', color: 'on-accent', opacity: 0.9 }, $('ev.description'))),
          ),
        ),
        row(
          { gap: '12px', ay: 'center', ax: 'between', flex: '0 0 auto' },
          faces(going('ev'), 'md', 'accent'),
          button($(`${amGoing('ev')} ? 'You’re coming' : 'I’m coming'`), toggleGoing('ev'), {
            props: {
              bg: 'on-accent',
              color: 'accent',
              border: '1px solid transparent',
              hoverProps: { opacity: 0.9 },
            },
          }),
        ),
      ),
    ),
    when(
      `answered(local.eventsStatus) && count(${UPCOMING}) == 0`,
      col(
        { width: '100%', bg: 'surface-sunken', r: 'surface', p: '32px', gap: '6px' },
        display('24px', { tag: 'h2' }, 'Nothing on yet'),
        small({ fontSize: '16px' }, 'The next event somebody adds will show here.'),
      ),
    ),
  ],
};

const RULED = { pl: '24px', borderLeft: '1px solid border' };
/** One number in the row: the figure, what it counts, and the thing worth knowing about it. */
const stat = (index: number, figure: string, label: string, note: string) =>
  col(
    {
      flex: '1 1 160px',
      minWidth: '0',
      pt: '16px',
      pb: '14px',
      pr: '16px',
      // Two to a row on a phone, where the third opens a line of its own.
      ...(index === 0 ? {} : index === 2 ? { mdUpProps: RULED } : RULED),
    },
    display('44px', { lineHeight: '1.1', letterSpacing: '-0.04em' }, $(figure)),
    strong($(label)),
    small({}, $(note)),
  );
const OPEN = "local.jobs.filter(j, j.status != 'done')";
const LATE = `count(${OPEN}.filter(j, j.dueDate && j.dueDate < today()))`;

export const stats: Block = {
  id: 'stats',
  name: 'Numbers that matter',
  description:
    'The figures at the top of a front page or dashboard: four counts in a ruled row, each worked out from the space’s own records, with the one thing worth knowing under it.',
  icon: 'number-square-nine',
  queries: {
    jobs: { entity: 'TaskBlock' },
    proposals: { entity: 'Proposal', where: { status: 'open' } },
    stances: { entity: 'Stance' },
    events: EVENTS,
  },
  body: [
    grid(
      { width: '100%', columns: 2, gap: '0', borderTop: '1px solid border-strong', mdUpProps: { columns: 4 } },
      stat(
        0,
        'count(identity.memberDids)',
        "plural(count(identity.memberDids), 'person in', 'people in')",
        "'and room for more'",
      ),
      stat(
        1,
        `count(${OPEN})`,
        `plural(count(${OPEN}), 'job open', 'jobs open')`,
        `${LATE} ? \`\${${LATE}} late\` : 'none late'`,
      ),
      stat(
        2,
        'count(local.proposals)',
        "plural(count(local.proposals), 'decision open', 'decisions open')",
        `count(local.proposals.filter(p, !local.stances.exists(s, s.proposal == p.id && s.author in identity.ownDids))) ? \`\${count(local.proposals.filter(p, !local.stances.exists(s, s.proposal == p.id && s.author in identity.ownDids)))} waiting for you\` : count(local.proposals) ? 'you have had your say' : 'nothing waiting'`,
      ),
      stat(
        3,
        `count(${UPCOMING}.filter(e, e.startDate < iso(time(today({ days: 7 })))))`,
        "'things on'",
        "'in the next seven days'",
      ),
    ),
  ],
};

const MINE = 'local.jobs.filter(j, j.assignee in identity.ownDids)';
/** Not done, and what was finished lately enough to still be worth ticking. */
const LISTED = `concat(${MINE}.filter(j, j.status != 'done'), ${MINE}.filter(j, j.status == 'done' && j.dueDate >= today({ days: -2 })))`;
export const dueTag = (due: string) =>
  when(
    due,
    when(
      `${due} <= today()`,
      tag(`${due} < today() ? 'danger' : 'warning'`, $(`${due} < today() ? 'Late' : 'Today'`)),
      date(due, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        locale: 'en-GB',
        fontSize: '14px',
        color: 'text-muted',
      }),
    ),
  );

export const yourJobs: Block = {
  id: 'your-jobs',
  name: 'Your jobs',
  description: 'The reader’s own jobs as a checklist: tick one off, see what is late or due today, add another.',
  icon: 'check-square',
  queries: { jobs: { entity: 'TaskBlock', order: { dueDate: 'asc' } } },
  state: { adding: { type: 'boolean', initial: false } },
  body: [
    heading(
      'Your jobs',
      $(`count(${MINE}.filter(j, j.status != 'done')) + ' left'`),
      button('Add a job', set('adding', true), { size: 'sm', icon: 'plus' }),
    ),
    list(
      each(
        LISTED,
        'job',
        line(
          { gap: '14px', py: '13px' },
          press(
            $("job.status == 'done' ? 'Mark as not done' : 'Mark as done'"),
            invoke('record.update', 'TaskBlock', $('job.id'), $("{ status: job.status == 'done' ? 'todo' : 'done' }")),
            { flex: '0 0 auto' },
            row(
              {
                width: '22px',
                height: '22px',
                ax: 'center',
                ay: 'center',
                r: 'min(var(--we-theme-control-radius, var(--we-radius-400)), 7px)',
                border: $("job.status == 'done' ? '1.5px solid success' : '1.5px solid text-faint'"),
                bg: $("job.status == 'done' ? 'success' : 'transparent'"),
                hoverProps: { borderColor: 'success' },
              },
              when("job.status == 'done'", icon('check', { size: '14px', weight: 'bold', color: 'surface' })),
            ),
          ),
          t(
            {
              flex: '1',
              minWidth: '0',
              fontSize: '16px',
              color: $("job.status == 'done' ? 'text-faint' : 'text'"),
              textDecoration: $("job.status == 'done' ? 'line-through' : 'none'"),
            },
            $('job.title'),
          ),
          when("job.status != 'done'", dueTag('job.dueDate')),
        ),
      ),
    ),
    when(`answered(local.jobsStatus) && count(${LISTED}) == 0`, small({ py: '16px' }, 'Nothing on your list.')),
    // Yours, since it is added to your own list: asked for, a job given to somebody else or nobody
    // was saved and never shown here.
    adding('TaskBlock', 'adding', 'Add a job', ['title', 'dueDate', 'description'], $(`{ assignee: ${ME} }`)),
  ],
};

export const comingUp: Block = {
  id: 'coming-up',
  name: 'Coming up',
  description: 'What is on next, as an agenda: the day, what and when, and the faces of who is coming.',
  icon: 'calendar-dots',
  queries: { events: EVENTS, going: GOING },
  state: { adding: { type: 'boolean', initial: false } },
  body: [
    heading('Coming up', undefined, button('Add', set('adding', true), { size: 'sm', icon: 'plus' })),
    list(
      each(
        `slice(${UPCOMING}, 0, 4)`,
        'ev',
        line(
          { gap: '16px', py: '14px' },
          col(
            { width: '46px', flex: '0 0 auto' },
            displayDate('ev.startDate', { day: 'numeric' }, '26px', { lineHeight: '1.1', letterSpacing: '-0.03em' }),
            date('ev.startDate', { weekday: 'short', fontSize: '13px', color: 'text-muted' }),
          ),
          col(
            { flex: '1', minWidth: '0' },
            strong($('ev.title')),
            row(
              { gap: '8px', width: '100%' },
              date('ev.startDate', { ...TIME, fontSize: '14px', color: 'text-muted', flex: '0 0 auto' }),
              small({ lines: 1, flex: '1', minWidth: '0' }, $('ev.description')),
            ),
          ),
          faces(going('ev'), 'xs', 'page', 3),
        ),
      ),
    ),
    when(`answered(local.eventsStatus) && count(${UPCOMING}) == 0`, small({ py: '16px' }, 'Nothing is planned yet.')),
    adding('EventBlock', 'adding', 'Add an event', ['title', 'startDate', 'endDate', 'location', 'description']),
  ],
};

export const thanks: Block = {
  id: 'thank-yous',
  name: 'Thank-yous',
  description: 'A wall of short thank-yous, each on its own colour, and a line to add one.',
  icon: 'hand-heart',
  queries: {
    thanks: { entity: 'CollectionBlock', where: { kind: 'thanks' }, order: { createdAt: 'desc' }, limit: 4 },
  },
  state: { who: { type: 'string', initial: '' }, why: { type: 'string', initial: '' } },
  body: [
    heading('Thank-yous'),
    col(
      { gap: '12px', width: '100%' },
      each(
        'local.thanks',
        'note',
        col(
          {
            width: '100%',
            gap: '12px',
            p: '18px',
            r: 'surface',
            bg: $("['orange', 'pink', 'teal', 'blue'][index % 4] + '-soft'"),
            color: $("['orange', 'pink', 'teal', 'blue'][index % 4] + '-text'"),
          },
          display(
            '19px',
            { tag: 'h3', lineHeight: '1.2', color: 'inherit', letterSpacing: '-0.015em' },
            $('`${note.title}, ${note.textContent}`'),
          ),
          row(
            { gap: '8px', ay: 'center' },
            avatar('note.author', '26px'),
            t({ fontSize: '13px', color: 'inherit' }, $(nameOf('note.author'))),
          ),
        ),
      ),
      nothing('thanks', 'Nobody has been thanked yet. Start it off.'),
      row(
        { gap: '8px', width: '100%' },
        {
          type: 'we-input',
          props: {
            value: $('local.who'),
            placeholder: 'Who',
            label: 'Who to thank',
            width: '110px',
            onInput: set('who', $('event.detail')),
          },
        },
        {
          type: 'we-input',
          props: {
            value: $('local.why'),
            placeholder: 'for…',
            label: 'What for',
            flex: '1',
            minWidth: '0',
            onInput: set('why', $('event.detail')),
          },
        },
        button(
          'Thank',
          {
            $invoke: 'record.create',
            args: [
              'CollectionBlock',
              $("{ kind: 'thanks', mode: 'document', title: trim(local.who), textContent: trim(local.why) }"),
            ],
            onSuccess: [set('who', ''), set('why', '')],
          },
          { props: { disabled: $("trim(local.who) == '' || trim(local.why) == ''") } },
        ),
      ),
    ),
  ],
};

const RAISED = 'round(target.raised / max(target.goal, 1) * 100)';
export const target: Block = {
  id: 'target',
  name: 'Progress to a target',
  description:
    'How much has been raised, or done, against what is needed: the figure, a bar, how far is left, and a press to bring it up to date.',
  icon: 'target',
  queries: { targets: { entity: 'Target' } },
  state: { adding: { type: 'boolean', initial: false }, changing: { type: 'string', initial: '' } },
  body: [
    each(
      'local.targets',
      'target',
      col(
        { width: '100%', gap: '10px' },
        row(
          { ax: 'between', ay: 'end', gap: '16px', wrap: true },
          row(
            { ay: 'end', gap: '10px', wrap: true },
            display('44px', { lineHeight: '1', letterSpacing: '-0.04em' }, $('target.unit'), number('target.raised')),
            strong($('target.title')),
          ),
          row(
            { ay: 'center', gap: '10px' },
            small({}, $('target.unit'), number('max(target.goal - target.raised, 0)'), ' to go'),
            button('Update', set('changing', $('target.id')), { size: 'sm' }),
          ),
        ),
        meter('target.raised', 'target.goal', $(`\`\${${RAISED}} percent\``)),
      ),
    ),
    when(
      'answered(local.targetsStatus) && count(local.targets) == 0',
      row(
        { gap: '12px', ay: 'center', wrap: true },
        small({}, 'No target has been set.'),
        button('Set one', set('adding', true), { size: 'sm', icon: 'plus' }),
      ),
    ),
    adding('Target', 'adding', 'Set a target', ['title', 'unit', 'goal', 'raised']),
    when('local.changing', {
      type: 'RecordForm',
      props: {
        entity: 'Target',
        record: $('local.changing'),
        fields: ['raised', 'goal'],
        title: 'How far have we got?',
        modal: true,
        onSaved: [set('changing', '')],
        onCancel: [set('changing', '')],
      },
    }),
  ],
};
