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
        props: {
          gap: 'peers',
          /* pinned: no family: indent beside the rule */ pl: '300',
          borderLeft: '200 solid border',
        },
        children,
      }),
    ],
    '200',
  );

/** Parent wizard supplies the runtime actions; no credentials/configuration are kept in template state. */
export const hostingReachabilityLocalState = {
  hostingHelpReach: { type: 'boolean' as const, initial: false },
  hostingHelpCheck: { type: 'boolean' as const, initial: false },
  hostingHelpEmail: { type: 'boolean' as const, initial: false },
  hostingHelpListing: { type: 'boolean' as const, initial: false },
  /** The setup instructions made it onto the clipboard; the template's own "Copied" tick. */
  hostingCopied: { type: 'boolean' as const, initial: false },
};

const statusAlert = (tone: 'success' | 'danger'): SchemaNode => ({
  type: 'we-alert',
  props: { tone },
  children: [{ type: 'we-text', children: [value('hostingReachability.status')] }],
});

/** Direct HTTPS is configured here; a managed tunnel is the secondary alternative. */
const reachHelp = disclosure('No certificate? Use a tunnel', 'hostingHelpReach', [
  body(
    'A tunnel service, such as Cloudflare Tunnel, gives this computer a public HTTPS address without certificate files or router port forwarding.',
  ),
  body(
    'Install and open the tunnel service on this computer. Connect it to Coasys on this computer, allow WebSocket connections, then paste its public HTTPS address above.',
  ),
  hint('A temporary tunnel address changes when the tunnel restarts. A named tunnel keeps the same address.'),
  hint('Keep the local unencrypted connection private. Never expose administrator, custody or Holochain admin ports.'),
]);

const serverValue = (field: string): ExpressionToken => value(`hostingServer.fields.${field}`);
/** The fields that name a file on this machine carry their check's word under them. */
const FILE_CHECKED_FIELDS = new Set(['tlsCertPath', 'tlsKeyPath', 'smtpPasswordFile']);
const serverField = (label: string, field: string, type = 'text', placeholder = ''): SchemaNode => ({
  type: 'we-form-field',
  props: { label, ...(FILE_CHECKED_FIELDS.has(field) ? { error: value(`hostingServer.fileErrors.${field}`) } : {}) },
  children: [
    {
      type: 'we-input',
      props: {
        type,
        placeholder,
        value: serverValue(field),
        disabled: value('hostingServer.busy'),
        onInput: [
          { $invoke: 'weApp.runtime.hostingServerSet', args: [field, { $: 'event.detail' }] },
          // New settings change the instructions: the "Copied" tick no longer stands.
          { $setLocal: 'hostingCopied', value: false },
        ],
      },
    },
  ],
});
const serverToggle = (label: string, field: string): SchemaNode => ({
  type: 'we-checkbox',
  props: {
    label,
    checked: serverValue(field),
    disabled: value('hostingServer.busy'),
    onChange: [
      { $invoke: 'weApp.runtime.hostingServerSet', args: [field, { $: 'event.detail' }] },
      { $setLocal: 'hostingCopied', value: false },
    ],
  },
  children: [label],
});
const chooseServerFile = (label: string, kind: string): SchemaNode =>
  when('weApp.runtime.hostingServer.can.chooseFile', {
    type: 'we-button',
    props: {
      variant: 'soft',
      size: 'sm',
      alignSelf: 'start',
      disabled: value('hostingServer.busy'),
      onClick: { $invoke: 'weApp.runtime.hostingChooseServerFile', args: [kind] },
    },
    children: [label],
  });
