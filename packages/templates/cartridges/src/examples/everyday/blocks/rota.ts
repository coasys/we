/** Who is doing what, when: a week of chores, shifts that need people, and whose turn is next. */
import type { SchemaNode } from '@we/schema-shared';

import type { Block } from '../part.ts';
import {
  $,
  adding,
  avatar,
  button,
  card,
  choice,
  col,
  date,
  dayHead,
  display,
  each,
  grid,
  heading,
  icon,
  invoke,
  line,
  list,
  ME,
  nameOf,
  nothing,
  press,
  row,
  set,
  small,
  strong,
  t,
  tag,
  when,
} from '../ui.ts';

const SHOWN_WEEK = 'calendarWeek({ offset: local.week, weekStartsOn: 1 })';
const turnOn = 'local.turns.find(x, x.chore == chore.id && x.date == day.date)';
const needed = '(day.weekday in chore.weekdays)';
const cell = {
  ax: 'center',
  ay: 'center',
  minHeight: '60px',
  borderBottom: '1px solid border',
  borderLeft: '1px solid border',
};
const now = $("day.isToday ? 'accent-soft' : 'transparent'");
const CHORES = { entity: 'Chore', order: { createdAt: 'asc' as const } };
const TURNS = { entity: 'Turn', order: { date: 'asc' as const } };

const CLOSE = [set('adding', false), set('chore', ''), set('days', [])];
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** A new chore: what it is, and the days it comes round on, pressed rather than written. */
const newChore: SchemaNode = {
  type: 'we-modal',
  props: { size: 'sm', close: CLOSE },
  children: [
    col(
      { gap: '20px', width: '100%' },
      display('24px', { tag: 'h2' }, 'Add a chore'),
      {
        type: 'we-input',
        props: {
          label: 'What needs doing',
          placeholder: 'Bins out',
          autofocus: true,
          width: '100%',
          value: $('local.chore'),
          onInput: set('chore', $('event.detail')),
        },
      },
      col(
        { gap: '8px', width: '100%' },
        t({ fontSize: '14px', fontWeight: 'medium' }, 'Which days'),
        row(
          { gap: '6px', wrap: true },
          ...WEEKDAYS.map((day) =>
            choice(
              `(${day} in local.days)`,
              // The week, filtered: `+` adds numbers and joins text, and does not join lists.
              set('days', $(`[${WEEKDAYS.join(', ')}].filter(d, (d in local.days) != (d == ${day}))`)),
              undefined,
              t({ fontSize: '14px', color: 'inherit' }, DAY_NAMES[day]),
            ),
          ),
        ),
      ),
      row(
        { gap: '8px', ax: 'end', width: '100%' },
        button('Cancel', CLOSE, { variant: 'ghost' }),
        button(
          'Add it',
          [invoke('record.create', 'Chore', $('{ title: trim(local.chore), weekdays: local.days }')), ...CLOSE],
          { variant: 'solid', props: { disabled: $("trim(local.chore) == '' || count(local.days) == 0") } },
        ),
      ),
    ),
  ],
};

