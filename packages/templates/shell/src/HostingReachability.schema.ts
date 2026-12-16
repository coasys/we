import type { ExpressionToken, SchemaNode } from '@we/schema-shared';

export const when = (condition: string, then: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: { $: condition }, then },
});
const value = (name: string): ExpressionToken => ({ $: `weApp.runtime.${name}` });

/** A line of body text. Strings and nodes mix, so a command can sit inside a sentence. */
export const body = (...content: (string | ExpressionToken | SchemaNode)[]): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'body' },
  children: content,
});
/** A quiet line under a title or a field: the same footnote the other settings pages use for hints. */
export const hint = (...content: (string | ExpressionToken | SchemaNode)[]): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'footnote', color: 'text-muted' },
  children: content,
});
/** A command to copy: a dark block that scrolls sideways rather than widening the page. */
export const command = (content: string): SchemaNode => ({
  type: 'we-code',
  props: { block: true },
  children: [content],
});
export const stack = (children: SchemaNode[], gap = '300'): SchemaNode => ({
  type: 'Column',
  props: { gap },
  children,
});
/** A titled part of a longer help text. */
export const subsection = (title: string, children: SchemaNode[]): SchemaNode =>
  stack([{ type: 'we-text', props: { variant: 'label' }, children: [title] }, ...children], '200');

/**
 * Detail that most people never need, folded away under a button: a caret that turns, and the text
 * indented under a rule so it reads as belonging to the button.
 */
export const disclosure = (label: string, key: string, children: SchemaNode[]): SchemaNode =>
  stack(
    [
      {
        type: 'we-button',
        props: {
          variant: 'ghost',
          size: 'sm',
          alignSelf: 'start',
          onClick: { $setLocal: key, value: { $: `!local.${key}` } },
        },
        children: [{ type: 'we-icon', props: { name: { $: `local.${key} ? 'caret-down' : 'caret-right'` } } }, label],
      },
      when(`local.${key}`, {
        type: 'Column',
        props: { gap: '300', pl: '300', borderLeft: '2px solid border' },
        children,
      }),
    ],
    '200',
  );

/** Parent wizard supplies the runtime actions; no credentials/configuration are kept in template state. */
export const hostingReachabilityLocalState = {
  hostingPublicUrl: { type: 'string' as const, initial: '' },
  hostingHelpReach: { type: 'boolean' as const, initial: false },
  hostingHelpCheck: { type: 'boolean' as const, initial: false },
  hostingHelpEmail: { type: 'boolean' as const, initial: false },
  hostingHelpListing: { type: 'boolean' as const, initial: false },
};

const statusAlert = (tone: 'success' | 'danger'): SchemaNode => ({
  type: 'we-alert',
  props: { tone },
  children: [{ type: 'we-text', children: [value('hostingReachabilityStatus')] }],
});

/** The three ways to get a public HTTPS address, and the commands that go with them. */
const reachHelp = disclosure('How to make this host reachable', 'hostingHelpReach', [
  hint(
    'The address must be public HTTPS, and the same executor must accept secure WebSocket (WSS) at /api/v1/ws. A local address is not enough for people outside your network.',
  ),
  subsection('Option 1: direct TLS', [
    body(
      'Get a trusted certificate, for example from Let’s Encrypt. Give the executor the certificate, the key and a TLS port, normally 12001. Forward only that port on your firewall or router. Keep the private key on this host.',
    ),
    body('Add these options to your existing ad4m-executor command:'),
    command('--tls-cert-file /path/fullchain.pem --tls-key-file /path/privkey.pem --tls-port 12001'),
    hint('Renewing the certificate is your job. Setting runtime.tlsDomain does not get one.'),
  ]),
  subsection('Option 2: reverse proxy or tunnel', [
    body(
      'Serve trusted TLS at your public host name and forward HTTP and WebSocket upgrades to the executor. A tunnel works behind NAT, so you need no router port forwarding.',
    ),
    hint(
      'Keep the executor’s unencrypted listener private. Never publish the admin, custody or Holochain admin ports.',
    ),
  ]),
  subsection('Option 3: temporary tunnel', [
    body('On the executor computer, run this and leave it running:'),
    command('cloudflared tunnel --url http://127.0.0.1:12000'),
    body(
      'Paste the https://…trycloudflare.com address it prints into the field above. You need no certificate files, but the address changes each time the tunnel restarts.',
    ),
    hint('Set a non-empty admin credential before you open the tunnel, to protect privileged calls.'),
  ]),
]);

/** What a passing check does and does not tell you. */
const checkHelp = disclosure('What the check proves', 'hostingHelpCheck', [
  body(
    'The check confirms HTTPS and a WSS reply, from this computer only. It does not prove people can reach the host from every network, and it does not show who runs it.',
  ),
  body('Test from another network too, for example a phone with Wi-Fi off.'),
  hint('If you change the address, check it again.'),
]);

/** Hosted users' email is its own, optional setting; the index account's is not. */
const emailHelp = disclosure('Email for hosted users', 'hostingHelpEmail', [
  body(
    'The hosting-index account must verify its email before a paid HoloFuel invitation. Email verification for hosted users is separate and optional.',
  ),
  body(
    'To turn it on, set the SMTP host, port, username, password and From address on the executor, then send a test email. Without SMTP, hosted users sign in with email and password and get no email codes.',
  ),
  hint('Don’t enter SMTP passwords here.'),
]);

/** Listing is a separate act from joining HoloFuel and from checking the address. */
export const listingHelp: SchemaNode = disclosure('How listing works', 'hostingHelpListing', [
  body(
    'Joining HoloFuel does not publish this host. Listing is separate: set up the host profile on the hosting index and use the verified HTTPS address as its endpoint.',
  ),
  body(
    'Listing does not prove the host is reachable, and the connectivity check does not create a listing. Your executor’s prices control billing. Price and model details already on the index stay as they are.',
  ),
]);

/** Address, check, result and help: the address people outside this network connect to. */
export const hostingReachabilityStep: SchemaNode = stack([
  {
    type: 'we-form-field',
    props: {
      label: 'HTTPS or WSS address',
      description:
        'It must also accept secure WebSocket (WSS) at /api/v1/ws. A local address only works on your network.',
    },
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
    type: 'Row',
    props: { gap: '200', wrap: true },
    children: [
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
    ],
  },
  stack(
    [
      when("weApp.runtime.hostingReachabilityOutcome == 'success'", statusAlert('success')),
      when("weApp.runtime.hostingReachabilityOutcome == 'failure'", statusAlert('danger')),
      when(
        "weApp.runtime.hostingReachabilityOutcome != 'success' && weApp.runtime.hostingReachabilityOutcome != 'failure'",
        hint(value('hostingReachabilityStatus')),
      ),
    ],
    '200',
  ),
  when('weApp.runtime.hostingReachabilityPrivate', hint('A private address can’t be published to the index.')),
  reachHelp,
  checkHelp,
  emailHelp,
]);
