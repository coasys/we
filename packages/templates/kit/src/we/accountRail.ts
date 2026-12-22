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
 * names every app's chrome is drawn with. WE's sidebar, which draws everything as a tile, takes the
 * same menu and the same two actions into its own parts (`weRail.ts`).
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
export const chosen = (first: SchemaProp | undefined, action: SchemaProp): SchemaProp =>
  first ? [first, action] : action;

export interface RailRowOptions {
  /**
   * An action run before each row's own whenever one is chosen: on a phone, where the rail covers the
   * window, shutting it, so what was chosen is what shows (`closeWhenCompact`).
   */
  onChoose?: SchemaProp;
}

/** The ways to a new space: a group's `after`, under the spaces. */
export function railAddSpace(opts: RailRowOptions = {}): SchemaNode[] {
  return [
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

/**
 * The person's menu around whatever draws their face: their profile, an About where the app has one,
 * logging out. {@link railAccount} puts a rail row in it; WE's sidebar, its own tile.
 */
export function accountMenu(opts: RailAccountOptions, face: SchemaNode): SchemaNode {
  return {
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
    children: [face],
  };
}

/** The person's face, as a rail row or tile draws it: from their own profile, tinted by who they are. */
export const accountFace = (present?: SchemaProp) => ({
  src: { $: 'identity.ownProfile.avatar' },
  name: { $: 'identity.ownProfile.name' },
  // The person, not this device, so every one of their devices draws them in one colour.
  hash: { $: 'last(identity.ownDids) ?? me.did' },
  person: true,
  ...(present !== undefined && { present }),
});

/** The person at the foot of the rail, and the question a guest is asked before logging out. */
export function railAccount(opts: RailAccountOptions = {}): SchemaNode[] {
  const row = railItem({
    avatar: accountFace(opts.present),
    label: { $: 'identity.ownProfile.name' },
    active: { $: "shell.activeView == 'profile'" },
  });
  return [accountMenu(opts, row), guestLogoutQuestion];
}
