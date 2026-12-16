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
    'Adapt the plan to my actual network and explain the choices before changing anything.',
    '',
    'What this is:',
    'The Coasys desktop app runs a local AD4M node (also called an executor) in the background.',
    'Hosting means other people’s Coasys apps sign in to this node over the internet.',
    'They need HTTPS and secure WebSocket (WSS) at /api/v1/ws on the public secure port.',
    'In the direct-TLS setup, this node terminates TLS using the certificate and key files',
    'selected in the app. A DNS-only record or TCP passthrough keeps TLS termination here.',
    'Do not put a TLS-terminating CDN/proxy in this direct-TLS path by accident.',
    'An intentionally configured reverse proxy or tunnel is a different setup.',
    'Explain where TLS terminates. Explain how HTTPS and WebSocket traffic reach this node.',
    'Save connection settings writes settings for the next start. Use Restart the node now',
    'to apply them; the app supervises the restart and checks HTTPS/WSS again automatically.',
    'HoloFuel payments are separate and need no extra public ports for this hosting setup.',
    'Configure billing separately in the app; it does not configure DNS, certificates or forwarding.',
    '',
    'Current facts (not credentials):',
    `App/platform: ${platform}. Operating system: not known — check it first.`,
    `Configured secure TLS port: ${port} (the usual default is 12001).`,
    `Public HTTPS URL currently entered: ${publicUrl}.`,
    `Certificate file already selected: ${facts.certificateSet === true ? 'yes' : 'no'}.`,
    `Private key file already selected: ${facts.privateKeySet === true ? 'yes' : 'no'}.`,
    '',
    'Decide which route fits my situation:',
    '1. Find this computer’s local address and public IP. Compare the router’s internet address',
    '   with the public IP. Check for NAT, double NAT or CGNAT; do not assume port forwarding works.',
    '   With CGNAT or no router access, prefer a tunnel or ask about obtaining a public address.',
    '2. Is an existing reverse proxy or another machine already using public port 443?',
    '   Preserve it. Discuss a separate public port, TCP/SNI passthrough, or a deliberate reverse',
    '   proxy route with WebSocket upgrades and a private backend; do not silently replace it.',
    '3. Can public port 80 be opened for certificate validation? If not, prefer DNS-01.',
    '   With several machines, identify which one owns the public ports and serves the challenge.',
    '   You can forward HTTP-01 to another validation machine.',
    '   That machine must serve the challenge for this hostname. Securely install the certificate/key on this computer.',
    '',
    'Typical home setup, if direct hosting is possible:',
    `4. Forward one public TCP port on the router to this computer’s TLS port ${port}.`,
    '   On a FRITZ!Box this is normally Internet → Permit Access → Port Sharing:',
    '   Select this computer. Add the TCP mapping. Explain the public and local ports.',
    '   Reserve a stable local IP address for this computer. Allow only the chosen port',
    '   through the computer’s firewall. Ask me before applying any router or firewall changes.',
    '5. Use my existing domain/subdomain, or a free dynamic DNS name if I have no domain.',
    '   Set an A record to the home public IP, DNS-only rather than proxied for direct TLS.',
    '   If the home IP changes, arrange dynamic DNS updates with my approval. Check resolution.',
    '6. Obtain a trusted Let’s Encrypt certificate, without root if possible, using lego or acme.sh.',
    '   HTTP-01 requires public port 80 reachable at the correct challenge responder.',
    '   DNS-01 instead needs a narrowly scoped DNS token. Ask before accessing the DNS account.',
    '   Keep the fullchain and private key in a private folder this app’s user can read.',
    '   Inspect certificate expiry. Do not assume it always lasts 90 days. For 60–90-day',
    '   certificates, automate renewal well before expiry using the issuer’s recommended window.',
    '   Inspect existing schedules. Preserve them. Propose cron or a systemd user timer.',
    '   After renewal, re-save connection settings in the app. Use Restart the node now',
    '   to load the renewed files. Re-saving alone does not reload a running TLS listener.',
    '7. If direct hosting is impossible, offer Cloudflare’s cloudflared quick tunnel or Tailscale Funnel.',
    '   Explain that both depend on an external provider. A quick tunnel may change address.',
    '   Check account, hostname and access restrictions. Check that the tunnel forwards HTTPS and WSS.',
    '   A tunnel can terminate HTTPS itself. Explain whether local certificate fields should stay off.',
    '   Keep any unencrypted local connection private. Never expose administrator services.',
    '',
    'Report the result:',
    '8. Give the exact values for Coasys → Settings → Hosting → Connect your host to the internet:',
    '   public HTTPS URL (including a non-default port), certificate file path, key file path,',
    '   and TLS port. For a tunnel, explicitly say which local TLS fields are not needed.',
    '   Tell me to press Save connection settings. If requested, tell me to press Restart the node now.',
    '   Tell me to press Verify HTTPS and WSS. Test from another network, such as a phone with Wi-Fi off.',
    '   Explain any remaining limitation instead of claiming reachability without a test.',
    '',
    'Safety and approval:',
    'Ask before admin access, router/firewall/DNS changes or installing tools.',
    'Ask before spending money or creating a renewal schedule. Inspect existing settings. Preserve unrelated configuration.',
    'Never share the private key, administrator credential, passwords or DNS tokens.',
    'Do not expose other services or administrator ports. Do not run unknown scripts.',
  ].join('\n');
}
