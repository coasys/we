/** A whitelist of non-secret setup facts; never pass a config object or credential to this module. */
import { hostingPublicEndpoint } from './reachability';

export interface HostingAgentFacts {
  platform?: 'electron' | 'tauri' | 'web';
  tlsPort?: string;
  publicUrl?: string;
  certificateSet: boolean;
  privateKeySet: boolean;
}

/** A ready-to-paste request, not permission to change the computer or router. */
export function hostingAgentInstructions(facts: HostingAgentFacts): string {
  const platform =
    facts.platform === 'electron'
      ? 'Electron desktop app'
      : facts.platform === 'tauri'
        ? 'Tauri desktop app'
        : facts.platform === 'web'
          ? 'web app'
          : 'not known';
  const port =
    /^\d+$/.test(facts.tlsPort ?? '') && Number(facts.tlsPort) >= 1 && Number(facts.tlsPort) <= 65535
      ? Number(facts.tlsPort)
      : 12001;
  let publicUrl = 'not entered';
  if (facts.publicUrl?.trim()) {
    try {
      publicUrl = hostingPublicEndpoint(facts.publicUrl).https;
    } catch {
      publicUrl = 'not a safe HTTPS address; ask me for it';
    }
  }
  return [
    'Help me make this computer reachable from the internet as an AD4M/Coasys host over HTTPS and WSS.',
    'Other people’s Coasys apps must be able to connect to it securely.',
    '',
    'Current facts (not credentials):',
    `App/platform: ${platform}; operating system: not known — check it first.`,
    `Configured secure TLS port: ${port} (the usual default is 12001).`,
    `Public HTTPS URL currently entered: ${publicUrl}.`,
    `Certificate file already selected: ${facts.certificateSet === true ? 'yes' : 'no'}.`,
    `Private key file already selected: ${facts.privateKeySet === true ? 'yes' : 'no'}.`,
    '',
    'Explain the plan before changing anything. Ask me before admin access, router changes,',
    'firewall/DNS changes, installing tools, spending money, or creating a renewal schedule.',
    'Inspect existing settings and preserve them; do not overwrite unrelated configuration.',
    '',
    '1. Find this computer’s local address and public IP. Compare the router’s internet address',
    '   with the public IP to check for NAT, double NAT or CGNAT. Explain what you find.',
    `2. If possible, forward one public TCP port on my router to this computer’s TLS port ${port}.`,
    '   On a FRITZ!Box this is normally Internet → Permit Access → Port Sharing:',
    '   choose this computer, add the TCP mapping, and explain the public and local ports.',
    '   Ask before applying it. Allow only that port in the computer’s firewall.',
    '3. Use my existing domain/subdomain, or a free dynamic DNS name if I have no domain.',
    '   Point its A record at the public IP, DNS-only rather than proxied. Check it resolves.',
    '4. Obtain a trusted Let’s Encrypt certificate, without root if possible, using lego or acme.sh.',
    '   HTTP-01 needs public port 80 forwarded for validation; otherwise use DNS-01 with a',
    '   narrowly scoped DNS token. Ask before changing ports or accessing a DNS account.',
    '   Keep the fullchain and private key in a private folder this app’s user can read.',
    '   Propose renewal with cron or a systemd user timer; inspect and preserve existing jobs.',
    '   After renewal, re-save settings if file paths change, and restart the app to load the new certificate.',
    '5. If CGNAT or lack of router access makes direct hosting impossible, explain the trade-off',
    '   and offer Cloudflare’s cloudflared quick tunnel or Tailscale Funnel instead.',
    '   A quick tunnel may change address; both depend on an external tunnel provider.',
    '   A tunnel terminates HTTPS itself: say whether local certificate fields should stay off.',
    '6. Report the exact values for Coasys → Settings → Hosting → Connect your host to the internet:',
    '   public HTTPS URL (including a non-default port), certificate file path, key file path,',
    '   and TLS port. Tell me to press Save connection settings, restart the node if requested,',
    '   then Verify HTTPS and WSS. Test from another network, such as a phone with Wi-Fi off.',
    '',
    'Never share the private key, administrator credential, passwords or DNS tokens.',
    'Do not expose other services or administrator ports. Do not run unknown scripts.',
  ].join('\n');
}
