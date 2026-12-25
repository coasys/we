# Host mode

**Host mode** is the state where this computer's node hosts other people: hosting turns the app into the host's pages and keeps them up. The `host` shell view holds them, and while `hostMode` is on only that view — or Settings over it — may be open. The narrow window's chat sheet is chrome outside the view stack, so it is closed on entry and kept closed.

**Why:** The person who runs the node is also a user of it. Routing every way back into the personal app through one effect — rather than removing launchers — means a deep link, the assistant or a stale control lands on the host view too.

**Parent:** [Chrome](README.md)

<details><summary>How it works</summary>

1. Whether the node hosts is read once per connection at start (`hostingReadEnabled` — a failed read is retried on a fast backoff, then once every 30 s until the node answers) and again by Settings and the host pages; `hostMode` is the settled answer for the connection that answered. Detection is bound to the connection, not the port object: a reset — the port leaving, or coming back as the same object — ends its reads, waits, claim and any write ownership the old phase held. While a Settings write owns the connection's state a detection answer waits for the write to settle and asks again; a write that outlived its connection owns nothing on the fresh one.
2. On the transition to hosting, `keepHostView` opens the host view on the dashboard, or on its Node page when the operator enabled hosting in Settings (`enabledFromSettings`) — setup continues there.
3. While hosting, the allowed views are `host` and `settings` (`HOST_MODE_VIEWS`). A closed view or any other view id puts `host` back, reopened where it was left — the open carries the path the view last reported ([Routing](routing.md)).
4. `AgentChatSheet` draws over whichever view is up and is not a view, so the same effect closes `chat.sheet` while hosting — one open on entry, or one opened during it.
5. Stop hosting (`/stop` in the host pages, asked first) calls `hostingSetEnabled(false)`; when hosting is off the host view closes and the personal app is back.
6. The host pages are data: `HostMode.schema.ts` draws the rail's pages (Dashboard, Users, Prices, Wallet, Node) from the hosting members ([Hosting](../../hosts/platform/hosting.md)).

</details>

<details><summary>Where in the code</summary>

- [hostModeView.ts](../../../packages/app-shell/src/shared/stores/runtime/hostModeView.ts): `keepHostView`, `HOST_MODE_VIEWS`.
- [hosting.ts](../../../packages/app-shell/src/shared/stores/runtime/hosting.ts): `hostMode`, `hostingReadEnabled`, `hostingSetEnabled`, `settledEnabled`, `enabledFromSettings`.
- [RuntimeStore.ts](../../../packages/app-shell/src/shared/stores/RuntimeStore.ts): the start read's per-port trigger, and the composition that hands `keepHostView` the shell and the chat store.
- [HostMode.schema.ts](../../../packages/templates/shell/src/HostMode.schema.ts): the host pages; `hostRailPages` in `@we/template-kit` is the rail's page list.
- [hostingPayout.ts](../../../packages/app-shell/src/shared/stores/runtime/hostingPayout.ts): the payout status poll while the host view is open.
- [docs/architecture/protected-pieces.md](../../../docs/architecture/protected-pieces.md): the host confirmations.

</details>
