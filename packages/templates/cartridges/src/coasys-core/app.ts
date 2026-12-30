import type { SchemaNode, TemplateSchema } from '@we/schema-shared';
import { accountFace, accountMenu, GUEST_LOGOUT_FLAG, guestLogoutQuestion } from '@we/template-kit';

import { coasysFirstRun } from '../coasys/firstRun.ts';
import { PICKED, SHOW_SPACES, SPACES_OVER, spacesHome } from './home.ts';
import { BAR, icon, iconButton, muted, orb, row, text } from './parts.ts';
import { SETTINGS_VIEW } from './settings.ts';
import { callButton, callDockOverSpaces } from './space/call.ts';
import { openSettings, settingsPanel } from './space/spaceSettings.ts';
import { barViews } from './space/views.ts';

/**
 * The Coasys Core app: one bar across the top, and the window under it.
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
const goHome = [
  { $invoke: 'shell.closeView' },
  // From a space, the picture is drawn zoomed in on that space's orb and settles: the zoom into it in reverse.
  { $if: { condition: { $: `!${SPACES_OVER}` }, then: { $invoke: 'shell.showHolarchy' } } },
  // The space the picture is pulled up over, so that going to another space (by any means) puts it away.
  { $setLocal: SHOW_SPACES, value: { $: 'shell.holarchy.current' } },
];

const logo: SchemaNode = {
  type: 'we-button',
  props: { variant: 'bare', label: { $: 'appearance.brand.name' }, onClick: goHome },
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
      { gap: 'tight' },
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
    condition: { $: `${IN_SPACE} && !${SPACES_OVER}` },
    then: row(
      { gap: 'related', minWidth: '0', flexShrink: 1 },
      {
        type: '$if',
        props: {
          condition: { $: '!weApp.layout.narrowWindow' },
          then: row(
            { gap: 'tight' },
            {
              type: 'we-button',
              props: { variant: 'ghost', size: 'sm', onClick: goHome },
              children: [{ $: 'appearance.brand.name' }],
            },
            muted('›', { color: 'text-faint' }),
            parentCrumb,
          ),
        },
      },
      spaceMenu(
        row(
          { gap: 'related', minWidth: '0' },
          orb(
            {
              src: { $: 'spaceSettings.currentSpace.avatar' },
              name: { $: 'spaceSettings.currentSpace.name' },
              hash: { $: 'spaceSettings.currentSpace.id' },
            },
            'xs',
          ),
          // Not on a phone: the menu's button does not shrink, so the name would run under DNA and Call.
          // The orb still opens the menu, and the space's settings name it.
          {
            type: '$if',
            props: {
              condition: { $: '!weApp.layout.narrowWindow' },
              then: text(
                { $: 'spaceSettings.currentSpace.name' },
                { fontWeight: 'semibold', truncate: true, minWidth: '0' },
              ),
            },
          },
        ),
      ),
    ),
    else: text({ $: 'appearance.brand.name' }, { fontWeight: 'semibold' }),
  },
};

/**
 * What a press on the space's name opens: its settings, a way to invite people, and leaving. Each is a
 * section of the settings panel (`space/spaceSettings.ts`), which opens over the canvas.
 */
function spaceMenu(face: SchemaNode): SchemaNode {
  return {
    type: 'DropdownMenu',
    props: {
      placement: 'bottom-start',
      items: [
        { id: 'settings', label: 'Space settings', icon: 'gear' },
        { id: 'invite', label: 'Invite people', icon: 'user-plus' },
        { id: 'leave', label: 'Leave', icon: 'sign-out', tone: 'danger' },
      ],
      onSelect: [
        { $if: { condition: { $: "arg.id == 'settings'" }, then: openSettings('about') } },
        { $if: { condition: { $: "arg.id == 'invite'" }, then: openSettings('people') } },
        { $if: { condition: { $: "arg.id == 'leave'" }, then: openSettings('leave') } },
      ],
    },
    children: [{ type: 'we-button', props: { variant: 'ghost', size: 'sm', label: 'This space' }, children: [face] }],
  };
}

/**
 * The views the space mounted to the bar, after DNA, while a space is on screen.
 *
 * In a row of their own that shrinks and scrolls sideways, so a space with many views keeps them in
 * reach without pushing Call, Search, Settings and the account control off the bar: those sit outside it.
 */
const barViewsInSpace: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${IN_SPACE} && !${SPACES_OVER}` },
    then: {
      type: 'Row',
      props: { gap: 'peers', ay: 'center', minWidth: '0', flex: '0 1 auto', overflowX: 'auto' },
      children: [barViews],
    },
  },
};

/**
 * The space's settings panel. It is drawn by the app rather than the space's template because the parts
 * it reuses read `shell.spaces`, a host source only an app template reaches.
 */
const spaceSettingsInSpace: SchemaNode = {
  type: '$if',
  props: { condition: { $: `${IN_SPACE} && !${SPACES_OVER}` }, then: settingsPanel },
};

/**
 * A space on screen that is drawn by the Core space template, the only one with a DNA panel on `left`.
 * `appearance.currentSwitcherId` is one of the ids the template really has: its own (`coasys-core-space`,
 * standalone), the bundle's piece (`coasys-core--space`: the cartridge's prefix is dropped from the piece's id,
 * and installing joins the bundle's id to it with `--`), and either of those from the space, which the
 * switcher spells with `space::` before it. Listed whole, so no other template matches by ending alike. The
 * ids are written out: `space/template.ts` imports from this file; a test derives them from the code.
 */
const CORE_SPACE_IDS = ['coasys-core-space', 'coasys-core--space'].flatMap((id) => [id, `space::${id}`]);
const IN_CORE_SPACE = `${IN_SPACE} && !${SPACES_OVER} && appearance.currentSwitcherId in ${JSON.stringify(CORE_SPACE_IDS)}`;

/** Opens the space's left panel on its Social DNA. Pressed while it is open. */
const dnaButton: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: IN_CORE_SPACE },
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
        gap: 'peers',
        px: 'gutter',
        bg: 'surface',
        borderBottom: '1px solid border',
        zIndex: 'chrome',
      },
      $localState: { [GUEST_LOGOUT_FLAG]: { type: 'boolean', initial: false } },
      children: [
        logo,
        path,
        dnaButton,
        barViewsInSpace,
        callButton,
        { type: 'Row', props: { flex: '1' } },
        row(
          { gap: 'tight' },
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

export const coasysCoreApp: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'coasys-core-app',
  type: 'Column',
  meta: {
    name: 'Coasys Core',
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
          $localState: { [SHOW_SPACES]: { type: 'string', initial: '' }, [PICKED]: { type: 'string', initial: '' } },
          children: [bar, spacesHome, callDockOverSpaces, spaceSettingsInSpace, coasysFirstRun],
        },
      },
    },
  ],
};
