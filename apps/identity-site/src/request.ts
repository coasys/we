import type { ConnectRequest } from '@coasys/connect';

/**
 * The request the page reads: `@coasys/connect`'s `ConnectRequest` and the app's optional `host` (the
 * executor the app runs on; absent, the person types one on the consent screen). The pinned
 * `@coasys/connect` has no `host` on its request yet; when it has, this is `ConnectRequest` alone.
 * The page reads only `app.appId` and `app.name` of the app, so it does not require the rest of
 * `ConnectApp` (`description`, `iconPath`) from the message.
 */
export type SiteRequest = ConnectRequest & { host?: string };
