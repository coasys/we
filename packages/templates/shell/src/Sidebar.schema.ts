import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  closeWhenCompact,
  confirmModal,
  GUEST_LOGOUT_FLAG,
  hostRailFooter,
  hostRailPages,
  railGap,
  railShell,
  unlessHosting,
  weRailAccount,
  weRailAddSpace,
  weRailGroup,
  weRailItem,
  type WeRailItemOptions,
} from '@we/template-kit';

import { activityQuickLook } from './Activity.schema';
import { brandMark } from './brandMark';
import { messagesQuickLook } from './Messages.schema';

/**
 * Shell Sidebar
 *
 * Persistent app chrome sidebar that wraps around the active template: the assistant, the marketplace, the spaces
 * with the ways to create or join one beneath them (and each space's settings, a badge on its tile
 * under the pointer), installed apps, and at its foot Settings and the person, a menu behind their own
 * face. Every entry is a tile; opening the sidebar puts each tile's name beside it and changes nothing
 * else. The person's menu and the ways to a new space do what the Coasys rail's do, drawn as tiles.
 *
 * Registered in slotRegistry as `core:sidebar` (anchor: dock-left), alongside the boot screen and
 * template editor.
 * Only visible when the user is logged in (boot state === 'ready').
 *
 * Built from `@we/template-kit`'s `railShell` and WE's own entries inside it (`weRailItem`,
 * `weRailGroup`: `packages/templates/kit/src/we/weRail.ts`), which have no second design for the open
 * sidebar to fall back on. See `packages/schema-system/kit/src/layout/rail.ts` for why a node tree is
 * the right shape for a rail.
 */

/**
 * The collapsed width, matching `SHELL_SIDEBAR_WIDTH` in TemplateLayout — which is what the page
 * beside it is inset by, and what the dock layout kernel's `SIDEBAR_PX` does arithmetic with. Three places
 * that have to agree; this is the one a reader of the sidebar will find. The app's frame (`WeApp`) reads
 * it from here rather than restating it.
 */
export const RAIL_WIDTH_PX = 72;
/** The sidebar's width pinned open, which a wide window's frame gives it (`meta.frame.open`). */
export const RAIL_OPEN_WIDTH_PX = 240;
const COLLAPSED_WIDTH = `${RAIL_WIDTH_PX}px`;

/**
 * Between the rail's tiles: 10px, a little more air than rows want, since a tile has no label to
 * separate it from the next. A theme's `components.rail.gap` where it sets one.
 */
const TILE_GAP = '250';
const TILE_SPACING = railGap(TILE_GAP);

/** The rail's height on a phone while shut — the band `weApp`'s narrow frame declares on top. */
const PHONE_BAR = '56px';

/**
 * Closing the rail behind a press on a phone, where it was opened by its menu button.
 *
 * Below `NARROW_WINDOW_PX` the rail opens over the page rather than under the pointer (see
 * `compact` below), and a rail left open after somebody chose where to go covers the place they
 * chose. On a desktop the sidebar stays as it was left, so this does nothing there. On each entry
 * that goes somewhere rather than once on the rail, because a press that opens a menu (the person's)
 * should leave the rail open under the menu.
 */
const closeOnPhone = closeWhenCompact({ $: 'weApp.layout.narrowWindow' });
const andClose = (onClick: SchemaProp): SchemaProp[] => [
  ...(Array.isArray(onClick) ? onClick : [onClick]),
  closeOnPhone,
];

/**
 * A rail button for a page, with a quick look at the page beside it. The look opens on hover and on
 * keyboard focus (`we-popover`'s `hover` trigger), open or shut; a press goes to the page. In a
 * phone's open menu, where there is no hover, the row goes to the page as every other row does.
 */
function quickLookRow(opts: {
  key: string;
  icon: string;
  label: string;
  active: SchemaProp;
  go: SchemaProp[];
  notice: WeRailItemOptions['notice'];
  look: SchemaNode;
}): SchemaNode {
  return {
    ...weRailItem({
      icon: opts.icon,
      label: opts.label,
      active: opts.active,
      notice: opts.notice,
      onClick: andClose(opts.go),
      look: { key: opts.key, content: opts.look },
    }),
    key: opts.key,
  };
}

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

/** Which space's Leave is being asked about: `{ id, name, shared }`, or null. */
const LEAVING = 'leavingSpace';
/** A space nobody else holds is deleted rather than left: `spaceId` is the dataset's own id. */
const SHARED = 'space.spaceId != space.id';
/** The space is muted now, as its notification settings say. */
const MUTED = 'weApp.activity.spaceLevels[space.id].muted == true';

