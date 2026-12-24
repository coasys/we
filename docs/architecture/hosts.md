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

### Entering a host

There is no public list of hosts. A person joins a host with the invite link its operator gives them, and
keeps the hosts they know in their own Coasys ID record. The card has one field, "Address or invite link",
and an add button, and the button calls `addCloudDevice(text)`.

The link is `https://<identity site>/invite#host=<host origin>&secret=<secret>`: the host and the secret
both sit in the fragment, so neither reaches the identity site's server or logs. `inviteLink.ts`
(`shared/connect/`) writes and reads it, as inverses: `buildInviteLink` returns `''` for a loopback or
non-https host or site, and `parseInviteLink` returns `null` for a link in the old `?host=` form or one
missing the host or the secret. `addCloudDevice` reads a pasted link, and opens the step as
`{ kind: 'add-cloud-device', host: { kind: 'address', url: <host origin> }, invite: <secret> }`. Custody
hands `invite` to the host in `host.join` and skips its own invite screen; without `invite` the screen
stays as the fallback. A link that looks like one (path `/invite`) and cannot be read is refused in the
card ("That invite link isn't complete. Ask its operator for a new one.") and opens no step. `invite` is a
secret: the Electron window checks it is text, and the Tauri command passes the step through to custody. Text that is not a link is an address, as before: `parseHostAddress`
(`shared/connect/hostAddress.ts`) reads it, and refuses a host name longer than the 253 characters DNS
allows.

A link works only if key sign-in works at the host's address, and the executor allows that only at the origins
in its config key `public_origins` (normalised as `scheme://host[:port]` by ad4m's `normalise_origin`
in the executor's key sign-in code). So when the Hosting step verifies an address, it also has the executor list its
origin: `hostingServer.allowPublicOrigin`, called by `probeReachability` (`runtime/hosting.ts`) once the
probe passes, reads `public_origins`, adds the origin when it is missing (keeping the others) and writes it
through `setExecutorConfig`. `public_origins` replaces the executor's default audiences (`Audiences::new` in
ad4m's `key_login.rs`): with the list empty on a loopback-only listener (no TLS, `localhost` not false:
`Ad4mConfig::listens_on_network` is false) the executor accepts `http://127.0.0.1:<port>`,
`http://localhost:<port>` and `http://[::1]:<port>`, so the first write includes those three, or this app's own
local sign-in would stop working. The port is the one the app dialled the executor at
(`RuntimeAdminPort.apiPort`, from the connector's connection), never the config's `port`: the desktop hosts start the
executor with `--port`, which pins that entry, so the file's value is not what runs. TLS is
`multi_user_config.tls_config.enabled` and `localhost` is its own key, both read from `runtime.config`. On a
listener the network reaches nothing is added. When the default cannot be known (a flag pins `localhost` or
`multi_user_config`, or the port is not known) nothing is written: the status says to add the origin and this
computer's local address (`http://127.0.0.1:<port>`) to `public_origins` and restart. A list the file already holds is kept
and extended as before, with one exception: the desktop apps take the first free port from 12000 at each start
(`findFreePort` in Electron's `main.js`, `find_port` in Tauri's `lib.rs`), so loopback origins written on an earlier start
can name an old port. When the list holds loopback origins (`http:` on `127.0.0.1`, `localhost` or `[::1]`) and none is on
`apiPort`, all of them are replaced by the three on `apiPort` and the list is written again, even when the origin is
already listed. A list without loopback origins is the operator's choice and stays as it is. A write that answers `restartPending` (or an origin already
listed while the config still reports `restartPending`) restarts the executor through the existing
`hostingRestartServer`, which re-checks the address after, only when a person pressed Verify
(`allowOrigin(…, { restart: !background, current })`). `current` is false once the address is retyped
or a newer probe starts; `allowPublicOrigin` asks it after the config read and after the write, and then writes nothing more
and starts no restart. A background re-check writes the setting and says "Restart
Coasys so people can sign in at this address." without restarting. A refused key (set by a flag or an
environment variable) is said in the reachability status, with no restart; so is a failed write. Only a
local desktop executor is written to.

On the phone, custody does not add hosts (`addsHost: false`), so the Devices page says "To add a host, open
its invite link on this phone or on your computer."

A fixed notice row, "Coasys cloud — Coming soon — Hosting run by Coasys.", sits at the top of the
card. It is static schema in the template, not a host: it has no button and fills
nothing. It is the one deliberate fixed entry and goes when the Coasys platform offers its own host.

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
Remove for someone who left). **Create invite** takes the note and a number of days (1 to 30, a week by
default, checked in `hostStore.createInvite`), and shows the link to send (`newInviteLink`) with **Copy link**
(`copyInviteLink`); the link holds the code (`newInvite`), so the card shows the code only when there is no link. The link is built from the address the Hosting step
verified (`runtimeStore.hostingReachability`: verified; a private-network address counts) and the identity site the executor's
universe names (`OperatorHostPort.identitySite`, from `runtime.info().universe.identityServices`). Without a
verified public https address, while people can't sign in there yet (`hostingReachability.signInNote`, the sentence
`allowPublicOrigin` returned: a restart is due, or the origin could not be listed), or without a site, `newInviteLink` is empty and the card shows the code and
"To get an invite link, check your public address in Hosting." These calls go through the serving executor's client (`backendClient`), so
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
