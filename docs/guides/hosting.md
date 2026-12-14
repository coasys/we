# Hosting from the desktop app

On Electron or Tauri, connect to **This computer**, then open **Settings → Hosting**. Web sessions,
remote servers, and hosted users do not get this area. The backend port is absent unless the
connection operates the node on this machine and holds its operator credential. Joining additionally
requires the executor's actual admin credential: the executor refuses a tokenless operator.

1. Refresh the node. The Unyt card shows the installed and bundled DNA, node key, saved network
   provision, readable balance and any install or ledger error. A saved provision is not proof that
   installation finished; refresh to check the installed DNA and errors.
2. Create a hosting-index account, read and accept the beta terms, and verify the emailed code.
   An existing account can log in instead. Resend sends a new verification email.
3. Join HoloFuel. WE requests a membrane proof for this node's key and hands the original provision
   to `runtime.unytJoin`. The executor authenticates it and installs asynchronously. Refresh checks
   the result. A conflicting installation requires typing **REPLACE**: replacing it destroys that
   network's local source chain and wallet history.
4. Choose free access or edit the listed operation and model rates in HOT. The editor uses the
   executor's actual metering keys, not arbitrary operation names. Hosted users' credits are shown.
5. Review the host wallet, incoming HOT totals, per-user receipts and transaction history. These are the operator's Unyt
   ledger, not the index account. Transfer out requires an address, amount and explicit confirmation.

The index defaults to `https://hosting.ad4m.dev`, matching `ad4m unyt`. Its password is held by the
protected host credential field, never template state. The bearer token stays in a private closure.
Logging out, changing backend connections, or closing the app discards it. No index session is saved
on disk. Type **DELETE** to delete the index account; this does not reset the local wallet or users.
Index requests time out after 30 seconds; node RPC errors stay visible on the page.

## Compatibility and boundaries

The existing WE pin is AD4M `b5efaf6ae871815b2d8b5dd82513a5a5e553b270`; it already supplies the
runtime Unyt join/status/wallet and host-rate client methods this page uses. Payment-link testing
with the existing AD4M Connect client additionally needs an executor containing
[AD4M #2224](https://github.com/coasys/ad4m/pull/2224), which restores `hosting.requestPayment`. Its observed head on 2026-12-14 is
`84093b26c88b488d73080c77db47a27c07db7b71` (snapshot packages
`https://pkg.pr.new/coasys/ad4m/@coasys/ad4m@84093b26c88b488d73080c77db47a27c07db7b71`
and the matching `@coasys/ad4m-connect` URL); build/run the executor from the same commit.
A separate AD4M pin update should select that merged commit or PR snapshot for an end-to-end build;
this feature does not silently change WE's pin.

The operator wallet uses `runtime.unytWalletBalance` and `runtime.unytWalletHistory`, the same Unyt
ledger/history as `hosting.wallet` and `hosting.walletHistory`, with explicit RPC errors rather than
`hosting.wallet`'s null-on-failure answer. The signup key uses `runtime.unytAgentKey` separately: an
uninstalled ledger must not prevent a first join. Users come from `user.list`; `hosting.info` reports
the authenticated tenant's own account, not the host's whole user list. No tenant wallet address is
set. Transfer out uses the admin-only `runtime.unytSendHot` action after confirmation. Index-account deletion does not stop local hosting.

**TODO — reset:** AD4M `origin/dev` at `bade98a9cb3d0c398490d495ad0252702d187838` exposes no Unyt
reset RPC. [AD4M #2213](https://github.com/coasys/ad4m/pull/2213) is CLI work; no reset button is
shown here. `unytReinstallDna` is not a reset and must not be presented as one.

## Earnings and rates

Incoming totals cover only the loaded wallet-history page, not lifetime hosting revenue. The page
explicitly identifies incoming HOT, lists recent receipts and groups by hosted user only when the
sender matches a known user's wallet. Gifts and refunds may be included. Unknown directions and
non-HOT units are not counted. An authoritative lifetime earned/settled-payment total needs a
separate executor API; this UI does not invent one. A saved default payout address is a follow-up.

The executor meters `link write` and individual AI model names: LLMs and embeddings per token,
transcription per word. It has no separate perspective-operation price key. Suggested rates are
0 HOT per link, 0.01 per transcription word, 0.001 per embedding token and 0.05 per LLM token.
They are saved only on request. The editor shows the actual unsaved executor defaults (0.25 per
link, zero per model) separately so the suggested free link rate is not mistaken for current billing.

## Index CORS

Desktop webviews use browser fetch, not a credential-bearing executor proxy. The index must allow
the webview origin (a wildcard works because cookies are omitted), GET/POST/DELETE, and the
`Content-Type` and `Authorization` headers. The existing desktop CSP permits HTTPS connections.

On 2026-12-14, the live index answered GET `/terms` with 200 and OPTIONS `/hosts/login` with 204,
`Access-Control-Allow-Origin: *`, and both required headers. Chromium also successfully read the
terms from an opaque origin and read a 401 from GET `/hosts/me` with an invalid probe bearer,
exercising the Authorization preflight without creating an account. No native Tauri webview or
real email/proof/join/payment transaction was run for these checks.

## Screenshots

The real host Settings layout, surface and hosting route, in the Coasys seed's default **Glow**
(dark-only) theme with its bundled Bricolage Grotesque font. Deterministic fake operator responses;
no live account or wallet is depicted. The shell shot includes the actual Coasys cartridge rail.

| State                              | Phone (390px)                                     | Desktop (1280px)                                    |
| ---------------------------------- | ------------------------------------------------- | --------------------------------------------------- |
| Sign-up                            | [Phone](../images/hosting/hosting-signup-390.png) | [Desktop](../images/hosting/signup.png)             |
| Joined / earnings / rates / wallet | [Phone](../images/hosting/hosting-joined-390.png) | [Desktop](../images/hosting/joined.png)             |
| Index error                        | [Phone](../images/hosting/hosting-error-390.png)  | [Desktop](../images/hosting/hosting-error-1280.png) |

![Hosting in the Coasys shell](../images/hosting/hosting-shell-1280.png)

![Hosting sign-up](../images/hosting/signup.png)

![Joined node, hosted users and wallet](../images/hosting/joined.png)