/**
 * The glyph on the way to a space's settings, beside each space and in its menu: the sidebar's input
 * (`host.sidebar`'s `spaceSettingsIcon`), so an app placing it can draw its own (Coasys's DNA mark);
 * the gear where nothing placed it with one.
 */
const SETTINGS_ICON: SchemaProp = { $: "spaceSettingsIcon ?? 'gear'" };

/*
  A space's context menu: a right-click, a long press, Shift+F10 or the menu key on its tile. The
  things to do with a space without going there first, named by the space at the top since the menu
  opens on one tile of a column of them. Entries the person cannot use are hidden rather than
  greyed: a personal space has no one to invite and no link, a space with nothing unread has
  nothing to mark, and a space to join is not yet one to leave. Leave goes through the same
  question the space's own settings ask.
*/
const spaceMenu: NonNullable<WeRailItemOptions['menu']> = {
  heading: {
    $: '{ label: space.name, avatar: { image: space.avatar, hash: space.id, hue: space.hue, name: space.name } }',
  },
  placement: { $: "weApp.layout.narrowWindow ? 'bottom-start' : 'right-start'" },
  items: [
    { id: 'settings', label: 'Space settings', icon: SETTINGS_ICON, hidden: { $: 'space.joinable' } },
    { id: 'invite', label: 'Invite people', icon: 'user-plus', hidden: { $: `space.joinable || !(${SHARED})` } },
    { id: 'link', label: 'Copy link', icon: 'link', hidden: { $: `space.joinable || !(${SHARED})` } },
    {
      id: 'read',
      label: 'Mark all as read',
      icon: 'checks',
      hidden: { $: '!weApp.activity.available || !(space.id in weApp.activity.unseenSpaces)' },
    },
    {
      id: 'mute',
      label: { $: `${MUTED} ? 'Unmute' : 'Mute until tomorrow'` },
      icon: { $: `${MUTED} ? 'bell' : 'bell-slash'` },
      hidden: { $: '!weApp.activity.available || space.joinable' },
    },
    { type: 'divider', hidden: { $: 'space.joinable' } },
    {
      id: 'leave',
      label: { $: `${SHARED} ? 'Leave space' : 'Delete space'` },
      icon: { $: `${SHARED} ? 'sign-out' : 'trash'` },
      tone: 'danger',
      hidden: { $: 'space.joinable' },
    },
  ],
  onSelect: [
    {
      $if: {
        condition: { $: "arg.id == 'settings'" },
        then: andClose([
          { $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.spaceId' }] },
          { $invoke: 'shell.openSpaceSettings' },
        ]),
      },
    },
    // Inviting is done from the space's people, where its links are.
    {
      $if: {
        condition: { $: "arg.id == 'invite'" },
        then: andClose([
          { $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.spaceId' }] },
          { $invoke: 'shell.openSpaceSettings', args: ['people'] },
        ]),
      },
    },
    {
      $if: {
        condition: { $: "arg.id == 'link'" },
        then: { $invoke: 'weApp.spaces.copyShareLink', args: [{ $: 'space.id' }] },
      },
    },
    {
      $if: {
        condition: { $: "arg.id == 'read'" },
        then: { $invoke: 'weApp.activity.markSeen', args: [{ $: 'space.id' }] },
      },
    },
    {
      $if: {
        condition: { $: "arg.id == 'mute'" },
        then: { $invoke: 'weApp.activity.muteSpace', args: [{ $: 'space.id' }, { $: `${MUTED} ? '' : 'tomorrow'` }] },
      },
    },
    {
      $if: {
        condition: { $: "arg.id == 'leave'" },
        then: { $setLocal: LEAVING, value: { $: `{ id: space.id, name: space.name, shared: ${SHARED} }` } },
      },
    },
  ],
};

/** The question Leave asks, as the space's own settings ask it, for whichever space it was chosen on. */
const leaveQuestion: SchemaNode = confirmModal({
  open: { $: `local.${LEAVING} != null` },
  close: { $setLocal: LEAVING, value: null },
  title: {
    $: `local.${LEAVING}.shared ? 'Leave “' + local.${LEAVING}.name + '”?' : 'Delete “' + local.${LEAVING}.name + '”?'`,
  },
  body: {
    $: `local.${LEAVING}.shared ? 'It goes from this device. The other members keep their copies, and you can come back with an invite.' : 'The space and everything in it are removed from this device. It cannot be undone.'`,
  },
  confirmLabel: { $: `local.${LEAVING}.shared ? 'Leave' : 'Delete'` },
  busyLocal: 'leavingBusy',
  confirm: [
    { $invoke: 'weApp.spaces.removeSpace', args: [{ $: `local.${LEAVING}.id` }] },
    { $setLocal: LEAVING, value: null },
  ],
});

/**
 * Opening the sidebar, and shutting it again: the names of everything in it, on a window wide
 * enough to give them room. Pinned rather than hovered, so it is remembered on this device
 * (`weApp.layout.railOpen`), and the page and the panels beside it move over rather than
 * being covered. Not on a phone, where the menu button opens it over the page.
 *
 * Ctrl/⌘+Shift+\ presses it from anywhere (`railToggleKey`). Ctrl/⌘+\ alone is already
 * "every panel away".
 */
const sidebarToggle: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: '!weApp.layout.narrowWindow' },
    then: {
      type: 'div',
      props: { 'data-we-rail-toggle': '', style: { width: '100%' } },
      children: [
        weRailItem({
          tooltip: { $: "local.expanded ? 'Close sidebar' : 'Open sidebar · Ctrl+Shift+\\\\'" },
          icon: 'sidebar-simple',
          label: 'Close sidebar',
          /*
                  Saved, then followed. `expanded` starts from `railOpen` (`defaultExpanded`) and
                  takes it again when it changes, so flipping it as well undid the save: the page
                  moved on the first press and the rail only on the second. Setting it to what was
                  just saved is right either way.
                */
          onClick: [
            { $invoke: 'weApp.layout.setRailOpen', args: [{ $: '!local.expanded' }] },
            { $setLocal: 'expanded', value: { $: 'weApp.layout.railOpen' } },
          ],
        }),
      ],
    },
  },
};