const serverSettings = when(
  'weApp.runtime.hostingServer.can.configure',
  stack(
    [
      subsection('HTTPS certificate', [
        hint(
          'Other people’s apps connect to this computer over the internet. A public address and a trusted HTTPS certificate keep that connection private.',
        ),
        serverToggle('Use certificate files on this computer', 'tlsEnabled'),
        when(
          'weApp.runtime.hostingServer.fields.tlsEnabled',
          stack([
            serverField('TLS certificate file', 'tlsCertPath', 'text', '/path/to/fullchain.pem'),
            chooseServerFile('Choose certificate file', 'cert'),
            serverField('TLS private key file', 'tlsKeyPath', 'text', '/path/to/privkey.pem'),
            chooseServerFile('Choose private key file', 'key'),
            serverField('TLS port', 'tlsPort', 'number', '12001'),
            hint(
              'The default secure port is 12001. Allow this port through your router or firewall. Keep the private key on this computer and renew the certificate before it expires.',
            ),
          ]),
        ),
      ]),
      disclosure('Email for hosted users (optional)', 'hostingHelpEmail', [
        body(
          'Configure your email provider so this computer can send verification codes to hosted users. This is separate from verifying your own hosting-index account.',
        ),
        serverToggle('Send verification emails', 'smtpEnabled'),
        when(
          'weApp.runtime.hostingServer.fields.smtpEnabled',
          stack([
            serverField('SMTP host', 'smtpHost', 'text', 'smtp.example.com'),
            serverField('SMTP port', 'smtpPort', 'number', '587'),
            serverField('SMTP username', 'smtpUser'),
            when('weApp.runtime.hostingServer.can.saveSmtpPassword', {
              type: 'we-form-field',
              props: {
                label: 'SMTP password',
                description: 'Leave blank to keep the saved password. Stored only in a private file on this computer.',
              },
              children: [{ type: 'CredentialField', props: { purpose: 'hosting-smtp', placeholder: 'SMTP password' } }],
            }),
            when(
              '!weApp.runtime.hostingServer.can.saveSmtpPassword',
              stack([
                serverField('SMTP password file', 'smtpPasswordFile', 'text', '/path/to/private-password-file'),
                chooseServerFile('Choose password file', 'smtp-password'),
                hint(
                  'This desktop version needs the password in a private local file. Choose that file; its contents never enter the page.',
                ),
              ]),
            ),
            serverField('From email address', 'smtpFrom', 'email', 'host@example.com'),
          ]),
        ),
      ]),
      {
        type: 'we-button',
        props: {
          variant: 'soft',
          alignSelf: 'start',
          loading: value('hostingServer.busy'),
          disabled: value('hostingServer.busy'),
          onClick: { $invoke: 'weApp.runtime.hostingSaveServerSettings' },
        },
        children: ['Save connection settings'],
      },
      when('weApp.runtime.hostingServer.status', hint(value('hostingServer.status'))),
      when('weApp.runtime.hostingServer.error', {
        type: 'we-alert',
        props: { tone: 'danger' },
        children: [body(value('hostingServer.error'))],
      }),
      when(
        'weApp.runtime.hostingServer.restartPending',
        stack([
          hint(
            'Saved settings apply the next time this host starts. Restart now, then the public address will be checked again automatically.',
          ),
          {
            type: 'we-button',
            props: {
              variant: 'solid',
              alignSelf: 'start',
              loading: value('hostingServer.busy'),
              disabled: {
                $: '!weApp.runtime.hostingServer.can.restart || weApp.runtime.hostingServer.busy || !weApp.runtime.hostingReachability.publicUrl',
              },
              onClick: {
                $invoke: 'weApp.runtime.hostingRestartServer',
                args: [{ $: 'weApp.runtime.hostingReachability.publicUrl' }],
              },
            },
            children: ['Restart host'],
          },
        ]),
      ),
    ],
    '300',
  ),
);

/** What a passing check does and does not tell you. */
const checkHelp = disclosure('What the check proves', 'hostingHelpCheck', [
  body(
    'The check confirms HTTPS and a WSS reply, from this computer only. It does not prove people can reach the host from every network, and it does not show who runs it.',
  ),
  body('Test from another network too, for example a phone with Wi-Fi off.'),
  hint('If you change the address, check it again.'),
]);

