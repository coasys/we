/**
 * Slackwater's own blocks. The tide is the one ornament, and it is never only an ornament: blue is
 * water over the road, gold is sand you can walk on, and it says so everywhere in the same two colours.
 */
import type { SchemaNode } from '@we/schema-shared';

import type { Block } from '../everyday/part.ts';
import {
  $,
  adding,
  button,
  choice,
  col,
  date,
  display,
  each,
  faces,
  grid,
  invoke,
  ME,
  primary,
  row,
  set,
  small,
  t,
  when,
} from '../everyday/ui.ts';
import { clock, CROSSINGS, DAYS, dry, hours, level, SEA } from './tide.ts';

const ITEMS = { entity: 'ProgrammeItem', order: { start: 'asc' as const } };
const TIDES = { entity: 'Tide', order: { date: 'asc' as const } };
const ADDING = { adding: { type: 'boolean' as const, initial: false } };
const ADDING_TIDE = { addingTide: { type: 'boolean' as const, initial: false } };

const WATER = 'blue';
const SAND = 'warning';
const numbers = (length: number) => `[${Array.from({ length }, (_, i) => i).join(', ')}]`;
const letters = (words: string) => `count(split(${words}, ''))`;
/** A day as the programme names it, in whatever type is around it. */
const dayName = (day: string, options: Record<string, unknown> = {}) =>
  date(day, {
    weekday: 'long',
    locale: 'en-GB',
    ...options,
    color: 'inherit',
    fontSize: 'inherit',
    fontWeight: 'inherit',
    lineHeight: 'inherit',
    letterSpacing: 'inherit',
  });

const noTide: SchemaNode = when(
  'answered(local.tidesStatus) && count(local.tides) == 0',
  row(
    { gap: '16px', ay: 'center', wrap: true, py: '20px' },
    small({ fontSize: '16px' }, 'Write in one high water from the tide table, and the tide is drawn from it.'),
    button('Add a high water', set('addingTide', true), { size: 'sm', icon: 'waves' }),
  ),
);

// --------------------------------------------------------------------------------- the name

/** The name's letters, with a gap between words, each as wide as the tide is high at its place in the weekend. */
const NAME = `slice(flat(split(upper(spaceSettings.currentSpace.name), ' ').map(w, concat(split(w, ''), [' ']))), 0, -1)`;
const stretch = (place: string) =>
  `round(66 + 84 * ${level(`((${place} + 0.5) / count(name.letters) * 24 * max(count(sea.days), 1))`)})`;
const PLACES = numbers(60);
/** How wide a letter of the heaviest weight is set, in its own size, before it is stretched. */
const BREADTH = `(letter == ' ' ? 0.3 : contains('MW', letter) ? 1.1 : contains('IJ1', letter) ? 0.5 : 0.76)`;
/** The line's length in letters' own size, which is what the size is worked out from to fill the width. */
const LENGTH = `sum(${PLACES}.filter(n, n < count(name.letters)).map(n, [name.letters[n]].map(letter, ${BREADTH})[0] * ${stretch('n')} / 100))`;

/** A drawing said in words: a native box, since the design system's own take no role or name. */
const said = (props: Record<string, unknown>, ...children: SchemaNode[]): SchemaNode => ({
  type: 'div',
  props: { style: { width: '100%' }, ...props },
  children,
});

