/** A day's programme by stage, a course in order, and who has got how far with it. */
import type { Block } from '../part.ts';
import {
  $,
  adding,
  avatar,
  button,
  choice,
  col,
  date,
  display,
  each,
  firstNameOf,
  heading,
  icon,
  invoke,
  line,
  list,
  nothing,
  row,
  set,
  small,
  strong,
  t,
  toneOf,
  when,
} from '../ui.ts';

/** `13:30` as minutes into the day. */
const minutes = (time: string) => `(split(${time}, ':')[0] * 60 + split(${time}, ':')[1] * 1)`;
const HOUR = 84;
const DAYS = "distinct(sortBy(local.items, 'date').map(i, i.date))";
const SHOWN_DAY = `(local.day ? local.day : first(${DAYS}))`;
const TODAY = `local.items.filter(i, i.date == ${SHOWN_DAY})`;
const OPENS = `round(min(${TODAY}.map(i, ${minutes('i.start')})) / 60 - 0.5)`;
const CLOSES = `round(max(${TODAY}.map(i, ${minutes('i.end')})) / 60 + 0.49)`;
const HOURS = `[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23].filter(h, h >= ${OPENS} && h < ${CLOSES})`;

export const timetable: Block = {
  id: 'timetable',
  name: 'Programme by stage',
  description:
    'A line-up, schedule or timetable for a festival or conference day, drawn to time: a column for each stage or room, so clashes and gaps are plain to see. Pick a day when there are several.',
  icon: 'microphone-stage',
  queries: { items: { entity: 'ProgrammeItem', order: { start: 'asc' } } },
  state: { day: { type: 'string', initial: '' }, adding: { type: 'boolean', initial: false } },
  body: [
    heading(
      'Programme',
      undefined,
      row(
        { gap: '6px', wrap: true },
        when(
          `count(${DAYS}) > 1`,
          each(
            DAYS,
            'pick',
            choice(
              `pick == ${SHOWN_DAY}`,
              set('day', $('pick')),
              $('pick'),
              date('pick', { weekday: 'long', fontSize: '14px', fontWeight: 'semibold', color: 'inherit' }),
            ),
          ),
        ),
        button('', set('adding', true), {
          size: 'sm',
          icon: 'plus',
          props: { label: 'Add to the programme', square: true },
        }),
      ),
    ),
    when(
      `count(${TODAY})`,
      col(
        { width: '100%', overflowX: 'auto' },
        row(
          {
            width: '100%',
            minWidth: $(`\`\${56 + count(distinct(${TODAY}.map(i, i.stage))) * 150}px\``),
            pl: '64px',
            gap: '8px',
            height: '40px',
          },
          each(
            `distinct(${TODAY}.map(i, i.stage))`,
            'stage',
            row({ flex: '1 1 0', minWidth: '0', ay: 'center' }, strong($('stage'))),
          ),
        ),
        row(
          {
            position: 'relative',
            width: '100%',
            minWidth: $(`\`\${56 + count(distinct(${TODAY}.map(i, i.stage))) * 150}px\``),
            height: $(`\`\${(${CLOSES} - ${OPENS}) * ${HOUR}}px\``),
            pl: '64px',
            gap: '8px',
          },
          each(
            HOURS,
            'hour',
            row(
              {
                position: 'absolute',
                left: '0',
                right: '0',
                top: $(`\`\${(hour - ${OPENS}) * ${HOUR}}px\``),
                borderTop: '1px solid border',
                pt: '3px',
              },
              t({ fontSize: '13px', color: 'text-muted' }, $('`${hour}:00`')),
            ),
          ),
          each(
            `distinct(${TODAY}.map(i, i.stage))`,
            'stage',
            col(
              { position: 'relative', flex: '1 1 0', minWidth: '0', height: '100%' },
              each(
                `${TODAY}.filter(i, i.stage == stage)`,
                'item',
                col(
                  {
                    position: 'absolute',
                    left: '0',
                    right: '0',
                    top: $(`\`\${(${minutes('item.start')} - ${OPENS} * 60) / 60 * ${HOUR}}px\``),
                    height: $(`\`\${(${minutes('item.end')} - ${minutes('item.start')}) / 60 * ${HOUR} - 8}px\``),
                    overflow: 'hidden',
                    px: '14px',
                    py: '12px',
                    gap: '2px',
                    r: 'min(var(--we-theme-surface-radius, var(--we-radius-400)), 14px)',
                    bg: $(`${toneOf('item.id')} + '-soft'`),
                    color: $(`${toneOf('item.id')} + '-text'`),
                  },
                  display(
                    '19px',
                    { tag: 'h3', color: 'inherit', lineHeight: '1.12', letterSpacing: '-0.015em' },
                    $('item.title'),
                  ),
                  t({ fontSize: '14px', color: 'inherit' }, $('item.who')),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    nothing('items', 'Nothing on the programme yet.'),
    adding('ProgrammeItem', 'adding'),
  ],
};

const COURSE = {
  lessons: { entity: 'Lesson', order: { position: 'asc' as const } },
  done: { entity: 'Completion' },
};
const mine = 'local.done.find(c, c.lesson == lesson.id && c.author in identity.ownDids)';

export const lessons: Block = {
  id: 'lessons',
  name: 'Lessons in order',
  description:
    'The steps of a course, numbered, with the reader’s own ticked and a button to say the next is finished.',
  icon: 'chalkboard-teacher',
  queries: COURSE,
  state: { adding: { type: 'boolean', initial: false } },
  body: [
    heading(
      'The course',
      $(
        '`You have finished ${count(local.lessons.filter(l, local.done.exists(c, c.lesson == l.id && c.author in identity.ownDids)))} of ${count(local.lessons)}`',
      ),
      button('Add a lesson', set('adding', true), { size: 'sm', icon: 'plus' }),
    ),
    list(
      each(
        'local.lessons',
        'lesson',
        line(
          { gap: '16px', py: '18px', mdUpProps: { gap: '20px' } },
          display(
            '34px',
            {
              width: '44px',
              flex: '0 0 auto',
              lineHeight: '1',
              color: 'accent-text',
              mdUpProps: { fontSize: '48px', width: '72px' },
            },
            $('index + 1'),
          ),
          col(
            { flex: '1', minWidth: '0' },
            display('19px', { tag: 'h3', lineHeight: '1.2', letterSpacing: '-0.015em' }, $('lesson.title')),
            small({}, $('lesson.summary')),
          ),
          button(
            $(`${mine} ? 'Done' : 'Finished'`),
            {
              $if: {
                condition: $(mine),
                then: invoke('record.delete', 'Completion', $(`${mine}.id`)),
                else: invoke('record.create', 'Completion', $('{ lesson: lesson.id, finishedOn: today() }')),
              },
            },
            {
              size: 'sm',
              icon: $(`${mine} ? 'check' : 'circle'`),
              props: {
                flex: '0 0 auto',
                bg: $(`${mine} ? 'success-soft' : 'surface'`),
                color: $(`${mine} ? 'success-text' : 'text'`),
                border: $(`${mine} ? '1px solid transparent' : '1px solid border'`),
              },
            },
          ),
        ),
      ),
    ),
    nothing('lessons', 'No lessons yet.'),
    adding('Lesson', 'adding'),
  ],
};

export const progress: Block = {
  id: 'progress-grid',
  name: 'Who has done what',
  description:
    'A row for each person and a square for each lesson, filled as they finish it, so who needs a hand is plain at a glance.',
  icon: 'grid-four',
  queries: COURSE,
  body: [
    heading('Who has done what'),
    list(
      each(
        "sortBy(distinct(local.done.map(c, c.author)).map(d, { did: d, many: count(local.done.filter(c, c.author == d)) }), 'many', 'desc')",
        'member',
        line(
          { gap: '10px', minHeight: '52px', ax: 'between' },
          row(
            { gap: '10px', ay: 'center', minWidth: '0', flex: '1' },
            avatar('member.did', '26px'),
            strong($(firstNameOf('member.did'))),
          ),
          row(
            { gap: '6px', flex: '0 0 auto' },
            each(
              'local.lessons',
              'lesson',
              row(
                {
                  width: '26px',
                  height: '26px',
                  ax: 'center',
                  ay: 'center',
                  r: 'min(var(--we-theme-control-radius, var(--we-radius-400)), 13px)',
                  bg: $(
                    "local.done.exists(c, c.lesson == lesson.id && c.author == member.did) ? 'success-soft' : 'surface-sunken'",
                  ),
                },
                when(
                  'local.done.exists(c, c.lesson == lesson.id && c.author == member.did)',
                  icon('check', {
                    size: '14px',
                    weight: 'bold',
                    color: 'success-text',
                  }),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    nothing('done', 'Nobody has finished a lesson yet.'),
  ],
};
