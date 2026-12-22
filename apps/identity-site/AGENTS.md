# AGENTS.md: identity-site

Read `README.md` first. Rules for changes here:

## Commands

- `unset NODE_ENV` before `pnpm install` (the install skips dev dependencies otherwise).
- From the WE root: `pnpm --filter @we/identity-site typecheck | test | test:e2e`. `build` needs `COASYS_STORE_KEY=did:key:...` (any `did:key:` value works for a local build).
- Run `pnpm test` without `COASYS_STORE_KEY` set: one test checks that a missing key is refused.

## Layout

This is `apps/identity-site` in the WE workspace. Its deploy is `.github/workflows/identity-site-deploy.yaml` at the repo root, and its owners are in `.github/CODEOWNERS`.

## Rules

- No inline script, no inline style, no `innerHTML`; the CSP forbids them and a test reads the source for them. Make elements with `src/look/parts.ts`, which writes text only. The policy allows `img-src data:` for the QR code.
- `headers.ts` is the only source of the header set, for `dist/_headers` and `dist/nginx-headers.conf`. Change it there; `tests/build.test.ts` reads both built files and checks they agree.
- Cloudflare Pages adds the headers of every `_headers` rule that matches a path and cannot remove one. A rule matches its exact path: `/d` does not cover `/d/`, where Pages serves the page. Add a page to `pageRules`, which writes one rule per spelling, each with its whole header set, and no overlap.
- No route is framed: all send `frame-ancestors 'none'` and `X-Frame-Options: DENY`. `/connect` runs top level, as a popup of the app (`window.opener`) or as the redirect page (`?...&return=`); it needs COOP `unsafe-none` to keep its opener, and no COEP.
- Create and restore are for a phone: `/create` and `/restore` start with `runsHere(stage)` (`src/gate.ts`), which shows the computer's first screen instead. The check is guidance, not security. `/link` is for a computer and `/d` for a phone, but none of them checks the device: a phone's browser can be linked too, and `/d` rests on the sealed master key, not on the check.
- The development switch (`coasys-any-device`) exists only where `__DEV_SWITCH__` is true (the `development` and `e2e` builds); production and staging must not contain it, and `tests/build.test.ts` checks that. It is the one build-time branch in `src/`; do not add another.
- Nothing test-only goes in `src/`. Fakes live in `tests/` and `e2e/`, at the network edge (HTTP servers), not inside the code.
- The popup's message types come from `@coasys/connect` (`src/request.ts` adds the one field it lacks); do not copy them back.
- The visitor pages (`/`, `/how-it-works`) import `src/look/tokens.css`, `src/look/base.css`, `src/site/site.css` and their own `home.css` or `how.css`. Their text is in the HTML, so they can be read without a script; keep it true to what is built (README, "The visitor pages and the look").
- `/` sends a person whose master key is sealed in this browser, or who linked it, on to `/me`, and never shows them the visitor's page; `/connect` shows no visitor text.
- The practice list of `/` (`src/site/practice.ts`) must never look like a key log or an identity: keep its label on the page, its note in the file, and keep it away from the vault, the store and every storage.
- Bundle no font without its licence file.
- Every other page imports `src/look/tokens.css`, `base.css` and `flow.css`, in that order, and shows its screens through `Stage`. One main button on a screen (`'main'`). A new screen gets a `shot(page, name)` in `e2e/`, which checks its width, sizes and contrast.
- Mint is the only accent: you, and what counts as you. Coral (`--danger`, `--loss`) is loss and danger; orange is a phone. Fill with `--accent`; write and draw thin lines with `--accent-ink`. The visitor pages have more hues, each with one meaning (README). Keep a screen's text to its one step; a warning may get shorter, never go away.
- The logo and the shared `<head>` are in `src/look/` and get into the HTML at build time (`sharedParts`). On `/connect` and `/create` the logo is no link: a tap on it would lose what the person is doing.
- **`/email` answers only to this device** (`waitsAt` in `emailRequest.ts`): the loopback address as a number, or this site's own `/email/done`. Never add another address, a host name or a pattern: whoever gets the token of a stranger's email check has a person who vouches for his ID. Its entry imports nothing that opens a vault (not `page.ts`), and a build test follows its scripts. Load and send nothing there before "Go on". `/email/done` drops the fragment before anything else, and never reads, shows or keeps it.
- Never write a certificate fingerprint or a Team ID into `nativeApp` that its owner did not give, not even as an example: phones keep the files made from them. Only tests make some up.
- The captcha's provider never gets a script, a style or a request on this origin: only a frame of `captchaPage`, without an `allow` attribute, and only the hash of `captchaBinding` goes to it. Never send it the address, the DID or the nonce.
- No crypto and no wire format is written here, except the SHA-256 of `captchaBinding`. Every one comes from `@coasys/identity-wasm`; A failed check throws a plain `{code, reason, detail}`.
- **Rule 1: a device key lives in an executor (the desktop app, the phone app, a host) or in a linked browser's page of this origin.** A linked browser's key (`browserKey.ts`) is made by `/link`, cannot be exported, and signs `client: web` statements only. The page with the master key has a key of its own too (`record.ts`), marked as a browser's in the log: it signs its own claim, reads the private record and signs no web sign-in. An app's page never gets a key, a key's bytes or a signature it chose: only the one-time code and the `renew` statement.
- **Rule 2: the master key lives on the person's own devices:** the desktop app, the phone app and this site (sealed: `masterVault.ts`). Whether a copy may be held elsewhere is a product decision that may change, so write no code or text that says it never can. It signs key-log events and web sign-ins. A linked browser's own key signs web sign-ins only. Nothing else signs here.
- A web sign-in is a `client: web` statement for the page's origin, signed by the master key, or by a linked browser's key, and never `native` (the executor takes a native statement as the operator's). It carries the app id and the capabilities the app asked for (cleaned to the known fields by `cleanCapabilities`, shown to the person), so the executor grants exactly those. The statement shapes are in `session.ts`; the signer is the `WebSigner` that `startFrame` takes (`signer`), the one place a key plugs in: `pageSigner` takes `masterSigner` (`webSigner.ts`) where the page holds the master key, else `browserSigner` (`browserSigner.ts`).
- The sealed master key is `{index, secret}` derived, never the 16-byte entropy; `/create` and `/restore` zero the entropy as soon as the person's paper is checked, or when the flow of the 12 words ends (`Words.close`, on every way out). A new identity passes the email check before its words are shown: its token goes with event #0 (`vouch`). Publish nothing before both are done.
- Nothing keeps the 12 words without a `TimeLimit`. It must never stop a key change that has begun: end questions with it, not steps, and give each call of a step its own time limit.
- **A host becomes a device of the person only after `Screen.newHost`.** `mayAdd` is true nowhere else. Never take a host, a name or any other text for the person from the URL of `/connect`, and never pick an app's host for them.
- No call waits for ever. `StoreClient` gives each call a time limit; keep it for a new route, also inside a lock, which every other tab waits for. After a press that starts work, show what the page does instead of the old buttons.
- `/connect` reads one request for one window (`taken` in `frame.ts`). Do not let a later message of the app show, change or sign anything.
- A change of the master key (`rotation.ts`) follows the call order of the README of `@coasys/identity-wasm` exactly: `sealNext` before the publish, the log and not the answer decides, and `keepNext` replaces the old key in one database transaction. Every page that uses the master key calls `resumeChange` first. Nothing is ticked for the person on the screen that asks what stays.
- The warnings of that flow are part of it: the lost phone can act until it is done, signing out elsewhere takes minutes, check the hosts' addresses.
- An identity that is made or linked in the window of `/connect` stays there: do not send the person to another page, because the window would lose its opener (COOP) and the app's request.
- The frame asks the signer only after the person's click on "Sign in" and while it is fully visible: `pageVisibility` (`src/visibility.ts`) takes one IntersectionObserver v2 reading just before, and a covered, clipped or hidden frame answers `denied`. Chromium only: elsewhere the frame signs, and no other check can tell. Keep the observer short-lived: a tracking observer left on makes Chromium drop the frame's clicks (found in the e2e run).
- A `denied` carries a code (`DeniedCode`), never a text of an error. A renewal is signed only for a host in `approvedHosts`.
- The page answers only the exact `event.origin` the build's `apps` list names (`registry.ts`), and in the redirect form only the app's listed `callbacks`. Never post an answer to `'*'` (only `ready`, which has no secret).
- A renewal arrives in a fresh popup: sign it from the sealed master key or the linked browser's key, never from state the popup kept. There is no sign-out message.
- Linking a browser (`link.ts`, `approveLink.ts`): the phone never shows or logs the match code, takes it as typed text once, and has no field to paste a link into. A link that a phone's camera app opened (`/d#...`) sends nothing before the person has read the warning and said that the computer is in front of them. The computer names the identity and waits for a yes before it claims the offer. Do not soften any of these, and do not merge the yes into the screen with the code: each one stops a forwarded QR code, or somebody else's phone.
- The private record (`record.ts`): every read and write of it is inside the lock of `RecordVault`, and `marks` are saved after each step that worked. A failure there never fails a create, a sign-in or a link: keep the name with `note` first, then `sync`. Never write its content, a name, an address or a key to the console or into an error.
- Names in the record and from `host.info` are somebody else's text: `shownName`, then `textContent`, always with the address beside a host. Use a host's address only from `Listed.hosts`, which the core checked, never from `record.devices`.
- `PhoneRecord.sync` does not put this browser's key back after another device revoked it; only the words do (`restore`). It never writes over a record it cannot open.
- What a browser keeps of an identity is erased in one place, `eraseIdentity` (`erase.ts`). New storage of anything about an identity goes in there, and in the test that nothing is left (`e2e/remove.spec.ts`). Look for the identity inside the lock you write under, never before it, or a removal in another tab is undone.
- On every screen, what gets a key at `/link` is "this browser", and the button to it is `USE_HERE`. Write "computer" only for the machine in front of the person.
- No screen about an identity in this browser is a dead end: it leads to `/me` or to `/me#remove`.
- The restore's 12 words are not kept for a retry: when the list does not open, the page asks for them again.
- Screens get plain values (`HostList`, `Devices`, `LogEntry`) and decide nothing. The logic is in `hosts.ts`, `browsers.ts`, `rotation.ts` and `keyLog.ts`.
- No screen offers a copy of the master key to a linked browser (`canKeepMaster` is `false`). Do not write in a text that it can never exist.
- Only `/d` may ask for the camera (`Permissions-Policy` in `headers.ts`).

## Gotchas

- IndexedDB is partitioned by embedding site, which is why `/connect` runs top level: a frame under an app would not see the master key sealed by `/create`.
- Playwright's WebKit on a minimal Linux machine can lack system libraries (`libavif`, `libmanette`, `libyuv`, `libgav1`, `libhidapi`). Its `MiniBrowser` launcher overwrites `LD_LIBRARY_PATH`, so install them with the system package manager, or point `executablePath` at a launcher script of your own that adds their folder; do not edit Playwright's shared browser cache.
- The e2e build is `COASYS_ENV=e2e`: it has no `upgrade-insecure-requests`, no HSTS, and `connect-src` adds local `http:` and `ws:` origins. Never deploy it.
- The WASM bundle needs `'wasm-unsafe-eval'` in `script-src`, on `/connect`, `/create`, `/restore`, `/link`, `/d` and `/me` only (`headers.ts`); no route allows `unsafe-eval`.
- The store lets a browser keep a log's head page for 10 s (`cache-control: public, max-age=10`). `StoreClient.log` reads with `cache: 'no-store'`, else the replay after a key was added or revoked misses it.
- The sealed master key (`masterVault.ts`) is written only inside `withLock` (`locks.ts`, Web Locks, no fallback): two tabs never interleave a create or a remove. Its AES-GCM wrap key is non-extractable. Nothing in WE makes or reads the key's bytes; they come from `@coasys/identity-wasm`.
- `vouch.ts` talks to `/api/vouch/email/*` on this host; its token goes with event #0 to the store as `vouch` (`VOUCH_FIELD` in `store.ts`).
- The key log marks a browser's key (`browser` in the folded state) but holds no name. The names on `/me` come from the private record.
- Everything that shapes the device string, the claim's reveal and the match code is in `linkCode.ts`. Keep it there.
- A linked browser's key has no time limit: it ends when the phone removes it (a `revoke`) or when the person unlinks that browser. Do not add an expiry.
- `@coasys/connect` closes the popup at every answer. To show the person something they must read, do not answer (`needsLink` before the click).
- A host that lost its key is still a member at that host until the host's own sweep: joining it again right after Remove is refused with `already-a-tenant`.
- `IDENTITY_BURST` of the store (10 by default, 6 for one key) counts offers, inbox messages and record writes. A person who creates, joins two hosts and links a computer within a minute reaches it (`429`). The e2e store runs with 1000.
- `e2e/link.spec.ts`, `e2e/hosts.spec.ts` and `e2e/words.spec.ts` need `AD4M_IDENTITY_STORE` and `AD4M_EXECUTOR` (binaries of an ad4m build) and are skipped without them. The camera of the first needs the full Chromium (`channel: 'chromium'`): the headless shell has none.
- `.probe` in `flow.css` is what `pageVisibility` measures. Without that rule every sign-in in Chromium is refused as "covered".
- A form takes a submit only when it is in a document: a unit test attaches its root (`person` in `tests/page.ts`).
- Firefox (Playwright's build) hangs on the way to the next page while Turnstile's frame is in a cross-origin isolated page. `captcha.ts` takes the frame away on `beforeunload`. The stand-in of the tests does not show the hang.
