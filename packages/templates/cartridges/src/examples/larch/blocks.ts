/**
 * Larch House's own blocks. The house is the chart: a window for each flat, lit when its resident
 * agrees, half lit when they stand aside, red when they object and dark until they answer. The same
 * four marks in the same colours are the key beside it and the strip of small windows everywhere else.
 */
import type { SchemaNode } from '@we/schema-shared';

import type { Block } from '../everyday/part.ts';
import {
  $,
  adding,
  avatar,
  button,
  col,
  date,
  DAY_MONTH,
  display,
  each,
  faces,
  firstNameOf,
  grid,
  heading,
  icon,
  invoke,
  ME,
  meter,
  nameOf,
  number,
  press,
  primary,
  row,
  set,
  small,
  strong,
  t,
  when,
} from '../everyday/ui.ts';
import { FLOW, FOR_IT } from './model.ts';

const PROPOSALS = { entity: 'Proposal', order: { createdAt: 'desc' as const }, include: { responses: true } };
const FLATS = { entity: 'Flat', order: { number: 'desc' as const } };
const flag = { type: 'boolean' as const, initial: false };
const words = { type: 'string' as const, initial: '' };

// --------------------------------------------------------------------------------- where things stand

const run = (proposal: string) => `find(workflows.runs['${FLOW}'] ?? [], { record: ${proposal}.id })`;
/** One nobody has moved yet is still being talked over. */
const stands = (proposal: string) => `(${run(proposal)}.state ?? 'TalkedOver')`;
/** The votes on settling it: `approvers`, `rejecters` and `abstainers`. Nothing until somebody agrees. */
const votes = (proposal: string) => `find(${run(proposal)}.waiting ?? [], { to: 'Settled' })`;
const answerOf = (who: string, asked: string) =>
  `(${who} in (${asked}.approvers ?? []) ? 'yes' : ${who} in (${asked}.rejecters ?? []) ? 'no' : ${who} in (${asked}.abstainers ?? []) ? 'aside' : '')`;
const inState = (state: string) => `local.proposals.filter(p, ${stands('p')} == '${state}')`;
/** Newest first, and numbered from the first thing the house ever settled. */
const SETTLED = `sortBy(${inState('Settled')}, 'decidedOn', 'desc')`;
const VOTERS = `(count(local.flats) ? local.flats.map(f, f.resident ?? '') : identity.memberDids)`;

const settled = {
  $invoke: 'workflows.move',
  args: [FLOW, $('proposal.id'), 'Settled'],
  // The votes settle it. What is written here is the day, for the book.
  onSuccess: [invoke('record.update', 'Proposal', $('proposal.id'), $("{ status: 'agreed', decidedOn: today() }"))],
};
/** Words said in answer to the proposal. A thread can only hang from a block, and nothing here replies to a reply. */
const reply = (local: string, then: unknown[]) => ({
  $invoke: 'ops.core.createPost',
  args: [
    $(
      `{ root: { kind: 'reply', mode: 'document', textContent: trim(local.${local}) }, blocks: [], respondsTo: proposal.id }`,
    ),
  ],
  onSuccess: then,
});
/** A control with its name above it. */
const field = (label: unknown, control: SchemaNode, props: Record<string, unknown> = { width: '100%' }): SchemaNode =>
  ({ type: 'we-form-field', props: { label, ...props }, children: [control] }) as SchemaNode;
const box = (local: string, label: string, rows = 2): SchemaNode =>
  field(label, {
    type: 'we-textarea',
    props: { autoGrow: true, rows, width: '100%', value: $(`local.${local}`), onInput: set(local, $('arg.detail')) },
  });
const empty = (local: string) => $(`trim(local.${local} ?? '') == ''`);

// --------------------------------------------------------------------------------- windows

const LIGHT = 'warning';
const DARK = { bg: 'on-inverse', opacity: 0.16 };
/** Two panes in a dark frame, lit by an answer. */
const panes = (answer: string, props: Record<string, unknown>): SchemaNode =>
  row(
    { position: 'relative', bg: 'surface-inverse', ...props },
    each(
      '[0, 1]',
      'side',
      when(
        `${answer} == 'yes' || (${answer} == 'aside' && side == 0)`,
        row({ flex: '1 1 0', bg: LIGHT }),
        when(`${answer} == 'no'`, row({ flex: '1 1 0', bg: 'danger' }), row({ flex: '1 1 0', ...DARK })),
      ),
    ),
  );

