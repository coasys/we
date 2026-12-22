# Hosts: a cloud device, a tenant, an operator

A **host** is an executor that takes more than one person (AR-05). One identity meets a host in
three ways, and each has one owner.

| The person is             | What they do                                     | Owned by                                                                       |
| ------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------ |
| Adding a host as a device | Joins with an invite, confirms a match code      | The custody service (`ad4m-custody` in the ad4m repo, step `add-cloud-device`) |
| A tenant of a host        | Sees usage, exports, imports, leaves             | `hostStore`, over `HostPort.tenant(url)`                                       |
| The operator of a host    | Sets who may join, sends invites, removes people | `hostStore`, over `HostPort.operator`                                          |

## Adding a cloud device

The person asks in Settings > Devices. The identity store offers it when the custody service says it
can (`IdentityCapabilities.cloudDevice`: the desktop custody service does, a phone does not) and the
person holds the master key. `addCloudDevice(address?)` opens the identity window on the step:
`{ kind: 'coasys' }` without an address, `{ kind: 'address', url }` with one. The master key stays
on the person's devices; whether a copy may be held elsewhere is a product decision that may change, so no code or text here rules it out. The custody README ("Cloud devices and hosts") says what the service
does on the way.

### Picking a host from the index

The card lists the hosts of the hosting index (`coasys/adam-executor-index`), and only those: a host
the index does not list is not shown, Coasys cloud included, which appears when it lists itself.
It lists them so a person picks one instead of typing an address.
`deviceStore.hostDirectory` holds the list and `findHosts()` reads it, nothing before the person
presses "Find a host". It reads through `readHostDirectory` (`shared/connect/hostDirectory.ts`), the
reader the start screen uses, so the list has one reader and one order. The card marks no host as run by Coasys:
adam-executor-index serves no such field, and a host picks its own name. Each row (`address`,
`label`, `detail`) has
an Add button that calls `addCloudDevice(address)`. `hostDirectory.state` is `idle`, `loading`,
`listed` or `offline`. When the index does not answer the card says so in one line and offers Try
again; the address field and its button stay. When the index answers with no hosts, the card says
"No hosts are listed yet." (the start screen's words) and offers Try again. A row shows the host's
address under its name, wrapped and never cut. `parseHostAddress` refuses a host name longer than
the 253 characters DNS allows.

A fixed notice row, "Coasys cloud — Coming soon — Hosting run by Coasys.", sits at the top of the
picker in every state. It is static schema in the template, not a host: it has no button and fills
nothing. It is the one deliberate fixed entry and goes when the Coasys platform lists itself in the
index.

On the beta there is no Coasys cloud to reach, so the Settings card needs an address: its add button
is disabled while the trimmed address is empty. The "Look at a host" card (`CloudSettingsPages.ts`)
does the same with its View usage button. The empty-address path (`addCloudDevice('')` means
Coasys cloud, resolved by the executor's custody) stays in the store until the custody follow-up
removes it; only the UI stops sending it.

## Where Coasys cloud is

One value: `DEFAULT_CLOUD_URL` in `ad4m-custody/src/cloud.rs` (ad4m repo), replaced by `WE_COASYS_CLOUD_URL`.
The custody service puts it in its public state as `cloudUrl`, and `IdentityCustodyView.cloudUrl`
carries it to the app. Nothing in TypeScript holds the address, so a change of domain is one edit.

## The tenant session

`HostPort` is a neutral port (`@we/backend-shared`). `@we/backend-ad4m` implements it
(`hostPort.ts`) when the backend has a custody service.

- **One session client.** The tenant session reuses `deviceKeySession.ts` (challenge, login with key,
  renew five minutes before expiry, retry every 30 seconds). Only the signer differs: the local
  executor's `agent.signSessionStatement`, where a browser tab signs with the device key it holds.
  There is no second session client.
- **Lazy.** `tenant(url)` asks nothing. The first call opens the session, so the app never signs in
  to a host the person did not ask about. `usage` is read when the person presses View usage.
- **In memory.** The token lives in the backend port's closure. It is not in a store, a template
  expression or any storage. `close()` ends the session and stops renewing it. `hostStore` keeps one
  session at a time and closes it when the host or the backend changes.

## The held state

A host can hold a tenant. It then answers every call except reading, exporting, `usage` and `leave`
with `not-admitted`. `isNotAdmitted(error)` recognises that refusal, and `hostStore.held` turns true
from it or from `usage.state === 'held'`. The tenant view then says the host holds the account and
offers Export data and Leave only. Any other failure is worded as "Can't reach <host>. Try again."

## Leaving, exporting, importing

- **Leave** keeps the data on the host by default. "Delete my data on this host" destroys the
  tenant's data key at once and is worded as final. "Export my data first" is on by default and
  leaves only once the file is saved. A browser that only downloads the file cannot say it was saved,
  so with "Delete my data" the leave stops and asks to leave without exporting.
- **Export** saves the host's gzip file (`.json.gz`, signatures kept) with the save dialog. The file
  is not encrypted, and the screen says so.
- **Import** loads a file into new private spaces. Links that fail the signature check are written
  and counted, and the notice says how many. Joining the spaces the file names
  (`neighbourhoodUrls`) is not done yet, so the notice also says how many shared spaces came in as
  private copies.
- **A refusal** of the host shows in words (`hostFailure` in `hostRows.ts`, reading the code with
  `readHostRefusal`): over its size limit, another export or import running, too many requests, a file
  it cannot read. Only an error with no refusal reads "Can't reach <host>".
- The **Leave** confirmation names the host by the address this computer dialled (`usage.address`),
  beside the name the host gives itself. Removing a person and revoking an invite each ask first, and
  say what goes: the person's kept data, or the invite.

## The operator view

Where the executor that serves the page takes more than one person (`host.info().multiUser`), Settings > This
device shows Sign-ups (who may join, invites with a code shown until Done) and People (who is on the host,
Remove for someone who left). These calls go through the serving executor's client (`backendClient`), so
no tenant session is involved. That is this computer's own executor when it serves itself. When another
host serves this computer, the operator half still targets that serving host, never the local executor
(which only holds the key and signs, `identityClient`); and only where this computer operates it
(`administersNode`, the serving session's role is `operator`). A computer served as a tenant gets a host port
without an operator half, so it shows no operator controls. Import binds the file to the host shown when
Import was pressed: if the person looks at another host, or the store is disposed, while the file is chosen
or read, the file is dropped and nothing is sent. The operator members are `runtime-admin` and the tenant members `chrome-only`, so an
installed app never reaches them. A failed read keeps the controls and shows Try again (`refreshOperator`); a change that went
through but whose list refresh failed says so, and Try again reads without repeating the change. While the operator has never chosen who may join, `choiceNeeded` is true and the
view says so.

## Where it lives

| Piece                       | Path                                                                  |
| --------------------------- | --------------------------------------------------------------------- |
| Port types, `isNotAdmitted` | `packages/backend-system/shared/src/host.ts`                          |
| AD4M implementation         | `packages/backend-system/ad4m/src/hostPort.ts`, `deviceKeySession.ts` |
| Store                       | `packages/app-shell/src/shared/stores/HostStore.ts`                   |
| Wording of rows             | `packages/app-shell/src/shared/hostRows.ts`                           |
| Settings cards              | `packages/templates/shell/src/CloudSettingsPages.ts`                  |
| Custody step and address    | `ad4m-custody/src/cloud.rs` (ad4m repo)                               |