export const name: Block = {
  id: 'name',
  name: 'Name in tide letters',
  description:
    'A title banner: the space’s own name on one line across the whole width, each letter swelling and narrowing with the tide, so no two names are set alike.',
  icon: 'text-aa',
  queries: { items: ITEMS, tides: TIDES },
  body: [
    each(
      SEA,
      'sea',
      each(
        `[{ letters: ${NAME} }].map(name, { letters: name.letters, length: ${LENGTH} })`,
        'name',
        col(
          { width: '100%', containerUnits: true },
          said(
            { role: 'heading', 'aria-level': '1', 'aria-label': $('spaceSettings.currentSpace.name') },
            row(
              {
                width: '100%',
                ax: 'between',
                ay: 'end',
              },
              each(
                'name.letters',
                'letter',
                display(
                  '10px',
                  {
                    fontWeight: '900',
                    lineHeight: '0.74',
                    letterSpacing: '0',
                    whiteSpace: 'pre',
                    fontStretch: $(`\`\${${stretch('index')}}%\``),
                    fontSize: $(`\`\${round(min(96 / name.length, 24), 2)}cqw\``),
                  },
                  $('letter'),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  ],
};

// --------------------------------------------------------------------------------- the water

const bar = (height: string, props: Record<string, unknown>) =>
  each(
    `[${height}]`,
    'water',
    row({
      bg: $(`${dry('water')} ? '${SAND}' : '${WATER}'`),
      height: $('`${round(8 + water * 92, 1)}%`'),
      flex: '1 1 0',
      minWidth: '0',
      ...props,
    }),
  );

const dayOf = (hour: string) => `((${hour}) - (${hour}) % 24) / 24`;
/** The first crossing of a day that anybody would be up for. */
const CROSSING = `${CROSSINGS}.find(c, c.from >= index * 24 + 5 && c.from < index * 24 + 20)`;

export const tideStrip: Block = {
  id: 'tide',
  name: 'Tide and crossings',
  description:
    'A tide chart for a whole weekend, an hour to a bar: blue while the water is over the road, gold while it is dry, with the hours you can walk across on each day. Worked out from the tide table.',
  icon: 'waves',
  queries: { items: ITEMS, tides: TIDES },
  state: ADDING_TIDE,
  body: [
    each(
      SEA,
      'sea',
      when(
        'count(sea.turns)',
        col(
          { width: '100%', gap: '14px' },
          said(
            { role: 'img', 'aria-label': 'The height of the tide, hour by hour' },
            row(
              {
                width: '100%',
                ay: 'end',
                gap: '2px',
                height: '130px',
                mdUpProps: { height: '230px' },
              },
              each(
                `${numbers(96)}.filter(h, h < 24 * min(count(sea.days), 4))`,
                'hour',
                bar(level('(hour + 0.5)'), {
                  // A phone has room for the first day; the list under it has every day.
                  display: $("hour < 24 ? 'block' : 'none'"),
                  mdUpProps: { display: 'block' },
                }),
              ),
            ),
          ),
          grid(
            { width: '100%', columns: 1, gap: '0', mdUpProps: { columns: $('min(count(sea.days), 4)') } },
            each(
              'slice(sea.days, 0, 4)',
              'day',
              row(
                {
                  ax: 'between',
                  ay: 'center',
                  gap: '12px',
                  py: '9px',
                  borderBottom: '1px solid border',
                  mdUpProps: {
                    direction: 'column',
                    ax: 'start',
                    ay: 'start',
                    gap: '4px',
                    borderBottom: 'none',
                    py: '0',
                  },
                },
                display('20px', { tag: 'h2' }, dayName('day', { day: 'numeric' })),
                when(
                  CROSSING,
                  t(
                    { fontSize: '15px', color: 'text-muted' },
                    $(
                      `(index > 0 && index == count(sea.days) - 1 ? 'Walk home ' : 'Walk over ') + ${clock(`${CROSSING}.from`)} + ' to ' + ${clock(`${CROSSING}.to`)}`,
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    noTide,
    adding('Tide', 'addingTide', 'Add a tide', ['height', 'date', 'time']),
  ],
};

export const crossings: Block = {
  id: 'crossings',
  name: 'When you can cross',
  description:
    'A timetable of every crossing: each day with the hours the causeway is dry, morning and evening, and a way to add to the tide table.',
  icon: 'path',
  queries: { items: ITEMS, tides: TIDES },
  state: ADDING_TIDE,
  body: [
    row(
      { width: '100%', ax: 'between', ay: 'end', gap: '16px', wrap: true, mb: '16px' },
      display('28px', { tag: 'h2' }, 'When the road is dry'),
      button('Add a high or low water', set('addingTide', true), { size: 'sm', icon: 'plus' }),
    ),
    each(
      SEA,
      'sea',
      col(
        { width: '100%', borderTop: '1.5px solid border-strong' },
        each(
          'count(sea.turns) ? sea.days : []',
          'day',
          row(
            { width: '100%', gap: '10px', ay: 'center', wrap: true, py: '14px', borderBottom: '1px solid border' },
            display(
              '20px',
              { tag: 'h3', flex: '1 1 100%', mdUpProps: { flex: '1 1 140px' } },
              dayName('day', { day: 'numeric' }),
            ),
            each(
              `${CROSSINGS}.filter(c, c.from + 2 >= 0 && ${dayOf('c.from + 2')} == indexOf(sea.days, day))`,
              'crossing',
              row(
                { bg: SAND, color: 'on-warning', px: '12px', height: '36px', ay: 'center' },
                t(
                  { fontSize: '16px', fontWeight: 'semibold', color: 'inherit', whiteSpace: 'nowrap' },
                  $(`${clock('crossing.from')} + ' to ' + ${clock('crossing.to')}`),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    noTide,
    adding('Tide', 'addingTide', 'Add a tide', ['height', 'date', 'time']),
  ],
};

// --------------------------------------------------------------------------------- coming

// An event with no end date may hold an empty one rather than none — `endDate` defaults to '' in the
// model — so `??` never reached the start and such an event never counted as coming.
const NEXT = 'local.events.find(e, (e.endDate ? e.endDate : e.startDate) >= iso(time(today())))';
const COMING = `distinct(local.going.filter(g, g.node == ${NEXT}.id).map(g, g.agent))`;
const I_AM = `(${ME} in ${COMING})`;

export const coming: Block = {
  id: 'coming',
  name: 'Are you coming?',
  description:
    'The invitation under a festival’s or gathering’s title: what it is in one big sentence, what to know, who is coming, and a button to say you are.',
  icon: 'hand-waving',
  queries: {
    events: { entity: 'EventBlock', order: { startDate: 'asc' } },
    going: { entity: 'Involvement', where: { kind: 'going' } },
  },
  state: ADDING,
  body: [
    when(
      NEXT,
      col(
        { width: '100%', gap: '20px', mdUpProps: { direction: 'row', gap: '64px', ay: 'end' } },
        display(
          '34px',
          {
            tag: 'h2',
            fontStretch: '88%',
            mdUpProps: { fontSize: '50px', flex: '1.3 1 0', minWidth: '0', maxWidth: '620px' },
          },
          $(`${NEXT}.description ?? ${NEXT}.title`),
        ),
        col(
          { gap: '22px', mdUpProps: { flex: '1 1 0', minWidth: '0' } },
          t({ fontSize: '17px', color: 'text-muted', maxWidth: '480px' }, $('spaceSettings.currentSpace.description')),
          row(
            { gap: '8px', wrap: true },
            button(
              $(`${I_AM} ? 'You’re coming' : 'I’m coming'`),
              invoke('ops.core.setOwnInvolvement', $(`{ node: ${NEXT}.id, kind: 'going', on: !${I_AM} }`)),
              { variant: 'solid', icon: $(`${I_AM} ? 'check' : 'hand-waving'`) },
            ),
            button('See the programme', invoke('navigation.navigate', '~/programme'), {
              props: { bg: 'transparent', border: '1.5px solid border-strong' },
            }),
          ),
          when(
            `count(${COMING})`,
            row(
              { gap: '10px', ay: 'center' },
              faces(COMING, 'sm', 'page', 5),
              small({ whiteSpace: 'nowrap' }, $(`count(${COMING}) + ' coming so far'`)),
            ),
          ),
        ),
      ),
    ),
    when(
      `answered(local.eventsStatus) && !(${NEXT})`,
      row(
        { gap: '16px', ay: 'center', wrap: true },
        display('34px', { tag: 'h2' }, 'When is it?'),
        primary('Add the festival’s dates', set('adding', true), 'plus'),
      ),
    ),
    adding('EventBlock', 'adding', 'Add an event', ['title', 'startDate', 'endDate', 'location', 'description']),
  ],
};

// --------------------------------------------------------------------------------- who is on

const STAGES = `sortBy(distinct(local.items.map(i, i.stage)).map(s, { stage: s }), 'stage').map(s, s.stage)`;
/** A stage keeps its colour everywhere: the first to the fifth by name. */
const stageTone = (stage: string) =>
  `['warning', '${WATER}', 'accent', 'teal', 'pink'][indexOf(${STAGES}, ${stage}) % 5]`;
const onStage = (stage: string) =>
  `['on-warning', 'on-inverse', 'on-accent', 'on-inverse', 'on-inverse'][indexOf(${STAGES}, ${stage}) % 5]`;
/** Past midnight is the same night. */
const ends = (item: string) =>
  `(${hours(`${item}.end`)} + (${hours(`${item}.end`)} < ${hours(`${item}.start`)} ? 24 : 0))`;
const lasts = (item: string) => `(${ends(item)} - ${hours(`${item}.start`)})`;

export const lineUp: Block = {
  id: 'line-up',
  name: 'Line-up poster',
  description:
    'Who is playing, as a poster: a column for each day, the longer sets set larger, short names stretched wide and long ones narrow, with a dot in the stage’s colour.',
  icon: 'megaphone',
  queries: { items: ITEMS },
  state: ADDING,
  props: { bg: 'surface-inverse', color: 'on-inverse' },
  body: [
    col(
      {
        width: '100%',
        maxWidth: '1520px',
        mx: 'auto',
        px: '16px',
        py: '40px',
        gap: '36px',
        mdUpProps: { px: '40px', py: '56px' },
      },
      grid(
        {
          width: '100%',
          columns: 1,
          gap: '36px',
          mdUpProps: {
            columns: $(`max(min(count(${DAYS.replace('local.tides', 'local.items')}), 4), 1)`),
            gap: '40px',
          },
        },
        each(
          DAYS.replace('local.tides', 'local.items'),
          'day',
          col(
            { gap: '18px', minWidth: '0' },
            display('20px', { tag: 'h2', color: 'on-inverse', opacity: 0.75 }, dayName('day')),
            each(
              'local.items.filter(i, i.date == day)',
              'act',
              col(
                { gap: '5px', minWidth: '0' },
                display(
                  '30px',
                  {
                    tag: 'h3',
                    color: 'on-inverse',
                    lineHeight: '0.98',
                    overflowWrap: 'break-word',
                    fontSize: $(
                      `${lasts('act')} > 2 ? 'clamp(40px, 4.2vw, 56px)' : ${lasts('act')} > 1 ? '34px' : '27px'`,
                    ),
                    fontStretch: $(`\`\${round(max(58, min(140, 1000 / ${letters('act.title')})))}%\``),
                  },
                  $('act.title'),
                ),
                row(
                  { gap: '8px', ay: 'center' },
                  row({ width: '9px', height: '9px', flex: '0 0 auto', bg: $(stageTone('act.stage')) }),
                  t(
                    { fontSize: '14px', color: 'on-inverse', opacity: 0.8 },
                    $("act.who ? act.stage + '. ' + act.who : act.stage"),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
      row(
        { gap: '16px', ay: 'center', wrap: true },
        when(
          'answered(local.itemsStatus) && count(local.items) == 0',
          display('34px', { tag: 'h2', color: 'on-inverse' }, 'Who is playing?'),
        ),
        button('Add an act', set('adding', true), {
          size: 'sm',
          icon: 'plus',
          props: {
            bg: 'transparent',
            color: 'on-inverse',
            border: '1px solid currentColor',
            hoverProps: { opacity: 0.8 },
          },
        }),
      ),
    ),
    adding('ProgrammeItem', 'adding', 'Add to the programme', ['title', 'who', 'stage', 'date', 'start', 'end']),
  ],
};

// --------------------------------------------------------------------------------- the programme

const SHOWN_DAY = '(local.day in sea.days ? local.day : first(sea.days))';
const NIGHT = `${numbers(32)}`;
/** The night on show, worked out once: its sets, and the hours the sheet opens and shuts at. */
const TONIGHT = `[local.items.filter(i, i.date == ${SHOWN_DAY})].map(sets, { sets: sets, day: indexOf(sea.days, ${SHOWN_DAY}) * 24, opens: max(round(min(sets.map(i, ${hours('i.start')})) - 0.5) - 2, 0), closes: round(max(sets.map(i, ${ends('i')})) + 0.49) + 1 })`;
const SPAN = '(night.closes - night.opens)';
const along = (hour: string) => `\`\${((${hour}) - night.opens) / ${SPAN} * 100}%\``;
/** The crossings inside the hours on show, cut to them, in the clock of the day. */
const DRY = `${CROSSINGS}.map(c, { from: c.from - night.day, to: c.to - night.day }).filter(c, c.to > night.opens + 0.5 && c.from < night.closes - 0.5).map(c, { from: max(c.from, night.opens), to: min(c.to, night.closes), starts: c.from, stops: c.to })`;
const crossingWords = `(crossing.starts > night.opens ? 'Dry from ' + ${clock('crossing.starts')} : 'Dry until ' + ${clock('crossing.stops')})`;

const HOUR = 72;
const SIDE = '124px';
const longest = (words: string) => `max(split(${words}, ' ').map(w, ${letters('w')}))`;
/** An hour or so is short for a name, so it is set a size smaller and closer to the edge. */
const brief = `${lasts('item')} < 1.25`;
/** Narrow enough that its longest word fits the time it has, at the narrowest an hour is drawn. */
const fitted = `\`\${round(max(50, min(110, (${lasts('item')} * ${HOUR} - (${brief} ? 16 : 24)) / (${longest('item.title')} * (${brief} ? 12 : 16)) * 100)))}%\``;

const sheet: SchemaNode = col(
  { width: '100%', overflowX: 'auto', display: 'none', mdUpProps: { display: 'flex' } },
  col(
    {
      position: 'relative',
      width: '100%',
      minWidth: $(`\`\${${SPAN} * ${HOUR} + 124}px\``),
      bg: 'surface',
    },
    // The sand, behind everything: whatever is on, you can see whether you could leave.
    row(
      { position: 'absolute', top: '0', bottom: '0', left: SIDE, right: '0' },
      each(
        DRY,
        'crossing',
        col({
          position: 'absolute',
          top: '0',
          bottom: '0',
          bg: `${SAND}-soft`,
          left: $(along('crossing.from')),
          width: $(`\`\${(crossing.to - crossing.from) / ${SPAN} * 100}%\``),
        }),
      ),
    ),
    row(
      { position: 'relative', width: '100%', height: '150px', ay: 'end', gap: '1px', pl: SIDE },
      when(
        'count(sea.turns)',
        each(
          `${numbers(72)}.map(n, night.opens + (n + 0.5) / 72 * ${SPAN})`,
          'hour',
          bar(level('(night.day + hour)'), {}),
        ),
      ),
    ),
    row(
      { position: 'relative', width: '100%', height: '34px', borderBottom: '1.5px solid border-strong', pl: SIDE },
      row(
        { position: 'relative', width: '100%' },
        each(
          `${NIGHT}.filter(h, h >= night.opens && h < night.closes && (h - night.opens) % 2 == 0)`,
          'hour',
          t(
            { position: 'absolute', top: '8px', left: $(along('hour')), fontSize: '13px', color: 'text-muted' },
            $(clock('hour')),
          ),
        ),
      ),
    ),
    each(
      `distinct(sortBy(night.sets, 'stage').map(i, i.stage))`,
      'stage',
      row(
        { position: 'relative', width: '100%', height: '118px', borderBottom: '1px solid border' },
        row(
          { width: SIDE, flex: '0 0 auto', pl: '16px', pr: '8px', pt: '18px' },
          display('18px', { tag: 'h2', fontStretch: '75%' }, $('stage')),
        ),
        row(
          { position: 'relative', flex: '1', height: '100%' },
          each(
            'night.sets.filter(i, i.stage == stage)',
            'item',
            col(
              {
                position: 'absolute',
                top: '8px',
                bottom: '8px',
                px: $(`${brief} ? '7px' : '11px'`),
                py: '11px',
                gap: '5px',
                left: $(along(hours('item.start'))),
                width: $(`\`\${${lasts('item')} / ${SPAN} * 100}%\``),
                bg: $(stageTone('stage')),
                color: $(onStage('stage')),
              },
              display(
                '20px',
                { tag: 'h3', color: 'inherit', fontSize: $(`${brief} ? '16px' : '20px'`), fontStretch: $(fitted) },
                $('item.title'),
              ),
              // The place on the sheet says when; the words only where there is room for both. Short words share a line.
              when(
                `${lasts('item')} >= 1.5 && count(split(item.title, ' ').filter(w, count(split(w, '')) > 3)) <= 2`,
                t({ fontSize: '13px', color: 'inherit' }, $("item.start + ' to ' + item.end")),
              ),
            ),
          ),
        ),
      ),
    ),
    row(
      { position: 'relative', width: '100%', height: '38px', pl: SIDE },
      row(
        { position: 'relative', width: '100%' },
        each(
          DRY,
          'crossing',
          t(
            {
              position: 'absolute',
              top: '9px',
              left: $(along('crossing.from')),
              pl: '10px',
              fontSize: '14px',
              fontWeight: 'semibold',
              color: `${SAND}-text`,
              whiteSpace: 'nowrap',
            },
            $(crossingWords),
          ),
        ),
      ),
    ),
  ),
);

/** A phone's programme: one thing after another, with the water beside it and the crossings among them. */
const AFTER = `sortBy(concat(night.sets.map(i, { at: ${hours('i.start')}, ends: ${ends('i')}, item: i }), ${DRY}.filter(c, c.starts > night.opens).map(c, { at: c.starts, ends: c.starts + 1, words: 'You can walk across from now until ' + ${clock('c.stops')} }), ${DRY}.filter(c, c.stops < night.closes).map(c, { at: c.stops, ends: c.stops + 1, wet: true, words: 'The road goes under. Nobody leaves until it is dry again' })), 'at')`;

const running: SchemaNode = col(
  { width: '100%', gap: '4px', mdUpProps: { display: 'none' } },
  each(
    `[{ all: ${AFTER} }]`,
    'evening',
    each(
      'evening.all',
      'next',
      row(
        { width: '100%', gap: '10px', ay: 'stretch' },
        col(
          { width: '52px', flex: '0 0 auto', gap: '2px' },
          when(
            'count(sea.turns)',
            each(
              `[0.5, 1.5, 2.5, 3.5, 4.5].map(n, next.at + n / 5 * ((index + 1 < count(evening.all) ? evening.all[index + 1].at : next.ends) - next.at))`,
              'hour',
              each(
                `[${level('(night.day + hour)')}]`,
                'water',
                row({
                  flex: '1 1 0',
                  minHeight: '10px',
                  width: $('`${round(12 + water * 88, 1)}%`'),
                  bg: $(`${dry('water')} ? '${SAND}' : '${WATER}'`),
                }),
              ),
            ),
          ),
        ),
        when(
          'next.item',
          col(
            {
              flex: '1',
              minWidth: '0',
              px: '13px',
              pt: '12px',
              pb: '14px',
              gap: '5px',
              minHeight: $('`${round(64 + (next.ends - next.at - 1) * 34)}px`'),
              bg: $(stageTone('next.item.stage')),
              color: $(onStage('next.item.stage')),
            },
            display('22px', { tag: 'h3', color: 'inherit' }, $('next.item.title')),
            t(
              { fontSize: '14px', color: 'inherit' },
              $("next.item.start + ' to ' + next.item.end + ', ' + next.item.stage"),
            ),
          ),
          row(
            {
              flex: '1',
              minWidth: '0',
              gap: '10px',
              ay: 'center',
              px: '13px',
              py: '10px',
              bg: $(`next.wet ? '${WATER}-soft' : '${SAND}-soft'`),
              color: $(`next.wet ? '${WATER}-text' : '${SAND}-text'`),
            },
            t({ fontSize: '14px', fontWeight: 'bold', color: 'inherit' }, $(clock('next.at'))),
            t({ fontSize: '14px', color: 'inherit', flex: '1' }, $('next.words')),
          ),
        ),
      ),
    ),
  ),
);

export const programme: Block = {
  id: 'programme',
  name: 'Programme with the tide',
  description:
    'A festival day drawn to time, a row for each stage, with the tide above it and the hours you can walk home shaded through everything. On a phone it is a running order with the water beside it.',
  icon: 'microphone-stage',
  queries: { items: ITEMS, tides: TIDES },
  state: { ...ADDING, ...ADDING_TIDE, day: { type: 'string', initial: '' } },
  body: [
    each(
      SEA,
      'sea',
      col(
        { width: '100%', gap: '24px' },
        row(
          { width: '100%', ax: 'between', ay: 'end', gap: '16px', wrap: true },
          display(
            '48px',
            { tag: 'h1', fontStretch: '70%', mdUpProps: { fontSize: '76px' } },
            when('count(local.items)', dayName(SHOWN_DAY), t({ color: 'inherit', fontSize: 'inherit' }, 'Programme')),
          ),
          row(
            { gap: '4px', wrap: true },
            when(
              'count(local.items) && count(sea.days) > 1',
              each(
                'sea.days',
                'pick',
                choice(
                  `pick == ${SHOWN_DAY}`,
                  set('day', $('pick')),
                  $('pick'),
                  date('pick', { weekday: 'long', fontSize: '15px', fontWeight: 'bold', color: 'inherit' }),
                ),
              ),
            ),
            button('Add a set', set('adding', true), { size: 'sm', icon: 'plus', props: { height: '34px' } }),
          ),
        ),
        when(
          'count(local.items)',
          each(
            TONIGHT,
            'night',
            sheet,
            running,
            when(
              `${DRY}.exists(c, true)`,
              t(
                { fontSize: '16px', color: 'text-muted', maxWidth: '68ch', pt: '4px' },
                'Gold is when the causeway is dry. Blue is when it is under water, and nobody comes or goes.',
              ),
            ),
          ),
        ),
      ),
    ),
    when(
      'answered(local.itemsStatus) && count(local.items) == 0',
      small(
        { py: '20px', fontSize: '16px' },
        'Nothing on the programme yet. Add the first set, with its stage and its hours.',
      ),
    ),
    noTide,
    adding('ProgrammeItem', 'adding', 'Add to the programme', ['title', 'who', 'stage', 'date', 'start', 'end']),
    adding('Tide', 'addingTide', 'Add a tide', ['height', 'date', 'time']),
  ],
};

export const blocks: Block[] = [name, tideStrip, coming, lineUp, programme, crossings];
