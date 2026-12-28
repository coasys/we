import type { SchemaNode } from '@we/schema-shared';

import { cardRow, panelCard, pill, words } from './panelParts.ts';

/**
 * Who may join this space: the members' view of its admission rule, in the People area of space
 * settings (`SpacePeopleArea.ts`).
 *
 * The rule is the executor's (`neighbourhood.setAdmissionRule`): open, or a number of vouches from
 * members, each a relationship credential in one context. Only the person who made the space can
 * change it, and the executor says so when anyone else tries. Below the rule sit the people the
 * space let in, each with the reason. The words come worded from `weApp.people`.
 */

/** The counts a rule can ask for, as buttons. */
const COUNTS = [1, 2, 3, 5];
const CONTEXTS = ['friend', 'neighbour', 'colleague', 'family'];

/*
  `??` and not `||`: in the expression language `||` answers a boolean, so `(minCount || 2) == 3`
  compared `true` with 3 and no chip ever showed as chosen.
*/
const MIN = '(weApp.people.rule.minCount ?? 2)';
const CONTEXT = "(weApp.people.rule.context ?? 'friend')";
const IS_VOUCHES = "weApp.people.rule.kind == 'vouches'";

const choice = (label: string, selected: string, onClick: SchemaNode['props']): SchemaNode => ({
  type: 'we-button',
  props: { variant: { $: `${selected} ? 'solid' : 'soft'` }, size: 'sm', ...onClick },
  children: [label],
});

const label = (text: string): SchemaNode =>
  words([text], { fontSize: '100', fontWeight: 'medium', color: 'text-muted' });

const editor: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.people.canSetRule' },
    then: {
      type: 'Column',
      props: { gap: 'related' },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', wrap: true },
          children: [
            choice('Anyone with the link', `!(${IS_VOUCHES})`, { onClick: { $invoke: 'weApp.people.setRuleOpen' } }),
            choice('Vouches from members', IS_VOUCHES, {
              onClick: { $invoke: 'weApp.people.setRuleVouches', args: [{ $: MIN }, { $: CONTEXT }] },
            }),
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: IS_VOUCHES },
            then: {
              type: 'Column',
              props: { gap: 'related' },
              children: [
                label('Vouches needed'),
                {
                  type: 'Row',
                  props: { gap: 'related', wrap: true },
                  children: COUNTS.map((count) =>
                    choice(String(count), `${MIN} == ${count}`, {
                      onClick: { $invoke: 'weApp.people.setRuleVouches', args: [count, { $: CONTEXT }] },
                    }),
                  ),
                },
                label('They know the newcomer as'),
                {
                  type: 'Row',
                  props: { gap: 'related', wrap: true },
                  children: CONTEXTS.map((context) =>
                    choice(context[0].toUpperCase() + context.slice(1), `${CONTEXT} == '${context}'`, {
                      onClick: { $invoke: 'weApp.people.setRuleVouches', args: [{ $: MIN }, context] },
                    }),
                  ),
                },
              ],
            },
          },
        },
      ],
    },
  },
};

const requestRow: SchemaNode = cardRow(
  [
    {
      type: 'Column',
      props: { gap: 'lines', flex: '1', minWidth: '0' },
      children: [
        words([{ $: 'request.name' }], { fontSize: '200', fontWeight: 'medium' }),
        words([{ $: 'request.reason' }], { fontSize: '100', color: 'text-muted' }),
      ],
    },
    pill(
      { $: "request.state == 'admitted' ? 'Admitted' : 'Refused'" },
      {
        tone: { $: "request.state == 'admitted' ? 'success' : 'danger'" },
      },
    ),
  ],
  // A scale step, not cardRow's literal 0.5625rem, so the theme sizes the row.
  { px: '0', py: '250' },
);

export const spaceAdmissionCard: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.people.available' },
    then: panelCard({
      title: 'Who can join',
      sub: 'Members decide, and a vouch is a credential from someone they know.',
      children: [
        words([{ $: 'weApp.people.ruleText' }], { fontSize: '200' }),
        editor,
        {
          type: '$if',
          props: {
            condition: { $: "weApp.people.error != ''" },
            then: { type: 'we-alert', props: { tone: 'danger' }, children: [{ $: 'weApp.people.error' }] },
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: 'count(weApp.people.requests)' },
            then: {
              type: 'Column',
              props: { gap: 'lines' },
              children: [
                label('Requests'),
                {
                  type: '$each',
                  props: { items: { $: 'weApp.people.requests' }, as: 'request' },
                  children: [requestRow],
                },
              ],
            },
          },
        },
      ],
    }),
  },
};
