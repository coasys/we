# Public hosting connectivity

The **Connect your host to the internet** step accepts an HTTPS origin (for example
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

## Private-network addresses

The check also runs for addresses that are only reachable on a private network, so a host can be
tested on a LAN or a tailnet before it has a public name. An endpoint is classified `private` when
its host is loopback, `0.0.0.0/8`, multicast or reserved (224.0.0.0 and up), RFC1918, link-local, CGNAT (100.64.0.0/10), a private IPv6 literal
(loopback, ULA, link-local, IPv4-mapped), or a local-only name: `localhost`, `*.localhost`,
`*.local`, `*.internal`, `*.lan`, `*.home.arpa`, `*.ts.net`, or a single-label name. Everything
else is `public`.

A private result verifies normally and the wizard says the host is reachable on the private
network only — people outside it cannot connect. **List this host** stays
disabled, and the index client refuses to publish a private URL: the index lists public hosts
only. Classification reads the address's host text, not where it resolves — a browser cannot see
that a public-looking name points at a private IP, so `public` is a statement about the name, not
about the route.

## Email and listing are separate

The hosting-index account must verify its email before requesting a paid HoloFuel invitation.
Hosted-user email verification is independent and optional: configure executor `smtpConfig`
(`enabled`, `host`, `port`, `username`, `password`, `fromAddress`) and send a test email through
AD4M's SMTP settings. Without enabled SMTP, hosted users sign in with email/password without email
codes. Never enter SMTP passwords into the public URL or a template local-state field.

A successful HoloFuel join does not publish a host profile. Configure/publish the profile and its
HTTPS endpoint on the hosting index separately. Neither a public listing nor a saved URL proves
connectivity. Verification itself does not change the listing; the explicit save button updates only its URL.

## Owner-only custody and older executor builds

Supported executor builds allow the host owner's main agent to use its custody channel while
multi-user hosting is enabled. Custody belongs only on that owner's executor: managed users and
tenants must never use custody on the host. Do not turn off your own identity protection or expose
custody credentials to enable hosting.

Older builds refuse multi-user mode while `--custody-channel` is active. Update the executor,
reconnect WE, and enable hosting again; alternatively use a separate **test hosting executor** with
its own data directory and a non-empty admin credential. Do not bypass the older build's refusal.
Saved `runtime.config` values are next-start configuration, not authoritative evidence of the current
custody-channel state.

The live connectivity/free-hosting test used AD4M #2224 at `84093b26c`, an older build without
host-owner custody coexistence. That test does not verify the newer owner-only custody policy.

## Runnable setup: temporary tunnel (no TLS certificate files)

The following fallback uses a separate test hosting executor, leaving the desktop identity and
custody protection unchanged. Start its HTTP RPC listener
on port 12000 with a non-empty admin credential, multi-user enabled, and its own data directory.
For current `ad4m-executor` builds, in a terminal on the hosting computer:

```sh
umask 077
mkdir -p "$HOME/.local/share/ad4m-hosting"
# Generate a host-only admin secret; never paste its value into a URL or the wizard.
test -s "$HOME/.local/share/ad4m-hosting/admin-credential" || \
  openssl rand -hex 32 > "$HOME/.local/share/ad4m-hosting/admin-credential"
export AD4M_ADMIN_CREDENTIAL_FILE="$HOME/.local/share/ad4m-hosting/admin-credential"
ad4m-executor run --app-data-path "$HOME/.local/share/ad4m-hosting/data" \
  --port 12000 --localhost true --enable-multi-user true
```

Generate the secret once, not on every restart. Keep the executor terminal running, complete any
first-run identity setup it requests, then connect WE to this separate executor with its admin
credential and enable hosting/free access as appropriate. Do not copy the desktop custody directory.
In a second terminal, confirm locally:

```sh
curl --fail http://127.0.0.1:12000/
# Expected root JSON: name = "AD4M Executor", ws = "/api/v1/ws"
cloudflared tunnel --url http://127.0.0.1:12000
```

Install `cloudflared` using Cloudflare's official package/download instructions first. The command
prints an `https://…trycloudflare.com` origin. It requires no origin certificate or Cloudflare login;
Cloudflare terminates public TLS and forwards HTTPS and WSS to the HTTP executor. Keep that process
running. Paste the printed origin into **Hosting → Connect your host to the internet**, then press
**Verify HTTPS and WSS**. Check failures inline (including CORS); do not disable certificate checks.
Open that origin from another network and test a hosted-user login before inviting people.

Quick tunnels are temporary and change URL on restart. They send traffic through Cloudflare and
are for testing, not stable production listings. Stop the process to remove exposure. Use a named
tunnel and your own hostname, or direct TLS, for ongoing service. Explicitly protect privileged RPCs
with the executor's admin credential before opening any tunnel. Never expose custody/admin ports.

## Runnable setup: direct TLS

Obtain a trusted certificate for your DNS hostname using your ACME client; the executor does not
currently obtain one for you (`runtime.tlsDomain` returning null is not provisioning). Point DNS at
the host, allow/forward TCP 12001, then append these flags to the existing separate executor launch:

```sh
ad4m-executor run --tls-cert-file /absolute/path/fullchain.pem \
  --tls-key-file /absolute/path/privkey.pem --tls-port 12001
```

These CLI flags are parsed by AD4M’s [CLI configuration](https://github.com/coasys/ad4m/blob/dev/cli/src/run_config.rs). Retain the launch's other required options;
use `ad4m-executor run --help` on your installed version. Keep keys private and arrange certificate renewal
and executor certificate reload/restart as required by that version. Verify
`https://your-hostname:12001` in the wizard. HTTP 12000 remains private; TLS is a separate listener.

## Updating the index endpoint

After successful verification, a signed-in verified index account can press **List this host**
after entering a recognizable public name, description and optional coarse location.
This sends authenticated `PUT /hosts/:id` with multipart `url`, `name`, `description` and `location`,
using the in-memory index session. Existing directory rates/models and profile image are untouched;
the deployed index rejects explicit empty model arrays and zero-priced rates. Executor prices
control billing. Publication does not claim connectivity on the index's behalf. `set_host_registration` is only local persistence and is
not a substitute for this HTTP update. URL changes immediately discard this browser's success.
A verified private-network address cannot be published: the button stays disabled and the index
client refuses the update, because the index lists public hosts only. Free hosting needs neither a
listing nor HoloFuel funding. Paid setup can join with an empty ledger;
funding is not a prerequisite for connectivity verification.