const rail: SchemaNode = railShell({
  collapsedWidth: COLLAPSED_WIDTH,
  expandedWidth: `${RAIL_OPEN_WIDTH_PX}px`,
  // Declared here because the *button* that sets it is a rail item, and a flag declared only above
  // the dialog would leave that button clicking into nothing. See the logout control below.
  localState: {
    [GUEST_LOGOUT_FLAG]: { type: 'boolean', initial: false },
    // The space whose Leave was chosen from its menu, while the question is up: see `spaceMenu`.
    [LEAVING]: { type: 'object', initial: null },
    leavingBusy: { type: 'boolean', initial: false },
  },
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
  // Pinned open on this device, on a window wide enough: see the toggle above Settings.
  defaultExpanded: { $: '!weApp.layout.narrowWindow && weApp.layout.railOpen' },
  gap: TILE_SPACING,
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
      props: { width: '100%', gap: TILE_SPACING },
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
            then: weRailItem({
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
        sidebarToggle,
        {
          ...weRailItem({
            icon: 'gear',
            label: 'Settings',
            // A panel beside the space (`appSettingsPanel`): the gear puts it away again.
            active: { $: 'shell.appSettingsOpen' },
            onClick: andClose([{ $invoke: 'weApp.apps.deactivateApp' }, { $invoke: 'shell.toggleAppSettings' }]),
          }),
          // What the space's assistant points at it by (`point_at`'s `my_settings_button`).
          key: 'app-settings',
        },
        /*
        The person, a menu behind their own face: their profile and logging out, with the question
        a guest is asked first, since logging out ends a guest's account for good. No About in it:
        the mark at the top of the rail is the way to About.
      */
        ...weRailAccount({
          // Their own availability: a green dot while they are available to others.
          present: { $: "presence.availability == 'available'" },
          onChoose: closeOnPhone,
          // Above the person on a phone, where the rail is the window's width and there is no right of it.
          placement: { $: "weApp.layout.narrowWindow ? 'top-start' : 'right-end'" },
        }),
      ],
    },
    {
      type: 'Column',
      props: { width: '100%', gap: TILE_SPACING },
      children: [sidebarToggle, hostRailFooter({ onChoose: closeOnPhone })],
    },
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
          /*
      Each one a page, with a quick look at it beside the rail: the pointer resting on the button
      opens the look, and a press goes to the page. Looking reads nothing; opening the page is what
      says it has been seen. In a phone's open menu, where there is no hover, the row goes to the
      page, as every other row goes somewhere.
    */
          // Home: the person's page across every space, where WE opens. Above the places things wait.
          {
            ...weRailItem({
              icon: 'house',
              label: 'Home',
              active: { $: "shell.activeView == 'home'" },
              onClick: andClose([
                { $invoke: 'weApp.apps.deactivateApp' },
                { $invoke: 'shell.openView', args: ['home'] },
              ]),
            }),
            key: 'home',
          },
          {
            type: '$if',
            props: {
              condition: { $: 'weApp.messages.offered' },
              then: quickLookRow({
                key: 'messages',
                icon: 'chat-circle-dots',
                label: 'Messages',
                active: { $: "shell.activeView == 'messages'" },
                go: [{ $invoke: 'weApp.apps.deactivateApp' }, { $invoke: 'shell.openView', args: ['messages'] }],
                // How many conversations wait on the person, counting requests from people they don't know.
                notice: {
                  // None where the person turned Messages off in their notifications.
                  when: {
                    $: 'weApp.activity.preferences.inWe.messages != false && (weApp.messages.unread > 0 || count(weApp.messages.requests) > 0)',
                  },
                  count: { $: 'weApp.messages.unread + count(weApp.messages.requests)' },
                },
                look: messagesQuickLook([closeOnPhone]),
              }),
            },
          },
          {
            type: '$if',
            props: {
              condition: { $: 'weApp.activity.available' },
              then: quickLookRow({
                key: 'activity',
                icon: 'bell',
                label: 'Activity',
                active: { $: "shell.activeView == 'activity'" },
                // Opening it is what says it has been seen, so the dot goes.
                go: [
                  { $invoke: 'weApp.apps.deactivateApp' },
                  { $invoke: 'weApp.activity.markSeen' },
                  { $invoke: 'shell.openView', args: ['activity'] },
                ],
                notice: { when: { $: 'weApp.activity.unread > 0' } },
                look: activityQuickLook([closeOnPhone]),
              }),
            },
          },
          /*
      The assistant: one conversation panel for the whole app, opened from here wherever the person
      is, as the Coasys rail opens it. A dot on it says a reply came back somewhere the person
      was not looking — the warning colour when one waits on them — and the space it came back in
      carries the same dot on its face below.
    */
          {
            ...weRailItem({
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
                ...weRailItem({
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

          // A rule above the spaces, open or shut, and no heading: the tiles say what they are.
          weRailGroup({
            key: 'spaces',
            rule: true,
            reorderable: true,
            gap: TILE_GAP,
            // `$arg.detail` is where we-sortable puts the reordered ids. The event is `reorder`, which
            // Solid reaches from `onReorder` by lowercasing — a listener named `we-reorder` never fires.
            onReorder: { $invoke: 'shell.reorderSpaces', args: [{ $: 'arg.detail' }] },
            /*
        The two ways a space gets into this list, as tiles beneath it.

        Creating one used to mean going to Settings first, which is a long way round for the thing
        this group is a list of. Joining one was worse: on the web a share link is self-executing (the
        URL *is* the invitation), but a desktop build has no address bar and registers no protocol
        handler, so an address somebody was sent could only be used by knowing to look in Settings.
        Tiles rather than a + on a heading, so they are there whether the sidebar is open or shut;
        see `weRailAddSpace`.
      */
            after: [...weRailAddSpace({ onChoose: closeOnPhone }), leaveQuestion],
            children: [
              {
                type: '$each',
                props: { items: { $: 'shell.spaces' }, as: 'space' },
                children: [
                  weRailItem({
                    id: { $: 'space.id' },
                    menu: spaceMenu,
                    // Seeded by id, not name: the generated colour is this space's identity, so it
                    // must not change when somebody renames it.
                    avatar: {
                      src: { $: 'space.avatar' },
                      name: { $: 'space.name' },
                      hash: { $: 'space.id' },
                      // The hue the space chose, where it chose one: its tile and its cover agree.
                      hue: { $: 'space.hue' },
                    },
                    label: { $: 'space.name' },
                    active: { $: 'space.spaceId == navigation.segments[1]' },
                    onClick: andClose({ $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.spaceId' }] }),
                    /*
                The space's settings, from beside it rather than from inside it. They are the
                settings of the space on screen, so another space's cog goes to that space first;
                nothing closes the panel on the way, so it opens there.
              */
                    action: {
                      icon: SETTINGS_ICON,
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
      a deployment configuring no apps still got an apps group containing a lone "WE" row, a control
      that does nothing.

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
              then: weRailGroup({
                key: 'apps',
                rule: true,
                gap: TILE_GAP,
                children: [
                  {
                    type: '$each',
                    props: { items: { $: 'weApp.apps.appsWithWe' }, as: 'app' },
                    children: [
                      weRailItem({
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

      `display: none` on a wrapper rather than an `$if` around the rail, because a rail open as a
      phone's menu, or scrolled down its spaces, should be so when full screen ends — an unmount would
      reset everything the rail holds that is not persisted. A fixed-position child of a hidden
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
