/**
 * Events with RSVPs — the template with the best coverage-per-line in the set, because almost
 * everything it needs was already built and undemonstrated.
 *
 * An answer to an event is an involvement: one of the space's kinds that is somebody's own answer
 * (`reflexive`) — going, maybe, not going, and whatever this community has added. The calendar is the
 * `Calendar` component; location is `LocationBlock`, the same one the globe module maps. Arrangement
 * over parts the substrate already has.
 *
 * ## An answer is only ever your own
 *
 * `ops.core.respond` writes the invoker's answer and nobody else's, and holds one per record:
 * pressing Maybe after Going replaces it, and pressing the chosen one again takes it back. Two people
 * answering at once cannot drop each other, since neither reads the other's answer to write its own.
 * The roster is who said they are coming — `involvement(...).byNode[id].committed` — never
 * `participants`, which is who a machine saw in a call: a different fact.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';
import { agentByline, collectionFeed, emptyState, peopleRow } from '@we/template-kit';

import { composerModal, KIND } from './shared.ts';

/** Who is on each event, and the viewer's own answer to it — over the template's involvement query. */
const ON_EVENTS = 'involvement({ rows: local.involvements, types: vocabulary.involvementKinds, me: identity.ownDids })';

/** The answers somebody can give to an event, as the space names them: its offered reflexive kinds. */
const ANSWERS =
  "vocabulary.offeredInvolvementKinds.filter(k, k.reflexive && ('CollectionBlock' in k.appliesTo || !count(k.appliesTo)))";

/** One button per answer, the chosen one filled; pressing it again takes the answer back. */
const rsvpButtons = (as: string): SchemaNode => ({
  type: 'Row',
  props: { gap: '100', ay: 'center' },
  children: [
    {
      type: '$each',
      props: { items: { $: ANSWERS }, as: 'answer' },
      children: [
        {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: { $: `${ON_EVENTS}.answers[${as}.id] == answer.slug ? 'solid' : 'soft'` },
            onClick: {
              $invoke: 'ops.core.respond',
              args: [
                {
                  $: `{ node: ${as}.id, kind: ${ON_EVENTS}.answers[${as}.id] == answer.slug ? '' : answer.slug }`,
                },
              ],
            },
          },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: 'answer.icon' },
                then: { type: 'we-icon', props: { name: { $: 'answer.icon' } } },
              },
            },
            { $: 'answer.name' },
          ],
        },
      ],
    },
  ],
});

const eventCard: SchemaNode = {
  type: 'Column',
  props: {
    width: '100%',
    gap: '300',
    p: '400',
    bg: 'surface-sunken',
    r: '400',
    border: '1px solid border',
  },
  children: [
    {
      type: 'Row',
      props: { ax: 'between', ay: 'start', width: '100%', gap: '400' },
      children: [
        {
          type: 'Column',
          props: { gap: '200', flex: '1', minWidth: '0' },
          children: [
            { type: 'we-text', props: { variant: 'heading-sm' }, children: [{ $: 'meetup.title' }] },
            agentByline({ did: { $: 'meetup.author' }, timestamp: { $: 'meetup.createdAt' }, avatarSize: 'xs' }),
          ],
        },
        rsvpButtons('meetup'),
      ],
    },
    {
      type: 'BlockRenderer',
      props: {
        editorState: { $: 'meetup.editorState' },
      },
    },
    {
      type: 'Row',
      props: { gap: '400', ay: 'center', width: '100%', minHeight: '32px' },
      children: [
        // The roster: who said they are coming. `minHeight` on the row because AvatarStack has no
        // height with no avatars, and profiles resolve after the record they belong to — without a
        // floor the row collapses and then shoves everything below it down a second time.
        peopleRow({ items: { $: `${ON_EVENTS}.byNode[meetup.id].committed` }, dids: true, noun: 'going', max: 6 }),
      ],
    },
  ],
};

export const eventsTemplate: TemplateSchema = {
  schemaVersion: 2,
  meta: {
    name: 'Events',
    description: 'Events with RSVPs, built from involvements, event blocks and the calendar.',
    icon: 'calendar',
    // Retro's warmer primary hue suits an invitation better than the neutral default.
    themeId: 'retro',
    requires: {
      recordTypes: { CollectionBlock: 'we://CollectionBlock', Involvement: 'we://Involvement' },
      operations: { 'core.respond': 'we://operations/respond' },
      catalogs: { core: '^1' },
      contracts: { identity: '^0.5', 'space-settings': '^0.6', vocabulary: '^0.2' },
      functions: { involvements: '^0.1' },
    },
  },
  type: 'Column',
  props: { bg: 'page', width: '100%', minHeight: '100%', ax: 'center' },
  $localState: { composeOpen: { type: 'boolean', initial: false } },
  // Who has answered what. Space-wide: an answer is not a child of anything, and there are as many
  // as people have given.
  $queries: { involvements: { entity: 'Involvement' } },
  children: [
    {
      type: 'Column',
      props: { width: '100%', maxWidth: 'var(--we-layout-lg)', p: '500', gap: '500' },
      children: [
        {
          type: 'Row',
          props: { ax: 'between', ay: 'center', width: '100%' },
          children: [
            { type: 'we-text', props: { variant: 'heading-lg' }, children: ['Events'] },
            {
              type: 'we-button',
              props: { variant: 'solid', size: 'sm', onClick: { $setLocal: 'composeOpen', value: true } },
              children: [{ type: 'we-icon', props: { name: 'plus' } }, 'New event'],
            },
          ],
        },

        composerModal({
          openLocal: 'composeOpen',
          title: 'New event',
          kind: KIND.event,
          saveLabel: 'Create',
        }),

        collectionFeed({
          kind: KIND.event,
          as: 'meetup',
          // Ascending: an events list is a schedule, and a schedule reads forwards. (Sorting by the
          // event's own start date rather than when it was posted wants an `EventBlock` child's
          // field, which is relation-property ordering — available, but it needs the block
          // hydrated, so it waits until the template has a reason to hydrate it.)
          order: 'asc',
          empty: emptyState({
            icon: 'calendar',
            label: 'events',
            message: 'Nothing planned yet. Create an event and people can RSVP.',
          }),
          children: [eventCard],
        }),
      ],
    },
  ],
};
