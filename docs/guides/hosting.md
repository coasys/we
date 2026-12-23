# Hosting from the desktop app

On Electron or Tauri, connect to **This computer**, then open **Settings → Hosting**. Web sessions,
remote servers, and hosted users do not get this operator area.

## Setup decisions

1. **Host other people on this computer?** Off keeps the page short. This is the executor's
   persisted multi-user switch (`user.multiUserEnabled` / `user.setMultiUserEnabled`), not a new WE
   preference. Enabling it requires the executor's operator/admin credential. The host owner's
   custody channel may stay open; hosted users never put their master keys in this host's custody. It controls hosted accounts, not the computer's networking.
2. Choose **Free for everyone** or **Paid with HoloFuel**. This persists through
   `runtime.setFreeHostingEnabled`; free mode bypasses billing. Free hosting then goes to
   **Connect your host to the internet**: enter the public origin and run **Verify HTTPS and WSS**
   before the dashboard with the hosted users. No index account or HoloFuel wallet is required.
3. Paid hosting walks through five steps, with only the current decision expanded:
   - **Account:** sign up after reading/accepting the index's beta terms, or log in. Terms render
     as markdown in a collapsible, scrollable box.
   - **Verify email:** enter the emailed code, or **Send new code**. Only literal
     `/hosts/me.emailVerified: true` counts as verified (the CLI's field/check). If a proof request
     says verification is missing or expired (`reverify_required`), return here, even if an earlier
     `/hosts/me` answer said verified. The index remains authoritative.
   - **Join HoloFuel:** request a membrane proof for this node's key and pass the provision to
     `runtime.unytJoin`. Installation continues in the executor; refresh checks the result.
     A saved provision is not proof of completed installation. Replacement lives under
     **Advanced** and requires typing **REPLACE**: it destroys the other network's local source
     chain and wallet history.
   - **Prices:** review the metered operation/model rates, save suggested defaults or edit them.
   - **Dashboard:** hosted users, incoming HF, wallet/history and confirmed transfer out.

Completed decisions are collapsed with edit links. Existing joined nodes skip account/join setup;
mode/prices confirmations are held in memory and reset on reconnect. Status errors stay inside their
own decision, rather than a global red banner. Refresh retries independent reads, so a failed wallet
or an old SDK cannot hide free hosting or account setup.

## Connect this computer to the internet

Other people's apps connect to this computer over the internet. They need a public address and a trusted HTTPS certificate.
In **Connect your host to the internet**, enter the public host URL. For direct HTTPS, turn on **Use certificate files on this computer**, choose the TLS certificate and private key files, and check the TLS port (default **12001**). A desktop with no native picker accepts the same local paths as text. Forward only that secure port through the router/firewall; keep the private key local and renew the certificate before expiry.

**Email for hosted users (optional)** configures an SMTP host, port, username, password and From address for verification mail. The SMTP password uses its own protected host field, separate from the hosting-index login. Electron writes it to an owner-only local file; the configuration contains only `smtp_config.password_file`, never the password. A desktop without that native secret writer instead asks for an existing private password file. Leaving the password blank retains the saved file reference.

**Save connection settings** writes the existing executor configuration through `runtime.setConfig`, merging `multi_user_config.tls_config` and `multi_user_config.smtp_config` without replacing other settings. Refused or pinned settings remain visible as errors. These settings apply at the next start: **Restart the node now** uses the desktop supervisor and then automatically rechecks HTTPS/WSS. If the desktop reloads the window during restart, only the public URL and matching config-file identity are kept briefly to resume that check; no credential is stored with them.

**No certificate? Use a tunnel** is the secondary option. A managed tunnel service supplies a trusted public address and forwards HTTP/WebSocket traffic to the private local listener. Paste the supplied address into the same URL field and verify it. Temporary addresses may change when the tunnel restarts.

### Advanced / headless

Operators starting a standalone node without the desktop app can supply TLS configuration in its config file or with `--tls-cert-file`, `--tls-key-file` and `--tls-port`. SMTP secrets must be referenced through `password_file` (or the supported secret environment variables), not pasted into `runtime.setConfig`. These command-line options are not needed in the desktop setup flow.

## Invite a person

A person joins a host only with an invite link from its operator. In **Settings > This device > Sign-ups**, set **Who can join** to invite only, write who the invite is for, choose how many days it lasts (1 to 30, a week when left as it is) and press **Create invite**.

The link looks like `https://<identity site>/invite#host=<your public address>&secret=<code>`. The identity site is the one the network names (`https://coasys.id` in production, `https://staging.coasys.id` on staging, `https://dev.coasys.id` on dev). Both the address and the code sit after the `#`, so they stay in the person's browser and never reach the identity site's server or its logs. Press **Copy link** and send it to the person. It works once, and only until it expires or you revoke it in the list below.

When you verify an address, Coasys also lets people sign in at it by adding it to the host's list of public origins (`public_origins` in the executor's settings file), keeping the ones already there (and, when the list was empty on a node that only listens on this computer, this computer's own local addresses, so signing in here keeps working; if a flag sets how the node listens and Coasys can't tell which local address that is, it leaves the list alone and says to add the address, and this computer's own, yourself). The desktop app takes the first free port at each start, so when the local addresses in the list name an earlier port and none names the current one, Coasys moves them to the current port. If that needs a restart, Coasys restarts and checks the address again when you pressed Verify; when the check ran by itself, it only says "Restart Coasys so people can sign in at this address." If a flag or an environment variable sets that list, Coasys says so under the address and leaves it alone: add the address to it yourself, then restart Coasys.

The link needs the public address you verified under **Connect your host to the internet**. Without a verified public https address, while people can't sign in at it yet (Hosting says why, for example that Coasys needs a restart), or when the network names no identity site, the invite shows the code alone and says "To get an invite link, check your public address in Hosting." A loopback address and a plain `http` address do not make a link. A private-network address (a tailnet name, for example) does: the link works for people on that network, and the identity site says so. The link, or the code, is shown once: copy it before you press **Done**.

The person opens the link in a browser on a device that holds their identity, or pastes it into **Settings > Devices > Add a hosted device** (**Address or invite link**) on their computer. The phone app cannot add a host itself: its Devices page says to open the link on the phone or on a computer.

## Credentials and compatibility

The index is the one the app's seed names for the build's universe (`hostingIndex`; `WE_UNIVERSE`, development when unset). The Coasys app names `https://hosting.coasys.app` for production, `https://hosting-staging.coasys.app` for staging and `https://hosting-dev.coasys.app` for development. An app whose seed names no index can host for free but cannot list this computer. The password is held by the
protected host credential field, never template state. Its bearer token stays in a private closure.
Sign-out, changing connections, or closing the app discards it. No index session is saved on disk.
Index requests time out after 30 seconds; the index must allow the desktop webview origin,
GET/POST/DELETE and `Content-Type`/`Authorization` headers (cookies are omitted).

The repository pin is AD4M `dev` at `4129caaa7` (set in `package.json`), which includes
[AD4M #2224](https://github.com/coasys/ad4m/pull/2224); its exported runtime bundle contains the
Unyt methods. The adapter nevertheless checks **the actual client's methods**,
not its declared type. If a method is missing it returns a clear update-client message in the
relevant step, never a JavaScript “is not a function” crash. An older desktop bundle therefore needs
updating before its missing paid-hosting actions can work.

What only the node knows stays in the AD4M adapter, and the shell asks the hosting port for it: the
ledger's currency, unit and address form, what the node bills, how its public address is read and
checked (`publicEndpoint`, `checkReachable`), the setup guide for an AI agent (`setupGuide`), and the
explanation of a refusal to turn hosting on (`explainRefusal`), such as an older executor's custody
refusal.

Payment-link testing additionally needs an executor with [AD4M #2224](https://github.com/coasys/ad4m/pull/2224),
restoring `hosting.requestPayment`. Build the executor from the commit of the client pin, so client
and executor RPCs match. This UI change does not prove a real
paid transaction. No reset button is shown: origin/dev exposes no Unyt
reset RPC, and `unytReinstallDna` is not a reset.

The operator wallet reads `runtime.unytWalletBalance` and `runtime.unytWalletHistory`; the initial
join key uses `runtime.unytAgentKey` separately. An uninstalled ledger must not prevent a first join.
Users come from `user.list`, not the authenticated tenant's `hosting.info`. Transfer out uses the
admin-only `runtime.unytSendHot` after a review and typed **SEND**. A successful send only creates a
proposal: the transfer stays pending until the recipient node accepts it, and the dashboard shows it
as complete only after that acceptance. Nothing refreshes the wallet when the recipient accepts, so the
message after a send tells the operator to reopen Settings to see the new balance.

## Earnings and rates

Incoming totals cover only the loaded history page, not lifetime hosting revenue. Only explicit
incoming HF is counted; gifts/refunds may be included. Receipts group by user only when the sender
matches a known user wallet. Unknown directions and non-HF amounts are excluded. Authoritative
lifetime revenue and a saved default payout address require follow-up executor support.

The rate editor offers what the backend says it bills (`HostingAdminPort.meteredOperations`), and
names amounts in the ledger's unit (`HostingLedgerPort.unit`); the shell names neither itself. On
AD4M, the executor meters `link write` and individual AI model names: LLMs/embeddings per token,
transcription per word. Suggested rates are 0 HF per link, 0.01 per transcription word, 0.001 per
embedding token and 0.05 per LLM token. They save only on request. The editor separately shows actual
unsaved executor defaults (0.25 per link, zero per model). No arbitrary/unmetered operation editor.

## What a person with no credits sees

On a paid host, an account with a zero balance cannot publish a name or create a space: the executor
refuses every such call with "Insufficient compute credits". The app does not show those refusals.
It shows one screen, **Add credits to start**, with the balance, the wallet address on record, an
amount (5, 10, 25 or 50 HF, or typed) and **Top up**, which asks the host for a payment
(`requestPayment`). The host's own sentence about the Unyt network still syncing is shown as it
comes. The screen closes by itself when the balance grows, and the name prompt and spaces then load.
**Choose another host** signs out and shows the host choice. A host that gives a person free access, and a balance of
`unlimited`, never show it on their own.

**Settings → Plan & usage** shows the balance of any hosted session (a password's or a device key's), or
"Free on this host", and **Add credits** opens the same screen on request, with **Not now** to close it.
**Change host**, at the foot of the Settings menu above Log out, signs out of the host and shows the host choice (your hosts, or an address) without clearing site data. On desktop, **Settings → Devices** switches a remote executor. See `docs/architecture/protected-pieces.md`.

## Screenshots

Screenshots are deterministic fixtures of each wizard step inside the real **Settings** layout,
using the Coasys **Glow** theme and Bricolage Grotesque. No live account or balance is depicted.
Phone captures are 390px; desktop captures are 1280px. See `docs/images/hosting/` for the step PNGs.

## Desktop custody with hosting

The host owner (main agent) may keep their master key through the local desktop custody channel
while multi-user hosting is enabled. Hosted users must keep custody on their own executor, never
on this host. Custody credentials remain separate from the operator/admin credential and are
accepted only over loopback for main-agent custody calls.

This requires the AD4M owner-only custody change pinned by this PR (see the repository's AD4M
snapshot pin). Older executors return `CUSTODY_CHANNEL_WITH_MULTI_USER_ERROR` or “Refusing the
custody channel with multi-user mode”. Only that legacy refusal triggers the update guidance:
the switch reads back the executor setting and rolls back, and the raw RPC message stays under
**Details**. Update the executor, reconnect, then enable hosting again. There is no upfront
custody-channel disable; a current executor enables hosting normally.
