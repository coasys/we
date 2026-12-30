# Hosting

**Hosting** is this computer's node working for other people: the executor keeps their perspectives and meters their calls. `HostingAdminPort` carries the node's side of it (the network join, prices, hosted users, reachability), `HostingLedgerPort` the wallet it is paid with, and `HostingPayoutPort` the node's automatic payout — a backend that hosts only for free omits the last two.

**Why:** Money and administration stay behind ports that only a connection administering its own node gets, so the same members (`weApp.runtime.hosting*`) drive Settings → Hosting and the host pages, and a backend that hosts differently swaps in behind them.

**Parent:** [Platform](README.md)

<details><summary>How it works</summary>

1. `canManageHosting` gates the surface: a desktop host whose connection holds the operator credential. `hostMode` turns hosting into the whole app ([Host mode](../../interface/chrome/host-mode.md)).
2. The wizard holds the setup path — index account, join the network, agent key, public address, prices — and `hostingSnapshot`, `hostingReachability` and `hostingServer` say where the node stands. Only a public URL the endpoint probe accepted is kept across restarts.
3. `hostingUsers`, `hostingRates` and `hostingFreeAccess` are the billing surface; `hostingSetUserFreeAccess` and `hostingSetUserCredits` write one row and re-read the list.
4. `hostingWalletView`, `hostingEarnings` and `hostingDashboard` are the wallet as read. Amounts are decimal strings in the ledger's unit; a reading that names another unit is shown in its own unit and never prepared as an amount in the ledger's. Their reads have three states (`balanceStatus`, `historyStatus`: idle, ok, failed): a page shows a spinner until the node answered, says "No balance yet" only on ok, and keeps the last known balance through a re-read. A wallet that never answered, as on a node just started, or whose last read failed is asked again on a bounded backoff (`HOSTING_WALLET_RETRY_MS`) before the 60 s poll takes over.
5. **Payout.** `hostingPayout` mirrors the node's config — address, enabled, daily schedule, keep/min/max amounts — and `hostingPayoutNow` pays out by hand. A new address is saved only with its last four typed back, and payouts stay paused until one by hand to it succeeds; a schedule save answers against the revision the editor opened at. The node's payout status is polled while the host view is open.
6. **Transfer.** Sending the wallet on by hand goes through a review and a typed SEND: `hostingReviewTransfer` resolves a hosted user's email to their wallet address and refuses what is no address; `hostingConfirmTransfer('SEND')` sends the reviewed amount to the reviewed recipient only (`hostingTransferRecipient` is that address).

</details>

<details><summary>Where in the code</summary>

- [hosting.ts](../../../packages/backend-system/shared/src/hosting.ts): `HostingAdminPort`, `HostingLedgerPort`, `HostingPayoutPort`, `HostingUser`, `HostingPayoutConfig`.
- [hosting.ts](../../../packages/app-shell/src/shared/stores/runtime/hosting.ts): `createHosting` — the `weApp.runtime.hosting*` members, the polls and the index session.
- [hostingPayout.ts](../../../packages/app-shell/src/shared/stores/runtime/hostingPayout.ts): `createHostingPayout` — the config mirror, the schedule editor's revision and the payout log.
- [hostingTransfer.ts](../../../packages/app-shell/src/shared/stores/runtime/hostingTransfer.ts): `reviewTransfer`, `describeTransfer`, `TRANSFER_CONFIRMATION`.
- [hostingDashboard.ts](../../../packages/app-shell/src/shared/stores/runtime/hostingDashboard.ts), [hostingUsersView.ts](../../../packages/app-shell/src/shared/stores/runtime/hostingUsersView.ts), [hostingEarnings.ts](../../../packages/app-shell/src/shared/stores/runtime/hostingEarnings.ts), [hostingWalletView.ts](../../../packages/app-shell/src/shared/stores/runtime/hostingWalletView.ts), [hostingRates.ts](../../../packages/app-shell/src/shared/stores/runtime/hostingRates.ts), [hostingLedgerFormat.ts](../../../packages/app-shell/src/shared/stores/runtime/hostingLedgerFormat.ts): the views the members are derived as.
- [hostingLedger.ts](../../../packages/backend-system/ad4m/src/hostingLedger.ts): the Unyt reading — `unytEntry`, `namedUnit`, `unknownUnit`; [hostingAdminAdapter.ts](../../../packages/backend-system/ad4m/src/hostingAdminAdapter.ts): the port's AD4M calls.
- [HostMode.schema.ts](../../../packages/templates/shell/src/HostMode.schema.ts) and [HostingSettings.schema.ts](../../../packages/templates/shell/src/HostingSettings.schema.ts): the pages that call the members.

</details>
