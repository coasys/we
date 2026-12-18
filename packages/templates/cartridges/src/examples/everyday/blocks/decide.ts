/** Deciding together: what is open, with where everybody stands, and what was settled before. */
import type { SchemaNode } from '@we/schema-shared';

import type { Block } from '../part.ts';
import {
  $,
  adding,
  avatar,
  button,
  card,
  col,
  date,
  DAY_MONTH,
  display,
  each,
  heading,
  icon,
  invoke,
  line,
  list,
  nameOf,
  nothing,
  press,
  primary,
  row,
  set,
  small,
  strong,
  t,
  tag,
  when,
} from '../ui.ts';

const said = (proposal: string, stance?: string) =>
  `local.stances.filter(s, s.proposal == ${proposal}.id${stance ? ` && s.stance == ${stance}` : ''})`;
const mine = `local.stances.find(s, s.proposal == proposal.id && s.author in identity.ownDids)`;
const STANCES = `[{ id: 'agree', name: 'Agree', tone: 'success' }, { id: 'stand aside', name: 'Stand aside', tone: 'warning' }, { id: 'object', name: 'Object', tone: 'danger' }]`;

const take = (fields: string) => ({
  $if: {
    condition: $(mine),
    then: invoke('record.update', 'Stance', $(`${mine}.id`), $(`{ ${fields} }`)),
    else: invoke('record.create', 'Stance', $(`{ proposal: proposal.id, ${fields} }`)),
  },
});

/**
 * How many took one answer, which is also how the reader gives theirs: press again to take it back.
 * An objection is asked for its reason before it is given, since the others have to answer it.
 */
const answer: SchemaNode = press(
  $('`${stance.name}: ${count(local.stances.filter(s, s.proposal == proposal.id && s.stance == stance.id))}`'),
  {
    $if: {
      condition: $(`${mine}.stance == stance.id`),
      then: invoke('record.delete', 'Stance', $(`${mine}.id`)),
      else: {
        $if: {
          condition: $("stance.id == 'object'"),
          then: [set('why', ''), set('objecting', $('proposal.id'))],
          else: [set('objecting', ''), take("stance: stance.id, reason: ''")],
        },
      },
    },
  },
  { flex: '1', minWidth: '0' },
  col(
    {
      width: '100%',
      height: '100%',
      ax: 'start',
      textAlign: 'left',
      gap: '2px',
      px: '14px',
      py: '12px',
      r: 'min(var(--we-theme-control-radius, var(--we-radius-400)), 18px)',
      bg: $(`${mine}.stance == stance.id ? stance.tone + '-soft' : 'transparent'`),
      border: $(`\`1px solid \${${mine}.stance == stance.id ? stance.tone : 'border'}\``),
      color: $(`${mine}.stance == stance.id ? stance.tone + '-text' : 'text'`),
      hoverProps: { borderColor: $('stance.tone') },
    },
    row(
      { width: '100%', ax: 'between', ay: 'center' },
      display('28px', { color: 'inherit', lineHeight: '1.1' }, $(`count(${said('proposal', 'stance.id')})`)),
      // What makes it an answer to press rather than a count to read.
      icon($(`${mine}.stance == stance.id ? 'check-circle' : 'circle'`), {
        size: '20px',
        weight: $(`${mine}.stance == stance.id ? 'fill' : 'regular'`),
        color: $(`${mine}.stance == stance.id ? stance.tone : 'text-faint'`),
      }),
    ),
    t({ fontSize: '14px', fontWeight: 'semibold', color: 'inherit', lineHeight: '1.25' }, $('stance.name')),
  ),
);

/** Everybody has had their chance: it has no closing day, that day has come, or they have all answered. */
const HEARD = `(!proposal.closes || proposal.closes <= today() || count(${said('proposal')}) >= count(identity.memberDids))`;

/** What an objection says, opened under the answers. */
const objection: SchemaNode = when(
  'local.objecting == proposal.id',
  col(
    { gap: '10px', width: '100%' },
    {
      type: 'we-textarea',
      props: {
        label: 'What would need to change for you?',
        autoGrow: true,
        rows: 2,
        value: $('local.why'),
        onInput: set('why', $('arg.detail')),
      },
    },
    row(
      { gap: '8px', ax: 'end' },
      button('Cancel', set('objecting', ''), { variant: 'ghost', size: 'sm' }),
      button('Object', [take("stance: 'object', reason: trim(local.why)"), set('objecting', '')], {
        variant: 'solid',
        size: 'sm',
        props: { disabled: $("trim(local.why ?? '') == ''") },
      }),
    ),
  ),
);

/** Where everybody stands, as one bar: each answer's share of the whole membership. */
const share: SchemaNode = row(
  { width: '100%', height: '10px', r: 'pill', bg: 'surface-sunken', overflow: 'hidden', gap: '2px' },
  each(
    STANCES,
    'stance',
    row({
      height: '100%',
      bg: $('stance.tone'),
      width: $(
        `\`\${round(count(${said('proposal', 'stance.id')}) / max(count(identity.memberDids), count(${said('proposal')}), 1) * 100, 1)}%\``,
      ),
    }),
  ),
);

