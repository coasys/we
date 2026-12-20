/**
 * The person and the ways to a new space, as an app's rail draws them: WE's sidebar and the Coasys
 * rail are two apps around the same spaces, and these are the parts of their rails that are the same.
 *
 * - {@link railAddSpace}: two rows at the foot of the spaces, creating one and joining one.
 * - {@link railAccount}: the person at the foot of the rail, a menu behind their own face (their
 *   profile, an About where the app has one, logging out), with the question a guest is asked before
 *   logging out ends their account.
 *
 * Both are rows of a `railShell`, and reach the host through the `shell`, `identity` and `sessionStore`
 * names every app's chrome is drawn with.
 */
import { confirmModal, railItem } from '@we/schema-kit';
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

/**
 * The flag the guest's question opens on. Declare it in the rail's `localState`: the menu sets it and
 * the dialog reads it, and a flag declared only above the dialog would leave the menu clicking into
 * nothing.
 */
export const GUEST_LOGOUT_FLAG = 'confirmGuestLogout';

/*
  Logging out is one-way for a guest, so a guest is told before it happens.

  A guest identity was minted by the link they clicked and exists on the inviter's node with
  credentials this app holds and shows nowhere. Logging out forgets them, and there is no
  password, no recovery phrase and no second device to get back in with. For an ordinary
  member the same entry is "sign in again", which is why it carries no warning for them.
*/
/** Log out, or for a guest, open {@link guestLogoutQuestion} first. Needs {@link GUEST_LOGOUT_FLAG} declared. */
export const logOutOrAskGuest: SchemaProp = {
  $if: {
    condition: { $: 'weApp.session.isGuest' },
    then: { $setLocal: GUEST_LOGOUT_FLAG, value: true },
    else: { $invoke: 'weApp.session.logout' },
  },
};

/** The question a guest is asked before logging out ends their account, opened on {@link GUEST_LOGOUT_FLAG}. */
export const guestLogoutQuestion: SchemaNode = confirmModal({
  open: { $: `local.${GUEST_LOGOUT_FLAG}` },
  close: { $setLocal: GUEST_LOGOUT_FLAG, value: false },
  title: 'Sign out of this guest account?',
  body: 'This identity was created by the invite link you followed. It has no password and no other way back in, so signing out ends it for good — along with anything you have posted from it.',
  detail: 'To keep it, stay signed in on this browser.',
  confirmLabel: 'Sign out anyway',
  cancelLabel: 'Stay signed in',
  confirm: { $invoke: 'weApp.session.logout' },
});

/*
  Rows rather than a + beside the "Spaces" heading, because the heading is only there while the rail
  is open. Closed, the rail had no way to add a space at all, and on a first run, with no spaces yet,
  nothing on it said spaces existed. A row is drawn either way, icon-only when closed.

  Two rows rather than one row opening a menu of the two: the menu cost every new space a second
  click to choose between options there is room to show. Joining is the one that most needs showing:
  a desktop build has no address bar, so an address somebody was sent needs a visible place to go.
*/
/** What a row does once chosen, after whatever the rail asks to happen first. */
const chosen = (first: SchemaProp | undefined, action: SchemaProp): SchemaProp => (first ? [first, action] : action);

export interface RailRowOptions {
  /**
   * An action run before each row's own whenever one is chosen: on a phone, where the rail covers the
   * window, shutting it, so what was chosen is what shows (`closeWhenCompact`).
   */
  onChoose?: SchemaProp;
  /** The rows' `face` — see `RailItemOptions.face`. Defaults to `row`. */
  face?: 'row' | 'tile';
}

