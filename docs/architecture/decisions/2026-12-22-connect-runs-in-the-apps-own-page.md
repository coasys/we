# Connect runs in the web app's own page and origin

**Status:** Accepted — 2026-12-22.

**Decision.** The web app signs a person in with their browser key through `@coasys/connect`, in its own
page and origin (`dev.coasys.app`, `staging.coasys.app`, `coasys.app`). There is no frame, no separate
sign-in domain, no `postMessage` protocol, no consent screen and no app registry read. The page holds a
`ConnectSigner` (`apps/we-web/src/connect/signer.ts`): `connect` signs a `login` statement for the fixed
app id `coasys-app`, its capabilities and the PKCE challenge, for the device the person chose, and answers
`{ executor, code, did }`; `renew` signs a `renew` statement for the grant without asking the person. The
browser key is a non-extractable WebCrypto Ed25519 key (`extractable: false`) kept in the page origin's
IndexedDB, and the session token stays in the page's memory. So every page load signs in again: the key
remembers the device it last signed in to (`BrowserKey.device`) and signs in to it without asking while it
is still among the person's devices; the person picks a device only on the first sign-in, when that device
leaves the list, or after a sign-in to it fails. Before it uses a linked key, the page replays the
identity's log: a key the person removed on another device is dropped, and the page links a new one. Only `web` statements are signed, so the key can never act
as a native app. Each origin links its own browser key.

**Why.** The page that asks for the session and the page that holds the key are one, so there is nothing
between them to forge, frame or phish, and no second site to run and keep trusted. The executor still
binds the one-time code to the statement's origin with PKCE.

**Rejected.**

- _A Connect frame on a separate domain._ It needs a message protocol, a consent screen, a registry of apps
  and their origins, and a site to deploy, for an app that is the only one signing in.
- _Third-party web apps signing in through the same key._ Out of scope: they cannot be trusted with a key
  in their own origin without the frame this record removes.

**Revisit when.** A web app that is not WE needs to sign in with the person's key; then it needs its own
origin-bound key and link, or a trusted frame, decided on its own.