/** Everybody's answer in a line, in the house's own order, to read without the house. */
const strip = (asked: string): SchemaNode =>
  row(
    { width: '100%', gap: '3px' },
    each(VOTERS, 'voter', panes(answerOf('voter', asked), { flex: '1 1 0', maxWidth: '34px', height: '16px' })),
  );

const SAYS = `{ yes: 'agrees', aside: 'stands aside', no: 'objects', '': 'has not answered' }`;
const bell = (flat: string) =>
  `(${flat}.people ? ${flat}.people : ${flat}.resident ? ${firstNameOf(`${flat}.resident`)} : 'Nobody yet')`;
const MY_FLAT = 'local.flats.find(f, f.resident in identity.ownDids)';
/** The house number off the front of the name, or the name's first letter. */
const PLATE = `[first(split(spaceSettings.currentSpace.name ?? '', ' '))].map(w, count(split(w, '')) > 3 ? first(split(w, '')) : w)[0]`;
export const plate = (props: Record<string, unknown> = {}): SchemaNode =>
  row(
    { bg: 'blue', color: 'on-inverse', r: '5px', p: '2px', flex: '0 0 auto', ...props },
    row(
      { border: '1px solid currentColor', r: '4px', px: '8px', height: '30px', ay: 'center' },
      display('19px', { color: 'inherit', fontWeight: '800', lineHeight: '1' }, $(PLATE)),
    ),
  );

const NEXT_TURN = 'local.turns.find(x, x.chore == chore.id && x.date >= today())';

/**
 * The front of the house, lit by the votes on `asked`. A flat with nobody in it can be pressed by
 * whoever lives there, and so can your own, to change what is on the bell.
 */
const front = (asked: string): SchemaNode =>
  col(
    { width: '100%', maxWidth: '520px', mx: 'auto' },
    row({ width: '100%', height: '14px', bg: 'accent-active', r: '4px', position: 'relative', zIndex: '1' }),
    row(
      { width: '100%', px: '10px', mt: '-6px' },
      col(
        { width: '100%', bg: 'accent', color: 'on-accent', px: '20px', pt: '34px', mdUpProps: { px: '32px' } },
        grid(
          { width: '100%', columns: 3, gap: '18px 14px', mdUpProps: { gap: '20px 22px' } },
          each(
            'local.flats',
            'flat',
            each(
              `[${answerOf("(flat.resident ?? '')", asked)}]`,
              'answer',
              press(
                $(`'Flat ' + flat.number + ', ' + ${bell('flat')} + (flat.resident ? ', ' + ${SAYS}[answer] : '')`),
                {
                  $if: {
                    condition: $(`!flat.resident || flat.resident in identity.ownDids`),
                    then: [set('bell', $("flat.people ?? ''")), set('door', $("local.door == flat.id ? '' : flat.id"))],
                  },
                },
                { width: '100%', minWidth: '0' },
                col(
                  { width: '100%', gap: '6px', ax: 'center', minWidth: '0' },
                  row(
                    { position: 'relative', width: '100%' },
                    panes('answer', {
                      width: '100%',
                      height: '62px',
                      gap: '3px',
                      p: '4px',
                      borderBottom: '6px solid accent-soft',
                      mdUpProps: { height: '84px' },
                    }),
                    when(
                      "answer == 'no'",
                      row(
                        {
                          position: 'absolute',
                          top: '0',
                          left: '0',
                          right: '0',
                          bottom: '6px',
                          ax: 'center',
                          ay: 'center',
                        },
                        icon('hand-palm', { size: '26px', weight: 'fill', color: 'on-danger' }),
                      ),
                    ),
                  ),
                  t(
                    {
                      fontSize: '13px',
                      lineHeight: '1.3',
                      textAlign: 'center',
                      color: 'on-accent',
                      fontWeight: $("flat.resident in identity.ownDids ? 'bold' : 'medium'"),
                    },
                    $(`flat.number + ' ' + ${bell('flat')}`),
                  ),
                ),
              ),
            ),
          ),
        ),
        row(
          { width: '100%', ax: 'between', ay: 'end', gap: '12px', mt: '22px' },
          col(
            { flex: '1 1 0', minWidth: '0', pb: '12px' },
            each(
              `slice(local.chores.filter(chore, ${NEXT_TURN}), 0, 1)`,
              'chore',
              t({ fontSize: '14px', lineHeight: '1.35', color: 'on-accent' }, $('chore.title'), ', ', {
                type: 'we-timestamp',
                props: { value: $(`${NEXT_TURN}.date`), weekday: 'long', color: 'inherit', fontSize: 'inherit' },
              }),
              t(
                { fontSize: '14px', lineHeight: '1.35', color: 'on-accent' },
                $(
                  `(${NEXT_TURN}.agent in identity.ownDids ? 'Your' : ${firstNameOf(`${NEXT_TURN}.agent`)} + '’s') + ' turn'`,
                ),
              ),
            ),
          ),
          row(
            {
              width: '72px',
              height: '108px',
              flex: '0 0 auto',
              bg: 'blue',
              color: 'on-inverse',
              ax: 'center',
              ay: 'center',
              r: '36px 36px 0 0',
            },
            display('22px', { color: 'inherit', fontWeight: '800' }, $(PLATE)),
          ),
          col(
            { flex: '1 1 0', minWidth: '0', pb: '12px', ax: 'end' },
            each(
              'slice(local.targets, 0, 1)',
              'target',
              t(
                { fontSize: '14px', lineHeight: '1.35', color: 'on-accent', textAlign: 'right' },
                $('target.unit'),
                number('target.raised'),
                $("' ' + target.title"),
              ),
            ),
          ),
        ),
      ),
    ),
  );