/** The ways to a new space: a group's `after`, under the spaces. */
export function railAddSpace(opts: RailRowOptions = {}): SchemaNode[] {
  const rows: SchemaNode[] = [
    // Keyed: a space's assistant points at them by these.
    {
      ...railItem({
        icon: 'plus',
        label: 'Create a space',
        onClick: chosen(opts.onChoose, { $invoke: 'shell.openCreateSpace' }),
      }),
      key: 'create-space',
    },
    {
      ...railItem({
        icon: 'link',
        label: 'Join a space',
        onClick: chosen(opts.onChoose, { $invoke: 'shell.openJoinSpace' }),
      }),
      key: 'join-space',
    },
  ];
  if (opts.face !== 'tile') return rows;
  /*
    In a rail of tiles, one tile for both: a dashed square that opens a menu of the two. Two tiles
    would read as two more spaces; the menu costs a click, which a rail with no room for words pays.
    While the rail is open (a phone's menu) the two rows are drawn, labelled, as ever.
  */
  const tile: SchemaNode = {
    type: 'Row',
    key: 'add-space',
    props: { width: '100%', ax: 'center', display: { $: "local.expanded ? 'none' : 'flex'" } },
    children: [
      {
        type: 'DropdownMenu',
        props: {
          placement: 'right-start',
          items: [
            { id: 'create', label: 'Create a space', icon: 'plus' },
            { id: 'join', label: 'Join a space', icon: 'link' },
          ],
          onSelect: [
            {
              $if: {
                condition: { $: "arg.id == 'create'" },
                then: chosen(opts.onChoose, { $invoke: 'shell.openCreateSpace' }),
              },
            },
            {
              $if: {
                condition: { $: "arg.id == 'join'" },
                then: chosen(opts.onChoose, { $invoke: 'shell.openJoinSpace' }),
              },
            },
          ],
        },
        children: [
          {
            type: 'we-tooltip',
            props: { content: 'Add a space', placement: 'right' },
            children: [
              {
                type: 'we-button',
                props: {
                  variant: 'bare',
                  label: 'Add a space',
                  width: '2.625rem',
                  height: '2.625rem',
                  p: '0',
                  r: '30%',
                  ax: 'center',
                  ay: 'center',
                  border: '1px dashed border',
                  color: 'text-faint',
                  hoverProps: { color: 'text', border: '1px dashed border-strong' },
                },
                children: [{ type: 'we-icon', props: { name: 'plus', size: '450' } }],
              },
            ],
          },
        ],
      },
    ],
  };
  return [
    tile,
    {
      type: 'Column',
      props: { width: '100%', gap: 'related', display: { $: "local.expanded ? 'flex' : 'none'" } },
      children: rows,
    },
  ];
}

export interface RailAccountOptions extends RailRowOptions {
  /** The About entry's label, `'About Coasys'`. Leave it out where the app's mark already opens About. */
  about?: string;
  /** Where the menu opens: `'right-end'`, beside the rail, unless the rail can be the window's width. */
  placement?: SchemaProp;
  /**
   * The person's own availability, drawn as a dot on their face's corner while it holds — green,
   * the `success` tone. An expression, read from wherever the app keeps it. Omitted, no dot.
   */
  present?: SchemaProp;
}

/** The person at the foot of the rail, and the question a guest is asked before logging out. */
export function railAccount(opts: RailAccountOptions = {}): SchemaNode[] {
  const menu: SchemaNode = {
    type: 'DropdownMenu',
    props: {
      placement: opts.placement ?? 'right-end',
      items: [
        { id: 'profile', label: 'Profile', icon: 'user' },
        ...(opts.about ? [{ id: 'about', label: opts.about, icon: 'info' }] : []),
        { id: 'logout', label: 'Log out', icon: 'sign-out' },
      ],
      onSelect: [
        {
          $if: {
            condition: { $: "arg.id == 'profile'" },
            then: [
              ...(opts.onChoose ? [opts.onChoose] : []),
              { $invoke: 'weApp.apps.deactivateApp' },
              { $invoke: 'shell.openView', args: ['profile'] },
            ],
          },
        },
        {
          $if: {
            condition: { $: "arg.id == 'about'" },
            then: chosen(opts.onChoose, { $invoke: 'shell.openView', args: ['about'] }),
          },
        },
        { $if: { condition: { $: "arg.id == 'logout'" }, then: logOutOrAskGuest } },
      ],
    },
    children: [
      railItem({
        avatar: {
          src: { $: 'identity.ownProfile.avatar' },
          name: { $: 'identity.ownProfile.name' },
          // The person, not this device, so every one of their devices draws them in one colour.
          hash: { $: 'last(identity.ownDids) ?? me.did' },
          person: true,
          ...(opts.present !== undefined && { present: opts.present }),
        },
        label: { $: 'identity.ownProfile.name' },
        active: { $: "shell.activeView == 'profile'" },
        ...(opts.face && { face: opts.face, tooltip: { $: 'identity.ownProfile.name' } }),
      }),
    ],
  };
  /*
    A menu's trigger is as wide as what it holds, so a tile in it has nothing to be centred in: the
    rail's width is given here, around the menu, instead.
  */
  const placed: SchemaNode =
    opts.face === 'tile'
      ? {
          type: 'Row',
          props: { width: '100%', ax: { $: "local.expanded ? 'start' : 'center'" } },
          children: [menu],
        }
      : menu;
  return [placed, guestLogoutQuestion];
}
