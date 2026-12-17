/** Things in common: what can be borrowed and who has it, and which rooms are free. */
import type { Block } from '../part.ts';
import {
  $,
  adding,
  button,
  col,
  date,
  dayHead,
  each,
  firstNameOf,
  grid,
  heading,
  icon,
  invoke,
  ME,
  nothing,
  primary,
  row,
  set,
  small,
  strong,
  t,
  tag,
  toneOf,
  WEEK,
  when,
} from '../ui.ts';

const overdue = 'thing.borrower && thing.dueBack && thing.dueBack < today()';

export const lending: Block = {
  id: 'lending',
  name: 'Things to borrow',
  description:
    'A lending library of tools and things neighbours share: what members lend each other, its picture, or its icon on a colour of its own, whose it is, who has it and when it is due back. Borrow and return in one press.',
  icon: 'handshake',
  queries: { things: { entity: 'Lendable', include: { photo: true }, order: { createdAt: 'asc' } } },
  state: { adding: { type: 'boolean', initial: false } },
  body: [
    heading(
      'Things to borrow',
      $('`${count(local.things.filter(x, !x.borrower))} of ${count(local.things)} are in`'),
      primary('Lend something', set('adding', true), 'plus'),
    ),
    grid(
      { width: '100%', columns: 2, gap: '20px', mdUpProps: { columns: 4 } },
      each(
        'local.things',
        'thing',
        col(
          { gap: '12px', minWidth: '0' },
          col(
            {
              width: '100%',
              aspectRatio: '4 / 3',
              r: 'surface',
              overflow: 'hidden',
              ax: 'center',
              ay: 'center',
              bg: $(`${toneOf('thing.id')} + '-soft'`),
              opacity: $('thing.borrower ? 0.55 : 1'),
            },
            when(
              'thing.photo.src',
              {
                type: 'we-image',
                props: {
                  src: $('thing.photo.src'),
                  alt: $('thing.title'),
                  fit: 'cover',
                  width: '100%',
                  height: '100%',
                },
              },
              icon($("thing.icon ? thing.icon : 'package'"), {
                size: '52px',
                weight: 'light',
                color: $(`${toneOf('thing.id')} + '-text'`),
              }),
            ),
          ),
          col(
            { gap: '0', width: '100%', ax: 'start' },
            strong($('thing.title')),
            small({ mb: '8px' }, $(`\`\${${firstNameOf('thing.author')}}’s\``)),
            when(
              'thing.borrower',
              row(
                { gap: '8px', ay: 'center', wrap: true },
                tag(
                  `${overdue} ? 'danger' : ''`,
                  $(
                    `${overdue} ? \`Late, \${${firstNameOf('thing.borrower')}} has it\` : \`With \${${firstNameOf('thing.borrower')}}\``,
                  ),
                ),
                when(
                  'thing.borrower in identity.ownDids || thing.author in identity.ownDids',
                  button(
                    'It’s back',
                    invoke('record.update', 'Lendable', $('thing.id'), $("{ borrower: '', dueBack: '' }")),
                    { size: 'sm' },
                  ),
                  when(
                    'thing.dueBack',
                    date('thing.dueBack', {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'short',
                      locale: 'en-GB',
                      fontSize: '13px',
                      color: 'text-muted',
                    }),
                  ),
                ),
              ),
              row(
                { gap: '8px', ay: 'center' },
                tag("'success'", 'In'),
                when(
                  '!(thing.author in identity.ownDids)',
                  button(
                    'Borrow',
                    invoke(
                      'record.update',
                      'Lendable',
                      $('thing.id'),
                      $(`{ borrower: ${ME}, dueBack: today({ days: 7 }) }`),
                    ),
                    { size: 'sm' },
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    nothing('things', 'Nobody has put anything on the shelf yet.'),
    adding('Lendable', 'adding', 'Something to lend', ['title', 'details', 'icon', 'photo']),
  ],
};

const cell = {
  p: '5px',
  gap: '4px',
  minHeight: '66px',
  borderBottom: '1px solid border',
  borderLeft: '1px solid border',
  minWidth: '0',
};
const taken = 'local.bookings.filter(b, b.room == room.id && b.date == day.date)';

export const rooms: Block = {
  id: 'room-week',
  name: 'Rooms this week',
  description: 'Every room across the week: what is booked and when, and which days are free.',
  icon: 'door-open',
  queries: {
    rooms: { entity: 'Room', order: { createdAt: 'asc' } },
    bookings: { entity: 'Booking', order: { start: 'asc' } },
  },
  state: { adding: { type: 'boolean', initial: false } },
  body: [
    heading('Rooms this week', undefined, button('Book a room', set('adding', true), { size: 'sm', icon: 'plus' })),
    col(
      { width: '100%', overflowX: 'auto' },
      grid(
        {
          gap: '0',
          template: '96px repeat(7, minmax(96px, 1fr))',
          minWidth: '768px',
          borderTop: '1px solid border-strong',
          mdUpProps: { template: '130px repeat(7, minmax(90px, 1fr))' },
        },
        row({ borderBottom: '1px solid border' }),
        each(
          WEEK,
          'day',
          dayHead('day', {
            borderBottom: '1px solid border',
            borderLeft: '1px solid border',
            bg: $("day.isToday ? 'accent-soft' : 'transparent'"),
          }),
        ),
        each(
          'local.rooms',
          'room',
          row({ ay: 'center', borderBottom: '1px solid border' }, strong($('room.title'))),
          each(
            WEEK,
            'day',
            col(
              cell,
              each(
                taken,
                'booking',
                col(
                  {
                    width: '100%',
                    px: '8px',
                    py: '6px',
                    r: 'min(var(--we-theme-control-radius, var(--we-radius-400)), 10px)',
                    bg: $(`${toneOf('booking.title')} + '-soft'`),
                    color: $(`${toneOf('booking.title')} + '-text'`),
                  },
                  t(
                    { fontSize: '13px', fontWeight: 'semibold', color: 'inherit', lineHeight: '1.25' },
                    $('booking.title'),
                  ),
                  t({ fontSize: '13px', color: 'inherit', lineHeight: '1.25' }, $('booking.start')),
                ),
              ),
              when(
                `count(${taken}) == 0`,
                col(
                  { flex: '1', width: '100%', ax: 'center', ay: 'center' },
                  t({ fontSize: '13px', color: 'text-faint' }, 'Free'),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    nothing('rooms', 'No rooms yet.'),
    adding('Booking', 'adding', 'Book a room', ['title', 'room', 'date', 'start', 'end']),
  ],
};
