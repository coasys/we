import type { SchemaNode } from '@we/schema-shared';
import { createSignalTypeModal, RECORD_TYPES_WORD, sectionCard, SOCIAL_DNA_LABELS } from '@we/template-kit';

import { modelsSection } from './vocabulary/EntitiesSection.ts';
import { focusRow } from './vocabulary/focusRow';
import { involvementTypesSection } from './vocabulary/InvolvementTypesSection.ts';
import { relationshipTypesSection } from './vocabulary/RelationshipTypesSection.ts';
import { signalTypeCard } from './vocabulary/SignalTypeCard.ts';
import { taskStatesSection } from './vocabulary/TaskStatesSection.ts';
import { topicsSection } from './vocabulary/TopicsSection.ts';

/**
 * What this community has decided things mean — its reactions, its connections, its subjects, and
 * its models.
 *
 * The four are one act at different levels: naming what a reaction means, what a connection means,
 * what the conversation is *about*, and what a thing *is*. They sat together in the default
 * template's settings route and they stay together here, because a community reasoning about its own
 * vocabulary is reasoning about all of them at once.
 *
 * ## Why this section, alone, needs the space open
 *
 * Everything else on this page writes through an action that takes a space uuid, so it configures
 * whichever row you clicked. Vocabulary is read with `$query` and `shapeStore`, and both resolve
 * against the *current dataset* — there is no way to ask "the signal types of that other space"
 * without holding its dataset open, which joining does and clicking a row does not.
 *
 * So rather than pretend, it says so and offers the one thing that would fix it. Hiding the section
 * would be worse: a community that defined signal types in one space and cannot find them from
 * another has no way to tell a missing feature from a missing space.
 */
export const openSpaceFirst: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
  children: [
    {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: ['Vocabulary'] },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-faint' },
          children: [
            'Signals, relationships, topics and models are read from the space itself, so this one has to be open to edit them.',
          ],
        },
      ],
    },
    {
      type: 'we-button',
      props: {
        variant: 'soft',
        size: 'sm',
        alignSelf: 'start',
        onClick: { $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.id' }] },
      },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: ['Open this space'] },
        { type: 'we-icon', props: { name: 'arrow-right' } },
      ],
    },
  ],
};

export const signalTypesSection: SchemaNode = sectionCard({
  title: SOCIAL_DNA_LABELS.signals,
  description: 'What a reaction means here — a like, a vote, a rating, whatever this community counts.',
  aside: {
    type: '$if',
    props: {
      condition: { $: 'space.canAdminister' },
      then: {
        type: 'we-button',
        props: { variant: 'soft', size: 'sm', onClick: { $setLocal: 'createSignalTypeOpen', value: true } },
        children: [
          { type: 'we-icon', props: { name: 'plus' } },
          { type: 'we-text', children: ['Add signal type'] },
        ],
      },
    },
  },
  children: [
    {
      type: '$each',
      props: { items: { $query: { entity: 'SignalType', subscribe: true } }, as: 'signalType' },
      children: [focusRow('signalType', signalTypeCard)],
    },
    // Carries its own `$if` — see `formModal`.
    createSignalTypeModal({
      open: { $: 'local.createSignalTypeOpen' },
      close: { $setLocal: 'createSignalTypeOpen', value: false },
    }),
  ],
});

/**
 * The social DNAs this space can have, the registry the create dialog lists: one with its description,
 * marked when the space already has it, an Add for the rest. Pressing Add runs the set-up "Set up a
 * space…" runs, for this space. Not shown where the space's rules do not let this agent set it up.
 */
export const bundlesSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'count(weApp.bundles.socialDnaHere) > 0' },
    then: sectionCard({
      title: 'Social DNA',
      description: { $: `${RECORD_TYPES_WORD} + ', flows and views you can add to this space.'` },
      children: [
        {
          type: '$each',
          props: { items: { $: 'weApp.bundles.socialDnaHere' }, as: 'dna' },
          children: [
            {
              type: 'Row',
              props: { ay: 'center', ax: 'between', gap: 'peers', py: 'item' },
              children: [
                {
                  type: 'Row',
                  props: { gap: 'peers', ay: 'center', flex: '1', minWidth: '0' },
                  children: [
                    { type: 'we-icon', props: { name: { $: 'dna.icon' } } },
                    {
                      type: 'Column',
                      props: { gap: 'tight', flex: '1', minWidth: '0' },
                      children: [
                        { type: 'we-text', props: { variant: 'label' }, children: [{ $: 'dna.name' }] },
                        {
                          type: '$if',
                          props: {
                            condition: { $: 'dna.description' },
                            then: {
                              type: 'we-text',
                              props: { variant: 'footnote', color: 'text-muted' },
                              children: [{ $: 'dna.description' }],
                            },
                          },
                        },
                        {
                          type: '$if',
                          props: {
                            condition: { $: 'dna.includes' },
                            then: {
                              type: 'we-text',
                              props: { variant: 'footnote', color: 'text-faint' },
                              children: [{ $: 'dna.includes' }],
                            },
                          },
                        },
                      ],
                    },
                  ],
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: 'dna.installed' },
                    then: { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: ['Added'] },
                    else: {
                      type: 'we-button',
                      props: {
                        variant: 'soft',
                        size: 'sm',
                        disabled: { $: 'weApp.bundles.busy' },
                        label: { $: "'Add ' + dna.name + ' to this space'" },
                        onClick: { $invoke: 'weApp.bundles.addHere', args: [{ $: 'dna.id' }] },
                      },
                      children: [
                        { type: 'we-icon', props: { name: 'plus' } },
                        { type: 'we-text', children: ['Add'] },
                      ],
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    }),
  },
};

/**
 * The space's words. `withAdd` lists what can be added to it from the library above them, as the
 * tabbed panel and Settings → Spaces & data do; WE's hub offers the same from its library picker
 * instead (`spacePicker.ts`).
 */
export const spaceVocabularyBody = (withAdd: boolean): SchemaNode => ({
  type: '$if',
  props: {
    // The row being configured is the dataset currently open. Anything else cannot be queried from
    // here — see the docblock.
    condition: { $: 'space.id == weApp.spaces.currentDataset.id' },
    then: {
      type: 'Column',
      props: { gap: 'group' },
      $localState: {
        createSignalTypeOpen: { type: 'boolean', initial: false },
        createRelationshipTypeOpen: { type: 'boolean', initial: false },
        createTopicOpen: { type: 'boolean', initial: false },
        createTaskStateOpen: { type: 'boolean', initial: false },
        // The state being edited, by slug — a name per row is impossible when the rows come from
        // data, and only one can be open at a time. See `editModal` in TaskStatesSection.
        editTaskStateSlug: { type: 'string', initial: '' },
        evidenceTaskStateSlug: { type: 'string', initial: '' },
        // The edited state's requirements until its Save — here rather than in the edit form, because
        // the form that adds one is a modal of its own beside it. See `editModal` in TaskStatesSection.
        editTaskStateEvidence: { type: 'array', initial: [] },
        createInvolvementTypeOpen: { type: 'boolean', initial: false },
        editInvolvementTypeSlug: { type: 'string', initial: '' },
      },
      children: [
        ...(withAdd ? [bundlesSection] : []),
        signalTypesSection,
        relationshipTypesSection,
        taskStatesSection,
        involvementTypesSection,
        topicsSection,
        modelsSection,
      ],
    },
    else: openSpaceFirst,
  },
});

export const spaceVocabularySection: SchemaNode = spaceVocabularyBody(true);
