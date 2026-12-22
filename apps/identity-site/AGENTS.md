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
- `headers.ts` is the only source of the header set. Change it there; `tests/build.test.ts` reads the built `dist/_headers`.
- Cloudflare Pages adds the headers of every `_headers` rule that matches a path and cannot remove one. Keep one rule per route, with its whole header set, and no overlap.
- `/connect` is the only route that may be framed (`frame-ancestors` from `frameOrigins`). Every other route sends `X-Frame-Options: DENY`.
- Nothing test-only goes in `src/`. Fakes live in `tests/` and `e2e/`, at the network edge (HTTP servers), not inside the code.
- No crypto and no wire format is written here. Every one comes from `@coasys/identity-wasm`; A failed check throws a plain `{code, reason, detail}`.
- **Rule 1: device keys live only in executors** (the desktop app, the phone app, a host). This site must not make, keep or use a device key of its own: no key in IndexedDB or anywhere else, no link flow that adds this browser to a key log as a device, no signed read keyed by a browser key.
- **Rule 2: the master key lives only in the desktop app, the phone app and this site** (sealed: `masterVault.ts`). It signs key-log events and web sign-ins. Nothing else signs here.
- A web sign-in is a `client: web` statement for the page's origin, signed by the master key and never `native` (the executor takes a native statement as the operator's). It carries the app id and the capabilities the app asked for (cleaned to the known fields by `cleanCapabilities`, shown to the person), so the executor grants exactly those. The statement shapes are in `session.ts`; the signer is the `WebSigner` that `startFrame` takes (`signer`), the one place the master key plugs in.
- The frame asks the signer only after the person's click on "Connect" and while it is fully visible: `pageVisibility` (`src/visibility.ts`) takes one IntersectionObserver v2 reading just before, and a covered, clipped or hidden frame answers `denied`. Chromium only: elsewhere the frame signs, and no other check can tell. Keep the observer short-lived: a tracking observer left on makes Chromium drop the frame's clicks (found in the e2e run).
- The frame answers only the exact `event.origin` the registry knows. Never post an answer to `'*'` (only `ready`, which has no secret).

## Gotchas

- IndexedDB is partitioned by embedding site: the sealed master key in the frame under an app is not the one of the site opened as a top-level page.
- Playwright's WebKit on a minimal Linux machine can lack system libraries (`libavif`, `libmanette`, `libyuv`, `libgav1`, `libhidapi`). Its `MiniBrowser` launcher overwrites `LD_LIBRARY_PATH`, so install them with the system package manager, or point `executablePath` at a launcher script of your own that adds their folder; do not edit Playwright's shared browser cache.
- The e2e build is `COASYS_ENV=e2e`: it has no `upgrade-insecure-requests`, no HSTS, and `connect-src` adds local `http:` and `ws:` origins. Never deploy it.
- The WASM bundle needs `'wasm-unsafe-eval'` in `script-src`, on `/connect` only (`headers.ts`); no route allows `unsafe-eval`.
- The store lets a browser keep a log's head page for 10 s (`cache-control: public, max-age=10`). `StoreClient.log` reads with `cache: 'no-cache'`, else the replay after a key was added or revoked misses it.
- The sealed master key (`masterVault.ts`) is written only inside `withLock` (`locks.ts`, Web Locks, no fallback): two tabs never interleave a create or a remove. Its AES-GCM wrap key is non-extractable. Nothing in WE makes or reads the key's bytes; they come from `@coasys/identity-wasm`.
- `vouch.ts` talks to `/api/vouch/email/*` on this host; its token goes with event #0 to the store as `vouch` (`VOUCH_FIELD` in `store.ts`).
