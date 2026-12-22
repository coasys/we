# identity-site

The static site behind the Coasys identity domain. It serves three routes:

- `/connect`: the Connect frame. An app embeds it in an iframe; the person agrees, the master key signs a web login, and the frame answers the app with a one-time code.
- `/o`: hands an offer link to the `coasys://link` handler of the Coasys app. It does nothing else.
- `/`: a plain landing page.

The site has no backend. It talks to the identity store, the platform's app registry and the executor, all over HTTP or WebSocket from the browser.

## Keys

1. **Device keys live only in executors** (the desktop app, the phone app, a host). This site does not make, keep or use a device key of its own.
2. **The master key lives only in the desktop app, the phone app and this site** (sealed in the browser: `src/masterVault.ts`). It signs key-log events and web sign-ins.

## What the frame does

1. The app posts `connect`. The frame checks `event.origin` against the registry (`GET {platform}/v1/connect/apps/{appId}`), and shows the app's name and its origin on every screen.
2. The frame shows the consent line (the registry's app name, the exact origin, what the app asks for) and one "Connect" button. It asks the signer only after the click.
   Where the browser has IntersectionObserver v2 (Chromium), the frame asks the signer only while no page covers it, and otherwise answers `denied`. A browser without it (Firefox, Safari) cannot tell, so the frame goes on there and the consent line says that it could not check.
3. The signer (`WebSigner` in `src/frame.ts`) signs a `client: web` login statement with the master key (the page's origin, the app id and the capabilities it asks for; the builders are in `src/session.ts`), takes it to the executor and returns the one-time code. The frame posts `connected` with the code to the app's exact origin, and the app redeems it with its PKCE verifier.
4. The app can renew (`renew`, signed by the signer) and sign out (`sign-out`).

The signer is not plugged in yet: until it is, every request is checked and shown, then answered `denied` with the reason `no-signer`.

## Layout

| Path                                           | What it is                                                                                   |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `src/frame.ts`                                 | The message handling of `/connect`: origin checks, consent, the `WebSigner` hand-off, renew. |
| `src/ui.ts`, `src/page.css`                    | The screens.                                                                                 |
| `src/masterVault.ts`                           | The sealed master key (WebCrypto-wrapped, IndexedDB).                                        |
| `src/wasm.ts`                                  | Starts `@coasys/identity-wasm` once. Every wire format and every check comes from it.        |
| `src/store.ts`                                 | The identity store's routes: read a key log, append events.                                  |
| `src/session.ts`, `src/registry.ts`            | The executor client and the web statement builders; the app registry client.                 |
| `headers.ts`                                   | The one source of `dist/_headers`.                                                           |
| `site-build.ts`                                | Build plugin: integrity hashes, `_headers`, the build manifest.                              |
| `config/<env>.json`, `config/endpoints.mjs`    | The values of each environment.                                                              |
| `scripts/check-live.ts`                        | Compares a live site with its build (used by the deploy).                                    |
| `e2e/`                                         | Playwright tests: the real frame, with HTTP servers for the registry and the embedding app.  |
| `/.github/workflows/identity-site-deploy.yaml` | The deploy (at the WE root).                                                                 |

## Build and test

From the WE root, `pnpm build`, `pnpm typecheck` and `pnpm test` include this site. Alone:

```sh
COASYS_ENV=staging COASYS_STORE_KEY=did:key:... pnpm --filter @we/identity-site build   # writes dist/
pnpm --filter @we/identity-site typecheck
pnpm --filter @we/identity-site test        # vitest: unit tests and the build checks
pnpm --filter @we/identity-site test:e2e    # builds dist-e2e and runs Playwright in Chromium, Firefox and WebKit
```

The frame's unit tests (`src/frame.test.ts`) run it over two fake windows with a fake signer; the browser tests (`e2e/frame.spec.ts`) load the built frame from the site and the embedding app from other origins.

`COASYS_ENV` is `production`, `staging` (default) or `e2e`. `COASYS_STORE_KEY` is the identity store's head key as a `did:key`; it is deployment data and is required except for `e2e`. The `build` script fills in a placeholder only when the variable is not set at all, so the workspace's `pnpm build` runs; that `dist/` is never deployed. The deploy workflow runs `vite build` itself and passes the real key, and a build with an empty key is refused.

For `e2e`, `COASYS_E2E_ENDPOINTS` (JSON, the fields below) is merged over `config/e2e.json`: the live Connect suite in `apps/we-web/e2e-live` builds the site for ports it picks at run time.

Each environment file holds one value for each of: `authDomain`, `platform`, `store`, `frameOrigins`, `pagesProject`, `pagesBranch`. `frameOrigins` is a reviewed list of the origins that may embed `/connect`; it becomes `frame-ancestors`.

The build writes `dist/_headers` and `dist/.well-known/identity-site-build.json` (commit, the versions of the identity portal and `@coasys/connect`, and the sha256 of every file). The same sources give the same files.

## Deploy

Push a tag `site-vX.Y.Z`. The workflow builds in a container pinned by digest, deploys the staging build to the Pages branch `staging`, compares the live staging site with the build (every file hash and every header), then does the same for production. If the production check fails, production returns to the deployment it replaced.

## Dependencies

`@coasys/identity-portal` supplies the theme (`workspace:*`). `@coasys/identity-wasm` and `@coasys/connect` are pinned in the root `pnpm.overrides` with `@coasys/ad4m`, and `scripts/bump-ad4m.mjs` moves the three together.
