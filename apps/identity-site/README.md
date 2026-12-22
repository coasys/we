# identity-site

The static site behind the Coasys identity domain. It serves these routes:

- `/connect`: the Connect page. An app opens it as a top-level popup (`window.opener`); the person agrees, the master key signs a web login, and the page answers the app with a one-time code. It is never framed.
- `/create`: makes a new identity: shows the 12 words once, asks for three of them back, checks the email, publishes the key log and seals the master key in this browser. **Phone only** (below).
- `/restore`: puts an existing identity's master key back in this browser from its 12 words. **Phone only.**
- `/o`: hands an offer link to the `coasys://link` handler of the Coasys app. It does nothing else.
- `/`: for a visitor, what Coasys ID is, on a computer and a phone. For a person whose sealed master key is in this browser, their own page (their ID and the apps), never the visitor's.
- `/how-it-works`: the longer explanation, with a chain the visitor can break.
- `/link` and `/d` belong to the link step of a computer (a separate piece of work). This site has no page, entry or route at either yet; the computer's first screen links to `/link`.

## Phone and computer

Identities are made on a phone. A computer creates and restores nothing:

- **A computer** (`/create`, `/restore`, and `/connect` when this browser holds no sealed key) shows "Open Coasys on your phone" with a QR code of the page's address (no query or fragment) and the address in words. Under it, "Already have an identity?" and a "Link this computer" action that goes to `/link`.
- **A phone** sees the pages as built. Sign-in in the phone's own browser (`/connect`) works as before.

The check is guidance only (`src/device.ts`, `looksLikePhone`): the browser's own mobile flag, else the user agent, else a touch Mac (an iPad), else a coarse pointer that cannot hover. It is not a security rule: a person can still reach the pages from a computer by changing what the browser reports, and nothing here relies on that being impossible. The QR code is drawn here (`src/qr.ts`, `qrcode-generator`, an SVG as a `data:` image).

**Development switch.** The `development` and `e2e` builds show create and restore on any device: open any page with `?coasys-any-device=1` (kept in `localStorage`; `?coasys-any-device=0` clears it). The `production` and `staging` builds do not contain the switch: its code and its name are removed at build time (`__DEV_SWITCH__` in `vite.config.ts`), and `tests/build.test.ts` checks that the name is in no file of those two builds and is in the other two.

The site has no backend. It talks to the identity store, the identity services (the email check) and the executor, all over HTTP or WebSocket from the browser.

## The visitor pages and the look

`index.html` and `how-it-works/index.html` hold all their text, so they can be read without a script. The scripts draw the rings (`src/look/strand.ts`), run the example log and the chain, and open the films in the page. `/` asks the browser for the sealed master key first and stays blank until it knows whose page to show (`src/site/home.ts`, `data-who` in `src/site/site.css`); without a script, or after 2 s, the visitor's page shows.

Every claim on these pages is checked against what is built. Three limits must stay in the text until they change: today's store can be offline or hold back the newest line; saving a key log is being built and restoring from the file is not; shutting out a lost device is not on this site yet.

`src/look/` is for every page:

| File         | What it is                                                                                                                                      |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `tokens.css` | Colours (dark and light, by the device's setting), the typeface and the shapes, under the names the identity window's rules read.               |
| `base.css`   | Type, the header with the logo, `btn`, `txt`, `pill`, `paper` (the 12 words) and `strand` (the key log).                                        |
| `strand.ts`  | Draws a key log from an `<ol class="strand">`; `ring` draws one ring.                                                                           |
| `fonts/`     | Bricolage Grotesque (latin, variable) with its licence, the SIL Open Font License 1.1. The build ships the licence, and the footer links to it. |

**To give a flow page this look:** import `./look/tokens.css` as its last stylesheet, after `@coasys/identity-portal/style` and `./page.css`. The window's rules then draw it in these colours, type and shapes; nothing else has to change. For the header, copy the `<header class="wrap head">` of `index.html` and the two `<link rel="icon">` / `apple-touch-icon` lines, and import `./look/base.css` before `./page.css`: `base.css` sets `h1`, `p` and `main` too, so compare the screens when you do.

The films (`src/site/media/`, H.264, 1280x720 and 720x1280, no sound) have their captions in the picture and as WebVTT. The page never loads a film before the person opens it.

## Keys

1. **Device keys live only in executors** (the desktop app, the phone app, a host). This site does not make, keep or use a device key of its own.
2. **The master key lives on the person's own devices:** the desktop app, the phone app and this site. Whether a copy may be held anywhere else is a product decision that may change, so no code or text here rules it out. Here it is sealed in the browser (`src/masterVault.ts`) as the derived `{index, secret}` only, never the 16-byte entropy. The words are shown once, at creation; a restore asks for them again. It signs key-log events and web sign-ins.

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

| Path                                                               | What it is                                                                                                      |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `src/frame.ts`                                                     | The message handling of `/connect` (and its redirect form): origin checks, consent, the signer hand-off, renew. |
| `src/connect.ts`, `src/create.ts`, `src/restore.ts`, `src/home.ts` | The entry of each page.                                                                                         |
| `src/how.ts`, `src/site/`                                          | The visitor pages' script, layout, films and drawings; `chain.ts` is the example chain.                         |
| `src/look/`                                                        | The look: tokens, base parts, the font, the strand.                                                             |
| `src/device.ts`, `src/gate.ts`                                     | The phone check and the development switch; the guard that shows the computer's first screen.                   |
| `src/screens/computer.ts`, `src/qr.ts`                             | The computer's first screen and its QR code.                                                                    |
| `src/screens/`                                                     | The `/create` and `/restore` flows and their form helpers.                                                      |
| `src/webSigner.ts`, `src/hostJoin.ts`                              | The master-key signer, and the first-time device add on a host.                                                 |
| `src/request.ts`                                                   | `SiteRequest`: the popup's request, from `@coasys/connect`, plus the `host` field it does not declare yet.      |
| `src/ui.ts`, `src/page.css`                                        | The screens.                                                                                                    |
| `src/masterVault.ts`                                               | The sealed master key (WebCrypto-wrapped, IndexedDB).                                                           |
| `src/wasm.ts`                                                      | Starts `@coasys/identity-wasm` once. Every wire format and every check comes from it.                           |
| `src/store.ts`                                                     | The identity store's routes: read a key log, append events, offers.                                             |
| `src/session.ts`, `src/registry.ts`                                | The executor client and the web statement builders; the static list of apps.                                    |
| `headers.ts`                                                       | The one source of `dist/_headers` and `dist/nginx-headers.conf`.                                                |
| `site-build.ts`                                                    | Build plugin: integrity hashes, `_headers`, `nginx-headers.conf`, the build manifest.                           |
| `config/<env>.json`, `config/endpoints.mjs`                        | The values of each environment.                                                                                 |
| `scripts/check-live.ts`                                            | Compares a live site with its build (used by the deploy).                                                       |
| `e2e/`                                                             | Playwright tests: the real pages, with an HTTP server for the embedding app.                                    |
| `/.github/workflows/identity-site-deploy.yaml`                     | The deploy (at the WE root).                                                                                    |

## Build and test

A fresh checkout cannot build the site after `pnpm install` alone: the packages it imports, such as `@we/themes`, have no `dist` yet. Build them first, then the site:

```sh
pnpm --filter "@we/identity-site^..." build   # what the site depends on
COASYS_STORE_KEY=did:key:... pnpm --filter @we/identity-site build
```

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

`@coasys/identity-portal` supplies the theme and the screens' look (`workspace:*`; each page imports `@coasys/identity-portal/style` before `src/page.css`). The popup's message types come from `@coasys/connect`; the pinned version's `ConnectRequest` has no `host` field, which the page reads, so `src/request.ts` adds it until `@coasys/connect` declares it. `qrcode-generator` draws the QR code. `@coasys/identity-wasm` and `@coasys/connect` are pinned in the root `pnpm.overrides` with `@coasys/ad4m`, and `scripts/bump-ad4m.mjs` moves the three together. The pages call the master-key functions of the wasm (`newMaster`, `createLog`, `currentMaster`, `signWebLogin`, the device-add functions): the pin must be a build that exports them.
