import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { BAR, col, icon, muted, row, text } from './parts.ts';

/**
 * What the app draws when no space is open, and when the logo is pressed in one: the holarchy.
 *
 * The person's spaces, as ringed orbs on one picture, with a striped ribbon between a space and each
 * space inside it (`shell.holarchy`). There is no root and no tier: a space may be inside any number
 * of spaces, and where the orbs sit is a force layout the host works out (`holarchy.ts` in the app
 * shell), so the picture is the same one every time it is opened.
 *
 * Pressing an orb lights it, with an "Open" pill and how many spaces are inside it; pressing the lit
 * one again, or "Open", goes in. Going in is a zoom: `shell.enterSpace` names the space for the
 * length of the zoom (`shell.holarchy.entering`), the picture grows from that orb while the other
 * spaces fade, and then the address changes to the space. The orb is drawn at the stage's own size
 * rather than the canvas's, so the hand-over at the end of the zoom is a cut, not a continuation.
 *
 * "+ new or join" opens the two-card sheet (`newSpace.ts`).
 */

/** No space is on screen: the address is not a space's. */
export const NO_SPACE = "navigation.segments[0] != 'space'";

/** The app's own flag for "show the holarchy over the space on screen", set by the logo and the path's first crumb. */
export const SHOW_SPACES = 'showSpaces';

/** The space the person last pressed on the picture, by row id: lit, with its pill. Empty until one is. */
export const PICKED = 'picked';

/** How long the zoom takes in the browser, matching `ENTER_MS` in the app shell's holarchy part. */
export const ZOOM_MS = 650;

const H = 'shell.holarchy';
const STAGE_W = `${H}.stage.width`;
const STAGE_H = `${H}.stage.height`;
const ENTERING = `${H}.entering`;

/** The space on screen, by the id its row has, or '' where none is. */
const CURRENT = `(navigation.segments[0] == 'space' ? ${H}.current : '')`;
/** The lit space: the one pressed, else the one on screen. */
const LIT = `(local.${PICKED} ? local.${PICKED} : ${CURRENT})`;
/** A node of the picture, and its row of `shell.spaces`. */
const ROW = 'find(shell.spaces, { id: node.id })';

/** While the zoom runs, everything but the space going in fades out. */
const FADES = {
  opacity: { $: `${ENTERING} && ${ENTERING} != node.id ? 0 : 1` },
  transition: `opacity ${ZOOM_MS * 0.7}ms ease`,
};

/** A space's orb: a soft halo when lit, the conic ring, and its face. */
const face: SchemaNode = {
  type: 'Row',
  props: {
    ax: 'center',
    ay: 'center',
    p: '4px',
    r: 'full',
    flexShrink: 0,
    width: { $: '`${node.r * 2}px`' },
    height: { $: '`${node.r * 2}px`' },
    styles: {
      background:
        'conic-gradient(from 210deg, var(--we-role-accent), var(--we-role-accent-text), var(--we-role-surface-sunken), var(--we-role-accent))',
      boxShadow: {
        $: `${LIT} == node.id ? '0 0 0 14px color-mix(in srgb, var(--we-role-accent) 14%, transparent), 0 0 0 38px color-mix(in srgb, var(--we-role-accent) 8%, transparent)' : 'none'`,
      },
      transition: 'box-shadow 300ms ease',
    },
  },
  children: [
    {
      type: 'we-avatar',
      props: {
        src: { $: `${ROW}.avatar` },
        name: { $: `${ROW}.name` },
        hash: { $: 'node.id' },
        size: { $: "node.r > 44 ? 'xl' : 'lg'" },
        shape: 'circle',
      },
    },
  ],
};

/** The pills under the lit orb: "Open", and how many spaces are inside it. */
const pills: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${LIT} == node.id && !${ENTERING}` },
    then: row(
      { gap: '100' },
      {
        type: 'we-button',
        props: {
          variant: 'solid',
          size: 'sm',
          label: { $: "'Open ' + " + ROW + '.name' },
          onClick: openNode(),
        },
        children: [icon('arrows-out'), 'Open'],
      },
      row(
        {
          px: '200',
          py: '50',
          r: 'full',
          border: '1px solid border-strong',
          color: 'text-muted',
        },
        text({ $: "'Spaces inside: ' + count(node.inside)" }, { variant: 'footnote', fontWeight: 'semibold' }),
      ),
    ),
  },
};

/** Going into a space: the zoom, then the address. The holarchy goes once the address is the space's. */
function openNode(): SchemaProp {
  return [
    { $setLocal: SHOW_SPACES, value: false },
    { $setLocal: PICKED, value: '' },
    { $invoke: 'shell.enterSpace', args: [{ $: 'node.id' }] },
  ];
}

const onPress: SchemaProp = {
  $if: {
    condition: { $: `${LIT} == node.id` },
    then: openNode(),
    else: { $setLocal: PICKED, value: { $: 'node.id' } },
  },
};

/** One space on the picture: its orb and name, placed where the layout put it. */
const placed: SchemaNode = {
  type: 'Column',
  props: {
    position: 'absolute',
    left: { $: `\`\${node.x / ${STAGE_W} * 100}%\`` },
    top: { $: `\`\${node.y / ${STAGE_H} * 100}%\`` },
    ax: 'center',
    gap: '150',
    styles: { transform: 'translate(-50%, -50%)', ...FADES, zIndex: 1 },
  },
  children: [
    {
      type: 'we-button',
      props: { variant: 'bare', label: { $: `${ROW}.name` }, onClick: onPress },
      children: [face],
    },
    text(
      { $: `${ROW}.name` },
      {
        fontWeight: 'semibold',
        textAlign: 'center',
        truncate: true,
        maxWidth: '180px',
        color: { $: `${LIT} == node.id ? 'text' : 'text-muted'` },
      },
    ),
    pills,
  ],
};

