import type { SchemaNode, TemplateSchema } from '@we/schema-shared';
import { accountFace, accountMenu, GUEST_LOGOUT_FLAG, guestLogoutQuestion } from '@we/template-kit';

import { coasysFirstRun } from '../coasys/firstRun.ts';
import { SHOW_SPACES, spacesHome } from './home.ts';
import { BAR, icon, iconButton, muted, orb, row, text } from './parts.ts';
import { SETTINGS_VIEW } from './settings.ts';

/**
 * The Coasys calm app: one bar across the top, and the window under it.
 *
 * Left to right, the bar holds the Coasys mark (which goes to your spaces), the path to where you
 * are — your spaces, then the space, with its own small orb before it — the DNA button, which opens
 * the space's left panel, and on the right search, settings and you. WE's left rail and module rail
 * are never drawn: the frame holds the band the bar is in and nothing at the sides.
 *
 * Under the bar is the space, drawn as its own canvas (`space/template.ts`), or, with none open,
 * the person's spaces as orbs (`home.ts`). Settings is a page of the bundle's own (`settings.ts`)
 * that covers the window below the bar.
 *
 * On a phone the bar keeps its place and loses its words: the path shows the space's name alone
 * and DNA is its glyph.
 */

/** A space is on screen: the address is `/space/<id>/…`. */
const IN_SPACE = "navigation.segments[0] == 'space'";

/** The DNA panel is open on the space's left side. See `space/template.ts`. */
export const DNA_OPEN = "navigation.params.left == 'dna'";

/*
  The spaces list is drawn over the space rather than reached by an address: a space template that has
  no home of its own is sent back to its space from `/`, so the address cannot say "no space". The
  flag is cleared by pressing a space's orb (`home.ts`).
*/
const CURRENT_NODE = 'find(shell.holarchy.spaces, { id: shell.holarchy.current })';
const goHome = [{ $invoke: 'shell.closeView' }, { $setLocal: SHOW_SPACES, value: true }];

const logo: SchemaNode = {
  type: 'we-button',
  props: { variant: 'bare', label: 'Universe', onClick: goHome },
  children: [
    {
      type: 'we-image',
      props: { src: { $: 'appearance.brand.mark' }, alt: '', width: '30px', height: '30px', flexShrink: 0 },
    },
  ],
};

/**
 * A crumb for the space the one on screen is inside, which goes to it: the first, where it is inside
 * more than one (the others are in the holarchy and the space's settings). Nothing where it is
 * inside none.
 */
const parentCrumb: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${CURRENT_NODE}.insideOf) > 0` },
    then: row(
      { gap: '100' },
      {
        type: 'we-button',
        props: {
          variant: 'ghost',
          size: 'sm',
          onClick: {
            $invoke: 'navigation.navigateToSpace',
            args: [{ $: `find(shell.spaces, { id: ${CURRENT_NODE}.insideOf[0] }).spaceId` }],
          },
        },
        children: [{ $: `find(shell.spaces, { id: ${CURRENT_NODE}.insideOf[0] }).name` }],
      },
      muted('›', { color: 'text-faint' }),
    ),
  },
};

/** The space on screen, as its orb and the path to it: where it is kept, then its name. */
const path: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${IN_SPACE} && !local.${SHOW_SPACES}` },
    then: row(
      { gap: '200', minWidth: '0', flexShrink: 1 },
      orb(
        {
          src: { $: 'spaceSettings.currentSpace.avatar' },
          name: { $: 'spaceSettings.currentSpace.name' },
          hash: { $: 'spaceSettings.currentSpace.id' },
        },
        'xs',
        2,
      ),
      {
        type: '$if',
        props: {
          condition: { $: '!weApp.layout.narrowWindow' },
          then: row(
            { gap: '100' },
            {
              type: 'we-button',
              props: { variant: 'ghost', size: 'sm', onClick: goHome },
              children: ['Universe'],
            },
            muted('›', { color: 'text-faint' }),
            parentCrumb,
          ),
        },
      },
      text({ $: 'spaceSettings.currentSpace.name' }, { fontWeight: 'semibold', truncate: true, minWidth: '0' }),
    ),
    else: text('Universe', { fontWeight: 'semibold' }),
  },
};

/** Opens the space's left panel on its Social DNA. Pressed while it is open. */
const dnaButton: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${IN_SPACE} && !local.${SHOW_SPACES}` },
    then: {
      type: 'we-button',
      props: {
        variant: 'outline',
        label: 'Social DNA',
        pressed: { $: DNA_OPEN },
        onClick: { $invoke: 'navigation.setParam', args: ['left', { $: `${DNA_OPEN} ? null : 'dna'` }] },
      },
      children: [
        icon('dna'),
        { type: '$if', props: { condition: { $: '!weApp.layout.narrowWindow' }, then: text('DNA') } },
      ],
    },
  },
};

const accountButton: SchemaNode = accountMenu(
  { about: 'About Coasys', placement: 'bottom-end' },
  {
    type: 'we-button',
    props: { variant: 'bare', label: 'You' },
    children: [{ type: 'we-avatar', props: { ...accountFace(), size: 'sm' } }],
  },
);

const bar: SchemaNode = {
  type: '$if',
  props: {
    // Not while a page asks for the whole window (a phone's thread, `data-we-covers-window`).
    condition: { $: '!weApp.layout.chromeCovered' },
    then: {
      type: 'Row',
      props: {
        position: 'fixed',
        top: '0',
        left: '0',
        right: '0',
        height: `${BAR}px`,
        ay: 'center',
        gap: '300',
        px: '400',
        bg: 'surface',
        borderBottom: '1px solid border',
        zIndex: 'chrome',
      },
      $localState: { [GUEST_LOGOUT_FLAG]: { type: 'boolean', initial: false } },
      children: [
        logo,
        path,
        dnaButton,
        { type: 'Row', props: { flex: '1' } },
        row(
          { gap: '100' },
          iconButton('magnifying-glass', 'Search', { $invoke: 'shell.openView', args: ['search'] }),
          iconButton(
            'gear',
            'Settings',
            { $invoke: 'shell.openView', args: [SETTINGS_VIEW] },
            { $: `shell.activeView == '${SETTINGS_VIEW}'` },
          ),
          accountButton,
        ),
        guestLogoutQuestion,
      ],
    },
  },
};

export const coasysCalmApp: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'coasys-calm-app',
  type: 'Column',
  meta: {
    name: 'Coasys calm',
    description: 'One bar across the top, and a space drawn as its own canvas under it.',
    icon: 'hexagon',
    role: 'app',
    // The bar is the only chrome: nothing at either side, on a phone as anywhere.
    frame: { top: BAR },
    // What the Coasys team has not taken on yet, as in the Coasys app.
    offersAssistant: false,
    settings: { live: { cursorsOnArrival: false, trails: false } },
  },
  props: { styles: { display: 'contents' } },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: "weApp.session.bootState == 'ready'" },
        then: {
          type: 'Column',
          props: { display: 'contents' },
          $localState: { [SHOW_SPACES]: { type: 'boolean', initial: false } },
          children: [bar, spacesHome, coasysFirstRun],
        },
      },
    },
  ],
};
