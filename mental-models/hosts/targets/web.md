# Web

The web target (`@we/app-web`) runs WE in a browser tab. It connects through ad4m-connect to an executor on this computer or on a remote host, and it offers none of the optional platform parts. A **guest link** opens a guest session on a host without an account.

**Why:** A browser tab has no file system for accounts and does not start an executor, and ad4m-connect already decides which executor the tab talks to (`AccountHost` in `shared/platform/types.ts`). A guest link writes the same `localStorage` keys that every boot reads. So the target uses the guest connector only when no session is stored, and an agent with a session keeps that session and goes to the space's join gate (`src/index.tsx`).

**Parent:** [Targets](README.md)

<details><summary>How it works</summary>

1. `parseGuestParams()` reads a guest link from the URL. `hasStoredSession()` checks for a stored ad4m-connect session.
2. For a guest link without a stored session, it renders `PlatformProvider` with `createGuestConnector(hostUrl)` and `App`. Else `chooseHost` picks the browser's host, or the phone's host where the `DeviceKey` plugin is present ([Phone](phone.md)).
3. In a browser, the target calls `registerHostChromeReserve('ad4m-connect', {bottom: 54})`, because ad4m-connect draws its settings button in the bottom-right corner of the window.
4. For a guest link, `writeGuestBootTarget({spaceId, autoJoin})` tells `startBoot` which space to open. `autoJoin` is true only when no session is stored.
5. It renders `BaseBoot` with the chosen host and `webPlatform` ([Before a session](../boot/before-session.md)). The browser's connector is `ad4mConnector` ([Backend connector](../platform/backend-connector.md)).

A guest who wants an identity beyond the guest session is pointed to the desktop or phone app, the only place a lasting identity lives; the browser holds no device key. The guest's account is local to one host and cannot move into the app, so the text promises no move. The sign-out questions and Settings show the pointer, and the seed's `appDownloadUrl` (read as `weApp.session.appDownloadUrl`) is its link. Without it the pointer has no link.

</details>

<details><summary>Where in the code</summary>

- [src/index.tsx](../../../apps/we-web/src/index.tsx): the entry.
- [src/platform/](../../../apps/we-web/src/platform/): `webPlatform`, `ad4mConnector`, `createGuestConnector`, `parseGuestParams`, `hasStoredSession`, `randomUuidPolyfill`.
- [public/_redirects](../../../apps/we-web/public/_redirects): the single-page-app rule of the deployed site.
- [e2e/](../../../apps/we-web/e2e/): the journeys, which run against this target ([End-to-end tests](development/e2e.md)).

</details>
