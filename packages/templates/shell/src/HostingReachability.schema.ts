import type { ExpressionToken, SchemaNode } from '@we/schema-shared';

const text = (content: string): SchemaNode => ({ type: 'we-text', children: [content] });
const when = (condition: string, then: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: { $: condition }, then },
});
const value = (name: string): ExpressionToken => ({ $: `weApp.runtime.${name}` });

/** Parent wizard supplies the runtime actions; no credentials/configuration are kept in template state. */
export const hostingReachabilityLocalState = {
  hostingPublicUrl: { type: 'string' as const, initial: '' },
};

const statusAlert = (tone: 'success' | 'danger'): SchemaNode => ({
  type: 'we-alert',
  props: { tone },
  children: [{ type: 'we-text', children: [value('hostingReachabilityStatus')] }],
});

export const hostingReachabilityStep: SchemaNode = {
  type: 'Card',
  props: { bg: 'surface', p: '400' },
  children: [
    {
      type: 'Column',
      props: { gap: '300' },
      children: [
        text('Enter the address where this host can be reached over HTTPS.'),
        {
          type: 'we-form-field',
          props: { label: 'HTTPS or WSS address' },
          children: [
            {
              type: 'we-input',
              props: {
                type: 'url',
                placeholder: 'https://host.example:12001',
                value: { $: 'local.hostingPublicUrl' },
                disabled: { $: 'weApp.runtime.hostingBusy' },
                onInput: [
                  { $setLocal: 'hostingPublicUrl', value: { $: 'event.detail' } },
                  { $invoke: 'weApp.runtime.hostingPublicUrlChanged', args: [{ $: 'event.detail' }] },
                ],
              },
            },
          ],
        },
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            loading: { $: "weApp.runtime.hostingReachabilityOutcome == 'checking'" },
            disabled: {
              $: "weApp.runtime.hostingBusy || !local.hostingPublicUrl || weApp.runtime.hostingReachabilityVerified || weApp.runtime.hostingReachabilityOutcome == 'checking'",
            },
            onClick: { $invoke: 'weApp.runtime.hostingVerifyReachability', args: [{ $: 'local.hostingPublicUrl' }] },
          },
          children: ['Verify HTTPS and WSS'],
        },
        {
          type: 'Column',
          props: { gap: '200' },
          children: [
            when("weApp.runtime.hostingReachabilityOutcome == 'success'", statusAlert('success')),
            when("weApp.runtime.hostingReachabilityOutcome == 'failure'", statusAlert('danger')),
            when(
              "weApp.runtime.hostingReachabilityOutcome != 'success' && weApp.runtime.hostingReachabilityOutcome != 'failure'",
              { type: 'we-text', props: { textAlign: 'center' }, children: [value('hostingReachabilityStatus')] },
            ),
          ],
        },
        when('weApp.runtime.hostingReachabilityPrivate', text('A private address cannot be published to the index.')),
      ],
    },
  ],
};
