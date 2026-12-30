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
 * spaces fade, and then the address changes to the space; the picture stays a moment longer and fades
 * out over the canvas the address change has mounted (`HANDOVER_MS`), so there is no cut. Coming back
 * with the logo is the zoom in reverse: `shell.showHolarchy` draws the picture zoomed in on the space
 * on screen (`shell.holarchy.arriving`), and the same transition settles it.
 *
 * The picture is one plane of fixed proportions, fitted to the window and never stretched, and every
 * size on it (orbs, halo) is in container units of that plane, so a ribbon, which is drawn on the
 * plane's own coordinates, meets the ring of the orb it joins at any window size.
 *
 * "+ new or join" opens the two-card sheet (`newSpace.ts`).
 */

/** No space is on screen: the address is not a space's. */
export const NO_SPACE = "navigation.segments[0] != 'space'";

/**
 * The app's own flag for "show the holarchy over the space on screen", set by the logo and the path's first
 * crumb. It holds the row id of the space the picture was pulled up over, not a boolean: the new-space sheet
 * is mounted by the host outside the app's tree and cannot write it, and a space made or joined from there is
 * gone to by address. Read through {@link SPACES_OVER}, the picture is over a space only while that space is
 * still the one on screen, so going to another clears it without anything having to.
 */
export const SHOW_SPACES = 'showSpaces';

/** The holarchy is drawn over the space on screen: the flag names that space and it is still the one open. */
export const SPACES_OVER = `(local.${SHOW_SPACES} != '' && local.${SHOW_SPACES} == shell.holarchy.current)`;

/** The space the person last pressed on the picture, by row id: lit, with its pill. Empty until one is. */
export const PICKED = 'picked';

/** How long the zoom takes in the browser, matching `ENTER_MS` in the app shell's holarchy part. */
export const ZOOM_MS = 650;

/** How long the picture fades out over the space's canvas once the address is the space's, matching `HANDOVER_MS`. */
export const HANDOVER_MS = 400;

const H = 'shell.holarchy';
const STAGE_W = `${H}.stage.width`;
const STAGE_H = `${H}.stage.height`;
const ENTERING = `${H}.entering`;
const ARRIVING = `${H}.arriving`;
/** The picture is zoomed in on an orb: going into a space, or settling back from one. */
const ZOOMED = `(${ENTERING} || ${ARRIVING})`;
/** The space the zoom is on: going in, else arriving. */
const ZOOM_ON = `(${ENTERING} ? ${ENTERING} : ${ARRIVING})`;

/** The space on screen, by the id its row has, or '' where none is. */
const CURRENT = `(navigation.segments[0] == 'space' ? ${H}.current : '')`;
/** The lit space: the one pressed, else the one on screen. */
const LIT = `(local.${PICKED} ? local.${PICKED} : ${CURRENT})`;
/** A node of the picture, and its row of `shell.spaces`. */
const ROW = 'find(shell.spaces, { id: node.id })';

/** A length on the plane, in the plane's own units: `px` of the stage's width as container units. */
const PLANE = (px: string): string => `\`\${(${px}) / ${STAGE_W} * 100}cqw\``;

/** While the zoom runs, everything but the space going in fades out. */
const FADES = {
  opacity: {
    $: `(${ENTERING} && ${ENTERING} != node.id) || (${ARRIVING} && ${ARRIVING} != node.id) ? 0 : 1`,
  },
  transition: `opacity ${Math.round(ZOOM_MS * 0.7)}ms ease`,
};

/** A space's orb: a soft halo when lit, the conic ring, and its face. */
const face: SchemaNode = {
  type: 'Row',
  props: {
    ax: 'center',
    ay: 'center',
    p: '100',
    r: 'full',
    flexShrink: 0,
    width: { $: PLANE(`node.r * 2`) },
    height: { $: PLANE(`node.r * 2`) },
    styles: {
      background:
        'conic-gradient(from 210deg, var(--we-role-accent), var(--we-role-accent-text), var(--we-role-surface-sunken), var(--we-role-accent))',
      // The lit orb is a little larger than the others.
      transform: { $: `${LIT} == node.id ? 'scale(1.16)' : 'none'` },
      transition: 'transform var(--we-transition-300) ease',
    },
  },
  children: [
    {
      type: 'we-avatar',
      props: {
        src: { $: `${ROW}.avatar` },
        name: { $: `${ROW}.name` },
        hash: { $: 'node.id' },
        shape: 'circle',
        // Fills the ring. Width and height carry the plane's units; the size stays a percentage, because the
        // avatar's face is a size container and a `cqw` inside it would measure the face, not the plane.
        styles: {
          '--we-avatar-width': { $: PLANE(`node.r * 2 - 10`) },
          '--we-avatar-height': { $: PLANE(`node.r * 2 - 10`) },
          '--we-avatar-size': '100%',
        },
      },
    },
  ],
};

/**
 * The halo round the lit orb: concentric soft rings of the accent, drawn behind the orb and centred on
 * it. It sits beside the orb's button rather than inside it, so the button's own box does not clip it.
 */
