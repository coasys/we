/**
 * Live — other people's cursors on the page, and one person driving.
 *
 * ## The fourth module, and what it tests
 *
 * Notes proved a module can own durable entities; the globe proved one can carry a heavyweight
 * framework component; the call proved one can reach the ephemeral port. This one owns **no data at
 * all**. Everything it deals in is worthless a second later, which makes it the first test of a
 * capability whose entire output is transient — and of the `view` kernel, which is the host's answer to
 * "where is this person looking".
 *
 * ## Two features, one substrate
 *
 * Cursors and a driver's seat look like separate things and are the same thing at two rates. Both are
 * "what is this person's screen doing", both ride one channel, both expire through presence rather than
 * through a message, and both are drawn by the host because only the host can turn a frame into
 * pixels. Building either alone would have produced most of the other.
 *
 * ## What it never names
 *
 * The call module. Sharing a pointer and taking the wheel are lines in the call bar's More menu, and
 * they get there through the `call-menu` anchor the call module opened — so neither module knows the
 * other, and a third can join the same menu. Which call is running
 * and who is in it arrive through presence, as they do for transcription.
 *
 * ## Fragments only
 *
 * No `frameworks`, no components. The cursor itself is a Lit primitive, because an arrow and a name
 * chip are presentation every renderer should get once; everything this module adds on top of it is
 * data.
 */
import { defineModule, type ModuleDefinition, type ModuleHost } from '@we/module-shared';

import { devCursorsAvailable } from './devCursors';
import {
  cursorMenuItem,
  cursorToggle,
  driverStrip,
  fakeCursorControls,
  problemStrip,
  wheelButton,
  wheelMenuItem,
} from './Live.schema';
import { createLiveStore } from './store';

export { CURSOR_TTL_MS, cursorIntervalMs, LIVE_PROTOCOL_VERSION, parseLiveMessage, VIEW_REPEAT_MS } from './protocol';
export {
  cursorMenuItem,
  cursorToggle,
  driverStrip,
  fakeCursorControls,
  problemStrip,
  wheelButton,
  wheelMenuItem,
} from './Live.schema';
export { createLiveStore, type LiveFace, type LiveStore, type LiveWhere } from './store';