export const decision: Block = {
  id: 'decision',
  name: 'Decision card',
  description:
    'Deciding by consent, a vote where an objection counts. Something put to everybody: what it is, how many have answered, and three answers to press, agree, stand aside or object, with the reasons of anybody who objects. Objecting asks for the reason. It passes when somebody agrees, nobody objects, and everybody has answered or its closing day has come.',
  icon: 'scales',
  queries: {
    open: { entity: 'Proposal', where: { status: 'open' }, order: { createdAt: 'desc' } },
    stances: { entity: 'Stance' },
  },
  state: {
    adding: { type: 'boolean', initial: false },
    objecting: { type: 'string', initial: '' },
    why: { type: 'string', initial: '' },
  },
  body: [
    heading('Open now', 'It passes when nobody objects', primary('Put something forward', set('adding', true), 'plus')),
    col(
      { gap: '16px', width: '100%' },
      each(
        'local.open',
        'proposal',
        card(
          { gap: '18px' },
          row(
            { ax: 'between', ay: 'center' },
            tag("'blue'", 'Open'),
            when(
              'proposal.closes',
              row(
                { gap: '5px' },
                small({}, 'Closes'),
                date('proposal.closes', { weekday: 'short', ...DAY_MONTH, fontSize: '14px', color: 'text-muted' }),
              ),
            ),
          ),
          col(
            { gap: '8px' },
            display('23px', { tag: 'h3', lineHeight: '1.15' }, $('proposal.title')),
            t({ fontSize: '16px', color: 'text-muted', maxWidth: '56ch' }, $('proposal.details')),
          ),
          col(
            { gap: '8px', width: '100%' },
            share,
            small(
              {},
              $(
                `\`\${count(${said('proposal')})} of \${max(count(identity.memberDids), count(${said('proposal')}))} have answered\``,
              ),
            ),
          ),
          row({ gap: '8px', width: '100%', ay: 'stretch' }, each(STANCES, 'stance', answer)),
          objection,
          each(
            `${said('proposal')}.filter(s, s.reason)`,
            'voice',
            row(
              { gap: '12px', pt: '18px', borderTop: '1px solid border', width: '100%' },
              avatar('voice.author'),
              col(
                { minWidth: '0', flex: '1' },
                row(
                  { gap: '5px', wrap: true },
                  t({ fontSize: '14px', fontWeight: 'semibold' }, $(nameOf('voice.author'))),
                  small({}, $("{ agree: 'agrees', 'stand aside': 'stands aside', object: 'objects' }[voice.stance]")),
                ),
                t({ fontSize: '16px', color: 'text-muted' }, $('voice.reason')),
              ),
            ),
          ),
          when(
            'proposal.author in identity.ownDids',
            row(
              { gap: '8px', ax: 'end' },
              closeAs('set aside', 'Set it aside', 'ghost'),
              when(
                `count(${said('proposal', "'agree'")}) > 0 && count(${said('proposal', "'object'")}) == 0 && ${HEARD}`,
                closeAs('agreed', 'Call it agreed', 'soft'),
              ),
            ),
          ),
        ),
      ),
      nothing('open', 'Nothing is waiting to be decided.'),
    ),
    adding('Proposal', 'adding', 'Put something forward', ['title', 'details', 'closes']),
  ],
};

/** Whoever put it forward says how it ended, which is also the day it is filed under. */
function closeAs(status: string, label: string, variant: string): SchemaNode {
  return {
    type: 'we-button',
    props: {
      variant,
      size: 'sm',
      onClick: invoke('record.update', 'Proposal', $('proposal.id'), $(`{ status: '${status}', decidedOn: today() }`)),
    },
    children: [label],
  };
}

const tally = (stance: string, words: string) =>
  `count(${said('proposal', `'${stance}'`)}) ? \`\${count(${said('proposal', `'${stance}'`)})} ${words}\` : ''`;

export const decided: Block = {
  id: 'decided',
  name: 'What we decided',
  description: 'A register or archive of past decisions, newest first: how each ended, when, and how people stood.',
  icon: 'book-bookmark',
  queries: {
    proposals: { entity: 'Proposal', order: { decidedOn: 'desc' } },
    stances: { entity: 'Stance' },
  },
  body: [
    heading('What we decided', 'Newest first'),
    list(
      each(
        "local.proposals.filter(p, p.status != 'open')",
        'proposal',
        line(
          { gap: '12px', py: '14px', ax: 'between' },
          col(
            { gap: '2px', minWidth: '0', flex: '1' },
            strong($('proposal.title')),
            when(
              'proposal.details',
              t({ fontSize: '15px', color: 'text-muted', maxWidth: '60ch' }, $('proposal.details')),
            ),
            row(
              { gap: '6px', wrap: true },
              when(
                'proposal.decidedOn',
                date('proposal.decidedOn', { ...DAY_MONTH, fontSize: '14px', color: 'text-muted' }),
              ),
              small(
                {},
                $(
                  `[${tally('agree', 'agreed')}, ${tally('stand aside', 'stood aside')}, ${tally('object', 'objected')}].filter(x, x).join(', ')`,
                ),
              ),
            ),
          ),
          tag(
            "proposal.status == 'agreed' ? 'success' : ''",
            $("proposal.status == 'agreed' ? 'Agreed' : 'Set aside'"),
          ),
        ),
      ),
    ),
    when(
      "answered(local.proposalsStatus) && !local.proposals.exists(p, p.status != 'open')",
      small({ py: '16px' }, 'Nothing has been decided yet.'),
    ),
  ],
};
