import type { SchemaNode } from '@we/schema-shared';

const text = (content: string): SchemaNode => ({ type: 'we-text', children: [content] });

/** Parent wizard supplies the runtime actions; no credentials/configuration are kept in template state. */
export const hostingReachabilityLocalState = {
  hostingPublicUrl: { type: 'string' as const, initial: '' },
};

export const hostingReachabilityStep: SchemaNode = {
  type: 'Card',
  props: { bg: 'surface', p: '400' },
  children: [
    {
      type: 'Column',
      props: { gap: '300' },
      children: [
        { type: 'we-text', props: { variant: 'heading-sm', tag: 'h2' }, children: ['Reachable from the internet'] },
        text(
          'Give hosted users a public HTTPS URL. The same executor must accept secure WebSocket (WSS) connections at /api/v1/ws. A local address is not enough.',
        ),
        {
          type: 'we-form-field',
          props: { label: 'Public HTTPS or WSS URL' },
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
        text(
          'Direct TLS: obtain a trusted certificate (for example with Let’s Encrypt), configure the executor certificate/key and TLS port (normally 12001), and forward only that port through your firewall/router. Keep the private key on the host.',
        ),
        text(
          'Reverse proxy or tunnel: terminate trusted TLS at your public hostname and forward HTTP plus WebSocket upgrades to the executor. A tunnel can work behind NAT without router port forwarding. Keep the executor’s unencrypted listener private; never publish admin, custody or Holochain admin ports.',
        ),
        text(
          'Temporary tunnel (on the executor computer): cloudflared tunnel --url http://127.0.0.1:12000. Keep it running and paste its printed https://…trycloudflare.com URL above. No certificate files are required; the URL changes on restart. Protect privileged RPCs with a non-empty admin credential before opening the tunnel.',
        ),
        text(
          'Direct TLS CLI: append --tls-cert-file /path/fullchain.pem --tls-key-file /path/privkey.pem --tls-port 12001 to your existing ad4m-executor run command. Certificate provisioning and renewal are operator-managed; runtime.tlsDomain does not obtain a certificate.',
        ),
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            disabled: { $: 'weApp.runtime.hostingBusy || !local.hostingPublicUrl' },
            onClick: { $invoke: 'weApp.runtime.hostingVerifyReachability', args: [{ $: 'local.hostingPublicUrl' }] },
          },
          children: ['Verify HTTPS and WSS'],
        },
        { type: 'we-text', children: [{ $: 'weApp.runtime.hostingReachabilityStatus' }] },
        text(
          'Verification checks HTTPS and a credential-free WSS RPC reply from this browser. It does not prove access from every network or verify the operator’s identity. Also test from another network (for example a phone with Wi-Fi off). Changing the URL requires a new check.',
        ),
        text(
          'Email: the hosting-index account must verify its email before a paid HoloFuel invitation. Hosted-user email verification is separate and optional: configure SMTP host, port, username, password and From address on the executor, then send a test email. Without SMTP, hosted users sign in with email and password without email codes. Do not enter SMTP secrets here.',
        ),
        text(
          'Index listing: joining HoloFuel does not publish this endpoint. Configure and publish the host profile on the hosting index separately; use this verified HTTPS origin as its endpoint. Public listing does not prove connectivity, and a connectivity check does not create a listing.',
        ),
        text(
          'Owner-only custody: supported executor builds allow the host owner’s main agent to use its custody channel while hosting. Managed users and tenants must never use custody on the host. Older builds refuse this combination: update the executor and reconnect, or use a separate test hosting executor with its own data directory and non-empty admin credential. Do not turn off your own identity protection or expose custody credentials.',
        ),
      ],
    },
  ],
};
