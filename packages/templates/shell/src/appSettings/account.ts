/**
 * Account: your profile, signing in and recovery, and your plan.
 *
 * WE's own drawing of what Settings' Profile, Security and Plan pages hold: the same stores and the
 * same actions, as cards of rows. A part the backend in use cannot do yet says "Coming soon" at the
 * end of its row (`weApp.session.identityCapabilities`), as Settings' pages say it on their cards.
 * Nothing is drawn that no store answers: no plan name or price, no limits, no list of sessions.
 */
import type { RouteSchema, SchemaNode, SchemaProp } from '@we/schema-shared';
import type { Content } from '@we/template-kit';

import { changeHostAction, logOutAction, profilePicture } from '../AccountSettingsPages.ts';
import { identityProblem, makeIdentityCard, restoreButton, rotateMasterButton } from '../IdentitySettingsPages.ts';
import { profileEditor } from '../Profile.schema.ts';
import { panelCard, pill, words } from '../spaces/panelParts.ts';
import { groupHead, settingRow, type SettingRowOptions, smallButton, weArea } from './parts.ts';

/**
 * A row of a settings card whose words run to more lines than a name and one line under it: the
 * identifier under the sign-in key, a device's state under its name. Drawn as `settingRow` draws one.
 */
export function linesRow(name: Content, lines: SchemaNode[], opts: Omit<SettingRowOptions, 'sub'> = {}): SchemaNode {
  const row = settingRow(name, opts);
  const children = row.children as SchemaNode[];
  const text = children[opts.icon ? 1 : 0];
  text.children = [...(text.children ?? []), ...lines];
  return row;
}

const ME = 'identity.ownProfile';
const MY_ID = 'last(identity.ownDids)';

/** A capability of the identity backend, as an expression. */
const can = (name: string) => `weApp.session.identityCapabilities.${name}`;

/** `then` where `condition` holds, else nothing. */
const shown = (condition: string, then: SchemaNode, otherwise?: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: { $: condition }, then, ...(otherwise ? { else: otherwise } : {}) },
});

/** A row's end while the backend cannot do it yet. */
const comingSoon: SchemaNode = pill('Coming soon');

/** What ends a row: its controls where the backend can do them, "Coming soon" where it cannot yet. */
const once = (capability: string, then: SchemaNode): SchemaNode => shown(can(capability), then, comingSoon);

// ─── Profile ────────────────────────────────────────────────────────────────────

/** "@iris · Leeds, UK": the handle and the place, whichever there are. */
const handleAndPlace: SchemaProp = {
  $: `(${ME}.handle ? '@' + ${ME}.handle : '') + (${ME}.handle && ${ME}.location.city ? ' · ' : '') + (${ME}.location.city ? ${ME}.location.city + (${ME}.location.country ? ', ' + ${ME}.location.country : '') : '')`,
};

const profileCard: SchemaNode = panelCard({
  props: { gap: 'peers' },
  children: [
    {
      type: 'Row',
      props: { gap: 'peers', ay: 'center', wrap: true, width: '100%' },
      children: [
        {
          type: 'we-avatar',
          props: { image: { $: `${ME}.avatar` }, initials: { $: `${ME}.name` }, hash: { $: MY_ID }, size: 'lg' },
        },
        {
          type: 'Column',
          props: { gap: '0', flex: '1 1 10rem', minWidth: '0' },
          children: [
            words([{ $: `${ME}.name ?? 'You'` }], { fontSize: '400', fontWeight: 'medium', truncate: true }),
            words([handleAndPlace], { fontSize: '100', color: 'text-muted' }),
          ],
        },
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center', wrap: true },
          children: [
            smallButton('View profile', { $invoke: 'shell.openView', args: ['profile'] }, { icon: 'eye' }),
            smallButton(
              { $: "local.editingProfile ? 'Done' : 'Edit profile'" },
              { $setLocal: 'editingProfile', value: { $: '!local.editingProfile' } },
              { icon: 'pencil-simple' },
            ),
          ],
        },
      ],
    },
    shown(`${ME}.bio`, words([{ $: `${ME}.bio` }], { fontSize: '200', color: 'text-muted', lineHeight: '1.5' })),
  ],
});