/** Moving in: what goes on the bell, opened by pressing a flat. */
const movingIn: SchemaNode = when(
  'local.door',
  each(
    'local.flats.filter(f, f.id == local.door)',
    'flat',
    row(
      { width: '100%', gap: '8px', ay: 'end', wrap: true, py: '16px' },
      field(
        $("'On the bell at flat ' + flat.number"),
        { type: 'we-input', props: { value: $('local.bell'), width: '100%', onInput: set('bell', $('event.detail')) } },
        { flex: '1 1 160px', minWidth: '0' },
      ),
      primary($("flat.resident ? 'Save' : 'I live here'"), [
        invoke('record.update', 'Flat', $('flat.id'), $(`{ people: trim(local.bell ?? ''), resident: ${ME} }`)),
        set('door', ''),
      ]),
    ),
  ),
);

const addFlats: SchemaNode = row(
  { gap: '12px', ay: 'center', wrap: true, py: '14px' },
  button(
    $("count(local.flats) ? 'Add another flat' : 'Add the first flat'"),
    invoke('record.create', 'Flat', $('{ number: max(concat([0], local.flats.map(f, f.number))) + 1 }')),
    { size: 'sm', icon: 'plus' },
  ),
  small(
    { flex: '1 1 160px' },
    $(
      `count(local.flats) == 0 ? 'A window for each front door, and the house draws itself.' : ${MY_FLAT} ? '' : 'Press the window that is yours.'`,
    ),
  ),
);

const HOUSE_QUERIES = {
  flats: FLATS,
  chores: { entity: 'Chore' },
  turns: { entity: 'Turn', order: { date: 'asc' as const } },
  targets: { entity: 'Target' },
};
const HOUSE_STATE = { door: words, bell: words };

// --------------------------------------------------------------------------------- the question

const key = (answer: string, count: string, label: string) =>
  row(
    { gap: '7px', ay: 'center' },
    panes(`'${answer}'`, { width: '16px', height: '16px', p: '1px', gap: '1px' }),
    t({ fontSize: '15px', color: 'text-muted' }, $(`${count} + ' ' + ${label}`)),
  );
const many = (who: string) => `count(asked.${who} ?? [])`;

/** There has to be somebody for it before anybody can be against. */
const UNASKED = '!count(asked.approvers ?? [])';
/**
 * The yes that would settle it, while somebody objects. The workflow only counts, so the page is what
 * gives an objection its weight.
 */
const HELD = `my != 'yes' && count(asked.rejecters ?? []) > 0 && count(asked.approvers ?? []) >= ${FOR_IT - 1}`;

/** The three answers. Yours is filled in, and pressing it again takes it back. */
const answering = (answer: string, label: string, act: unknown, held: string) =>
  button(
    label,
    {
      $if: {
        condition: $(`my == '${answer}'`),
        then: invoke('workflows.withdraw', FLOW, $('proposal.id')),
        else: act,
      },
    },
    {
      props: {
        variant: $(`my == '${answer}'${answer === 'yes' ? " || my == ''" : ''} ? 'solid' : 'outline'`),
        // Colour is not the only thing that says which one is yours.
        label: $(`my == '${answer}' ? '${label}, your answer' : '${label}'`),
        disabled: $(held),
      },
    },
  );