/** A space inside another: three stripes along one curve, in the colours of the theme. */
const ribbon: SchemaNode = {
  type: 'we-shape',
  props: {
    viewBox: { $: `\`0 0 \${${STAGE_W}} \${${STAGE_H}}\`` },
    fit: 'stretch',
    position: 'absolute',
    top: '0',
    left: '0',
    width: '100%',
    height: '100%',
    styles: {
      pointerEvents: 'none',
      opacity: { $: `${ENTERING} ? 0 : 1` },
      transition: `opacity ${ZOOM_MS * 0.5}ms ease`,
    },
    marks: [
      { d: { $: 'line.paths[0]' }, stroke: 'accent', strokeWidth: 1.4, opacity: 0.9 },
      { d: { $: 'line.paths[1]' }, stroke: 'accent-text', strokeWidth: 1.4, opacity: 0.7 },
      { d: { $: 'line.paths[2]' }, stroke: 'border-strong', strokeWidth: 1.4, opacity: 0.9 },
    ],
  },
};

/** The dashed circle at the foot of the picture: the sheet that starts or joins a space. */
const newOrJoin: SchemaNode = col(
  {
    position: 'absolute',
    left: '59%',
    top: '90%',
    ax: 'center',
    gap: '100',
    styles: {
      transform: 'translate(-50%, -50%)',
      opacity: { $: `${ENTERING} ? 0 : 1` },
      transition: 'opacity 300ms ease',
    },
  },
  {
    type: 'we-button',
    props: {
      variant: 'bare',
      label: 'New space, or join one',
      onClick: { $invoke: 'weApp.chrome.setCreateSpaceOpen', args: [true] },
    },
    children: [
      row(
        {
          width: '60px',
          height: '60px',
          r: 'full',
          ax: 'center',
          border: '2px dashed border-strong',
          color: 'text-muted',
        },
        icon('plus', { size: 'lg' }),
      ),
    ],
  },
  muted('+ new or join'),
);

/** The grown orb, behind the picture while it zooms: the page's own colour, so the hand-over has no flash. */
const stage: SchemaNode = {
  type: 'Column',
  props: {
    position: 'absolute',
    top: '0',
    left: '0',
    right: '0',
    bottom: '0',
    // The point the picture grows from is the orb going in: `transformOrigin` is a prop, not a style.
    transformOrigin: {
      $: `${ENTERING} ? \`\${find(${H}.spaces, { id: ${ENTERING} }).x / ${STAGE_W} * 100}% \${find(${H}.spaces, { id: ${ENTERING} }).y / ${STAGE_H} * 100}%\` : '50% 50%'`,
    },
    styles: {
      transform: { $: `${ENTERING} ? 'scale(7)' : 'none'` },
      transition: `transform ${ZOOM_MS}ms cubic-bezier(0.55, 0, 0.2, 1)`,
    },
  },
  children: [
    { type: '$each', props: { items: { $: `${H}.lines` }, as: 'line' }, children: [ribbon] },
    { type: '$each', props: { items: { $: `${H}.spaces` }, as: 'node' }, children: [placed] },
    newOrJoin,
  ],
};

/** The holarchy, over the window under the bar while no space is open. */
export const spacesHome: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `(${NO_SPACE} || local.${SHOW_SPACES} || ${ENTERING}) && !shell.activeView` },
    then: {
      type: 'Column',
      props: {
        position: 'fixed',
        top: `${BAR}px`,
        left: '0',
        right: '0',
        bottom: '0',
        bg: 'page',
        zIndex: 'chrome',
        overflow: 'hidden',
      },
      children: [
        stage,
        {
          type: '$if',
          props: {
            condition: { $: `count(${H}.spaces) == 0` },
            then: col(
              { position: 'absolute', top: '40%', left: '0', right: '0', ax: 'center', gap: '200', px: '400' },
              text('Your spaces', { variant: 'heading', tag: 'h1' }),
              muted('You are not in a space yet. Make one, or follow a link somebody sent you.'),
              {
                type: 'we-button',
                props: { onClick: { $invoke: 'weApp.chrome.setCreateSpaceOpen', args: [true] } },
                children: ['New space, or join one'],
              },
            ),
          },
        },
        muted('Press a space to light it, and again to open it.', {
          variant: 'footnote',
          position: 'absolute',
          right: '24px',
          bottom: '16px',
          color: 'text-faint',
        }),
      ],
    },
  },
};
