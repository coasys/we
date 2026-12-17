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
  tag,
  TONES,
  when,
} from '../ui.ts';

/** `13:30` as minutes into the day. */
const minutes = (time: string) => `(split(${time}, ':')[0] * 60 + split(${time}, ':')[1] * 1)`;
const HOUR = 84;
const DAYS = "distinct(sortBy(local.items, 'date').map(i, i.date))";
/** Every stage, in the order its first slot was added, so a stage keeps its place and its colour on every day. */
const STAGES = "distinct(sortBy(local.items, 'createdAt').map(i, i.stage))";
const SHOWN_DAY = `(local.day ? local.day : first(${DAYS}))`;
const TODAY = `local.items.filter(i, i.date == ${SHOWN_DAY})`;
/** The small hours belong to the night before: a set at 01:00 on a day with an evening comes after it. */
const starts = (item: string) =>
  `(${minutes(`${item}.start`)} + (${minutes(`${item}.start`)} < 360 && ${TODAY}.exists(x, ${minutes('x.start')} >= 720) ? 1440 : 0))`;
const ends = (item: string) =>
  `(${starts(item)} + (${minutes(`${item}.end`)} - ${minutes(`${item}.start`)} + 1440) % 1440)`;
const OPENS = `round(min(${TODAY}.map(i, ${starts('i')})) / 60 - 0.5)`;
const CLOSES = `round(max(${TODAY}.map(i, ${ends('i')})) / 60 + 0.49)`;
const HOURS = `[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29].filter(h, h >= ${OPENS} && h < ${CLOSES})`;
const OPEN_STAGES = `${STAGES}.filter(s, ${TODAY}.exists(i, i.stage == s))`;
const stageTone = (stage: string) => `${TONES}[indexOf(${STAGES}, ${stage}) % 4]`;
const WIDTH = $(`\`\${56 + count(${OPEN_STAGES}) * 150}px\``);
const LINE_UP = `sortBy(${TODAY}.map(i, { item: i, at: ${starts('i')} }), 'at')`;

/** The same day on a phone: one list in the order it happens, each slot under the time it starts. */
const lineUp = list(
  each(
    LINE_UP,
    'slot',
    line(
      { gap: '14px', py: '14px', ay: 'start' },
      col(
        { width: '52px', flex: '0 0 auto', pt: '2px' },
        t({ fontSize: '16px', fontWeight: 'semibold', lineHeight: '1.2' }, $('slot.item.start')),
        small({ fontSize: '13px' }, $('slot.item.end')),
      ),
      col(
        { flex: '1', minWidth: '0', gap: '6px', ax: 'start' },
        display('19px', { tag: 'h3', lineHeight: '1.2', letterSpacing: '-0.015em' }, $('slot.item.title')),
        when('slot.item.who', small({}, $('slot.item.who'))),
        tag(stageTone('slot.item.stage'), $('slot.item.stage')),
      ),
    ),
  ),
);

export const timetable: Block = {
  id: 'timetable',
  name: 'Programme by stage',
  description:
    'A line-up, schedule or timetable for a festival or conference day, drawn to time: a column for each stage or room, so clashes and gaps are plain to see, running on past midnight where it does. On a phone, one list in the order it happens. Pick a day when there are several.',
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
              undefined,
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
    col({ width: '100%', mdUpProps: { display: 'none' } }, lineUp),
    when(
      `count(${TODAY})`,
      col(
        { width: '100%', overflowX: 'auto', display: 'none', mdUpProps: { display: 'flex' } },
        row(
          {
            width: '100%',
            minWidth: WIDTH,
            pl: '64px',
            gap: '8px',
            height: '40px',
          },
          each(OPEN_STAGES, 'stage', row({ flex: '1 1 0', minWidth: '0', ay: 'center' }, strong($('stage')))),
        ),
        row(
          {
            position: 'relative',
            width: '100%',
            minWidth: WIDTH,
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
              t({ fontSize: '13px', color: 'text-muted' }, $('`${hour % 24}:00`')),
            ),
          ),
          each(
            OPEN_STAGES,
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
                    top: $(`\`\${(${starts('item')} - ${OPENS} * 60) / 60 * ${HOUR}}px\``),
                    height: $(`\`\${(${ends('item')} - ${starts('item')}) / 60 * ${HOUR} - 8}px\``),
                    overflow: 'hidden',
                    px: '14px',
                    py: '12px',
                    gap: '2px',
                    r: 'min(var(--we-theme-surface-radius, var(--we-radius-400)), 14px)',
                    bg: $(`${stageTone('stage')} + '-soft'`),
                    color: $(`${stageTone('stage')} + '-text'`),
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
    adding('ProgrammeItem', 'adding', 'Add to the programme', ['title', 'who', 'stage', 'date', 'start', 'end']),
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
            $(`${mine} ? 'Done' : 'Mark as done'`),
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
                label: $(`(${mine} ? 'Not done after all: ' : 'Mark as done: ') + lesson.title`),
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
    adding('Lesson', 'adding', 'Add a lesson', ['title', 'summary', 'position']),
  ],
};

export const progress: Block = {
  id: 'progress-grid',
  name: 'Who has done what',
  description:
    'A row for every member and a numbered square for each lesson, filled as they finish it, so who needs a hand is plain at a glance.',
  icon: 'grid-four',
  queries: COURSE,
  body: [
    heading('Who has done what'),
    list(
      each(
        "sortBy(distinct(concat(local.done.map(c, c.author), identity.memberDids)).map(d, { did: d, many: count(local.done.filter(c, c.author == d)) }), 'many', 'desc')",
        'member',
        line(
          { gap: '10px', minHeight: '52px', ax: 'between' },
          row(
            { gap: '10px', ay: 'center', minWidth: '0', flex: '1' },
            avatar('member.did', '26px'),
            strong($(firstNameOf('member.did'))),
          ),
          row(
            { gap: '6px', wrap: true, ax: 'end', maxWidth: '60%' },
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
                  t({ fontSize: '13px', color: 'text-muted', lineHeight: '1' }, $('index + 1')),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    nothing('lessons', 'No lessons yet.'),
  ],
};