const question: SchemaNode = each(
  `[${votes('proposal')} ?? {}]`,
  'asked',
  each(
    `[${answerOf(ME, 'asked')}]`,
    'my',
    col(
      { width: '100%', gap: '18px' },
      display('34px', { tag: 'h1', mdUpProps: { fontSize: 'clamp(38px, 3.7vw, 54px)' } }, $('proposal.title')),
      when(
        'proposal.details',
        t({ fontSize: '17px', color: 'text-muted', maxWidth: '520px', whiteSpace: 'pre-line' }, $('proposal.details')),
      ),
      row(
        { gap: '10px 18px', wrap: true },
        key('yes', many('approvers'), "plural(count(asked.approvers ?? []), 'agrees', 'agree')"),
        key('aside', many('abstainers'), "plural(count(asked.abstainers ?? []), 'stands aside', 'stand aside')"),
        key('no', many('rejecters'), "plural(count(asked.rejecters ?? []), 'objects', 'object')"),
        key('', `count(${VOTERS}.filter(v, ${answerOf('v', 'asked')} == ''))`, "'to answer'"),
      ),
      row(
        { gap: '8px', wrap: true },
        answering('yes', 'I agree', [set('objecting', false), settled], HELD),
        answering(
          'aside',
          'Stand aside',
          [set('objecting', false), invoke('workflows.abstain', FLOW, $('proposal.id'), 'Settled')],
          UNASKED,
        ),
        answering('no', 'I object', [set('why', ''), set('objecting', true)], UNASKED),
      ),
      when(HELD, small({ color: 'text' }, 'One more yes settles it, and that waits until the objection is answered.')),
      when(
        'local.objecting',
        col(
          { gap: '10px', maxWidth: '520px', width: '100%' },
          box('why', 'What would need to change for you?'),
          row(
            { gap: '8px' },
            button(
              'Object',
              reply('why', [invoke('workflows.reject', FLOW, $('proposal.id'), 'Settled'), set('objecting', false)]),
              { variant: 'solid', props: { disabled: empty('why') } },
            ),
            button('Cancel', set('objecting', false), { variant: 'ghost' }),
          ),
        ),
      ),
      each(
        "(asked.rejecters ?? []).map(d, { who: d, said: last(sortBy((proposal.responses ?? []).filter(r, r.author == d), 'createdAt')) })",
        'voice',
        row(
          { gap: '12px', borderLeft: '4px solid danger', pl: '16px', py: '2px', maxWidth: '520px' },
          col(
            { gap: '2px', minWidth: '0', flex: '1' },
            strong(
              $(
                `${firstNameOf('voice.who')} + [local.flats.find(f, f.resident == voice.who)].map(f, f ? ', flat ' + f.number : '')[0] + ', objects'`,
              ),
            ),
            t(
              { fontSize: '17px' },
              $("voice.said.textContent ? voice.said.textContent : 'Ask them what would need to change.'"),
            ),
          ),
        ),
      ),
      when(
        `count(asked.rejecters ?? []) && (proposal.author in identity.ownDids)`,
        row(
          {},
          button('Talk it over again', invoke('workflows.move', FLOW, $('proposal.id'), 'TalkedOver'), {
            variant: 'ghost',
            size: 'sm',
            icon: 'arrow-u-up-left',
          }),
        ),
      ),
    ),
  ),
);

const ASKING = inState('PutToTheHouse');
const SHOWN = `(${ASKING}.find(p, p.id == local.shown) ?? first(${ASKING}))`;

const quiet: SchemaNode = col(
  { gap: '16px', ax: 'start' },
  display('34px', { tag: 'h1', mdUpProps: { fontSize: '54px' } }, 'Nothing is waiting for an answer'),
  t(
    { fontSize: '17px', color: 'text-muted', maxWidth: '520px' },
    'When something is put to the house, it is asked here and a light comes on for everybody who agrees.',
  ),
  primary('Raise something', invoke('navigation.navigate', '~/decisions'), 'plus'),
);

