/**
 * Default Template — Home Route (/)
 *
 * Shown when the user is on the Default template but no space is selected.
 * Displays the user's spaces as clickable cards, with a CTA to create/join one
 * if they have none yet.
 */

import type { RouteSchema } from '@we/schema-shared';
import { gatePrompt } from '@we/template-kit';

export const homeRoute: RouteSchema = {
  path: '/',
  type: 'Column',
  props: { height: '100dvh', ax: 'center', ay: 'center', gap: 'region', p: '600', bg: 'chrome' },
  children: [
    {
      type: 'Column',
      props: { gap: 'region', ax: 'center', maxWidth: '600px', width: '100%' },
      children: [
        {
          type: 'we-text',
          props: { variant: 'heading-md', textAlign: 'center' },
          children: ['Your Spaces'],
        },
        {
          type: 'we-text',
          props: { variant: 'body', textAlign: 'center' },
          children: ['Select a space to open it, or create and join new ones.'],
        },
        /*
          Space cards, in the person's own order. The list is the host's chrome (`shell`), which a host
          drawing no app chrome does not provide: there the grid is empty and so is the note below,
          rather than saying the person has no spaces.
        */
        {
          type: 'Row',
          props: { gap: 'group', wrap: true, ax: 'center', minHeight: '80px' },
          children: [
            {
              type: '$each',
              props: {
                items: { $: 'shell.spaces' },
                as: 'space',
              },
              children: [
                {
                  type: 'we-tooltip',
                  props: { content: { $: '`Open ${space.name}`' } },
                  children: [
                    {
                      type: 'Card',
                      props: {
                        ax: 'center',
                        bg: 'surface',
                        width: '160px',
                        cursor: 'pointer',
                        onClick: { $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.spaceId' }] },
                      },
                      children: [
                        {
                          type: 'we-avatar',
                          props: {
                            image: { $: 'space.avatar' },
                            initials: { $: 'space.name' },
                            size: '1400',
                          },
                        },
                        {
                          type: 'we-text',
                          props: {
                            variant: 'body',
                            fontWeight: 'medium',
                            textAlign: 'center',
                            // `truncate` is the three declarations this used to spell out by hand,
                            // and it writes them on the part that holds the text rather than on the
                            // host, which is where `text-overflow` has to be to do anything.
                            truncate: true,
                            maxWidth: '140px',
                          },
                          children: [{ $: 'space.name' }],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        // Empty state — shown inline when there are no spaces yet.
        //
        // `$count` rather than reading `.length` off the store path: the latter worked, but it was
        // the only list in the template asking that way, and it silently returns nothing on a store
        // that hands back anything other than a plain array.
        {
          type: '$if',
          props: {
            condition: { $: 'shell && !count(shell.spaces)' },
            then: {
              type: 'Card',
              props: { ax: 'center', bg: 'surface', width: '100%' },
              children: [
                // Inside a card that has its own flow, so it does not claim the height a page-level
                // gate does.
                gatePrompt({
                  icon: 'plus-circle',
                  iconColor: 'text-faint',
                  title: 'No spaces yet',
                  body: 'Create or join a space to get started.',
                  fill: false,
                  gap: 'peers',
                }),
              ],
            },
          },
        },
      ],
    },
  ],
};