/** The picture and the form, under the card while "Edit profile" is on. */
const profileEditing: SchemaNode = shown('local.editingProfile', {
  type: 'Column',
  props: { gap: 'peers', width: '100%' },
  children: [profilePicture, profileEditor],
});

// ─── Security ───────────────────────────────────────────────────────────────────

/** Your identifier, in a monospace line that ends short. */
const identifierLine: SchemaNode = words([{ $: MY_ID }], {
  fontFamily: 'mono',
  fontSize: '100',
  color: 'text-muted',
  truncate: true,
  minWidth: '0',
});

const signInKey = linesRow(
  'Sign-in key',
  [
    words(
      [
        {
          $: "weApp.keys.did ? 'Shared by all your devices. Spaces show you by it, whichever device you write from.' : 'This device’s key. Spaces show you by it.'",
        },
      ],
      { fontSize: '100', color: 'text-muted', lineHeight: '1.45' },
    ),
    identifierLine,
  ],
  {
    icon: 'key',
    divided: false,
    end: [
      smallButton('Copy', { $invoke: 'weApp.chrome.copy', args: [{ $: MY_ID }, 'Identifier'] }, { icon: 'copy' }),
      shown(
        can('keyLog'),
        smallButton(
          'Key log',
          { $invoke: 'navigation.navigate', args: ['/security/key-log'] },
          { icon: 'list-bullets' },
        ),
      ),
    ],
  },
);

const masterKey = settingRow('Master key', {
  icon: 'shield-check',
  sub: {
    $: "weApp.keys.custody.holdsMaster ? 'Kept on this ' + weApp.devices.deviceNoun + '. It links and removes your devices.' : 'Links and removes your devices. Keep it on a device you trust.'",
  },
  end: once('masterKey', rotateMasterButton),
});

/** How this computer's master key opens, where it keeps one. */
const unlock = shown(
  'weApp.keys.custody.holdsMaster',
  settingRow(
    { $: "'Unlock on this ' + weApp.devices.deviceNoun" },
    {
      icon: 'fingerprint',
      sub: {
        $: "weApp.keys.custody.unlock == 'os' ? 'With this ' + weApp.devices.deviceNoun + '’s own sign-in prompt' : 'With a passphrase you chose'",
      },
    },
  ),
);

const recoveryPhrase = settingRow('Recovery phrase', {
  icon: 'lock-key',
  sub: '12 words, shown once when you made your identity. They bring it back on a new device and rotate your master key.',
  end: once('recoveryWords', restoreButton),
});

const securityCard: SchemaNode = panelCard({
  title: 'Sign-in and recovery',
  sub: 'Your key lives on your devices. Nobody, WE included, can reset it for you, so keep your recovery phrase somewhere safe.',
  children: [signInKey, masterKey, unlock, recoveryPhrase],
});

// ─── Plan & usage ───────────────────────────────────────────────────────────────

const planCard: SchemaNode = panelCard({
  children: [
    settingRow('Usage', {
      icon: 'chart-bar',
      divided: false,
      sub: 'How much AI your account has used this month, and by which of your bots.',
      end: shown(`!${can('plan')}`, comingSoon),
    }),
    settingRow('Plans & billing', {
      icon: 'credit-card',
      sub: 'More AI, more devices, a cloud device of your own.',
      end: shown(`!${can('billing')}`, comingSoon),
    }),
    // A hosted session's balance, where the host charges for it.
    shown(
      'weApp.session.billing',
      settingRow('Credits', {
        icon: 'lightning',
        sub: { $: "weApp.session.billing.free ? 'Free on this host' : weApp.session.billing.balance" },
        end: shown(
          '!weApp.session.billing.free',
          smallButton('Add credits', { $invoke: 'weApp.session.addCredits' }, { icon: 'plus' }),
        ),
      }),
    ),
  ],
});

export const accountArea: Omit<RouteSchema, 'path'> = weArea(
  [
    groupHead('Profile'),
    profileCard,
    profileEditing,
    groupHead('Security'),
    identityProblem,
    makeIdentityCard,
    securityCard,
    groupHead('Plan & usage'),
    planCard,
    // What the foot of Settings' nav holds: moving to another host, and logging out.
    panelCard({ children: [changeHostAction, logOutAction] }),
  ],
  { editingProfile: { type: 'boolean', initial: false } },
);