const halo: SchemaNode = {
  type: 'Row',
  props: {
    position: 'absolute',
    left: '50%',
    top: { $: PLANE('node.r') },
    r: 'full',
    width: { $: PLANE('node.r * 2 * 3.4') },
    height: { $: PLANE('node.r * 2 * 3.4') },
    styles: {
      // `styles` takes CSS property names: a camelCase key is not one, and is ignored.
      'z-index': -1,
      'pointer-events': 'none',
      background:
        'radial-gradient(circle closest-side, color-mix(in srgb, var(--we-role-accent) 22%, transparent) 0 34%, color-mix(in srgb, var(--we-role-accent) 15%, transparent) 34% 52%, color-mix(in srgb, var(--we-role-accent) 9%, transparent) 52% 70%, color-mix(in srgb, var(--we-role-accent) 4%, transparent) 70% 88%, transparent 100%)',
      transform: { $: `${LIT} == node.id ? 'translate(-50%, -50%)' : 'translate(-50%, -50%) scale(0.55)'` },
      opacity: { $: `${LIT} == node.id ? 1 : 0` },
      transition:
        'opacity var(--we-transition-300) ease, transform var(--we-transition-400) cubic-bezier(0.2, 0.8, 0.2, 1)',
    },
  },
};

/**
 * "Live", beside the orb of the space on screen while a call runs in it. Only that space: the call
 * module knows the calls of the space on screen, and nothing gives the holarchy another space's.
 */
const livePill: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${CURRENT} == node.id && count(modules.call.liveCalls) > 0` },
    then: row(
      {
        position: 'absolute',
        left: { $: `\`calc(50% + \${node.r * 0.45 / ${STAGE_W} * 100}cqw)\`` },
        top: { $: PLANE('node.r * -0.1') },
        gap: 'tight',
        px: '200',
        py: '50',
        r: 'full',
        bg: 'surface',
        border: '1px solid border',
        shadow: 'sm',
      },
      row({ width: '8px', height: '8px', r: 'full', bg: 'accent' }),
      text('Live', { variant: 'footnote', fontWeight: 'bold', color: 'accent-text' }),
    ),
  },
};

/** The pills under the lit orb: "Open", and how many spaces are inside it. */
const pills: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${LIT} == node.id && !${ENTERING}` },
    then: row(
      { gap: 'tight' },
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

/**
 * Going into a space: the zoom, then the address. The host names the space `entering` first, and only then
 * does the picture stop being asked for by `showSpaces`: the other way round it would be taken off the
 * screen for a moment and drawn again already zoomed, with nothing to transition from.
 */
function openNode(): SchemaProp {
  return [
    { $invoke: 'shell.enterSpace', args: [{ $: 'node.id' }] },
    { $setLocal: PICKED, value: '' },
    { $setLocal: SHOW_SPACES, value: '' },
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
    styles: { transform: 'translate(-50%, -50%)', ...FADES, 'z-index': 1 },
  },
  children: [
    halo,
    livePill,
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
      'pointer-events': 'none',
      opacity: { $: `${ZOOMED} ? 0 : 1` },
      transition: `opacity ${Math.round(ZOOM_MS * 0.5)}ms ease`,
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
    gap: 'tight',
    styles: {
      transform: 'translate(-50%, -50%)',
      opacity: { $: `${ZOOMED} ? 0 : 1` },
      transition: 'opacity var(--we-transition-300) ease',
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
          border: '200 dashed border-strong',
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
    position: 'relative',
    flexShrink: 0,
    aspectRatio: { $: `\`\${${STAGE_W}} / \${${STAGE_H}}\`` },
    // The plane is the container its orbs are sized in (cqw).
    containerUnits: true,
    // The point the picture grows from is the orb going in: `transformOrigin` is a prop, not a style.
    transformOrigin: {
      // At rest it stays on the lit orb, the one the zoom starts from or has just come back to, so the origin
      // does not jump to the middle in the moment the scale starts to settle.
      $: `find(${H}.spaces, { id: (${ZOOM_ON} ? ${ZOOM_ON} : ${LIT}) }) ? \`\${find(${H}.spaces, { id: (${ZOOM_ON} ? ${ZOOM_ON} : ${LIT}) }).x / ${STAGE_W} * 100}% \${find(${H}.spaces, { id: (${ZOOM_ON} ? ${ZOOM_ON} : ${LIT}) }).y / ${STAGE_H} * 100}%\` : '50% 50%'`,
    },
    styles: {
      // One plane of the stage's proportions, fitted to the window and never stretched.
      width: { $: `\`min(100%, calc((100vh - ${BAR}px) * \${${STAGE_W} / ${STAGE_H}}))\`` },
      transform: { $: `${ZOOMED} ? 'scale(7)' : 'none'` },
      // Going in and coming back are one transition run in each direction, over the same orb.
      transition: `transform ${ZOOM_MS}ms cubic-bezier(0.55, 0, 0.2, 1), opacity var(--we-transition-300) ease`,
      // The sheet over the picture ("+ new or join") leaves it as a faded backdrop, not a dark scrim.
      opacity: { $: 'weApp.chrome.createSpaceOpen ? 0.5 : 1' },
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
    condition: { $: `(${NO_SPACE} || ${SPACES_OVER} || ${ENTERING}) && !shell.activeView` },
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
        ax: 'center',
        ay: 'center',
        styles: {
          // Zoomed in on the orb going in, the picture holds until the address is the space's, then fades out over
          // the canvas that has been mounted under it: the delay is the zoom, the fade is `HANDOVER_MS`. Coming back,
          // it fades in as it settles.
          opacity: { $: `${ENTERING} || ${ARRIVING} ? 0 : 1` },
          transition: {
            $: `${ENTERING} ? 'opacity ${HANDOVER_MS}ms ease ${ZOOM_MS}ms' : 'opacity ${ZOOM_MS * 0.6}ms ease'`,
          },
        },
      },
      children: [
        stage,
        {
          type: '$if',
          props: {
            condition: { $: `count(${H}.spaces) == 0` },
            then: col(
              { position: 'absolute', top: '40%', left: '0', right: '0', ax: 'center', gap: 'related', px: 'gutter' },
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
