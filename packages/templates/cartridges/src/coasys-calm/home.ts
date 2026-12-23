import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { BAR, col, icon, muted, orb, row, text } from './parts.ts';

/**
 * What the app draws when no space is open: the person's spaces, as orbs.
 *
 * There is no rail of spaces in this app, so this is where they are, and where a new one is made or
 * an invitation followed. A space is a ringed orb with its name under it; pressing it goes there.
 * "New space" and "Join with a link" open the host's own dialogs (`shell.openCreateSpace` is the
 * form the bundle names as `createSpace`; `shell.openJoinSpace` asks the person before it joins).
 * Spaces the host offers for joining (`kind` `joinable`) are left to the join dialog.
 */

/** No space is on screen: the address is not a space's. */
export const NO_SPACE = "navigation.segments[0] != 'space'";

/** The app's own flag for "show the spaces list over the space on screen", set by the logo and the path's first crumb. */
export const SHOW_SPACES = 'showSpaces';

const SPACES = "shell.spaces.filter(s, s.kind != 'joinable')";

/** A circle that does something, drawn like an orb with an icon in it: a dashed outline, no picture. */
const actionOrb = (glyph: string, label: string, onClick: SchemaProp): SchemaNode =>
  col(
    { ax: 'center', gap: '200', width: '132px', flexShrink: 0 },
    {
      type: 'we-button',
      props: { variant: 'bare', label, onClick },
      children: [
        row(
          {
            width: '88px',
            height: '88px',
            r: 'full',
            ax: 'center',
            border: '2px dashed border-strong',
            color: 'text-muted',
          },
          icon(glyph, { size: 'lg' }),
        ),
      ],
    },
    text(label, { variant: 'body', color: 'text-muted', textAlign: 'center' }),
  );

const spaceOrb: SchemaNode = col(
  { ax: 'center', gap: '200', width: '132px', flexShrink: 0 },
  {
    type: 'we-button',
    props: {
      variant: 'bare',
      label: { $: "'Open ' + space.name" },
      onClick: [
        { $setLocal: SHOW_SPACES, value: false },
        { $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.spaceId' }] },
      ],
    },
    children: [orb({ src: { $: 'space.avatar' }, name: { $: 'space.name' }, hash: { $: 'space.id' } }, 'xl', 4)],
  },
  text({ $: 'space.name' }, { fontWeight: 'semibold', textAlign: 'center', truncate: true, maxWidth: '132px' }),
);

/** The spaces list, over the window under the bar while no space is open. */
export const spacesHome: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `(${NO_SPACE} || local.${SHOW_SPACES}) && !shell.activeView` },
    then: col(
      {
        position: 'fixed',
        top: `${BAR}px`,
        left: '0',
        right: '0',
        bottom: '0',
        bg: 'page',
        zIndex: 'chrome',
        overflowY: 'auto',
        ax: 'center',
        px: '400',
        py: '800',
      },
      col(
        { width: '100%', maxWidth: '880px', gap: '600' },
        col(
          { gap: '100' },
          text('Your spaces', { variant: 'heading', tag: 'h1' }),
          muted({
            $: `count(${SPACES}) ? 'Each one is a place your community keeps its conversations, and what comes out of them.' : 'You are not in a space yet. Make one, or follow a link somebody sent you.'`,
          }),
        ),
        {
          type: 'Row',
          props: { gap: '500', wrap: true, ay: 'start' },
          children: [
            { type: '$each', props: { items: { $: SPACES }, as: 'space' }, children: [spaceOrb] },
            actionOrb('plus', 'New space', { $invoke: 'shell.openCreateSpace' }),
            actionOrb('link', 'Join with a link', { $invoke: 'shell.openJoinSpace' }),
          ],
        },
      ),
    ),
  },
};
