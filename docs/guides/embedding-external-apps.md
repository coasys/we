# Embedding External Apps

WE can show another web app inside itself, in an iframe, and let it use the AD4M node WE is connected
to. This page covers what WE needs to know about the app, and what the app must do to connect safely.

It works in the web, Electron and Tauri hosts. They differ in one way: on the desktop the app opens its
own connection to the node, and on the web WE relays the app's traffic, because a browser may not let
the app's page reach a node on the local machine.

**Treat the connection as a credential.** The token WE hands over is WE's own. On the desktop, with the
node WE runs, that is the node's admin credential: whoever holds it can do anything there. Nothing
narrows it for your app: not the `capabilities` in the seed, and not the ones your app asks
ad4m-connect for. So WE answers only apps the deployment has listed, a deployment should list only apps
it trusts with everything, and your app must accept the token only from a WE it trusts.

## 1. List the app in the seed

Add the app to `apps` in the deployment's seed. There is a complete entry in
[Developer Setup](../getting-started/developer-setup.md#embedding-an-external-app), and the fields are
described in [The Seed System](../getting-started/seed-system.md#apps-required-may-be-empty).

WE compares the frame's origin with the address the seed gives. A page from any other origin, such as
one embedded in a post, gets no reply and no error. If your app hears nothing, check these first:

- The entry's `devServer` (development) or `webUrl` (production web build) is the address the app is
  really served from, including its port.
- The app is running in WE's own frame, not in a frame inside another page.

## 2. Connect with `@coasys/ad4m-connect`

Use the last published [`@coasys/ad4m-connect`](https://www.npmjs.com/package/@coasys/ad4m-connect). ad4m
no longer builds it: its successor, `@coasys/connect`, signs in with a key and has no embedded mode. The
messages below do not change, so the published version keeps working. It notices that it is in an
iframe, asks WE for the connection and handles both the desktop and web cases. Running on its own, the
same code shows its usual connect screen. Or answer the messages yourself (see below).

```ts
import { getAd4mClient } from '@coasys/ad4m-connect';

const client = await getAd4mClient({
  appInfo: {
    name: 'My App',
    description: 'What it does',
    url: window.location.origin,
  },
  capabilities: [{ with: { domain: '*', pointers: ['*'] }, can: ['*'] }],
  // The WE deployments allowed to embed this app.
  allowedOrigins: ['https://we.example.org', 'http://localhost:9080'],
});
```

`getAd4mConnect` takes the same options and also returns the connection object, for an app that wants to
follow its state.

Ask for the narrowest `capabilities` your app can work with when it runs on its own.

### `allowedOrigins`

This is the list of pages your app accepts a connection from. **Always set it.**

- On the web it is required. With no list, ad4m-connect refuses the connection, because the page around
  your app sees everything your app sends.
- On the desktop ad4m-connect accepts any parent page when the list is empty. Any site that frames your
  app could then give it a token and a node of its own, and your app would write the person's data
  there.

List exact origins, for the hosts you support:

| Host                     | Origin                                                                   |
| ------------------------ | ------------------------------------------------------------------------ |
| A WE web deployment      | Its own address, such as `https://we.example.org`                        |
| Electron, packaged       | `http://localhost:9080` (production; `9081` staging, `9082` development) |
| Web, in development      | `http://localhost:3000`                                                  |
| Electron, in development | `http://localhost:3002`                                                  |
| Tauri, in development    | `http://localhost:1420`                                                  |
| Tauri, packaged          | `tauri://localhost` (Linux and macOS)                                    |

The packaged Electron app's port is per universe, so a machine can run the production and staging apps and a
development copy at once; list each origin you embed in.

Leave the development origins out of a production build of your app. `http://localhost:*` is accepted as
a pattern for any port, and is for development only.

## The messages

You need this only if you cannot use ad4m-connect, or to debug a connection. WE's side is
`packages/app-shell/src/frameworks/solid/services/appBridge.ts`.

```
Your app (iframe)                      WE (parent page)
    | ---- REQUEST_AD4M_CONFIG ------------> |
    | <--- AD4M_CONFIG_ACK ----------------- |  at once
    | <--- AD4M_CONFIG --------------------- |  once somebody has signed in
```

The acknowledgement means that WE is there. The configuration can come much later, since the person may
still be signing in, so do not time out once you have the acknowledgement.

| Message                | Direction | Fields                                                             |
| ---------------------- | --------- | ------------------------------------------------------------------ |
| `REQUEST_AD4M_CONFIG`  | app to WE | none                                                               |
| `AD4M_CONFIG_ACK`      | WE to app | none                                                               |
| `AD4M_CONFIG`, desktop | WE to app | `port`, `token`, and `url` when the node is not on this machine    |
| `AD4M_CONFIG`, web     | WE to app | `token`, `proxy: true`                                             |
| `NAVIGATE_PERSPECTIVE` | WE to app | `communityId`: the space the person went to, so the app can follow |

With `proxy: true` there is no `port`. The app sends its traffic to WE as messages instead:

| Message                                       | Direction            | Fields                                                                                                     |
| --------------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------- |
| `AD4M_PROXY_WS_CONNECT`                       | app to WE            | none. WE opens the node's WebSocket for this frame                                                         |
| `AD4M_PROXY_WS_OPEN`, `AD4M_PROXY_WS_ERROR`   | WE to app            | none                                                                                                       |
| `AD4M_PROXY_WS_SEND`                          | app to WE            | `data`                                                                                                     |
| `AD4M_PROXY_WS_MESSAGE`                       | WE to app            | `data`                                                                                                     |
| `AD4M_PROXY_WS_CLOSE`, `AD4M_PROXY_WS_CLOSED` | app to WE, WE to app | `code`, `reason`                                                                                           |
| `AD4M_PROXY_HTTP_REQUEST`                     | app to WE            | `id`, `url`, `method`, `headers`, `body`. `url` must start with `http://proxy/`, which stands for the node |
| `AD4M_PROXY_HTTP_RESPONSE`                    | WE to app            | `id`, `status`, `statusText`, `body`                                                                       |
| `AD4M_PROXY_HTTP_ERROR`                       | WE to app            | `id`, `message`                                                                                            |

### If you write your own listener

Check who sent every message before you read it, and refuse anything else:

```ts
const ALLOWED_ORIGINS = ['https://we.example.org', 'http://localhost:9080'];

window.addEventListener('message', (event) => {
  // Only the page that embeds this app, and only if it is a WE we trust.
  if (event.source !== window.parent) return;
  if (!ALLOWED_ORIGINS.includes(event.origin)) return;
  if (event.data?.type !== 'AD4M_CONFIG') return;

  if (event.data.proxy) {
    connectThroughParent(event.data.token, event.origin);
  } else {
    const { port, token, url } = event.data;
    connectDirectly(url ?? `http://localhost:${port}`, token);
  }
});

// Carries nothing secret, and the parent's origin is not known yet, so '*' is safe here only.
window.parent.postMessage({ type: 'REQUEST_AD4M_CONFIG' }, '*');
```

`connectThroughParent` and `connectDirectly` are yours to write. Send every later message to
`event.origin`, never to `'*'`: proxied messages carry the person's data. Do not log the token.

## Try it

1. Start your app's dev server on the port the seed names.
2. Start WE with `pnpm dev:web` or `pnpm dev:electron`, and sign in.
3. Open your app from WE.

In the console of your app's frame, ad4m-connect logs that it is in embedded mode and then that it
received its configuration. If it logs an unauthorized origin, add WE's origin to `allowedOrigins`.
