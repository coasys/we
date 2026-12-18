/**
 * How much of one space the person hears, in its panel: everything, what is for them, or nothing — and
 * a mute for a while. Only theirs: kept in their own dataset, never in the space (see
 * `weApp.activity.spaceLevels`). Their answer everywhere is Settings → Notifications.
 */
import type { SchemaNode } from '@we/schema-shared';

import { panelCard, words } from './panelParts.ts';

/** This space's level and mute, as the person set them. */
const LEVEL = 'weApp.activity.spaceLevels[space.id]';

const LEVELS: { value: string; label: string; says: string }[] = [
  { value: 'everything', label: 'Everything', says: 'All new posts, replies and activity' },
  { value: 'mine', label: 'Things for me', says: 'Messages, mentions, replies, and what’s waiting on you' },
  { value: 'nothing', label: 'Nothing', says: 'It still shows in Activity, without a dot' },
];

const MUTES: { value: string; label: string }[] = [
  { value: '1h', label: '1 hour' },
  { value: 'tomorrow', label: 'Until tomorrow' },
  { value: 'week', label: 'A week' },
];

/** One level as a choice: a radio, what it is called, and what it means. */
const level = ({ value, label, says }: (typeof LEVELS)[number], last: boolean): SchemaNode => ({
  type: 'Row',
  props: { py: '0.625rem', width: '100%', ...(last ? {} : { borderBottom: '1px solid border' }) },
  children: [
    {
      type: 'we-radio',
      props: {
        name: { $: "'space-level-' + space.id" },
        value,
        checked: { $: `(${LEVEL}.level ?? 'mine') == '${value}'` },
        onChange: { $invoke: 'weApp.activity.setSpaceLevel', args: [{ $: 'space.id' }, value] },
      },
      children: [
        {
          type: 'Column',
          props: { gap: '2px' },
          children: [words([label], { fontSize: '200' }), words([says], { fontSize: '100', color: 'text-muted' })],
        },
      ],
    },
  ],
});

/** A length to mute for: chosen while it is the mute in force, else a press away. */
const mute = ({ value, label }: (typeof MUTES)[number]): SchemaNode => ({
  type: 'we-button',
  props: {
    size: 'sm',
    variant: 'outline',
    r: 'full',
    onClick: { $invoke: 'weApp.activity.muteSpace', args: [{ $: 'space.id' }, value] },
  },
  children: [label],
});

/** The way out of a mute in force, saying when it ends. */
const muted: SchemaNode = {
  type: 'Row',
  props: { gap: '200', ay: 'center', wrap: true },
  children: [
    words(['Muted until'], { fontSize: '100', color: 'text-muted' }),
    // The day and the time: a mute for an hour ends at a time, a mute for a week on a day.
    {
      type: 'we-timestamp',
      props: {
        value: { $: `${LEVEL}.mutedUntil` },
        dateStyle: 'medium',
        timeStyle: 'short',
        fontSize: '100',
        color: 'text-muted',
      },
    },
    {
      type: 'we-button',
      props: {
        size: 'sm',
        variant: 'outline',
        r: 'full',
        onClick: { $invoke: 'weApp.activity.muteSpace', args: [{ $: 'space.id' }, ''] },
      },
      children: ['Unmute'],
    },
  ],
};

/** Notifications from this space, as a card of the panel's hub. Only where the app has Activity. */
export const spaceNotificationsCard: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.activity.available' },
    then: panelCard({
      title: 'Notifications from this space',
      sub: 'Only for you.',
      children: [
        ...LEVELS.map((choice, i) => level(choice, i === LEVELS.length - 1)),
        {
          type: 'Row',
          props: { gap: '200', ay: 'center', pt: '0.625rem', borderTop: '1px solid border', wrap: true },
          children: [
            words(['Mute for a while'], { fontSize: '200', flex: '1' }),
            {
              type: '$if',
              props: {
                condition: { $: `${LEVEL}.muted` },
                then: muted,
                else: { type: 'Row', props: { gap: '200', wrap: true }, children: MUTES.map(mute) },
              },
            },
          ],
        },
      ],
    }),
  },
};
