# AGENTS.md: identity-site

Read `README.md` first. Rules for changes here:

## Commands

- `unset NODE_ENV` before `pnpm install` (the install skips dev dependencies otherwise).
- From the WE root: `pnpm --filter @we/identity-site typecheck | test | test:e2e`. `build` needs `COASYS_STORE_KEY=did:key:...` (any `did:key:` value works for a local build).
- Run `pnpm test` without `COASYS_STORE_KEY` set: one test checks that a missing key is refused.

## Layout

This is `apps/identity-site` in the WE workspace. Its deploy is `.github/workflows/identity-site-deploy.yaml` at the repo root, and its owners are in `.github/CODEOWNERS`.

## Rules

- No inline script, no inline style, no `innerHTML`; the CSP forbids them and a test reads the source for them. Use `textContent` and DOM calls. The policy allows `img-src data:` for an image the portal draws.
- `headers.ts` is the only source of the header set, for `dist/_headers` and `dist/nginx-headers.conf`. Change it there; `tests/build.test.ts` reads both built files and checks they agree.
- Cloudflare Pages adds the headers of every `_headers` rule that matches a path and cannot remove one. Keep one rule per route, with its whole header set, and no overlap.
- No route is framed: all send `frame-ancestors 'none'` and `X-Frame-Options: DENY`. `/connect` runs top level, as a popup of the app (`window.opener`) or as the redirect page (`?...&return=`); it needs COOP `unsafe-none` to keep its opener, and no COEP.
- Create and restore are for a phone: every entry that makes or restores an identity starts with `runsHere(root)` (`src/gate.ts`), which shows the computer's first screen instead. The check is guidance, not security. `/link` is for a computer and `/d` and `/browsers` for a phone, but none of them checks the device: a phone's browser can be linked too, and `/d` rests on the sealed master key, not on the check.
- The development switch (`coasys-any-device`) exists only where `__DEV_SWITCH__` is true (the `development` and `e2e` builds); production and staging must not contain it, and `tests/build.test.ts` checks that. It is the one build-time branch in `src/`; do not add another.
- Nothing test-only goes in `src/`. Fakes live in `tests/` and `e2e/`, at the network edge (HTTP servers), not inside the code.
- The popup's message types come from `@coasys/connect` (`src/request.ts` adds the one field it lacks); do not copy them back.
- Every page imports `@coasys/identity-portal/style` first, then `./page.css`, so screens match the identity window. Style with its variables and classes (`primary`, `row`, `word`, `link`, `qr`, `error`).
- No crypto and no wire format is written here. Every one comes from `@coasys/identity-wasm`; A failed check throws a plain `{code, reason, detail}`.
- **Rule 1: a device key lives in an executor (the desktop app, the phone app, a host) or in a linked browser's page of this origin.** A linked browser's key (`browserKey.ts`) is made by `/link`, cannot be exported, and signs `client: web` statements only. An app's page never gets a key, a key's bytes or a signature it chose: only the one-time code and the `renew` statement.
- **Rule 2: the master key lives on the person's own devices:** the desktop app, the phone app and this site (sealed: `masterVault.ts`). Whether a copy may be held elsewhere is a product decision that may change, so write no code or text that says it never can. It signs key-log events and web sign-ins. A linked browser's own key signs web sign-ins only. Nothing else signs here.
- A web sign-in is a `client: web` statement for the page's origin, signed by the master key, or by a linked browser's key, and never `native` (the executor takes a native statement as the operator's). It carries the app id and the capabilities the app asked for (cleaned to the known fields by `cleanCapabilities`, shown to the person), so the executor grants exactly those. The statement shapes are in `session.ts`; the signer is the `WebSigner` that `startFrame` takes (`signer`), the one place a key plugs in: `pageSigner` takes `masterSigner` (`webSigner.ts`) where the page holds the master key, else `browserSigner` (`browserSigner.ts`).
- The sealed master key is `{index, secret}` derived, never the 16-byte entropy; `/create` and `/restore` zero the entropy as soon as they have the words checked. A new identity passes the email check first: its token goes with event #0 (`vouch`).
- The frame asks the signer only after the person's click on "Connect" and while it is fully visible: `pageVisibility` (`src/visibility.ts`) takes one IntersectionObserver v2 reading just before, and a covered, clipped or hidden frame answers `denied`. Chromium only: elsewhere the frame signs, and no other check can tell. Keep the observer short-lived: a tracking observer left on makes Chromium drop the frame's clicks (found in the e2e run).
- The page answers only the exact `event.origin` the build's `apps` list names (`registry.ts`), and in the redirect form only the `return` address on a listed origin. Never post an answer to `'*'` (only `ready`, which has no secret).
- A renewal arrives in a fresh popup: sign it from the sealed master key or the linked browser's key, never from state the popup kept. There is no sign-out message.
- Linking a browser (`link.ts`, `approveLink.ts`): the phone never shows or logs the match code, takes it as typed text once, and has no field to paste a link into. A link that a phone's camera app opened (`/d#...`) sends nothing before the person has read the warning and pressed Continue. The computer names the identity and waits for a yes before it claims the offer. Do not soften any of these: each one stops a forwarded QR code.
- No screen offers a copy of the master key to a linked browser (`canKeepMaster` is `false`). Do not write in a text that it can never exist.
- Only `/d` may ask for the camera (`Permissions-Policy` in `headers.ts`).

## Gotchas

- IndexedDB is partitioned by embedding site, which is why `/connect` runs top level: a frame under an app would not see the master key sealed by `/create`.
- Playwright's WebKit on a minimal Linux machine can lack system libraries (`libavif`, `libmanette`, `libyuv`, `libgav1`, `libhidapi`). Its `MiniBrowser` launcher overwrites `LD_LIBRARY_PATH`, so install them with the system package manager, or point `executablePath` at a launcher script of your own that adds their folder; do not edit Playwright's shared browser cache.
- The e2e build is `COASYS_ENV=e2e`: it has no `upgrade-insecure-requests`, no HSTS, and `connect-src` adds local `http:` and `ws:` origins. Never deploy it.
- The WASM bundle needs `'wasm-unsafe-eval'` in `script-src`, on `/connect`, `/create`, `/restore`, `/link`, `/d` and `/browsers` only (`headers.ts`); no route allows `unsafe-eval`.
- The store lets a browser keep a log's head page for 10 s (`cache-control: public, max-age=10`). `StoreClient.log` reads with `cache: 'no-cache'`, else the replay after a key was added or revoked misses it.
- The sealed master key (`masterVault.ts`) is written only inside `withLock` (`locks.ts`, Web Locks, no fallback): two tabs never interleave a create or a remove. Its AES-GCM wrap key is non-extractable. Nothing in WE makes or reads the key's bytes; they come from `@coasys/identity-wasm`.
- `vouch.ts` talks to `/api/vouch/email/*` on this host; its token goes with event #0 to the store as `vouch` (`VOUCH_FIELD` in `store.ts`).
- The key log marks a browser's key (`browser` in the folded state) but holds no name. The names on `/browsers` are notes in this browser's `localStorage`.
- Everything that shapes the device string, the claim's reveal and the match code is in `linkCode.ts`. Keep it there.
- A linked browser's key ends after 30 days without a signature, never at a fixed date (`KEY_IDLE_MS`), and only in that browser: the key log has no expiry. This counts real use only while a session renewal asks this site for a signature. If hosts renew without one, change it, or a browser in use loses its link.
- `e2e/link.spec.ts` needs `AD4M_IDENTITY_STORE` and `AD4M_EXECUTOR` (binaries of an ad4m build) and is skipped without them. Its camera needs the full Chromium (`channel: 'chromium'`): the headless shell has none.
