import type { SchemaNode } from '@we/schema-shared';
import { emptyNote } from '@we/template-kit';

import { syncBadge } from './SpaceStatus.ts';

/**
 * One row per joined dataset, space or not, in the person's own order — `shell.spaces`, less the
 * row for joining the deployment's global space, which is not something held to configure.
 *
 * This replaces three sections: every dataset, shared spaces and personal spaces. Shared and
 * personal were the same model differing by one field, so the split bought a second heading and a
 * second "none yet" empty state for what is one list; they are a badge now. The every-dataset section was a
 * different axis entirely — raw datasets with ids and destructive tools — and has moved to the
 * advanced section, keeping only the one thing it uniquely surfaced: a joined dataset that is not a
 * WE space, which now appears here in its own state rather than as an id in a diagnostics list.
 */

/**
 * Shared / Personal / not-yet-a-space, as a badge rather than a heading. None while the row is still
 * loading: that is a space whose record the boot has not read yet, not a dataset from another app.
 */
const kindBadge: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: '!space.loading' },
    then: {
      type: '$if',
      props: {
        condition: { $: "space.kind != 'foreign'" },
        then: {
          type: 'we-badge',
          props: {
            size: 'sm',
            tone: { $: "space.kind == 'shared' ? 'accent' : ''" },
          },
          children: [{ $: "space.kind == 'shared' ? 'Shared' : 'Personal'" }],
        },
        // Not an error state — a dataset synced in from another app is simply waiting to be initialized,
        // and opening it is what surfaces that gate.
        else: {
          type: 'we-badge',
          props: { size: 'sm', tone: 'warning' },
          children: [{ $: '`Not a ${appearance.brand.name} space`' }],
        },
      },
    },
  },
};

const spaceCard: SchemaNode = {
  type: 'Row',
  props: {
    ay: 'center',
    gap: 'peers',
    p: '300',
    bg: 'surface',
    r: '300',
    border: '1px solid border',
  },
  children: [
    // `bare` rather than a Row with onClick: appearance-free, but still a real button, so it keeps
    // keyboard activation and the accessibility role a clickable Row silently loses.
    {
      type: 'we-button',
      props: {
        variant: 'bare',
        flex: '1',
        ax: 'start',
        onClick: { $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.id' }] },
      },
      children: [
        {
          type: 'Row',
          props: { ay: 'center', gap: 'peers', width: '100%' },
          children: [
            {
              type: 'we-avatar',
              props: {
                image: { $: 'space.avatar' },
                initials: { $: 'space.name' },
                icon: { $: "space.kind != 'foreign' || space.loading ? '' : 'intersect-three'" },
                size: 'sm',
              },
            },
            {
              type: 'Column',
              props: { gap: 'tight', flex: '1', ax: 'start' },
              children: [
                {
                  type: 'Row',
                  props: { gap: 'related', ay: 'center', wrap: true },
                  children: [
                    { type: 'we-text', props: { variant: 'label' }, children: [{ $: 'space.name' }] },
                    kindBadge,
                    syncBadge,
                  ],
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: 'space.description' },
                    then: {
                      type: 'we-text',
                      props: { variant: 'footnote', color: 'text-faint', truncate: true },
                      children: [{ $: 'space.description' }],
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    },
    // Settings for a space you are not standing in. Navigating between spaces closes this overlay
    // (`navigateToSpace` calls `closeView`), so a "current space" page could never be reached
    // for anywhere but where you already are — the card is what makes any joined space configurable.
    {
      type: 'we-button',
      props: {
        variant: 'ghost',
        size: 'sm',
        square: true,
        onClick: { $invoke: 'navigation.navigate', args: ['/spaces/space', { query: { id: { $: 'space.id' } } }] },
      },
      children: [{ type: 'we-icon', props: { name: 'gear' } }],
    },
  ],
};

/** The spaces held: every row but the one for joining a space. */
const HELD = "filter(shell.spaces, { kind: ['personal', 'shared', 'foreign'] })";

export const spacesListSection: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers' },
  children: [
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center' },
      children: [
        { type: 'we-icon', props: { name: 'stack', size: '500' } },
        { type: 'we-text', props: { variant: 'heading-sm' }, children: ['Spaces'] },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: `count(${HELD})` },
        then: {
          type: 'Column',
          props: { gap: 'related' },
          children: [
            {
              type: '$each',
              props: { items: { $: HELD }, as: 'space' },
              children: [spaceCard],
            },
          ],
        },
        else: emptyNote('No spaces yet'),
      },
    },
  ],
};
