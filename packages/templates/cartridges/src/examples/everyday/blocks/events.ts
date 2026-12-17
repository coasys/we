/** Getting people into a room: what is on and who is coming, and finding the day most can make. */
import type { Block } from '../part.ts';
import {
  $,
  adding,
  button,
  card,
  col,
  date,
  DAY_MONTH,
  display,
  displayDate,
  each,
  faces,
  grid,
  heading,
  invoke,
  meter,
  nothing,
  primary,
  row,
  set,
  small,
  strong,
  tag,
  TIME,
  when,
} from '../ui.ts';

/** Everybody down on `record` for one kind of involvement, and whether the reader is. */
const down = (rows: string, record: string) =>
  `distinct(local.${rows}.filter(g, g.node == ${record}.id).map(g, g.agent))`;
const amDown = (rows: string, record: string) => `${down(rows, record)}.exists(d, d in identity.ownDids)`;
const toggle = (rows: string, record: string, kind: string) =>
  invoke('ops.core.setOwnInvolvement', $(`{ node: ${record}.id, kind: '${kind}', on: !${amDown(rows, record)} }`));
/** The button that says yes, and says so while it is pressed. */
const yes = (rows: string, record: string, kind: string, ask: string, said: string) =>
  button($(`${amDown(rows, record)} ? '${said}' : '${ask}'`), toggle(rows, record, kind), {
    size: 'sm',
    icon: $(`${amDown(rows, record)} ? 'check' : 'plus'`),
    props: {
      flex: '0 0 auto',
      bg: $(`${amDown(rows, record)} ? 'success-soft' : 'surface'`),
      color: $(`${amDown(rows, record)} ? 'success-text' : 'text'`),
      border: $(`${amDown(rows, record)} ? '1px solid transparent' : '1px solid border'`),
    },
  });

const AHEAD = `local.events.filter(e, (e.endDate ? e.endDate : e.startDate) >= iso(time(today())))`;
const COMING = down('going', 'ev');

export const whatsOn: Block = {
  id: 'whats-on',
  name: 'What’s on, with RSVP',
  description:
    'Every event and meeting ahead as a card: the day as a big numeral, what and when, who is coming, and a button to RSVP. Anybody can add one.',
  icon: 'ticket',
  queries: {
    events: { entity: 'EventBlock', order: { startDate: 'asc' } },
    going: { entity: 'Involvement', where: { kind: 'going' } },
  },
  state: { adding: { type: 'boolean', initial: false } },
  body: [
    heading(
      'What’s on',
      $("count(local.events) ? 'Say you are coming, so there are enough chairs' : 'Nothing is planned yet'"),
      primary('Add an event', set('adding', true), 'plus'),
    ),
    grid(
      { width: '100%', gap: '16px', columns: 1, mdUpProps: { columns: 2 } },
      each(
        AHEAD,
        'ev',
        card(
          { p: '16px', gap: '18px', height: '100%', minWidth: '0', mdUpProps: { p: '20px' } },
          row(
            { gap: '18px', width: '100%', flex: '1' },
            col(
              { width: '56px', flex: '0 0 auto' },
              displayDate('ev.startDate', { day: 'numeric' }, '44px', {
                lineHeight: '0.9',
                letterSpacing: '-0.04em',
                color: 'accent-text',
              }),
              date('ev.startDate', { month: 'short', fontSize: '14px', fontWeight: 'semibold', mt: '6px' }),
            ),
            col(
              { flex: '1', minWidth: '0', gap: '4px' },
              display('21px', { tag: 'h3', lineHeight: '1.2', letterSpacing: '-0.02em' }, $('ev.title')),
              row(
                { gap: '6px', wrap: true },
                date('ev.startDate', { weekday: 'long', fontSize: '14px', color: 'text-muted' }),
                date('ev.startDate', { ...TIME, fontSize: '14px', color: 'text-muted' }),
              ),
              when('ev.description', small({ lines: 3 }, $('ev.description'))),
            ),
          ),
          row(
            {
              width: '100%',
              ax: 'between',
              ay: 'center',
              gap: '8px',
              wrap: true,
              borderTop: '1px solid border',
              pt: '14px',
            },
            row(
              { gap: '8px', ay: 'center', minWidth: '0' },
              when(`count(${COMING})`, faces(COMING, 'sm', 'surface', 3)),
              small({ whiteSpace: 'nowrap' }, $(`count(${COMING}) ? count(${COMING}) + ' coming' : 'Nobody yet'`)),
            ),
            yes('going', 'ev', 'going', 'I’m coming', 'Coming'),
          ),
        ),
      ),
    ),
    when(
      `answered(local.eventsStatus) && count(${AHEAD}) == 0`,
      small({ py: '16px' }, 'Add the first event and people can say they are coming.'),
    ),
    adding('EventBlock', 'adding', 'Add an event', ['title', 'startDate', 'endDate', 'location', 'description']),
  ],
};