export const houseAnswers: Block = {
  id: 'house-answers',
  name: 'The house decides',
  description:
    'A decision asked of everybody, beside a drawing of the building: one window for each household, lit when they agree, half lit when they stand aside, red when they object and dark until they answer. With the buttons to agree, stand aside or object, and the reasons of anybody against.',
  icon: 'buildings',
  queries: { proposals: PROPOSALS, ...HOUSE_QUERIES },
  state: { ...HOUSE_STATE, shown: words, objecting: flag, why: words },
  body: [
    col(
      { width: '100%', mdUpProps: { direction: 'row-reverse', gap: '64px', ay: 'end' } },
      col(
        { width: '100%', gap: '14px', pb: '32px', mdUpProps: { flex: '1 1 0', minWidth: '0', pb: '48px' } },
        when(
          `count(${ASKING}) > 1`,
          row(
            { gap: '6px', wrap: true },
            each(
              ASKING,
              'other',
              button($('other.title'), [set('shown', $('other.id')), set('objecting', false)], {
                size: 'sm',
                props: { variant: $(`other.id == ${SHOWN}.id ? 'soft' : 'ghost'`) },
              }),
            ),
          ),
        ),
        when(
          `count(${ASKING})`,
          col(
            { width: '100%', gap: '10px' },
            t({ fontSize: '16px', fontWeight: 'semibold', color: 'accent-text' }, 'Waiting for an answer'),
            each(`[${SHOWN}]`, 'proposal', question),
          ),
          quiet,
        ),
      ),
      col(
        { width: '100%', mdUpProps: { width: '500px', flex: '0 0 auto' } },
        addFlatsWhenNone(),
        movingIn,
        when('count(local.flats)', front(votes(SHOWN))),
      ),
    ),
  ],
};
function addFlatsWhenNone(): SchemaNode {
  return when(`answered(local.flatsStatus) && !(${MY_FLAT})`, addFlats);
}

// --------------------------------------------------------------------------------- at the foot of the house

const entry = (title: unknown, note: SchemaNode, onClick?: unknown): SchemaNode => {
  const inside = row(
    { width: '100%', ax: 'between', ay: 'center', gap: '14px', py: '12px', borderTop: '1px solid border' },
    t({ fontSize: '16px', fontWeight: 'regular', textAlign: 'left', minWidth: '0', flex: '1' }, title),
    note,
  );
  return onClick ? press(title as never, onClick, { width: '100%' }, inside) : inside;
};
const note = (...children: unknown[]) =>
  small({ fontSize: '15px', fontWeight: 'regular', flex: '0 0 auto' }, ...children);
const replies = (proposal: string) =>
  `count(${proposal}.responses ?? []) + ' ' + plural(count(${proposal}.responses ?? []), 'reply', 'replies')`;

export const thisWeek: Block = {
  id: 'this-week',
  name: 'What is going on in the house',
  description:
    'Three short lists: this week’s chores and whose turn each is, what people are talking over, and the last things that were settled.',
  icon: 'list-bullets',
  queries: { proposals: PROPOSALS, chores: HOUSE_QUERIES.chores, turns: HOUSE_QUERIES.turns },
  body: [
    grid(
      { width: '100%', columns: 1, gap: '36px', mdUpProps: { columns: 3, gap: '48px' } },
      col(
        {},
        display('24px', { tag: 'h2', mb: '14px' }, 'Coming round'),
        each(
          'slice(local.chores, 0, 4)',
          'chore',
          entry(
            $('chore.title'),
            when(
              NEXT_TURN,
              row(
                { gap: '4px', flex: '0 0 auto' },
                note($(`${firstNameOf(`${NEXT_TURN}.agent`)} + ','`)),
                date(`${NEXT_TURN}.date`, {
                  weekday: 'long',
                  fontSize: '15px',
                  fontWeight: 'regular',
                  color: 'text-muted',
                }),
              ),
              note('Nobody yet'),
            ),
            invoke('navigation.navigate', '~/chores'),
          ),
        ),
        when(
          'answered(local.choresStatus) && count(local.chores) == 0',
          entry('No chores yet', note('Add one'), invoke('navigation.navigate', '~/chores')),
        ),
      ),
      col(
        {},
        display('24px', { tag: 'h2', mb: '14px' }, 'Being talked over'),
        each(
          `slice(${inState('TalkedOver')}, 0, 4)`,
          'p',
          entry($('p.title'), note($(replies('p'))), invoke('navigation.navigate', '~/decisions')),
        ),
        when(
          `answered(local.proposalsStatus) && count(${inState('TalkedOver')}) == 0`,
          entry('Nothing at the moment', note('Raise something'), invoke('navigation.navigate', '~/decisions')),
        ),
      ),
      col(
        {},
        display('24px', { tag: 'h2', mb: '14px' }, 'Last settled'),
        each(
          `slice(${SETTLED}, 0, 3)`,
          'p',
          entry(
            $(`'No. ' + (count(${inState('Settled')}) - index) + ', ' + p.title`),
            date('p.decidedOn', {
              ...DAY_MONTH,
              fontSize: '15px',
              fontWeight: 'regular',
              color: 'text-muted',
              flex: '0 0 auto',
            }),
            invoke('navigation.navigate', '~/decisions'),
          ),
        ),
        when(
          `answered(local.proposalsStatus) && count(${inState('Settled')}) == 0`,
          small({ py: '12px', fontSize: '16px', borderTop: '1px solid border' }, 'The book is empty.'),
        ),
      ),
    ),
  ],
};

