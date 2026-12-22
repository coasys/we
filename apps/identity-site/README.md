# identity-site

The static site behind the Coasys identity domain. It serves three routes:

- `/connect`: the Connect frame. An app embeds it in an iframe; the person links this browser, picks one of their own devices, and the frame answers the app with a signed login.
- `/o`: hands an offer link to the `coasys://link` handler of the Coasys app. It does nothing else.
- `/`: a plain landing page.

The site has no backend. It talks to the identity store, the platform's app registry and the executor the person picks, all over HTTP or WebSocket from the browser.

## What the frame does

1. The app posts `connect`. The frame checks `event.origin` against the registry (`GET {platform}/v1/connect/apps/{appId}`), and shows the app's name and its origin on every screen.
2. A browser without WebCrypto Ed25519 and X25519 sees "This browser is too old for Coasys". There is no fallback.
3. A browser with no key makes one (non-extractable, kept in IndexedDB) and shows "Link this browser": a QR code and a device link (`https://<this site>/link#coasys:device:1:…`, the web form by which the holder lists the device as a browser), no password field. The holder opens the link; the offer ticket arrives in the browser's pre-join inbox. Once the offer is spent, the frame replays the key log for its own key id, and the picker waits until the holder has sealed the private record to it.
4. The person picks a device from their own private record (only devices that run an executor at an address: a host). The frame asks that executor for a session challenge, signs a key statement (the page's origin, the app id and the capabilities it asks for, which the person sees on screen), logs in, and posts the answer to the app's exact origin.
   Where the browser has IntersectionObserver v2 (Chromium), the frame signs only while no page covers it, and otherwise answers `denied`. A browser without it (Firefox, Safari) cannot tell, so the frame signs there and the consent line says that it could not check.
   The picker shows each device's executor address, the one the login is signed for. The success line uses the registry's app name, as the consent line does.
5. The app can renew (`renew`) and sign out (`sign-out`). A browser key older than 30 days is dropped.

## Layout

| Path                                           | What it is                                                                                            |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `src/frame.ts`                                 | The message handling of `/connect`: origin checks, link, pick, login, renew.                          |
| `src/ui.ts`, `src/page.css`                    | The screens.                                                                                          |
| `src/browserKey.ts`                            | The browser key (non-extractable Ed25519; the X25519 secret AES-GCM-wrapped) and its IndexedDB vault. |
| `src/wasm.ts`                                  | Starts `@coasys/identity-wasm` once. Every wire format and every check comes from it.                 |
| `src/link.ts`, `src/store.ts`, `src/record.ts` | The link flow, the identity store's routes, the private record.                                       |
| `src/session.ts`, `src/registry.ts`            | The executor client and the app registry client.                                                      |
| `headers.ts`                                   | The one source of `dist/_headers`.                                                                    |
| `site-build.ts`                                | Build plugin: integrity hashes, `_headers`, the build manifest.                                       |
| `config/<env>.json`, `config/endpoints.mjs`    | The values of each environment.                                                                       |
| `scripts/check-live.ts`                        | Compares a live site with its build (used by the deploy).                                             |
| `tests/fakes.ts`, `tests/fixtures/`            | Fakes of the store, registry and executor, and a world of real-format data (see below).               |
| `e2e/`                                         | Playwright tests: the real frame, with HTTP and WebSocket servers for the fakes.                      |
| `e2e-live/`                                    | Playwright tests against real executors, a real identity-store and the built web app (no fakes).      |
| `/.github/workflows/identity-site-deploy.yaml` | The deploy (at the WE root).                                                                          |

## Key storage

The signing key is a WebCrypto Ed25519 key with `extractable: false`; it signs the bytes the `*Bytes` exports of the WASM return, and `proofValue` turns the signature into the protocol's text. WebKit cannot read an X25519 `CryptoKey` back from IndexedDB, so the X25519 secret is stored as AES-GCM ciphertext under a second non-extractable key; it exists in WASM memory for one call (`withEnc`) and is `free()`d after. Both keys are dropped 30 days after they were made.

## Build and test

From the WE root, `pnpm build`, `pnpm typecheck` and `pnpm test` include this site. Alone:

```sh
COASYS_ENV=staging COASYS_STORE_KEY=did:key:... pnpm --filter @we/identity-site build   # writes dist/
pnpm --filter @we/identity-site typecheck
pnpm --filter @we/identity-site test        # vitest: unit tests and the build checks
pnpm --filter @we/identity-site test:e2e    # builds dist-e2e and runs Playwright in Chromium, Firefox and WebKit
pnpm --filter @we/identity-site test:e2e:live  # the Connect flow with real executors and store, in Chromium (see below)
```

The WASM cannot seal a message, so nothing can write a ticket for a key made at run time. The tests start from `tests/fixtures/world.json`: a key log, a sealed ticket, a private record and the browser key they are made for, generated by Rust from the identity core's own test helpers (`world-generator.rs.txt` is that generator; its `#[path]` names a checkout of ad4m). The unit and browser tests put the fixture's key in the vault, set the browser clock to the fixture's moment, and the frame verifies everything in them with the real WASM. `tests/fakes.ts` checks a login's signature by computing the expected one from the fixture's seed (Ed25519 is deterministic). The acceptance scenario at `tests/acceptance/web/link-this-browser.test.mjs` runs the same frame through the local edge.

### The live suite

`e2e-live/connect-live.spec.ts` runs six scenarios in order against a real stack: the holder joins a multi-user host by invite; the browser is linked ("Link this browser", match code) and signs in through the picker; a reload goes straight to the host list with no token stored by the app; the session has no operator role; removing the browser device ends the session; and an email sign-up on an invite-only host is refused. The only stand-in is the registry (a static answer in its real format). It needs the built web app (`COASYS_ENV=e2e pnpm build:web`), an `ad4m-executor`, the `identity-store` and a holder that takes an `address` in `confirm` (`AD4M_EXECUTOR`, `AD4M_IDENTITY_STORE`, `AD4M_HOLDER`, or `AD4M_TARGET_DIR`; see `e2e-live/stack.ts`). It builds the site itself for the store it starts, to `dist-e2e-live`. The fifth scenario takes a little over a minute: a host re-reads a person's key log at most once a minute when they next sign in, so the test signs the person's desktop in to the host after revoking. CI: `.github/workflows/ad4m-live.yaml`, job `connect`.

`COASYS_ENV` is `production`, `staging` (default) or `e2e`. `COASYS_STORE_KEY` is the identity store's head key as a `did:key`; it is deployment data and is required except for `e2e`, where it replaces the file's key when set (the live suite builds against the store it starts). The `build` script fills in a placeholder only when the variable is not set at all, so the workspace's `pnpm build` runs; that `dist/` is never deployed. The deploy workflow runs `vite build` itself and passes the real key, and a build with an empty key is refused.

Each environment file holds one value for each of: `authDomain`, `platform`, `store`, `frameOrigins`, `pagesProject`, `pagesBranch`. `frameOrigins` is a reviewed list of the origins that may embed `/connect`; it becomes `frame-ancestors`.

The build writes `dist/_headers` and `dist/.well-known/identity-site-build.json` (commit, the versions of the identity portal and `@coasys/connect`, and the sha256 of every file). The same sources give the same files.

## Deploy

Push a tag `site-vX.Y.Z`. The workflow builds in a container pinned by digest, deploys the staging build to the Pages branch `staging`, compares the live staging site with the build (every file hash and every header), then does the same for production. If the production check fails, production returns to the deployment it replaced.

## Dependencies

`@coasys/identity-portal` supplies the theme and the link-browser view (`workspace:*`). `@coasys/identity-wasm` and `@coasys/connect` are pinned in the root `pnpm.overrides` with `@coasys/ad4m`, and `scripts/bump-ad4m.mjs` moves the three together.