const OPTIONS = "sortBy(local.options.filter(o, o.what == what && o.date >= today()), 'date')";
const CAN = down('can', 'option');
/** The moment an option would put on the calendar, and the event that is it: the same plan made twice is not. */
const AT = (o: string) => `(${o}.date + 'T' + (${o}.time ? ${o}.time : '12:00'))`;
const IS_IT = (o: string) => `e.title == ${o}.what && time(e.startDate) == time(${AT(o)})`;
const CHOSEN = (o: string) => `local.events.exists(e, ${IS_IT(o)})`;
const EVENT_OF = (o: string) => `local.events.find(e, ${IS_IT(o)})`;
const SETTLED = `${OPTIONS}.exists(o, ${CHOSEN('o')})`;
/** The most anybody's day has. A tie marks every day that has it. */
const MOST = `max(concat([1], ${OPTIONS}.map(o, count(${down('can', 'o')}))))`;

export const findADate: Block = {
  id: 'find-a-date',
  name: 'Find a date',
  description:
    'Scheduling a meeting or event that has no day yet: the days it could be, who can make each, and the best so far marked. Everybody says their availability with one press, and a press more puts the day on the calendar and marks it as the one.',
  icon: 'calendar-plus',
  queries: {
    options: { entity: 'DateOption', order: { date: 'asc' } },
    can: { entity: 'Involvement', where: { kind: 'can-come' } },
    events: { entity: 'EventBlock' },
  },
  state: { adding: { type: 'boolean', initial: false } },
  body: [
    heading(
      'Find a date',
      'Press every day you can make',
      button('Suggest a day', set('adding', true), { size: 'sm', icon: 'plus' }),
    ),
    col(
      { width: '100%', gap: '32px' },
      each(
        'distinct(local.options.filter(o, o.date >= today()).map(o, o.what))',
        'what',
        col(
          { width: '100%', gap: '12px' },
          row({ gap: '10px', ay: 'center' }, strong($('what')), when(SETTLED, tag("'success'", 'On the calendar'))),
          grid(
            { width: '100%', gap: '12px', columns: 1, mdUpProps: { columns: 3 } },
            each(
              OPTIONS,
              'option',
              card(
                {
                  p: '18px',
                  gap: '14px',
                  border: $(
                    `${CHOSEN('option')} ? '2px solid success' : !${SETTLED} && count(${CAN}) == ${MOST} ? '2px solid accent' : '1px solid border'`,
                  ),
                  opacity: $(`${SETTLED} && !${CHOSEN('option')} ? 0.7 : 1`),
                },
                row(
                  { width: '100%', ax: 'between', ay: 'start', gap: '8px' },
                  col(
                    { gap: '2px', minWidth: '0' },
                    displayDate('option.date', DAY_MONTH, '28px', { lineHeight: '1', letterSpacing: '-0.03em' }),
                    row(
                      { gap: '6px' },
                      date('option.date', { weekday: 'long', fontSize: '14px', color: 'text-muted' }),
                      when('option.time', small({}, $('option.time'))),
                    ),
                  ),
                  when(
                    CHOSEN('option'),
                    tag("'success'", 'The day'),
                    when(`!${SETTLED} && count(${CAN}) == ${MOST}`, tag("'teal'", 'Best so far')),
                  ),
                ),
                row(
                  { gap: '10px', ay: 'center', minHeight: '32px' },
                  when(`count(${CAN})`, faces(CAN, 'sm', 'surface', 3)),
                  small({ whiteSpace: 'nowrap' }, $(`count(${CAN}) ? count(${CAN}) + ' can' : 'Nobody yet'`)),
                ),
                meter(`count(${CAN})`, MOST, $(`count(${CAN}) + ' can make it'`)),
                row(
                  { width: '100%', gap: '8px', ax: 'between', ay: 'center', wrap: true },
                  yes('can', 'option', 'can-come', 'I can', 'I can'),
                  // Whoever put it on the calendar can take it off, which opens the days again.
                  when(
                    `${CHOSEN('option')} && ${EVENT_OF('option')}.author in identity.ownDids`,
                    button('Change the day', invoke('record.delete', 'EventBlock', $(`${EVENT_OF('option')}.id`)), {
                      size: 'sm',
                      variant: 'ghost',
                    }),
                  ),
                  when(
                    `!${SETTLED} && count(${CAN}) == ${MOST}`,
                    button(
                      'Make it the day',
                      invoke('record.create', 'EventBlock', $(`{ title: option.what, startDate: ${AT('option')} }`)),
                      { size: 'sm', variant: 'ghost' },
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    nothing('options', 'Suggest two or three days, and see who can make each.'),
    adding('DateOption', 'adding', 'Suggest a day', ['what', 'date', 'time']),
  ],
};
