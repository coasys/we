/** Choosing between things: ideas to vote on, who is bringing what, and what members recommend. */
import type { SchemaNode } from '@we/schema-shared';

import type { Block } from '../part.ts';
import {
  $,
  adding,
  avatar,
  button,
  card,
  col,
  display,
  each,
  faces,
  firstNameOf,
  grid,
  heading,
  icon,
  invoke,
  line,
  list,
  nameOf,
  nothing,
  patch,
  press,
  row,
  set,
  small,
  strong,
  t,
  tag,
  when,
} from '../ui.ts';

/** Everybody down on a record, and whether the reader is. `rows` is the query of involvements. */
const downFor = (rows: string, record: string) =>
  `distinct(local.${rows}.filter(i, i.node == ${record}.id).map(i, i.agent))`;
const amDown = (rows: string, record: string) => `${downFor(rows, record)}.exists(d, d in identity.ownDids)`;
const toggle = (rows: string, record: string, kind: string) =>
  invoke('ops.core.setOwnInvolvement', $(`{ node: ${record}.id, kind: '${kind}', on: !${amDown(rows, record)} }`));

// --------------------------------------------------------------------------------- ideas

const VOTES = downFor('votes', 'idea');
const VOTED = amDown('votes', 'idea');
/** Most votes first, and the older of two that tie. */
const RANKED = `sortBy(local.ideas.map(one, { idea: one, votes: count(${downFor('votes', 'one')}) }), 'votes', 'desc').map(r, r.idea)`;

export const ideas: Block = {
  id: 'ideas',
  name: 'Suggest and vote',
  description:
    'A poll people add to: anybody suggests something, everybody votes for the ones they want, and the most wanted rises to the top. For the next book, film, topic, feature or place to go.',
  icon: 'lightbulb',
  queries: {
    ideas: { entity: 'Idea', order: { createdAt: 'asc' } },
    votes: { entity: 'Involvement', where: { kind: 'wants' } },
  },
  state: { adding: { type: 'boolean', initial: false } },
  body: [
    heading(
      'What next?',
      'Vote for as many as you like',
      button('Suggest something', set('adding', true), { size: 'sm', icon: 'plus' }),
    ),
    list(
      each(
        RANKED,
        'idea',
        line(
          { gap: '16px', py: '16px', ay: 'start', mdUpProps: { gap: '20px' } },
          press(
            $(`(${VOTED} ? 'Take back your vote for ' : 'Vote for ') + idea.title`),
            toggle('votes', 'idea', 'wants'),
            { flex: '0 0 auto' },
            col(
              {
                width: '56px',
                height: '64px',
                ax: 'center',
                ay: 'center',
                gap: '2px',
                r: 'min(var(--we-theme-control-radius, var(--we-radius-400)), 16px)',
                bg: $(`${VOTED} ? 'accent' : 'surface'`),
                color: $(`${VOTED} ? 'on-accent' : 'text'`),
                border: $(`${VOTED} ? '1px solid accent' : '1px solid border'`),
                hoverProps: { borderColor: 'accent' },
              },
              icon('caret-up', { size: '16px', weight: 'bold', color: $(`${VOTED} ? 'on-accent' : 'text-muted'`) }),
              display('24px', { color: 'inherit', lineHeight: '1' }, $(`count(${VOTES})`)),
            ),
          ),
          col(
            { flex: '1', minWidth: '0', gap: '4px' },
            display('19px', { tag: 'h3', lineHeight: '1.2', letterSpacing: '-0.015em' }, $('idea.title')),
            when('idea.details', t({ fontSize: '16px', color: 'text-muted', maxWidth: '56ch' }, $('idea.details'))),
            small({}, $(`'Suggested by ' + ${nameOf('idea.author')}`)),
          ),
          col(
            { display: 'none', flex: '0 0 auto', mdUpProps: { display: 'flex' } },
            when(`count(${VOTES})`, faces(VOTES, 'sm', 'page')),
          ),
        ),
      ),
    ),
    nothing('ideas', 'Nothing suggested yet. Put up the first one.'),
    adding('Idea', 'adding', 'Suggest something', ['title', 'details']),
  ],
};

// --------------------------------------------------------------------------------- bringing

