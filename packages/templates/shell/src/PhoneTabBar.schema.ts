import type { SchemaNode, SchemaProp } from '@we/schema-shared';

/** The bar's height: the band WE's app frame keeps free at the foot of a phone's window. */
export const PHONE_TAB_BAR = 64;

/**
 * A count on a tab, drawn only when there is something to count; past 99 it says so. In the
 * notification colour, ringed in the bar's own, as the rail's counts are.
 */
const badge = (count: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `${count} > 0` },
    then: {
      type: 'we-text',
      props: {
        position: 'absolute',
        top: '2px',
        left: '55%',
        px: '5px',
        minWidth: '18px',
        height: '18px',
        r: 'full',
        bg: 'danger',
        color: 'on-danger',
        ring: '0 0 0 2px var(--we-role-chrome)',
        fontSize: '11px',
        fontWeight: 'semibold',
        lineHeight: '18px',
        textAlign: 'center',
      },
      children: [{ $: `${count} > 99 ? '99+' : '' + ${count}` }],
    },
  },
});

/** One tab: its icon over its name, in the accent while it is where the person is. */
function tab(opts: { icon: string; label: string; active: string; onClick: SchemaProp; count?: string }): SchemaNode {
  return {
    type: 'we-button',
    props: {
      variant: 'bare',
      flex: '1',
      height: '100%',
      pressed: { $: opts.active },
      onClick: opts.onClick,
      color: { $: `${opts.active} ? 'accent' : 'text-muted'` },
    },
    children: [
      {
        type: 'Column',
        props: { position: 'relative', width: '100%', ax: 'center', ay: 'center', gap: '100', py: '200' },
        children: [
          {
            type: 'we-icon',
            props: { name: opts.icon, size: 'md' },
          },
          { type: 'we-text', props: { fontSize: '11px', fontWeight: 'medium' }, children: [opts.label] },
          ...(opts.count ? [badge(opts.count)] : []),
        ],
      },
    ],
  };
}

/** No view of the host's over the page: a space, or the place one would be. */
const ON_SPACES = "shell.activeView == ''";

/**
 * The phone's tabs, across the foot of the window: the person's spaces, their messages, what happened
 * across their spaces, and search. Where the app has no Messages or no Activity, that tab is left out
 * rather than leading nowhere. Drawn only on a phone, and not while a page holds the whole window.
 */
export const phoneTabBar: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.layout.narrowWindow && !weApp.layout.chromeCovered' },
    then: {
      type: 'Row',
      props: {
        position: 'fixed',
        bottom: '0',
        left: '0',
        width: '100vw',
        height: `${PHONE_TAB_BAR}px`,
        zIndex: 'chrome',
        bg: 'chrome',
        borderTop: '1px solid border',
        role: 'navigation',
        'aria-label': 'Main',
      },
      children: [
        tab({
          icon: 'house',
          label: 'Spaces',
          active: ON_SPACES,
          onClick: [{ $invoke: 'weApp.apps.deactivateApp' }, { $invoke: 'shell.closeView' }],
        }),
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.messages.offered' },
            then: tab({
              icon: 'chat-circle-dots',
              label: 'Messages',
              active: "shell.activeView == 'messages'",
              // None where the person turned Messages off in their notifications.
              count:
                '(weApp.activity.preferences.inWe.messages == false ? 0 : weApp.messages.unread + count(weApp.messages.requests))',
              onClick: [{ $invoke: 'weApp.apps.deactivateApp' }, { $invoke: 'shell.openView', args: ['messages'] }],
            }),
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.activity.available' },
            then: tab({
              icon: 'bell',
              label: 'Activity',
              active: "shell.activeView == 'activity'",
              count: 'weApp.activity.unread',
              onClick: [
                { $invoke: 'weApp.apps.deactivateApp' },
                { $invoke: 'weApp.activity.markSeen' },
                { $invoke: 'shell.openView', args: ['activity'] },
              ],
            }),
          },
        },
        tab({
          icon: 'magnifying-glass',
          label: 'Search',
          active: "shell.activeView == 'search'",
          onClick: [{ $invoke: 'weApp.apps.deactivateApp' }, { $invoke: 'shell.openView', args: ['search'] }],
        }),
      ],
    },
  },
};