// --------------------------------------------------------------------------------- the lanes

const lane = (title: string, sub: unknown, props: Record<string, unknown>, ...children: SchemaNode[]) =>
  col(
    { bg: 'surface', p: '20px', r: 'surface', minWidth: '0', ...props },
    display('20px', { tag: 'h2' }, title),
    small({ mt: '4px', mb: '16px', mdUpProps: { minHeight: '42px' } }, sub),
    ...children,
  );
const laneRow = { width: '100%', borderTop: '1px solid border', py: '14px', gap: '6px' };

/** What a step takes before anything goes in, in the workflow's own words, so a changed rule reads true. */
const takes = (state: string) =>
  `join(find(workflows.details['${FLOW}'].steps ?? [], { name: '${state}' }).requires ?? [], ', ')`;
const READY = `'PutToTheHouse'`;

const talking: SchemaNode = each(
  inState('TalkedOver'),
  'proposal',
  col(
    laneRow,
    press(
      $('proposal.title'),
      [set('open', $("local.open == proposal.id ? '' : proposal.id")), set('say', '')],
      { width: '100%' },
      row(
        { width: '100%', gap: '12px', ax: 'between', ay: 'start' },
        col(
          { minWidth: '0', flex: '1', gap: '3px' },
          t({ fontSize: '16px', fontWeight: 'bold', textAlign: 'left', lineHeight: '1.3' }, $('proposal.title')),
          small(
            { textAlign: 'left', fontWeight: 'regular' },
            $(`${firstNameOf('proposal.author')} + ', ' + ${replies('proposal')}`),
          ),
        ),
        icon($("local.open == proposal.id ? 'caret-up' : 'caret-down'"), { size: '16px', color: 'text-muted' }),
      ),
    ),
    when(
      'local.open == proposal.id',
      col(
        { width: '100%', gap: '16px', pt: '8px' },
        when('proposal.details', t({ fontSize: '16px', color: 'text-muted' }, $('proposal.details'))),
        each(
          "sortBy(proposal.responses ?? [], 'createdAt')",
          'said',
          row(
            { gap: '10px', width: '100%' },
            avatar('said.author', '28px'),
            col(
              { minWidth: '0', flex: '1' },
              t({ fontSize: '14px', fontWeight: 'semibold' }, $(nameOf('said.author'))),
              t({ fontSize: '15px' }, $('said.textContent')),
            ),
          ),
        ),
        box('say', 'What do you think?'),
        row(
          { gap: '8px', wrap: true },
          button('Reply', reply('say', [set('say', '')]), { size: 'sm', props: { disabled: empty('say') } }),
          button(
            'Put it to the house',
            {
              $invoke: 'workflows.move',
              args: [FLOW, $('proposal.id'), $(READY)],
              // Whoever puts it is for it, which opens it to everybody else's answer.
              onSuccess: [invoke('workflows.move', FLOW, $('proposal.id'), 'Settled'), set('open', '')],
            },
            { size: 'sm', variant: 'solid', props: { disabled: $('count(proposal.responses ?? []) < 2') } },
          ),
        ),
        when(
          'count(proposal.responses ?? []) < 2',
          small({}, 'Once two people have replied, anybody can put it to the house.'),
        ),
      ),
    ),
  ),
);