const WHO = downFor('bringing', 'thing');
const AM = amDown('bringing', 'thing');
const LEFT = `max((thing.places ?? 1) - count(${WHO}), 0)`;

export const bringing: Block = {
  id: 'bringing',
  name: 'Who is bringing what',
  description:
    'A sign-up sheet or potluck list: what is needed, under its own headings, who has said they will bring it, and what nobody has taken yet. One press takes it on, and anybody can add to the list.',
  icon: 'cooking-pot',
  queries: {
    things: { entity: 'ThingToBring', order: { createdAt: 'asc' } },
    bringing: { entity: 'Involvement', where: { kind: 'bringing' } },
  },
  state: { adding: { type: 'boolean', initial: false } },
  body: [
    heading(
      'Who is bringing what',
      $(
        `count(local.things.filter(thing, ${LEFT})) ? \`\${count(local.things.filter(thing, ${LEFT}))} still to find\` : count(local.things) ? 'Everything is taken' : 'Say what you need, and people can take it on'`,
      ),
      button('Add to the list', set('adding', true), { size: 'sm', icon: 'plus' }),
    ),
    grid(
      { width: '100%', columns: 1, gap: '32px', mdUpProps: { columns: 2, gap: '40px' } },
      each(
        "distinct(local.things.map(x, x.group ?? ''))",
        'group',
        col(
          { width: '100%', minWidth: '0', gap: '10px' },
          strong($("group ? group : 'Anything else'")),
          list(
            each(
              "local.things.filter(x, (x.group ?? '') == group)",
              'thing',
              line(
                { gap: '12px', py: '12px', minHeight: '64px' },
                col(
                  { flex: '1', minWidth: '0', gap: '4px' },
                  strong($('thing.title')),
                  row(
                    { gap: '10px', ay: 'center', wrap: true },
                    each(
                      WHO,
                      'who',
                      row({ gap: '6px', ay: 'center' }, avatar('who', '22px'), small({}, $(firstNameOf('who')))),
                    ),
                    when(
                      LEFT,
                      tag(
                        "'danger'",
                        $(
                          `count(${WHO}) ? \`\${${LEFT}} more\` : thing.places > 1 ? \`\${thing.places} needed\` : 'Nobody yet'`,
                        ),
                      ),
                    ),
                  ),
                ),
                when(
                  `${AM} || ${LEFT}`,
                  button($(`${AM} ? 'Bringing' : 'I’ll bring it'`), toggle('bringing', 'thing', 'bringing'), {
                    size: 'sm',
                    icon: $(`${AM} ? 'check' : 'plus'`),
                    props: {
                      flex: '0 0 auto',
                      label: $(`(${AM} ? 'You are bringing it, press to stop: ' : 'I’ll bring it: ') + thing.title`),
                      bg: $(`${AM} ? 'success-soft' : 'surface'`),
                      color: $(`${AM} ? 'success-text' : 'text'`),
                      border: $(`${AM} ? '1px solid transparent' : '1px solid border'`),
                    },
                  }),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    nothing('things', 'Nothing on the list yet.'),
    adding('ThingToBring', 'adding', 'Something we need', ['title', 'group', 'places']),
  ],
};

// --------------------------------------------------------------------------------- recommended

const REVIEWS = 'local.reviews.filter(r, r.of == pick.id)';
const MINE = `${REVIEWS}.find(r, r.author in identity.ownDids)`;
const MEAN = `(sum(${REVIEWS}.map(r, r.stars)) / max(count(${REVIEWS}), 1))`;

/** The reader's own rating: press a star to give it, and again to change it. */
const rate: SchemaNode = row(
  { gap: '2px', ay: 'center' },
  each(
    '[1, 2, 3, 4, 5]',
    'star',
    press(
      $("`Give ${pick.title} ${star} ${plural(star, 'star', 'stars')}`"),
      {
        $if: {
          condition: $(MINE),
          then: invoke('record.update', 'Review', $(`${MINE}.id`), $('{ stars: star }')),
          else: invoke('record.create', 'Review', $('{ of: pick.id, stars: star }')),
        },
      },
      { p: '4px' },
      icon('star', {
        size: '22px',
        weight: $(`star <= (${MINE}.stars ?? 0) ? 'fill' : 'regular'`),
        color: $(`star <= (${MINE}.stars ?? 0) ? 'accent-text' : 'text-muted'`),
      }),
    ),
  ),
);

export const recommended: Block = {
  id: 'recommended',
  name: 'Ratings and reviews',
  description:
    'What members recommend, best rated first, and the one more people rated when two tie: a picture, the stars out of five and how many gave them, and what people said. Everybody rates with one press and can say why. For books, films, places, recipes or suppliers.',
  icon: 'star',
  queries: {
    picks: { entity: 'Recommendation', include: { photo: true }, order: { createdAt: 'desc' } },
    reviews: { entity: 'Review', order: { createdAt: 'desc' } },
  },
  state: { adding: { type: 'boolean', initial: false }, writing: { type: 'string', initial: '' } },
  body: [
    heading(
      'We recommend',
      'Rated by the people here',
      button('Recommend something', set('adding', true), { size: 'sm', icon: 'plus' }),
    ),
    grid(
      { width: '100%', columns: 1, gap: '16px', mdUpProps: { columns: 3 } },
      each(
        `sortBy(local.picks.map(p, { pick: p, mean: sum(local.reviews.filter(r, r.of == p.id).map(r, r.stars)) / max(count(local.reviews.filter(r, r.of == p.id)), 1) + count(local.reviews.filter(r, r.of == p.id)) / 1000 }), 'mean', 'desc').map(x, x.pick)`,
        'pick',
        card(
          { p: '0', overflow: 'hidden', height: '100%' },
          col(
            { width: '100%', height: '132px', flex: '0 0 auto' },
            when(
              'pick.photo.src',
              {
                type: 'we-image',
                props: {
                  src: $('pick.photo.src'),
                  alt: $('pick.title'),
                  fit: 'cover',
                  width: '100%',
                  height: '100%',
                },
              },
              row(
                { width: '100%', height: '100%' },
                each('[1, 2, 3]', 'n', patch('`${pick.title} ${n * n}`', { flex: '1', height: '100%' })),
              ),
            ),
          ),
          col(
            { p: '20px', gap: '14px', width: '100%', flex: '1' },
            row(
              { width: '100%', ax: 'between', ay: 'start', gap: '12px' },
              col(
                { minWidth: '0', flex: '1', gap: '2px' },
                display('21px', { tag: 'h3', lineHeight: '1.2', letterSpacing: '-0.02em' }, $('pick.title')),
                when('pick.kind', small({}, $('pick.kind'))),
              ),
              when(
                `count(${REVIEWS})`,
                col(
                  { ax: 'end', flex: '0 0 auto' },
                  display('28px', { lineHeight: '1', color: 'accent-text' }, $(`round(${MEAN}, 1)`)),
                  small({ fontSize: '13px' }, $(`\`from \${count(${REVIEWS})}\``)),
                ),
              ),
            ),
            each(
              `slice(${REVIEWS}.filter(r, r.words), 0, 2)`,
              'review',
              row(
                { gap: '10px', width: '100%', ay: 'start' },
                avatar('review.author', '26px'),
                t({ fontSize: '15px', color: 'text-muted', minWidth: '0', flex: '1' }, $('review.words')),
              ),
            ),
            row(
              {
                width: '100%',
                mt: 'auto',
                pt: '12px',
                ax: 'between',
                ay: 'center',
                gap: '8px',
                borderTop: '1px solid border',
              },
              rate,
              when(
                MINE,
                button($(`${MINE}.words ? 'Edit' : 'Say why'`), set('writing', $(`${MINE}.id`)), {
                  size: 'sm',
                  variant: 'ghost',
                }),
                small({ fontSize: '13px' }, 'Your rating'),
              ),
            ),
          ),
        ),
      ),
    ),
    nothing('picks', 'Nothing here yet. Recommend the first thing.'),
    adding('Recommendation', 'adding', 'Recommend something', ['title', 'kind', 'photo']),
    when('local.writing', {
      type: 'RecordForm',
      props: {
        entity: 'Review',
        record: $('local.writing'),
        fields: ['words'],
        title: 'What did you think?',
        modal: true,
        onSaved: [set('writing', '')],
        onCancel: [set('writing', '')],
      },
    }),
  ],
};
