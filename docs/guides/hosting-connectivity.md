# Public hosting connectivity

The **Reachable from the internet** step accepts a public HTTPS origin (for example
`https://host.example:12001`) or its WSS RPC endpoint (`wss://host.example:12001/api/v1/ws`).
It must point to the AD4M executor, not the WE app or the hosting index.

## TLS and network prerequisites

- **Direct TLS:** install a trusted certificate and private key on the executor host, configure
  `tls.cert_file_path`, `tls.key_file_path`, and `tls.tls_port` (normally 12001), and forward that
  TLS port through your router/firewall. Renew certificates before they expire.
- **Reverse proxy / tunnel:** provide trusted HTTPS at a public DNS name and forward both ordinary
  HTTP and WebSocket upgrades to the private executor. A tunnel can avoid inbound router forwarding
  behind NAT. Configure allowed browser origins/CORS as necessary. Do not expose an unencrypted
  executor listener, admin credentials, custody channels, or Holochain admin ports publicly.

The check fetches the executor's public root metadata and requires an anonymous RPC reply over
`/api/v1/ws`. It sends no admin/index/user token and does not change executor settings. A valid
RPC authorization error still proves the transport works; a socket upgrade alone does not.
Certificate errors, DNS, proxy, CORS or firewall failures keep verification unsuccessful.

**Scope:** this tests reachability from the current browser, not from an independent internet
service. Test from another network, such as a phone with Wi-Fi off, before inviting users.
A public-looking hostname may still resolve privately (split DNS); this check cannot certify
public routing or ownership. Recheck after changing the URL or network configuration.

## Email and listing are separate

The hosting-index account must verify its email before requesting a paid HoloFuel invitation.
Hosted-user email verification is independent and optional: configure executor `smtpConfig`
(`enabled`, `host`, `port`, `username`, `password`, `fromAddress`) and send a test email through
AD4M's SMTP settings. Without enabled SMTP, hosted users sign in with email/password without email
codes. Never enter SMTP passwords into the public URL or a template local-state field.

A successful HoloFuel join does not publish a host profile. Configure/publish the profile and its
HTTPS endpoint on the hosting index separately. Neither a public listing nor a saved URL proves
connectivity. Connectivity verification does not create or update an index listing.

## Desktop custody-channel refusal

The executor refuses multi-user mode while `--custody-channel` is active. Do not bypass that
protection or change a desktop executor's custody flags to make the switch work. Use a separate
hosting executor with its own data directory and a non-empty admin credential. Hosting directly
from the desktop application needs an explicit design decision. Saved `runtime.config` values
are next-start configuration, not authoritative evidence of the current custody-channel state.
