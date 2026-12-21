import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  closeWhenCompact,
  GUEST_LOGOUT_FLAG,
  hostRailFooter,
  hostRailPages,
  railAccount,
  railAddSpace,
  railGroup,
  railItem,
  railShell,
  unlessHosting,
} from '@we/template-kit';

import { activityQuickLook } from './Activity.schema';
import { brandMark } from './brandMark';

/**
 * Shell Sidebar
 *
 * Persistent app chrome sidebar that wraps around the active template: the assistant, the marketplace, the spaces
 * with the ways to create or join one beneath them (and each space's settings, a cog beside it while
 * the rail is open), installed apps, and at its foot Settings and the person, a menu behind their own
 * face. The foot and the ways to a new space are the Coasys rail's too, drawn from the same fragments
 * (`railAccount`, `railAddSpace`).
 *
 * Registered in slotRegistry as `core:sidebar` (anchor: dock-left), alongside the boot screen and
 * template editor.
 * Only visible when the user is logged in (boot state === 'ready').
 *
 * Built from `@we/template-kit`'s `railShell`/`railGroup`/`railItem` fragments — the fragments
 * replaced this shell's original `CollapsibleSidebar` widget once they had been lived with; see
 * `packages/templates/kit/src/layout/rail.ts` for why a node tree is the right shape for a rail.
 */

/**
 * The collapsed width, matching `SHELL_SIDEBAR_WIDTH` in TemplateLayout — which is what the page
 * beside it is inset by, and what the dock layout kernel's `SIDEBAR_PX` does arithmetic with. Three places
 * that have to agree; this is the one a reader of the sidebar will find. The app's frame (`WeApp`) reads
 * it from here rather than restating it.
 */
export const RAIL_WIDTH_PX = 72;
const COLLAPSED_WIDTH = `${RAIL_WIDTH_PX}px`;

/**
 * Between the rail's tiles: 10px, a little more air than rows want, since a tile has no label to
 * separate it from the next.
 */
const TILE_GAP = '250';

/** Every row of this rail is a tile, named by its tooltip — see `RailItemOptions.face`. */
const tile = { face: 'tile' } as const;

/** The rail's height on a phone while shut — the band `weApp`'s narrow frame declares on top. */
const PHONE_BAR = '56px';

/**
 * Closing the rail behind a press on a phone, where it was opened by its menu button.
 *
 * Below `NARROW_WINDOW_PX` the rail opens over the page rather than under the pointer (see
 * `compact` below), and a rail left open after somebody chose where to go covers the place they
 * chose. On a desktop the pointer leaving closes it, so this does nothing there. On each row rather
 * than once on the rail, because a press on a group heading folds the group and should leave the
 * rail open to show the fold.
 */
const closeOnPhone = closeWhenCompact({ $: 'weApp.layout.narrowWindow' });
const andClose = (onClick: SchemaProp): SchemaProp[] => [
  ...(Array.isArray(onClick) ? onClick : [onClick]),
  closeOnPhone,
];

/**
 * The rail's top square: WE's mark, which opens the About page — or, on a phone, the menu bar.
 *
 * On a phone the rail is a bar across the top of the window while shut (see `compact` below), and
 * the mark in it is the switch between the rail and the page, since nothing else opens the rail
 * there. About is a row in the rail once it is open, so the switch loses nothing.
 */
const brandSquare: SchemaNode = {
  // No box of its own — `we-tooltip` is `display: contents`, so the Column below is the flex
  // child the rail sizes, exactly as it was before the tooltip was wrapped around it.
  type: 'we-tooltip',
  // While hosting, About does not exist — host mode replaces it with the host view — so the mark
  // then says the name and nothing opens.
  props: {
    content: { $: 'weApp.runtime.hostMode ? appearance.brand.name : `About ${appearance.brand.name}`' },
    placement: 'right',
  },
  children: [
    {
      type: 'Column',
      props: {
        width: COLLAPSED_WIDTH,
        height: '3.25rem',
        flex: '0 0 auto',
        ax: 'center',
        ay: 'end',
      },
      // WE's mark, a little under a tile's width, so it heads the column of tiles without reading as one.
      children: [
        {
          // In host mode the mark is static — About does not exist then; in personal mode it is a
          // labeled button so keyboard focus and activation reach it.
          type: '$if',
          props: {
            condition: { $: 'weApp.runtime.hostMode' },
            then: brandMark({ width: '36px', height: '36px', gradient: 'var(--we-gradient-accent)' }),
            else: {
              type: 'we-button',
              props: {
                variant: 'bare',
                label: 'About',
                onClick: [{ $invoke: 'shell.openView', args: ['about'] }],
              },
              children: [brandMark({ width: '36px', height: '36px', gradient: 'var(--we-gradient-accent)' })],
            },
          },
        },
      ],
    },
  ],
};

