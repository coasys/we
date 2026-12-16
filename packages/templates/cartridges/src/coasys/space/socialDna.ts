import type { RouteSchema, SchemaNode } from '@we/schema-shared';
import { emptyNote, FLOWS_LOCALS, workflowModals } from '@we/template-kit';

import { ADD_LOCALS, addButton, addForm } from '../../parts.ts';
import { viewBar } from './bar.ts';
import {
  CLASS_DISPLAY,
  CLASS_ICON,
  CLASS_LABEL,
  CLASS_QUERIES,
  CLASS_ROWS,
  CLASS_ROWS_COUNT,
  CLASS_ROWS_LOADED,
  DNA_AT,
  DNA_ID,
  DNA_KIND,
  DNA_RECORD,
  dnaCrumbs,
  editDna,
  MODEL,
  ON_CLASS,
  POLICY,
  POLICY_RULES,
} from './dna.ts';
import { dnaGraph } from './dnaGraph.ts';
import { detail, glyph, grid, tile } from './groups.ts';
import { dnaPage, inspect, SPACE_SUBJECT, viewSlot } from './paths.ts';

/**
 * Social DNA as a page — what the tree's Social DNA rows open, as every other group row
 * opens its page. On the canvas the same classes are the vocabulary map, trees that open one at a
 * time.
 *
 * The page itself is the graph of the space's flows, models and templates, edited from the graph (see
 * `dnaGraph.ts`). A class (`?dna=model|<name>`) is its records, drawn as its display says, whoever
 * wrote the class; one of them chosen is outlined and read in the inspector beside the page. The
 * policy (`?dna=policy`) is its rules.
 */

/** A section's heading: what it is and how many (`count`, an expression). */
const heading = (label: SchemaNode['children'], icon: string | { $: string }, count: string): SchemaNode => ({
  type: 'Row',
  props: { gap: '200', ay: 'center' },
  children: [
    { type: 'we-icon', props: { name: icon, color: 'text-muted' } },
    { type: 'we-text', props: { variant: 'subheading', fontWeight: 'semibold' }, children: label },
    { type: 'we-text', props: { color: 'text-muted' }, children: [{ $: count }] },
  ],
});

/**
 * The class in focus: its records, from the store's list where it keeps one and from a query of the
 * class otherwise (see `CLASS_ROWS`), each drawn as the class's display says and opened beside the page.
 */
const CAN_MAKE = `${DNA_ID} in recordTypes.creatable.map(k, k.value)`;
const ROW_TITLE = `row[${CLASS_DISPLAY}.title] ?? row.name ?? row.id`;
const classPage: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: ON_CLASS },
    then: {
      type: 'Column',
      props: { gap: '300' },
      children: [
        {
          type: 'Row',
          props: { gap: '300', ay: 'center', wrap: true },
          children: [
            heading([{ $: CLASS_LABEL }], { $: CLASS_ICON }, CLASS_ROWS_COUNT),
            // A record of this shape, made in the form the app draws from the shape — only for a
            // shape the space can make records of.
            {
              type: '$if',
              props: {
                condition: { $: CAN_MAKE },
                then: addButton({ $: `'New ' + (${CLASS_LABEL})` }, { $: DNA_ID }, 'plus'),
              },
            },
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: `count(${CLASS_ROWS}) > 0` },
            then: grid([
              {
                type: '$each',
                props: { items: { $: CLASS_ROWS }, as: 'row' },
                children: [
                  tile({
                    lead: glyph({ $: `row.icon ? row.icon : ${CLASS_ICON}` }),
                    title: { $: ROW_TITLE },
                    detail: detail({ $: `row[${CLASS_DISPLAY}.summary] ?? row.description ?? ''` }),
                    selected: `${DNA_RECORD} == row.id`,
                    onClick: [dnaPage(`'${MODEL}|' + ${DNA_ID} + '|' + row.id`), ...inspect('row.id', { $: DNA_ID })],
                  }),
                ],
              },
            ]),
            else: {
              type: '$if',
              props: { condition: { $: CLASS_ROWS_LOADED }, then: emptyNote('Nothing of this kind here yet.') },
            },
          },
        },
      ],
    },
  },
};

/** The policy's rules, by their words — which is also what the vocabulary map knows them by. */
const policySection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${DNA_KIND} == 'policy'` },
    then: {
      type: 'Column',
      props: { gap: '300' },
      children: [
        heading([POLICY.label], POLICY.icon, `count(${POLICY_RULES})`),
        {
          type: '$if',
          props: {
            condition: { $: `count(${POLICY_RULES}) > 0` },
            then: grid([
              {
                type: '$each',
                props: { items: { $: POLICY_RULES }, as: 'rule' },
                children: [
                  tile({
                    lead: glyph(POLICY.icon),
                    title: { $: 'rule' },
                    titleLines: 2,
                    selected: `${DNA_KIND} == 'policy' && ${DNA_ID} == rule`,
                    onClick: dnaPage("'policy|' + rule"),
                  }),
                ],
              },
            ]),
            else: emptyNote("No rules yet. Add them in the space's settings."),
          },
        },
      ],
    },
  },
};

export const dnaRoute: RouteSchema = {
  path: '/dna',
  type: 'Column',
  props: { width: '100%', height: '100%' },
  // At the route, so the bar's crumbs can name the record chosen.
  $queries: CLASS_QUERIES,
  // `picked` is the node of the graph being edited, as `<node type>|<name>`.
  $localState: { ...FLOWS_LOCALS, ...ADD_LOCALS, picked: { type: 'string', initial: '' } },
  children: [
    viewBar(dnaCrumbs(), 'dna', [editDna]),
    // The graph and the class pages are the slot's default; another view of the space can take it.
    viewSlot('dna', 'Social DNA', { subject: 'space' }, SPACE_SUBJECT, {
      type: '$if',
      props: {
        condition: { $: `${DNA_AT} == 'all'` },
        then: dnaGraph,
        else: {
          type: 'Column',
          props: { flex: '1', minHeight: '0', overflowY: 'auto', px: '500', py: '500', gap: '600' },
          children: [classPage, policySection],
        },
      },
    }),
    addForm,
    ...workflowModals,
  ],
};