export const lanes: Block = {
  id: 'how-we-decide',
  name: 'How we decide',
  description:
    'Decisions on their way, in three steps: being talked over, put to everybody, and settled. Raise a proposal, reply to one, and put it to the group once enough people have had a say. Uses a decision flow, so the votes move it and nobody can skip a step.',
  icon: 'signpost',
  queries: { proposals: PROPOSALS, flats: FLATS },
  state: { raising: flag, title: words, details: words, open: words, say: words },
  body: [
    row(
      { width: '100%', ax: 'between', ay: 'end', gap: '16px', wrap: true, mb: '28px' },
      display('42px', { tag: 'h1', mdUpProps: { fontSize: '60px' } }, 'How we decide'),
      primary('Raise something', set('raising', $('!local.raising')), 'plus'),
    ),
    when(
      'local.raising',
      col(
        { width: '100%', maxWidth: '640px', gap: '12px', mb: '28px' },
        field('What is it?', {
          type: 'we-input',
          props: { value: $('local.title'), width: '100%', onInput: set('title', $('event.detail')) },
        }),
        box('details', 'What should people know?', 3),
        row(
          { gap: '8px' },
          button(
            'Start talking about it',
            {
              $invoke: 'record.create',
              args: ['Proposal', $("{ title: trim(local.title), details: trim(local.details ?? ''), status: 'open' }")],
              onSuccess: [set('title', ''), set('details', ''), set('raising', false)],
            },
            { variant: 'solid', props: { disabled: empty('title') } },
          ),
          button('Cancel', set('raising', false), { variant: 'ghost' }),
        ),
      ),
    ),
    grid(
      { width: '100%', columns: 1, gap: '8px', ay: 'start', mdUpProps: { columns: 3, gap: '2px', ay: 'stretch' } },
      lane(
        'Being talked over',
        $(
          `${takes('PutToTheHouse')} ? 'Anybody can raise something. To go to the house: ' + ${takes('PutToTheHouse')} + '.' : 'Anybody can raise something.'`,
        ),
        {},
        talking,
        when(
          `answered(local.proposalsStatus) && count(${inState('TalkedOver')}) == 0`,
          small({ py: '14px', borderTop: '1px solid border' }, 'Nothing is being talked over.'),
        ),
      ),
      lane(
        'Put to the house',
        $(`${takes('Settled')} ? 'To be settled: ' + ${takes('Settled')} + '.' : 'Everybody is asked for an answer.'`),
        { bg: 'warning-soft' },
        each(
          ASKING,
          'proposal',
          press(
            $('proposal.title'),
            invoke('navigation.navigate', '~/house'),
            { width: '100%' },
            col(
              laneRow,
              t({ fontSize: '16px', fontWeight: 'bold', textAlign: 'left', lineHeight: '1.3' }, $('proposal.title')),
              row({ width: '100%', py: '4px' }, strip(votes('proposal'))),
              small(
                { color: 'text', textAlign: 'left', fontWeight: 'regular' },
                $(
                  `count(${votes('proposal')}.rejecters ?? []) ? count(${votes('proposal')}.rejecters) + ' ' + plural(count(${votes('proposal')}.rejecters), 'objection', 'objections') + ' to settle' : count(${votes('proposal')}.approvers ?? []) + ' for it so far'`,
                ),
              ),
            ),
          ),
        ),
        when(
          `answered(local.proposalsStatus) && count(${ASKING}) == 0`,
          small({ py: '14px', borderTop: '1px solid border', color: 'text' }, 'Nothing is waiting for an answer.'),
        ),
      ),
      lane(
        'Settled',
        'Written in the book below.',
        {},
        col(
          laneRow,
          t(
            { fontSize: '16px', fontWeight: 'bold' },
            $(`count(${inState('Settled')}) + ' ' + plural(count(${inState('Settled')}), 'decision', 'decisions')`),
          ),
          when(
            `count(${SETTLED})`,
            row(
              { gap: '4px' },
              small({}, 'The last on'),
              date(`first(${SETTLED}).decidedOn`, {
                ...DAY_MONTH,
                month: 'long',
                fontSize: '14px',
                color: 'text-muted',
              }),
            ),
          ),
        ),
      ),
    ),
  ],
};

// --------------------------------------------------------------------------------- the book

const AGREED = `last(workflows.moves['${FLOW}'][proposal.id] ?? []).approvers`;