/** Listing is a separate act from joining the ledger and from checking the address. */
export const listingHelp: SchemaNode = disclosure('How listing works', 'hostingHelpListing', [
  body(
    'Joining the ledger does not publish this host. Listing is separate: set up the host profile on the hosting index and use the verified HTTPS address as its endpoint.',
  ),
  body(
    'Listing does not prove the host is reachable, and the connectivity check does not create a listing. Your host’s prices control billing. Price and model details already on the index stay as they are.',
  ),
]);

/** Address, check, result and help: the address people outside this network connect to. */
export const hostingReachabilityStep: SchemaNode = stack([
  {
    type: 'we-form-field',
    props: {
      label: 'Public host name or HTTPS URL',
      description:
        'It must also accept secure WebSocket (WSS) at /api/v1/ws. A local address only works on your network.',
    },
    children: [
      {
        type: 'we-input',
        props: {
          type: 'url',
          placeholder: 'https://host.example:12001',
          value: { $: 'weApp.runtime.hostingReachability.publicUrl' },
          disabled: { $: 'weApp.runtime.hostingWizard.busy' },
          onInput: [{ $invoke: 'weApp.runtime.hostingPublicUrlChanged', args: [{ $: 'event.detail' }] }],
        },
      },
    ],
  },
  // An HTTPS address without a port means 443; say so while a node on another port is being named.
  when('weApp.runtime.hostingServer.urlHint', {
    type: 'we-text',
    props: { variant: 'footnote', color: 'warning-text' },
    children: [value('hostingServer.urlHint')],
  }),
  serverSettings,
  {
    type: 'Row',
    props: { gap: 'related', wrap: true },
    children: [
      {
        type: 'we-button',
        props: {
          variant: 'solid',
          loading: { $: "weApp.runtime.hostingReachability.outcome == 'checking'" },
          disabled: {
            $: "weApp.runtime.hostingWizard.busy || !weApp.runtime.hostingReachability.publicUrl || weApp.runtime.hostingReachability.verified || weApp.runtime.hostingReachability.outcome == 'checking'",
          },
          onClick: {
            $invoke: 'weApp.runtime.hostingVerifyReachability',
            args: [{ $: 'weApp.runtime.hostingReachability.publicUrl' }],
          },
        },
        children: ['Verify HTTPS and WSS'],
      },
    ],
  },
  stack(
    [
      when("weApp.runtime.hostingReachability.outcome == 'success'", statusAlert('success')),
      when("weApp.runtime.hostingReachability.outcome == 'failure'", statusAlert('danger')),
      when(
        "weApp.runtime.hostingReachability.outcome != 'success' && weApp.runtime.hostingReachability.outcome != 'failure'",
        hint(value('hostingReachability.status')),
      ),
    ],
    '200',
  ),
  when('weApp.runtime.hostingReachability.private', hint('A private address can’t be published to the index.')),
  {
    type: 'Row',
    props: { gap: 'related', wrap: true, ay: 'center' },
    children: [
      reachHelp,
      {
        type: 'we-button',
        props: {
          variant: 'soft',
          size: 'sm',
          onClick: [
            // A new attempt clears the tick, so a refused one does not leave the last "Copied" on.
            { $setLocal: 'hostingCopied', value: false },
            {
              $invoke: 'weApp.runtime.hostingCopyAgentInstructions',
              args: [{ $: 'weApp.runtime.hostingReachability.publicUrl' }],
              // The action answers whether the instructions made it onto the clipboard.
              onSuccess: [{ $setLocal: 'hostingCopied', value: { $: 'result' } }],
            },
          ],
        },
        children: [
          {
            $: "local.hostingCopied ? 'Copied' : 'Copy setup instructions for your AI agent'",
          },
        ],
      },
    ],
  },
  checkHelp,
]);