export const liveModule: ModuleDefinition = defineModule({
  manifest: {
    id: 'live',
    name: 'Live presence',
    description: 'See each other’s cursors, and follow one person’s screen.',
    icon: 'cursor-click',
    /*
      Three kernels and no permissions.

      `presence` for who is here and who is driving, `ephemeral` for the channel, `view` for the screen.
      Nothing is stored, nothing is captured, and no network is reached that the space was not already
      using — which is why the install screen has nothing alarming to show, and why it should not.
    */
    requires: { kernels: ['presence', 'ephemeral', 'view'] },
  },

  contributes: {
    /**
     * Named parts, so an interface can put these where it wants rather than taking the call bar's
     * arrangement. A workshop template with its own chrome places `cursorToggle` beside its own
     * controls; the anchors below are the default for a deployment that arranges nothing.
     */
    parts: {
      cursorToggle: {
        node: cursorToggle,
        control: true,
        label: 'Live cursors',
        description: 'Shares your pointer and shows everyone else’s, or stops.',
      },
      wheelButton: {
        node: wheelButton,
        control: true,
        label: 'Take the wheel',
        description: 'Leads, so anyone who follows sees your screen.',
      },
      driverStrip: {
        node: driverStrip,
        control: true,
        label: 'Who is driving',
        description: 'Says who is leading, and lets you follow or stop.',
      },
      // Development only, and absent rather than inert in a production bundle — see `devCursors.ts`.
      ...(devCursorsAvailable ? { fakeCursorControls } : {}),
    },

    /**
     * The default homes: the two anchors the call module opened.
     *
     * Contributing to another module's anchor is how capabilities are supposed to meet — neither names
     * the other, a third can join the same bar, and a space with calls switched off simply has nothing
     * matched here. Following a driver is also on the rail (below), for somebody who is not in the call.
     */
    slots: [
      /*
        A line in the bar's More menu rather than a square in its row — `call-menu`, not
        `call-controls`. Taking the wheel is a set-and-leave control, which is the split the call
        module draws between the two anchors, and a menu can only hold what a menu holds:
        `we-menu-item`s, contributed as such rather than asking the call to translate a button it
        cannot read. Sharing your pointer is on the rail instead (below).
      */
      /*
        Sharing your pointer, in a deployment where cursors do not start on arrival: there the switch
        is the call's, as it was, and cursors end with the call. Elsewhere it is on the rail.
      */
      { anchor: 'call-menu', node: cursorMenuItem, order: 20 },
      { anchor: 'call-menu', node: wheelMenuItem, order: 21 },
      { anchor: 'call-status', node: driverStrip, order: 10 },
      { anchor: 'call-status', node: problemStrip, order: 11 },
      /*
        The development region, not the control region.

        A harness triple belongs beside the other harness triple and after everything a shipped build
        has, so the bar a user gets and the bar a developer gets differ by one trailing group rather
        than by a control wedged into the middle of the real ones. Contributions land at a single
        point, so being in the same region as the other triple is the only way to be next to it.

        The anchor is a literal, like every other anchor named here: naming the region is not the same
        as depending on whoever provides it, and a region nobody provides renders nothing.
      */
      ...(devCursorsAvailable ? [{ anchor: 'call-dev', node: fakeCursorControls, order: 20 }] : []),
    ],

    /**
     * The rail's live buttons: sharing your pointer, and following whoever is driving.
     *
     * Sharing your pointer lives here rather than in the call bar's More menu, because cursors are on
     * whenever somebody is in a space, call or not: a switch only a call shows could not be reached the
     * rest of the time. It is in one place, so it still shows once during a call. Taking the wheel
     * stays in the More menu, since leading other people's screens is something done in a call.
     */
    launchers: [
      /*
        On by default (see the `cursors` setting), so this is mostly the way to say "not now", and it
        shows whether your pointer is being seen: that is what keeps on-by-default honest.
      */
      {
        key: 'cursors',
        icon: 'cursor-click',
        label: 'Share your pointer',
        activeLabel: 'Stop sharing your pointer',
        action: 'toggleCursors',
        activeWhen: 'cursorsOn',
        // Only where cursors start on arrival; elsewhere the call's More menu holds the switch.
        availableWhen: 'cursorsOnRail',
      },
      /*
        Somebody else is driving, so what is on offer is following them.

        This is the entry point the call bar's status strip provides during a call, and it is on the
        rail as well because a driver can be followed by somebody who is not in the call — the bar is
        not there unless they are.
      */
      {
        key: 'follow',
        icon: 'eye',
        label: 'Follow the driver',
        activeLabel: 'Stop following',
        action: 'toggleFollow',
        activeWhen: 'following',
        availableWhen: 'canFollow',
      },
    ],

    /**
     * The shapes this module publishes on presence, declared so the next module to cooperate with it
     * reads them from a declaration rather than from these tests.
     *
     * All three are *participation*, which is why they are activities rather than a channel of their
     * own: they expire on a TTL, so a driver whose laptop closes releases every follower without
     * anybody sending anything.
     */
    activities: {
      live: { cursors: 'boolean' },
      driving: { since: 'number' },
      following: { id: 'string' },
      // The sidebar row this person is on, so others can draw a face there.
      where: { at: 'string' },
    },

    settings: [
      {
        key: 'cursors',
        label: 'Live cursors',
        description: 'Let people here see each other’s pointers. On when you arrive in a space.',
        type: 'boolean',
        default: true,
        /*
          `restrict`, like recording — the one resolution where a lower level cannot grant what a
          higher one refused, and a higher one cannot overrule a refusal below it. A decision about
          broadcasting where your pointer is travels in one direction only: a community that has
          switched cursors off is not overridable by a member, and a member who wants nothing to do
          with them is not overridable by the community.
        */
        resolution: 'restrict',
        // `agent` too: a person who wants nothing to do with them says so once, not in every space.
        levels: ['deployment', 'agent', 'space', 'agent-in-space'],
      },
      {
        key: 'driving',
        label: 'Driving',
        description: 'Let one person take the wheel, so others can follow their screen.',
        type: 'boolean',
        default: true,
        // `override`, not `restrict`: following is opted into per person at the moment it happens, so
        // there is nothing here a member needs a veto over that the Stop button does not already give.
        levels: ['deployment', 'space'],
      },
      {
        key: 'cursorsOnArrival',
        label: 'Cursors on arrival',
        description:
          'Start sharing pointers when somebody arrives in a space, switched from the rail. Off: they start off, are switched on from a call’s More menu, and end with the call.',
        type: 'boolean',
        default: true,
        // A deployment's choice of how cursors behave, not a community's or a person's.
        levels: ['deployment'],
      },
      {
        key: 'trails',
        label: 'Cursor trails',
        description: 'Draw a fading trail behind each cursor.',
        type: 'boolean',
        // Off: its blurred glow drops a large screen well under 60 frames a second as the pointer moves.
        default: false,
        levels: ['deployment'],
      },
    ],
  },

  createStore: createLiveStore,
});

/** The factory the seed's generated registry calls. No host components — this module ships none. */
export function createModule(_host: ModuleHost): ModuleDefinition {
  return liveModule;
}
