# identity-site

The static site behind the Coasys identity domain. It serves these routes:

- `/connect`: the Connect page. An app opens it as a top-level popup (`window.opener`); the person agrees, the master key signs a web login, and the page answers the app with a one-time code. It is never framed.
- `/create`: makes a new identity: shows the 12 words once, asks for three of them back, checks the email, publishes the key log and seals the master key in this browser. **Phone only** (below).
- `/restore`: puts an existing identity's master key back in this browser from its 12 words. **Phone only.**
- `/link`: on a computer, links this browser to the person's identity with a QR code.
- `/d`: on the phone, scans that code and approves the link. The code's own address.
- `/browsers`: on the phone, "Your devices": the person's hosts and browsers by name, with Remove, and the address of each host.
- `/o`: hands an offer link to the `coasys://link` handler of the Coasys app. It does nothing else.
- `/`: for a visitor, what Coasys ID is, on a computer and a phone. For a person whose identity this browser holds a key of (the sealed master key, or a linked browser's own), their own page (their ID and the apps), never the visitor's.
- `/how-it-works`: the longer explanation, with a chain the visitor can break.

## Phone and computer

Identities are made on a phone. A computer creates and restores nothing:

- **A computer** (`/create`, `/restore`, and `/connect` when this browser holds neither the master key nor a key of its own) shows "Open Coasys on your phone" with a QR code of the page's address (no query or fragment) and the address in words. Under it, "Already have an identity?" and a "Link this computer" action that goes to `/link`.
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

1. **A device key lives in an executor or in a linked browser.** An executor is the desktop app, the phone app or a host. A linked browser has a key of its own on this origin (`src/browserKey.ts`): a WebCrypto key that cannot be exported. The page with the master key has one too, only to read the private record (below). An app's page never gets one.
2. **The master key lives on the person's own devices:** the desktop app, the phone app and this site. Whether a copy may be held anywhere else is a product decision that may change, so no code or text here rules it out. Here it is sealed in the browser (`src/masterVault.ts`) as the derived `{index, secret}` only, never the 16-byte entropy. The words are shown once, at creation; a restore asks for them again. It signs key-log events and web sign-ins.

## Linking a computer (`/link`, `/d`, `/browsers`)

A computer without the master key gets a key of its own from the phone that holds it:

1. `/link` on the computer makes a key and shows its device link as a QR code, good for 5 minutes.
2. `/d` on the phone warns that this signs in another computer, scans the code with the camera and sends an offer that only that key can take. The phone's own camera app opens the same page with the link in the fragment; the page takes it out of the address, shows the same warning and waits for Continue.
3. The computer shows which identity it would join. After the person's yes it claims the offer and shows a match code.
4. The person types that code on the phone: one try, within 3 minutes. The master key then signs the `add`. A wrong code, a late one or Cancel deletes the offer.
5. The computer replays the key log, finds its key there and saves it.

The QR code commits to a value that only the claim reveals, and the match code covers it, so nobody who swaps the QR code can search for an offer that gives the same code (`src/linkCode.ts`). The code also says that a browser shows it: the phone's page refuses the code of an app (`NotABrowser`), and the computer refuses the offer of an app's key (`NotABrowserOffer`).

From then on `/connect` on the computer signs web sign-ins with that key. It ends when the phone removes it (`/browsers`, a `revoke` in the key log) or when the person presses Unlink on `/link`. The key only signs in on web pages: it is marked as a browser's in the key log, and a host takes no app sign-in from it.

**Hosts.** A linked computer signs in only to a host that already knows the person, because a new host needs an `add` by the master key: the page then says to sign in there on the phone first. It learns the person's hosts from the private record.

**How long a link lasts.** Until the phone removes it, or the person unlinks that computer. There is no time limit. Unlink erases the key on the computer only: its entry in the key log stays until the phone removes it.

The way in is "Link this computer" on the computer's first screen, and "Link a computer" on `/` of a phone that holds an identity.

## The person's hosts (the private record)

The key log says which keys an identity has, but not what they are called or where they are. That is in the private record: a list sealed to the identity's device keys, which the store keeps and cannot open (`SiteRecord` of `@coasys/identity-wasm`).

- **Who writes:** only the page with the master key (`PhoneRecord` in `src/record.ts`). It has a device key of its own, because the record is sealed to device keys. `/create` makes that key and the record. `/restore` opens the record with the words and seals it to the new browser.
- **Who reads:** that page, and every linked browser (`readAsLinked`).
- **What is saved when:** a host's name (`host.info`) and address, right after its key is in the log; a browser's name, when it is linked. A removal seals the record again without the removed key.
- **When a save fails:** nothing else fails with it. The name waits in IndexedDB (`pending`), and the next `/connect`, `/d` or `/browsers` finishes it. `sync()` is that one step: own key, waiting names, a new seal when the log's keys changed. A write that another device overtook is read and written again.
- **What the page keeps:** `marks`, so that an older record or key log than the one it saw is refused, and the public recovery key of the words.

**The sign-in window.** When the app names a host, that host is used. Otherwise `/connect` shows the person's hosts, the last one used in this browser first (`src/usedHosts.ts`), and "Use another address". An empty list says what to do next: on the phone, enter an address; on a computer, use the phone.

**Hosts from before the record.** They have a key in the log and no name. If exactly one is without a name, the next sign-in to it from the phone names it. Nothing at a host says which key of the log is its own, so with several the person enters each address on `/browsers`.

**A record without the words' key.** An identity that was made before the record has no recovery key in it until the person enters the 12 words once more on `/restore`. Until then a lost phone loses the list, and `/browsers` says so.

## A new identity (`/create`, `src/screens/create.ts`)

Words, then three of them back, then an email check (`POST {identityServices}/api/vouch/email/start` and `/verify`, which answer a token), then the key log is published with the token (`vouch`, with event #0), then the master key is sealed. A failed publish leaves nothing sealed, and the page offers to try again. The private record comes last and may fail: the identity stands without it. `/restore` (`src/screens/restore.ts`) turns the words into the identity, reads its key log from the store, checks that the words are the current master and seals it.

## What `/connect` does

1. The app opens `/connect`, the page posts `{type: 'ready'}`, and the app posts `connect` (`app`, `origin`, `capabilities`, `state`, `codeChallenge`). The page checks `event.origin` against this build's list of apps (`apps` in `config/<env>.json`, origin to name) and shows the listed name and the exact origin on every screen.
2. The page shows the consent line (the listed name, the origin, what the app asks for) and one "Connect" button, with the person's hosts to pick from when the app names none (above). It asks the signer only after the click.
   Where the browser has IntersectionObserver v2 (Chromium), the page asks the signer only while no page covers it, and otherwise answers `denied`. A browser without it (Firefox, Safari) cannot tell, so the page goes on there and the consent line says that it could not check.
3. The signer (`masterSigner` in `src/webSigner.ts`, or `browserSigner` in `src/browserSigner.ts` on a linked browser) signs a `client: web` login statement with its key (`signWebLogin`, or `statementBytes` and the browser's own signature: the page's origin, the app id and the capabilities; the builders are in `src/session.ts`), takes it to the host and returns the one-time code. The page posts `connected` (or `denied`, with a reason) to the app's exact origin, and the app redeems the code with its PKCE verifier.
   - **First time on a host**: the host answers `not-known`. With the master key, the site then adds a device key the host makes (`src/hostJoin.ts`: `host.info`, `host.join`, `host.joinStatus`; `openNodeOffer`, `checkClaim`, `signAdd`, and an append to the store with a `signStoreRequest` header), and signs in again.
4. A renewal (`renew`) arrives in a freshly opened popup: the page holds no state of it and signs from the sealed master key or the linked browser's key. This needs no click, so a browser may block the popup that carries it; the app's library handles that.
5. If the browser blocked the popup, the app sends the person to `/connect?appId&name&description&origin&capabilities&state&codeChallenge&return=` top level instead. The page answers the same way and goes back to `return` with `#coasys-connect=<JSON of the connected or denied message>`. `return` must be on the origin the build lists for the app, and the request's `origin` must be it.

There is no sign-out message: the page keeps no session.

## Layout

| Path                                                                                                                                      | What it is                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `src/frame.ts`                                                                                                                            | The message handling of `/connect` (and its redirect form): origin checks, consent, the signer hand-off, renew. |
| `src/connect.ts`, `src/create.ts`, `src/restore.ts`, `src/home.ts`, `src/linkPage.ts`, `src/approvePage.ts` (`/d`), `src/browsersPage.ts` | The entry of each page.                                                                                         |
| `src/device.ts`, `src/gate.ts`                                                                                                            | The phone check and the development switch; the guard that shows the computer's first screen.                   |
| `src/screens/computer.ts`, `src/qr.ts`                                                                                                    | The computer's first screen and its QR code.                                                                    |
| `src/screens/`                                                                                                                            | The flows of the other pages and their form helpers.                                                            |
| `src/webSigner.ts`, `src/hostJoin.ts`                                                                                                     | The master-key signer, and the first-time device add on a host.                                                 |
| `src/browserKey.ts`, `src/browserSigner.ts`                                                                                               | A linked browser's key and its state, and the signer that uses it.                                              |
| `src/link.ts`, `src/approveLink.ts`, `src/browsers.ts`                                                                                    | The computer's side of a link, the phone's side, and the list with Remove.                                      |
| `src/record.ts`, `src/slot.ts`                                                                                                            | The private record: the phone's reads and writes, a linked browser's read, and what is kept in between.         |
| `src/hosts.ts`, `src/usedHosts.ts`                                                                                                        | The list the sign-in window offers, saving a host after a sign-in, and the order of use.                        |
| `src/linkCode.ts`                                                                                                                         | The device string and the match code of one QR code.                                                            |
| `src/camera.ts`                                                                                                                           | Reading a QR code from the camera.                                                                              |
| `src/request.ts`                                                                                                                          | `SiteRequest`: the popup's request, from `@coasys/connect`, plus the `host` field it does not declare yet.      |
| `src/ui.ts`, `src/page.css`                                                                                                               | The screens.                                                                                                    |
| `src/masterVault.ts`                                                                                                                      | The sealed master key (WebCrypto-wrapped, IndexedDB).                                                           |
| `src/wasm.ts`                                                                                                                             | Starts `@coasys/identity-wasm` once. Every wire format and every check comes from it.                           |
| `src/store.ts`                                                                                                                            | The identity store's routes: read a key log, append events, offers.                                             |
| `src/session.ts`, `src/registry.ts`                                                                                                       | The executor client and the web statement builders; the static list of apps.                                    |
| `headers.ts`                                                                                                                              | The one source of `dist/_headers` and `dist/nginx-headers.conf`.                                                |
| `site-build.ts`                                                                                                                           | Build plugin: integrity hashes, `_headers`, `nginx-headers.conf`, the build manifest.                           |
| `config/<env>.json`, `config/endpoints.mjs`                                                                                               | The values of each environment.                                                                                 |
| `scripts/check-live.ts`                                                                                                                   | Compares a live site with its build (used by the deploy).                                                       |
| `e2e/`                                                                                                                                    | Playwright tests: the real pages, with an HTTP server for the embedding app.                                    |
| `/.github/workflows/identity-site-deploy.yaml`                                                                                            | The deploy (at the WE root).                                                                                    |
| `src/how.ts`, `src/site/`                                                                                                                 | The visitor pages' script, layout, films and drawings; `chain.ts` is the example chain.                         |
| `src/look/`                                                                                                                               | The look: tokens, base parts, the font, the strand.                                                             |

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

The unit tests of `/connect` (`src/frame.test.ts`) run it over two fake windows with a fake signer; the `/create` and `/restore` tests (`src/screens/screens.test.ts`) run the real wasm over a fake store; the browser tests (`e2e/frame.spec.ts`) load the built pages from the site and the embedding app from another origin. `e2e/link.spec.ts` links a computer from a phone against a real identity store and host, and `e2e/hosts.spec.ts` follows the list of hosts from a new identity to a removed computer: set `AD4M_IDENTITY_STORE` and `AD4M_EXECUTOR` to the binaries of an ad4m build, or they are skipped.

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

`@coasys/identity-portal` supplies the theme and the screens' look (`workspace:*`; each page imports `@coasys/identity-portal/style` before `src/page.css`). The popup's message types come from `@coasys/connect`; the pinned version's `ConnectRequest` has no `host` field, which the page reads, so `src/request.ts` adds it until `@coasys/connect` declares it. `qrcode-generator` draws QR codes and `qr` (MIT or Apache-2.0, no dependencies, exact version) reads them from the camera: iOS Safari has no `BarcodeDetector`. `@coasys/identity-wasm` and `@coasys/connect` are pinned in the root `pnpm.overrides` with `@coasys/ad4m`, and `scripts/bump-ad4m.mjs` moves the three together. The pages call the master-key and browser-link functions of the wasm (`newMaster`, `createLog`, `currentMaster`, `signWebLogin`, the device-add functions, `BrowserLink`, `CodeChain`, `signRevoke`, `SiteRecord`, `OwnKeyLink`): the pin must be a build that exports them.
