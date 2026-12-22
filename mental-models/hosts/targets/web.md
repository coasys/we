# Web

The web target (`@we/app-web`) runs WE in a browser tab. It signs in to a host by its address with an email and a password, or, where the build has an identity store, with this browser's own key through `@coasys/connect` running in the page, and it offers none of the optional platform parts. A **guest link** opens a guest session on a host without an account.

**Why:** A browser tab has no file system for accounts and does not start an executor, so the tab reaches an executor only through a host the person chose (`BaseHost` in `shared/platform/baseHost.ts`). A guest link writes the same `localStorage` keys that every boot reads. So the target uses the guest connector only when no session is stored and the browser is not linked through Connect, and an agent with either keeps their own identity and goes to the space's join gate (`src/index.tsx`).

**Parent:** [Targets](README.md)

<details><summary>How it works</summary>

1. `parseGuestParams()` reads a guest link from the URL. `hasStoredSession()` checks for a stored session, and `isLinkedBrowser()` (`src/connect/linkedBrowser.ts`) checks whether this browser holds a linked key. It reads only the vault: the sign-in checks the log.
2. For a guest link without either, it renders `PlatformProvider` with `createGuestConnector(hostUrl)` and `App`. Else `chooseHost` picks the browser's host, or the phone's host where the `DeviceKey` plugin is present ([Phone](phone.md)).
3. Connect (`src/connect/`) runs in this page and origin, with no frame: the browser key is a non-extractable WebCrypto key kept in the page origin's IndexedDB, the session token stays in the page's memory, and the person links the browser once by scanning a code on a device that holds the identity. `connectConfig()` reads the identity store from the build (`VITE_COASYS_STORE`, `VITE_COASYS_STORE_KEY`); a build without them offers no Connect row.
4. For a guest link, `writeGuestBootTarget({spaceId, autoJoin})` tells `startBoot` which space to open. `autoJoin` is true only when no session is stored and the browser is not linked.
5. It renders `BaseBoot` with the chosen host and `webPlatform` ([Before a session](../boot/before-session.md)). The browser's connectors are `createHostedConnector` (a host by address) and `createConnectConnector` (this browser's key; `getAd4mConnect` with the `ConnectSigner` of `src/connect/signer.ts`) ([Backend connector](../platform/backend-connector.md)).

</details>

<details><summary>Where in the code</summary>

- [src/index.tsx](../../../apps/we-web/src/index.tsx): the entry.
- [src/platform/](../../../apps/we-web/src/platform/): `webPlatform`, `createHostedConnector`, `createGuestConnector`, `parseGuestParams`, `hasStoredSession`, `randomUuidPolyfill`.
- [src/connect/](../../../apps/we-web/src/connect/): Connect in the page: `signer.ts` (the `ConnectSigner`), `connectConnector.ts`, `browserKey.ts`, `link.ts`, `record.ts`, `linkedBrowser.ts`, `session.ts`, `store.ts`, `prompts.ts`, `config.ts`.
- [public/_redirects](../../../apps/we-web/public/_redirects): the single-page-app rule of the deployed site.
- [e2e/](../../../apps/we-web/e2e/): the journeys, which run against this target ([End-to-end tests](development/e2e.md)).

</details>