export const rota: Block = {
  id: 'rota',
  name: 'Weekly rota',
  description:
    'A week of chores: who has each day, and a gap to press where a turn still needs somebody. Press your own turn to give it back. Step to the weeks either side.',
  icon: 'calendar-check',
  queries: { chores: CHORES, turns: TURNS },
  state: {
    week: { type: 'number', initial: 0 },
    adding: { type: 'boolean', initial: false },
    chore: { type: 'string', initial: '' },
    days: { type: 'array', initial: [] },
  },
  body: [
    heading(
      'Who is on',
      row(
        { gap: '5px', wrap: true },
        date(`first(${SHOWN_WEEK}).date`, {
          day: 'numeric',
          month: 'long',
          locale: 'en-GB',
          fontSize: '15px',
          color: 'text-muted',
        }),
        t({ fontSize: '15px', color: 'text-muted' }, 'to'),
        date(`last(${SHOWN_WEEK}).date`, {
          day: 'numeric',
          month: 'long',
          locale: 'en-GB',
          fontSize: '15px',
          color: 'text-muted',
        }),
      ),
      row(
        { gap: '8px' },
        button('', set('week', $('local.week - 1')), {
          size: 'sm',
          icon: 'caret-left',
          props: { label: 'The week before', square: true },
        }),
        when('local.week != 0', button('This week', set('week', 0), { size: 'sm' })),
        button('', set('week', $('local.week + 1')), {
          size: 'sm',
          icon: 'caret-right',
          props: { label: 'The week after', square: true },
        }),
      ),
    ),
    col(
      { width: '100%', overflowX: 'auto' },
      grid(
        {
          gap: '0',
          template: '130px repeat(7, minmax(52px, 1fr))',
          minWidth: '520px',
          borderTop: '1px solid border-strong',
          mdUpProps: { template: '190px repeat(7, minmax(64px, 1fr))' },
        },
        row({ borderBottom: '1px solid border' }),
        each(
          SHOWN_WEEK,
          'day',
          dayHead('day', { borderBottom: '1px solid border', borderLeft: '1px solid border', bg: now }),
        ),
        each(
          'local.chores',
          'chore',
          row(
            { gap: '10px', ay: 'center', borderBottom: '1px solid border', minWidth: '0' },
            icon($("chore.icon ? chore.icon : 'broom'"), { size: '18px', color: 'text-muted' }),
            strong($('chore.title')),
          ),
          each(
            SHOWN_WEEK,
            'day',
            col(
              { ...cell, bg: now },
              when(
                turnOn,
                when(
                  `${turnOn}.agent in identity.ownDids && day.date >= today()`,
                  press(
                    $('`Give back ${chore.title}, ${day.label} ${day.day}`'),
                    invoke('record.delete', 'Turn', $(`${turnOn}.id`)),
                    { r: 'full', hoverProps: { opacity: 0.6 } },
                    avatar(`${turnOn}.agent`, '32px'),
                  ),
                  avatar(`${turnOn}.agent`, '32px'),
                ),
                when(
                  needed,
                  press(
                    $('`Take ${chore.title}, ${day.label} ${day.day}`'),
                    invoke('record.create', 'Turn', $(`{ chore: chore.id, date: day.date, agent: ${ME} }`)),
                    {},
                    row(
                      {
                        width: '32px',
                        height: '32px',
                        ax: 'center',
                        ay: 'center',
                        r: 'full',
                        border: '1.5px dashed danger',
                        hoverProps: { bg: 'danger-soft' },
                      },
                      icon('plus', { size: '16px', weight: 'bold', color: 'danger-text' }),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    nothing('chores', 'No chores yet. Add the first job that comes round every week.'),
    row({ pt: '12px' }, button('Add a chore', set('adding', true), { size: 'sm', icon: 'plus' })),
    when('local.adding', newChore),
  ],
};

const on = (shift: string) => `distinct(local.people.filter(i, i.node == ${shift}.id).map(i, i.agent))`;
const short = (shift: string) => `max(${shift}.places - count(${on(shift)}), 0)`;
const mine = 'shift.id in local.people.filter(i, i.agent in identity.ownDids).map(i, i.node)';
const SHIFTS = 'local.shifts.filter(s, s.date >= today())';

export const shifts: Block = {
  id: 'shifts',
  name: 'Shifts to fill',
  description:
    'Each shift with its hours, the people on it, an empty ring for every place left and how many it is short by. One press signs the reader up, or takes them off.',
  icon: 'clock-user',
  queries: {
    shifts: { entity: 'Shift', order: { date: 'asc' } },
    people: { entity: 'Involvement', where: { kind: 'on-it' } },
  },
  state: { adding: { type: 'boolean', initial: false } },
  body: [
    heading(
      'Shifts to fill',
      $(
        `count(${SHIFTS}) == 0 ? 'Say when you need people, and how many' : sum(${SHIFTS}.map(s, ${short('s')})) ? \`\${sum(${SHIFTS}.map(s, ${short('s')}))} \${plural(sum(${SHIFTS}.map(s, ${short('s')})), 'place', 'places')} left\` : 'Every place is taken'`,
      ),
      button('Add a shift', set('adding', true), { size: 'sm', icon: 'plus' }),
    ),
    grid(
      { width: '100%', columns: 1, gap: '16px', mdUpProps: { columns: 3 } },
      each(
        SHIFTS,
        'shift',
        card(
          { gap: '16px' },
          row(
            { ax: 'between', gap: '8px' },
            col(
              { gap: '4px', minWidth: '0' },
              display('19px', { tag: 'h3', lineHeight: '1.2', letterSpacing: '-0.015em' }, $('shift.title')),
              row(
                { gap: '6px', wrap: true },
                date('shift.date', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  locale: 'en-GB',
                  fontSize: '14px',
                  color: 'text-muted',
                }),
                small({}, $('`${shift.start} to ${shift.end}`')),
              ),
            ),
            tag(
              `${short('shift')} ? 'danger' : 'success'`,
              $(`${short('shift')} ? \`Short by \${${short('shift')}}\` : 'Full'`),
            ),
          ),
          row(
            { gap: '6px', wrap: true },
            each(on('shift'), 'who', avatar('who', '32px')),
            each(
              `slice([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 0, ${short('shift')})`,
              'place',
              row({ width: '32px', height: '32px', r: 'full', border: '1.5px dashed text-faint', flex: '0 0 auto' }),
            ),
          ),
          button(
            $(`${mine} ? 'You’re on it' : ${short('shift')} ? 'I’ll do this' : 'Help anyway'`),
            invoke('ops.core.setOwnInvolvement', $(`{ node: shift.id, kind: 'on-it', on: !(${mine}) }`)),
            { props: { variant: $(`!(${mine}) && ${short('shift')} ? 'solid' : 'outline'`), width: '100%' } },
          ),
        ),
      ),
    ),
    when(`answered(local.shiftsStatus) && count(${SHIFTS}) == 0`, small({ py: '16px' }, 'No shifts coming up.')),
    adding('Shift', 'adding', 'Add a shift', ['title', 'date', 'start', 'end', 'places']),
  ],
};

/** The next day a chore falls on, this week or next; or the day somebody is next down for it. */
const DUE = `(first(concat(calendarWeek(), calendarWeek({ offset: 1 })).filter(d, d.date >= today() && (d.weekday in (c.weekdays ?? [])))).date ?? local.turns.find(x, x.chore == c.id && x.date >= today()).date)`;
const COMING = `local.chores.map(c, { chore: c, date: ${DUE} }).filter(r, r.date).map(r, merge(r, { turn: local.turns.find(x, x.chore == r.chore.id && x.date == r.date) }))`;

export const turns: Block = {
  id: 'whose-turn',
  name: 'Whose turn next',
  description:
    'For each chore, the next day it falls on and who has it, or that nobody does yet, and a button to take it on, or give it back.',
  icon: 'arrows-clockwise',
  queries: { chores: CHORES, turns: TURNS },
  body: [
    heading('Whose turn next'),
    list(
      each(
        COMING,
        'next',
        line(
          { gap: '14px', py: '13px' },
          when(
            'next.turn',
            avatar('next.turn.agent', '44px'),
            row(
              {
                width: '44px',
                height: '44px',
                flex: '0 0 auto',
                ax: 'center',
                ay: 'center',
                r: 'full',
                border: '1.5px dashed danger',
              },
              icon($("next.chore.icon ? next.chore.icon : 'broom'"), { size: '20px', color: 'danger-text' }),
            ),
          ),
          col(
            { flex: '1', minWidth: '0' },
            strong($(`next.turn ? ${nameOf('next.turn.agent')} : 'Nobody yet'`)),
            row(
              { gap: '5px', wrap: true },
              small({}, $('`${next.chore.title},`')),
              when(
                'next.date == today()',
                small({}, 'today'),
                date('next.date', { weekday: 'long', fontSize: '14px', color: 'text-muted' }),
              ),
            ),
          ),
          when(
            'next.turn.agent in identity.ownDids',
            button('Give it back', invoke('record.delete', 'Turn', $('next.turn.id')), {
              size: 'sm',
              variant: 'ghost',
            }),
            button(
              $("next.turn ? 'Take it' : 'I’ll do it'"),
              {
                $if: {
                  condition: $('next.turn'),
                  then: invoke('record.update', 'Turn', $('next.turn.id'), $(`{ agent: ${ME} }`)),
                  else: invoke('record.create', 'Turn', $(`{ chore: next.chore.id, date: next.date, agent: ${ME} }`)),
                },
              },
              { size: 'sm' },
            ),
          ),
        ),
      ),
    ),
    nothing('chores', 'No chores yet, so it is nobody’s turn.'),
  ],
};
