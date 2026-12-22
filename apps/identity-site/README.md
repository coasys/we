# identity-site

The static site behind the Coasys identity domain. It serves these routes:

- `/connect`: the Connect page. An app opens it as a top-level popup (`window.opener`); the person agrees, the master key signs a web login, and the page answers the app with a one-time code. It is never framed.
- `/create`: makes a new identity: shows the 12 words once, asks for three of them back, checks the email, publishes the key log and seals the master key in this browser.
- `/restore`: puts an existing identity's master key back in this browser from its 12 words.
- `/o`: hands an offer link to the `coasys://link` handler of the Coasys app. It does nothing else.
- `/`: a plain landing page.

The site has no backend. It talks to the identity store, the identity services (the email check) and the executor, all over HTTP or WebSocket from the browser.

## Keys

1. **Device keys live only in executors** (the desktop app, the phone app, a host). This site does not make, keep or use a device key of its own.
2. **The master key lives only in the desktop app, the phone app and this site.** Here it is sealed in the browser (`src/masterVault.ts`) as the derived `{index, secret}` only, never the 16-byte entropy. The words are shown once, at creation; a restore asks for them again. It signs key-log events and web sign-ins.

## A new identity (`/create`, `src/screens/create.ts`)

Words, then three of them back, then an email check (`POST {identityServices}/api/vouch/email/start` and `/verify`, which answer a token), then the key log is published with the token (`vouch`, with event #0), then the master key is sealed. A failed publish leaves nothing sealed, and the page offers to try again. `/restore` (`src/screens/restore.ts`) turns the words into the identity, reads its key log from the store, checks that the words are the current master and seals it.

## What `/connect` does

1. The app opens `/connect`, the page posts `{type: 'ready'}`, and the app posts `connect` (`app`, `origin`, `capabilities`, `state`, `codeChallenge`). The page checks `event.origin` against this build's list of apps (`apps` in `config/<env>.json`, origin to name) and shows the listed name and the exact origin on every screen.
2. The page shows the consent line (the listed name, the origin, what the app asks for) and one "Connect" button, with a field for the host's address when the app names none. It asks the signer only after the click.
   Where the browser has IntersectionObserver v2 (Chromium), the page asks the signer only while no page covers it, and otherwise answers `denied`. A browser without it (Firefox, Safari) cannot tell, so the page goes on there and the consent line says that it could not check.
3. The signer (`masterSigner` in `src/webSigner.ts`) signs a `client: web` login statement with the master key (`signWebLogin`: the page's origin, the app id and the capabilities; the builders are in `src/session.ts`), takes it to the host and returns the one-time code. The page posts `connected` (or `denied`, with a reason) to the app's exact origin, and the app redeems the code with its PKCE verifier.
   - **First time on a host**: the host answers `not-known`. The site then adds a device key the host makes (`src/hostJoin.ts`: `host.info`, `host.join`, `host.joinStatus`; `openNodeOffer`, `checkClaim`, `signAdd`, and an append to the store with a `signStoreRequest` header), and signs in again.
4. A renewal (`renew`) arrives in a freshly opened popup: the page holds no state of it and signs from the sealed master key. This needs no click, so a browser may block the popup that carries it; the app's library handles that.
5. If the browser blocked the popup, the app sends the person to `/connect?appId&name&description&origin&capabilities&state&codeChallenge&return=` top level instead. The page answers the same way and goes back to `return` with `#coasys-connect=<JSON of the connected or denied message>`. `return` must be on the origin the build lists for the app, and the request's `origin` must be it.

There is no sign-out message: the page keeps no session.

## Layout

| Path                                                | What it is                                                                                                      |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `src/frame.ts`                                      | The message handling of `/connect` (and its redirect form): origin checks, consent, the signer hand-off, renew. |
| `src/connect.ts`, `src/create.ts`, `src/restore.ts` | The entry of each page.                                                                                         |
| `src/screens/`                                      | The `/create` and `/restore` flows and their form helpers.                                                      |
| `src/webSigner.ts`, `src/hostJoin.ts`               | The master-key signer, and the first-time device add on a host.                                                 |
| `src/protocol.ts`                                   | The popup's message types.                                                                                      |
| `src/ui.ts`, `src/page.css`                         | The screens.                                                                                                    |
| `src/masterVault.ts`                                | The sealed master key (WebCrypto-wrapped, IndexedDB).                                                           |
| `src/wasm.ts`                                       | Starts `@coasys/identity-wasm` once. Every wire format and every check comes from it.                           |
| `src/store.ts`                                      | The identity store's routes: read a key log, append events, offers.                                             |
| `src/session.ts`, `src/registry.ts`                 | The executor client and the web statement builders; the static list of apps.                                    |
| `headers.ts`                                        | The one source of `dist/_headers` and `dist/nginx-headers.conf`.                                                |
| `site-build.ts`                                     | Build plugin: integrity hashes, `_headers`, `nginx-headers.conf`, the build manifest.                           |
| `config/<env>.json`, `config/endpoints.mjs`         | The values of each environment.                                                                                 |
| `scripts/check-live.ts`                             | Compares a live site with its build (used by the deploy).                                                       |
| `e2e/`                                              | Playwright tests: the real pages, with an HTTP server for the embedding app.                                    |
| `/.github/workflows/identity-site-deploy.yaml`      | The deploy (at the WE root).                                                                                    |

## Build and test

From the WE root, `pnpm build`, `pnpm typecheck` and `pnpm test` include this site. Alone:

```sh
COASYS_ENV=staging COASYS_STORE_KEY=did:key:... pnpm --filter @we/identity-site build   # writes dist/
pnpm --filter @we/identity-site typecheck
pnpm --filter @we/identity-site test        # vitest: unit tests and the build checks
pnpm --filter @we/identity-site test:e2e    # builds dist-e2e and runs Playwright in Chromium, Firefox and WebKit
```

The unit tests of `/connect` (`src/frame.test.ts`) run it over two fake windows with a fake signer; the `/create` and `/restore` tests (`src/screens/screens.test.ts`) run the real wasm over a fake store; the browser tests (`e2e/frame.spec.ts`) load the built pages from the site and the embedding app from another origin.

`COASYS_ENV` is `production`, `staging` (default), `development` or `e2e`. `COASYS_STORE_KEY` is the identity store's head key as a `did:key`; it is deployment data and is required except for `e2e`. The `build` script fills in a placeholder only when the variable is not set at all, so the workspace's `pnpm build` runs; that `dist/` is never deployed. The deploy workflow runs `vite build` itself and passes the real key, and a build with an empty key is refused.

For `e2e`, `COASYS_E2E_ENDPOINTS` (JSON, the fields below) is merged over `config/e2e.json`: the live Connect suite in `apps/we-web/e2e-live` builds the site for ports it picks at run time.

Each environment file holds: `authDomain`, `store`, `apps`, `pagesProject`, `pagesBranch`, and optionally `identityServices` (the origin of the identity services' `/api/vouch`; it defaults to `authDomain`). `apps` is a reviewed map from an app's origin to the name the consent line shows; only these origins are answered. The environments:

| Environment   | Site                        | Store                              | App                          |
| ------------- | --------------------------- | ---------------------------------- | ---------------------------- |
| `production`  | `https://coasys.id`         | `https://store.coasys.id`          | `https://coasys.app`         |
| `staging`     | `https://staging.coasys.id` | `https://store-staging.coasys.app` | `https://staging.coasys.app` |
| `development` | `https://dev.coasys.id`     | `https://store-dev.coasys.app`     | `https://dev.coasys.app`     |

The build writes `dist/_headers`, `dist/nginx-headers.conf` and `dist/.well-known/identity-site-build.json` (commit, the versions of the identity portal and `@coasys/connect`, and the sha256 of every file). The same sources give the same files.

`dist/nginx-headers.conf` is the same header set as `_headers`, rendered by `renderNginxHeaders` in `headers.ts`, for a deployment behind nginx instead of Cloudflare Pages: one `location` block per route, every header with `always`, and `try_files` for the page. Include it in the `server` block that serves `dist/` (`include /path/to/dist/nginx-headers.conf;`). `tests/build.test.ts` checks it rule for rule against `_headers`.

## Deploy

Push a tag `site-vX.Y.Z`. The workflow builds in a container pinned by digest, deploys the staging build to the Pages branch `staging`, compares the live staging site with the build (every file hash and every header), then does the same for production. If the production check fails, production returns to the deployment it replaced.

## Dependencies

`@coasys/identity-portal` supplies the theme (`workspace:*`). `@coasys/identity-wasm` and `@coasys/connect` are pinned in the root `pnpm.overrides` with `@coasys/ad4m`, and `scripts/bump-ad4m.mjs` moves the three together. The pages call the master-key functions of the wasm (`newMaster`, `createLog`, `currentMaster`, `signWebLogin`, the device-add functions): the pin must be a build that exports them.