export const book: Block = {
  id: 'decision-book',
  name: 'Book of decisions',
  description:
    'A register of everything that was agreed, like a minute book: each with its number set large, what was decided, the day, and who agreed. Newest first.',
  icon: 'book-bookmark',
  queries: { proposals: PROPOSALS, flats: FLATS },
  state: { opened: words },
  body: [
    heading('The book', 'Everything the house has settled, newest first'),
    each(
      SETTLED,
      'proposal',
      row(
        {
          width: '100%',
          gap: '14px',
          py: '22px',
          borderTop: '1.5px solid border-strong',
          mdUpProps: { gap: '32px' },
        },
        display(
          '34px',
          {
            color: 'accent-text',
            lineHeight: '1',
            width: '46px',
            flex: '0 0 auto',
            mdUpProps: { fontSize: '56px', width: '110px' },
          },
          $(`count(${inState('Settled')}) - index`),
        ),
        col(
          { flex: '1 1 0', minWidth: '0', gap: '10px', mdUpProps: { direction: 'row', gap: '32px' } },
          col(
            { gap: '6px', minWidth: '0', mdUpProps: { flex: '1 1 0' } },
            display('23px', { tag: 'h3', mdUpProps: { fontSize: '25px' } }, $('proposal.title')),
            when(
              'proposal.details',
              t({ fontSize: '17px', color: 'text-muted', maxWidth: '560px' }, $('proposal.details')),
            ),
          ),
          col(
            { gap: '8px', ax: 'start', mdUpProps: { width: '260px', flex: '0 0 auto' } },
            date('proposal.decidedOn', {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
              locale: 'en-GB',
              fontSize: '15px',
              color: 'text-muted',
            }),
            when(
              'local.opened == proposal.id',
              when(
                `count(${AGREED} ?? [])`,
                col(
                  { gap: '10px', width: '100%' },
                  strip(`{ approvers: ${AGREED} }`),
                  row(
                    { gap: '10px', ay: 'center' },
                    faces(AGREED, 'xs', 'page', 5),
                    small({}, $(`'Settled by ' + count(${AGREED})`)),
                  ),
                ),
                small({}, 'The votes were not kept.'),
              ),
              button(
                'Who settled it',
                [set('opened', $('proposal.id')), invoke('workflows.loadMoves', FLOW, $('proposal.id'))],
                { variant: 'ghost', size: 'sm', icon: 'users', props: { ml: '-10px' } },
              ),
            ),
          ),
        ),
      ),
    ),
    when(
      `answered(local.proposalsStatus) && count(${inState('Settled')}) == 0`,
      small(
        { py: '20px', fontSize: '16px', borderTop: '1.5px solid border-strong' },
        'The first thing the house settles will be written here as number one.',
      ),
    ),
  ],
};

// --------------------------------------------------------------------------------- money

/**
 * A whole number with its thousands marked, as words. `we-number` sets figures of one width, and
 * Besley's nought of that cut stays light whatever the weight, which shows at this size.
 */
const withThousands = (value: string) =>
  `(${value} >= 1000 ? (${value} - ${value} % 1000) / 1000 + ',' + join(slice(split((${value} % 1000 + 1000) + '', ''), 1, 4), '') : ${value} + '')`;

export const fund: Block = {
  id: 'fund',
  name: 'A shared fund',
  description:
    'Money put by for something together, such as repairs: how much there is in big figures, a bar towards what is needed, and a box to write in what has been paid.',
  icon: 'piggy-bank',
  queries: { targets: { entity: 'Target' } },
  state: { paying: words, adding: flag },
  body: [
    each(
      'local.targets',
      'target',
      col(
        { width: '100%', gap: '18px', bg: 'surface', r: 'surface', p: '22px', mdUpProps: { p: '36px' } },
        row(
          { ay: 'end', gap: '12px', wrap: true },
          display(
            '64px',
            { lineHeight: '0.95', mdUpProps: { fontSize: '96px' } },
            $('target.unit'),
            $(withThousands('target.raised')),
          ),
          display('24px', { tag: 'h2' }, $('target.title')),
        ),
        meter('target.raised', 'target.goal', $('`${round(target.raised / max(target.goal, 1) * 100)} percent`')),
        row(
          { ax: 'between', ay: 'end', gap: '16px', wrap: true },
          t(
            { fontSize: '16px', color: 'text-muted' },
            $('target.unit'),
            number('max(target.goal - target.raised, 0)'),
            ' to go, of ',
            $('target.unit'),
            number('target.goal'),
          ),
          row(
            { gap: '8px', ay: 'end' },
            field(
              'Paid in',
              {
                type: 'we-input',
                props: {
                  type: 'number',
                  width: '100%',
                  value: $('local.paying'),
                  onInput: set('paying', $('event.detail')),
                },
              },
              { width: '120px' },
            ),
            button(
              'Write it in',
              [
                invoke('record.update', 'Target', $('target.id'), $('{ raised: target.raised + local.paying * 1 }')),
                set('paying', ''),
              ],
              { props: { disabled: $('!(local.paying * 1 > 0)') } },
            ),
          ),
        ),
      ),
    ),
    when(
      'answered(local.targetsStatus) && count(local.targets) == 0',
      row(
        { gap: '16px', ay: 'center', wrap: true, py: '20px' },
        t({ fontSize: '17px', color: 'text-muted' }, 'Nothing is being saved for yet.'),
        primary('Start a fund', set('adding', true), 'plus'),
      ),
    ),
    adding('Target', 'adding', 'Set a target', ['title', 'unit', 'goal', 'raised']),
  ],
};

export const blocks: Block[] = [houseAnswers, thisWeek, lanes, book, fund];