/** The phone's bar: the mark and a menu glyph as one button called "Menu", the app's name beside it. */
const menuSquare: SchemaNode = {
  type: 'Row',
  props: {
    width: '100%',
    height: PHONE_BAR,
    flex: '0 0 auto',
    ay: 'center',
    gap: 'related',
    /* pinned: no family: phone bar inset, narrower than bar */ px: '300',
  },
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'ghost',
        label: 'Menu',
        expanded: { $: 'local.expanded' },
        gap: 'related',
        px: '200',
        onClick: { $toggleLocal: 'expanded' },
      },
      children: [
        brandMark({ width: '28px', height: '28px', gradient: 'var(--we-gradient-accent)' }),
        { type: 'we-icon', props: { name: { $: "local.expanded ? 'x' : 'list'" } } },
      ],
    },
    {
      type: 'we-text',
      props: { variant: 'body', fontWeight: 'semibold', truncate: true },
      children: [{ $: 'appearance.brand.name' }],
    },
  ],
};

const rail: SchemaNode = railShell({
  collapsedWidth: COLLAPSED_WIDTH,
  // Declared here because the *button* that sets it is a rail item, and a flag declared only above
  // the dialog would leave that button clicking into nothing. See the logout control below.
  localState: { [GUEST_LOGOUT_FLAG]: { type: 'boolean', initial: false } },
  position: 'fixed',
  /*
    Above a docked module panel, which is what `chrome` means — see the z-index tokens.

    This was `10`, below the `sticky` layer every dock is placed on, and the sidebar is the one piece
    of chrome that cannot get out of a panel's way: it holds the left edge, and `SIDEBAR_PX` reserves
    that edge so a left dock opens *beside* it rather than over it. Collapsed the two never meet, so
    nothing showed — until the pointer arrived and the rail expanded from 80px to 240px, and those
    extra 160px opened behind the video panel. The sidebar overlays the template the same way and has
    always been meant to; it simply lost to a neighbour that outranked it.
  */
  zIndex: 'chrome',
  /*
    Never opened by the pointer: every row is a tile named by its tooltip, and a rail that widened
    under the cursor to show the same names again covered the page beside it for nothing. On a phone
    the menu button opens it as before, where each row is drawn labelled.
  */
  hoverExpand: false,
  gap: TILE_GAP,
  align: 'start',
  // The app's own furniture, not the plane a template renders on — see the `chrome` role.
  bg: 'chrome',
  /*
    A hairline as well as the colour. `chrome` is a step off the page in either polarity, which is
    enough beside a plain page; beside a space's own template, which paints whatever it likes, the
    step can vanish, and a rail of tiles with nothing marking its edge read as tiles floating on the
    page. The `border` role, so the line is as quiet as every other in the theme.
  */
  border: '1px solid border',
  /*
    Nothing is remembered about whether it is open, because nothing here decides that but the
    pointer.

    This persisted `expanded` under `shell.sidebarExpanded`, which sounds like a preference and is
    not: the only thing that sets it is the cursor arriving, and the only thing that clears it is
    `mouseleave`. Miss one — the rail is removed under the pointer, the window loses focus over it —
    and the rail is open with nothing to close it, now on this device for good. `railShell` refuses
    the pair outright; see there.
  */
  /*
    On a phone, opened by the menu button in the header rather than under the pointer: a tap is the
    pointer arriving, so a hover rail opened under the first press and stayed open over the page it
    led to — over Settings, whose own nav then left its page a few letters wide.
  */
  compact: { $: 'weApp.layout.narrowWindow' },
  compactHeight: PHONE_BAR,
  /*
    Nor is the bar drawn while a page asks for the whole window — a phone's thread, marked
    `data-we-covers-window="window"`. The host's frame holds no bands while one holds, so the bar's
    band is the cover's too and a drawn bar would stand over it.
  */
  barHidden: { $: 'weApp.layout.chromeCovered' },
  header: {
    type: '$if',
    props: { condition: { $: 'weApp.layout.narrowWindow' }, then: menuSquare, else: brandSquare },
  },
  footer: unlessHosting(
    {
      type: 'Column',
      props: { width: '100%', gap: TILE_GAP },
      children: [
        /*
        A developer's page, so it is in the rail only where developer affordances are.

        `sessionStore.devTools` rather than `isDevelopment`: the first is "should this be visible",
        which a developer may turn off to see what a user sees, and the second is a fact about the
        build that nothing should be able to contradict. See `devToolsEnabled`.

        `$if` rather than a hidden row, because a hidden one is still in the accessibility tree and
        still found by find-in-page — and the rail is chrome, so an invisible entry in it is a
        control somebody can reach by keyboard and cannot see.
      */
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.session.devTools' },
            then: railItem({
              ...tile,
              tooltip: 'Schema Tests',
              icon: 'flask',
              label: 'Schema Tests',
              active: { $: "shell.activeView == 'schema-tests'" },
              onClick: andClose([
                { $invoke: 'weApp.apps.deactivateApp' },
                { $invoke: 'shell.openView', args: ['schema-tests'] },
              ]),
            }),
          },
        },
        {
          ...railItem({
            ...tile,
            tooltip: 'Settings',
            icon: 'gear',
            label: 'Settings',
            active: { $: "shell.activeView == 'settings'" },
            onClick: andClose([
              { $invoke: 'weApp.apps.deactivateApp' },
              { $invoke: 'shell.openView', args: ['settings'] },
            ]),
          }),
          // What the space's assistant points at it by (`point_at`'s `my_settings_button`).
          key: 'app-settings',
        },
        /*
        The person, a menu behind their own face: their profile and logging out, with the question
        a guest is asked first, since logging out ends a guest's account for good. No About in it:
        the mark at the top of the rail is the way to About.
      */
        ...railAccount({
          ...tile,
          // Their own availability: a green dot while they are available to others.
          present: { $: "presence.availability == 'available'" },
          onChoose: closeOnPhone,
          // Above the person on a phone, where the rail is the window's width and there is no right of it.
          placement: { $: "weApp.layout.narrowWindow ? 'top-start' : 'right-end'" },
        }),
      ],
    },
    hostRailFooter({ onChoose: closeOnPhone }),
  ),
  children: [
    // While this computer hosts, the rail holds the host's pages instead: see `hostRailPages`.
    unlessHosting(
      {
        type: 'Column',
        props: { styles: { display: 'contents' } },
        children: [
          /*
      Messages first, then Activity: the two places something waits on the person. Then the assistant
      and the library, then the spaces below a rule.

      Conversations with people outside any space, where the app in use has Messages: offered even where
      the backend cannot carry them, so the person learns why rather than finding nothing.
    */
          {
            type: '$if',
            props: {
              condition: { $: 'weApp.messages.offered' },
              then: {
                ...railItem({
                  ...tile,
                  tooltip: 'Messages',
                  icon: 'chat-circle-dots',
                  label: 'Messages',
                  active: { $: "shell.activeView == 'messages'" },
                  onClick: andClose([
                    { $invoke: 'weApp.apps.deactivateApp' },
                    { $invoke: 'shell.openView', args: ['messages'] },
                  ]),
                  // How many conversations wait on the person, counting requests from people they don't know.
                  notice: {
                    // None where the person turned Messages off in their notifications.
                    when: {
                      $: 'weApp.activity.preferences.inWe.messages != false && (weApp.messages.unread > 0 || count(weApp.messages.requests) > 0)',
                    },
                    count: { $: 'weApp.messages.unread + count(weApp.messages.requests)' },
                  },
                }),
                key: 'messages',
              },
            },
          },
          /*
      What happened to the person across their spaces, where the app in use has Activity. The bell is a
      quick look beside the rail, leaving the space where it is; the whole page is a press from there.
      In the open rail (a phone's menu) the row goes to the page, as every other row goes somewhere.
    */
          {
            type: '$if',
            props: {
              condition: { $: 'weApp.activity.available' },
              then: {
                type: 'Column',
                key: 'activity',
                props: { width: '100%' },
                children: [
                  {
                    type: 'Column',
                    props: { width: '100%', display: { $: "local.expanded ? 'flex' : 'none'" } },
                    children: [
                      railItem({
                        tooltip: 'Activity',
                        icon: 'bell',
                        label: 'Activity',
                        active: { $: "shell.activeView == 'activity'" },
                        // Opening it is what says it has been seen, so the dot goes.
                        onClick: andClose([
                          { $invoke: 'weApp.apps.deactivateApp' },
                          { $invoke: 'weApp.activity.markSeen' },
                          { $invoke: 'shell.openView', args: ['activity'] },
                        ]),
                        notice: { when: { $: 'weApp.activity.unread > 0' } },
                      }),
                    ],
                  },
                  {
                    type: 'Row',
                    props: { width: '100%', ax: 'center', display: { $: "local.expanded ? 'none' : 'flex'" } },
                    children: [
                      {
                        type: 'we-popover',
                        props: { placement: 'right-start' },
                        children: [
                          {
                            ...railItem({
                              ...tile,
                              tooltip: 'Activity',
                              icon: 'bell',
                              label: 'Activity',
                              active: { $: "shell.activeView == 'activity'" },
                              notice: { when: { $: 'weApp.activity.unread > 0' } },
                            }),
                            slot: 'trigger',
                          },
                          { type: 'div', slot: 'content', children: [activityQuickLook([closeOnPhone])] },
                        ],
                      },
                    ],
                  },
                ],
              },
            },
          },
          /*
      The assistant: one conversation panel for the whole app, opened from here wherever the person
      is, as the Coasys rail opens it. A dot on it says a reply came back somewhere the person
      was not looking — the warning colour when one waits on them — and the space it came back in
      carries the same dot on its face below.
    */
          {
            ...railItem({
              ...tile,
              tooltip: 'Assistant',
              icon: 'sparkle',
              label: 'Assistant',
              active: { $: 'shell.assistantOpen' },
              onClick: andClose({ $invoke: 'shell.toggleAssistant' }),
              notice: { when: { $: 'shell.assistantNotice' }, urgent: { $: "shell.assistantNotice == 'waiting'" } },
            }),
            // What the assistant points at it by (`point_at`'s `assistant_button`).
            key: 'assistant',
          },
          /*
      The library: the marketplace where the seed names one, the person's own things, and the
      examples the app ships. Where there is neither a marketplace nor an example, the overlay is a
      dead end saying so, and it is not offered. Without a marketplace it opens on the examples.
    */
          {
            type: '$if',
            props: {
              condition: { $: 'weApp.spaces.marketplaceConfigured || count(weApp.bundles.examples) > 0' },
              then: {
                ...railItem({
                  ...tile,
                  tooltip: 'Library',
                  icon: 'book-open',
                  label: 'Library',
                  active: { $: "shell.activeView == 'marketplace'" },
                  onClick: andClose([
                    { $invoke: 'weApp.apps.deactivateApp' },
                    {
                      $invoke: 'shell.openView',
                      args: ['marketplace', { $: "weApp.spaces.marketplaceConfigured ? '/templates' : '/examples'" }],
                    },
                  ]),
                }),
                key: 'marketplace',
              },
            },
          },

          railGroup({
            id: 'spaces',
            label: 'Spaces',
            reorderable: true,
            // A rule above the spaces while the rail is shut, where the heading would only be empty room.
            whileShut: 'divider',
            gap: TILE_GAP,
            // `$arg.detail` is where we-sortable puts the reordered ids. The event is `reorder`, which
            // Solid reaches from `onReorder` by lowercasing — a listener named `we-reorder` never fires.
            onReorder: { $invoke: 'shell.reorderSpaces', args: [{ $: 'arg.detail' }] },
            /*
        The two ways a space gets into this list, as rows beneath it.

        Creating one used to mean going to Settings first, which is a long way round for the thing
        this group is a list of. Joining one was worse: on the web a share link is self-executing (the
        URL *is* the invitation), but a desktop build has no address bar and registers no protocol
        handler, so an address somebody was sent could only be used by knowing to look in Settings.
        Rows rather than a + on the heading, which is only there while the rail is open; see
        `railAddSpace`.
      */
            after: railAddSpace({ ...tile, onChoose: closeOnPhone }),
            children: [
              {
                type: '$each',
                props: { items: { $: 'shell.spaces' }, as: 'space' },
                children: [
                  railItem({
                    ...tile,
                    tooltip: { $: 'space.name' },
                    id: { $: 'space.id' },
                    // Seeded by id, not name: the generated colour is this space's identity, so it
                    // must not change when somebody renames it.
                    avatar: { src: { $: 'space.avatar' }, name: { $: 'space.name' }, hash: { $: 'space.id' } },
                    label: { $: 'space.name' },
                    active: { $: 'space.spaceId == navigation.segments[1]' },
                    onClick: andClose({ $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.spaceId' }] }),
                    /*
                The space's settings, from beside it rather than from inside it. They are the
                settings of the space on screen, so another space's cog goes to that space first;
                nothing closes the panel on the way, so it opens there.
              */
                    action: {
                      icon: 'gear',
                      label: 'Space settings',
                      onClick: andClose([
                        { $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.spaceId' }] },
                        { $invoke: 'shell.openSpaceSettings' },
                      ]),
                    },
                    /*
                Which space the call is in — now that a call outlives leaving its space, that is a
                question the rail has to be able to answer.

                Matched on the id inside the uri rather than on the uri itself: the call holds
                `neighbourhood://<cid>` and a row holds the bare cid, which is the same comparison
                `sharedIdOf` exists for on the store side. `$concat` builds the prefixed form here
                because the schema layer has no way to strip one.

                The row already navigates to its space, so this needs no click handling of its own —
                it marks the way back rather than being a second one. `modules.call.*` resolves to
                nothing when the module is not installed, so the ring simply never appears.
              */
                    live: {
                      when: {
                        $: 'modules.call.active && `neighbourhood://${space.spaceId}` == modules.call.callSpace.uri',
                      },
                      icon: 'phone-call',
                    },
                    // The assistant's news in this space: a reply that came back, or one waiting on the person.
                    notice: {
                      when: { $: 'shell.assistantNotices[space.id]' },
                      urgent: { $: "shell.assistantNotices[space.id] == 'waiting'" },
                    },
                  }),
                ],
              },
            ],
          }),

          /*
      Apps — embedded external apps, with WE itself as the first entry.

      ## Why the guard counts `apps` while the list iterates `appsWithWe`

      Not a slip. `appsWithWe` prepends a `WE` sentinel whose row means *get back out of an app* —
      which is meaningless when there is no app to be in. So whether the group exists at all is a
      question about the **external** apps, and only the rows inside it include WE.

      Written the obvious way — counting the same list it iterates — the condition would be true in
      every deployment, since the sentinel is always there. That was the actual behaviour until now:
      a deployment configuring no apps still got an "Apps" group containing a lone "WE" row, which
      is a heading over a control that does nothing.

      ## Why this is a condition rather than a deletion

      WE's own seed no longer lists any apps, so this renders nothing here today. That is a
      *deployment* decision and it belongs in the seed, which is the thing that describes a
      deployment — this template is shared by all of them, and deleting the group outright would
      take the capability away from a deployment that wants it rather than from ours that does not.

      Removing the entry from the seed also stops the app being *fetched*: `PersistentAppFrames`
      mounts an iframe per registered app eagerly, and a `display: none` ancestor does not stop an
      iframe loading its `src` — so hiding this group alone would have left a remote request at
      every boot for something nobody could reach.
    */
          {
            type: '$if',
            props: {
              condition: { $: 'count(weApp.apps.apps)' },
              then: railGroup({
                id: 'apps',
                label: 'Apps',
                whileShut: 'divider',
                gap: TILE_GAP,
                children: [
                  {
                    type: '$each',
                    props: { items: { $: 'weApp.apps.appsWithWe' }, as: 'app' },
                    children: [
                      railItem({
                        ...tile,
                        tooltip: { $: 'app.name' },
                        avatar: { src: { $: 'app.image' }, name: { $: 'app.name' }, hash: { $: 'app.id' } },
                        label: { $: 'app.name' },
                        active: { $: "app.id == 'we' ? !weApp.apps.activeAppId : app.id == weApp.apps.activeAppId" },
                        onClick: andClose({
                          $if: {
                            condition: { $: "app.id == 'we'" },
                            then: [{ $invoke: 'weApp.apps.deactivateApp' }, { $invoke: 'shell.closeView' }],
                            else: [
                              { $invoke: 'shell.closeView' },
                              { $invoke: 'weApp.apps.activateApp', args: [{ $: 'app.id' }] },
                            ],
                          },
                        }),
                      }),
                    ],
                  },
                ],
              }),
            },
          },
        ],
      },
      hostRailPages({ onChoose: closeOnPhone }),
    ),
  ],
});

export const sidebar: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "weApp.session.bootState == 'ready'" },
    /*
      Wrapped, so full screen can take the sidebar out of the layout without unmounting it.

      A maximised panel covers the whole window, and this is the one piece of chrome that cannot get
      out of its way: it sits on the `chrome` layer, which outranks every panel outright, so it would
      otherwise be painted across a panel that had covered the ground it stands on.

      `display: none` on a wrapper rather than an `$if` around the rail, because a rail that was
      expanded with two groups collapsed should be in that state when full screen ends — an unmount
      would reset everything the rail holds that is not persisted. A fixed-position child of a hidden
      box is not rendered either, so the wrapper generating no box of its own costs nothing.
    */
    then: {
      type: 'Column',
      props: {
        id: 'we-sidebar',
        styles: { $: "weApp.layout.panelMaximised ? { display: 'none' } : null" },
      },
      children: [rail],
    },
  },
};
