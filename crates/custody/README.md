# we-custody: the desktop apps' master-key custody

The person's master key never rests in the executor or in a web view. Both desktop apps keep it
here: the Tauri app links this crate into its main process, and the Electron app runs it as the
`we-custody` sidecar beside the executor. One implementation of everything that matters — the vault,
the flows, reading the identity store from the executor — for both shells.

`DesktopVault` keeps master keys over the macOS keychain, or sealed under a passphrase (Argon2id,
XChaCha20-Poly1305) in the Linux Secret Service, or in `<data dir>/coasys/custody/<scid>.bin`
(mode 0600) — on Linux where there is no Secret Service (`$XDG_DATA_HOME`), and on macOS where the
build lacks the `keychain-access-groups` entitlement (`~/Library/Application Support`), which the
data-protection keychain requires: an unsigned or ad-hoc-signed build, as a dev build is (the app
writes and deletes a test item once at start: only a write shows the missing entitlement, a read
finds nothing; then a file holds a new key behind a passphrase). The place is
decided per identity, not for the whole app: the folder (`host::custody_dir`) is shared by every
account and both desktop apps on the computer, so each key is used wherever it already rests — a
`<scid>.bin` stays in the file, opened with its passphrase, while another identity's key in the
keychain beside it asks for none — and only a new key goes to the keychain or the Secret Service
when this build can use one. Nothing moves on its own; a key kept on both sides, or a store that
cannot say whether it holds one, is refused rather than guessed at.

The folder is shared; the macOS keychain is not, in practice. A key in the data-protection keychain
is readable only by a build signed with the same `keychain-access-groups` entitlement. The Electron
sidecar carries none, so it reads only the sealed files: a key a signed Tauri build put in the
keychain is not usable from the Electron app, and the identity it belongs to cannot be changed
there. A key in a sealed file opens from either app with its passphrase. On Linux both apps reach
the same Secret Service.

Beside each executor's device key the store keeps this computer's **custody enc key**: an X25519 key
made at random by the first identity step the person starts on that executor, and never derived from
the words, the master key or the device key. It goes in the keychain or the Secret Service as
`coasys.custody.enc/<device key>`, or in the same folder as `<device key>.enc` (mode 0600), wherever
a new master key would go. It asks for no unlock: the main window's state reads the record on every
call, and only looks the key up. With none kept yet, that read opens the record only where the
executor's own wallet can, and reports no master key waiting. A link that may keep the master key lists it in the key log, so the device holding the master
key seals the master key and wraps the record key to it. The crate opens both here
(`CustodyEncKey`, through the identity client's `WithEncKey`), and the executor only passes the
sealed text on (`identity.inboxSealed`). A key lost from the store cannot be made again; the log
then lists one this computer does not have, and `publicState` says `encMismatch`: revoke this
computer from a device that holds the master key, and link it again.

**What the enc key guards, and what it does not.** It keeps a master key in transit out of the
executor's reach: the executor, and anyone who reads its RPC, sees only sealed text. It does not
guard against another process running as the same OS user. In the folder store the key is raw
bytes in a 0600 file, and an unlocked Secret Service collection gives it to any client in the
user's session. Such a process (the executor itself, and the language code it runs, included) can
read the key and open a master key sealed to this computer while one waits in the inbox, and the
record key wrapped to it. The macOS keychain narrows this to builds with the same
`keychain-access-groups` entitlement. A master key at rest is guarded apart from the enc key: by
the keychain's unlock, or by the passphrase of its sealed file. Holding the enc key behind an
unlock too would close the gap, but the main window's state reads it on every call (above).

The crate runs the identity client's flows — make the identity, add a device, unlink one, revoke
one — and reaches the executor only over its RPC with the custody credential. It is its own crate so
nothing of it links the executor; `tests/boundary.rs` keeps it so. No Windows: the desktop apps
start there without identity.

An **unlink** retires a device: it signs nothing new, and what it signed before stays valid. A
**revoke** is for one lost or stolen, and takes the time the person no longer trusts it from
(`since`, ms, asked on the confirm screen; none is the revoke's own time). The store refuses a
`since` in the future or before the device was added, and the confirm screen says so. A revoke may
follow an unlink. The master key signs both, so this computer cannot change its own key; the key
unlinking itself needs the device key, which custody does not hold. A revoke asked by another
device's `confirm-revoke` request carries no `since`.

Only the **identity window** runs a flow. Its front end is shared too (`packages/identity-window`);
each app opens it, gates its calls to that window, and answers the main window with how a step
ended — never a screen. See each app's `DEVELOPMENT.md`.

## The sidecar

`we-custody --executor-port <port> [--custody-dir <dir>]`. It reaches the executor with the
**custody credential** — the one the executor's `--custody-channel` admits, distinct from the admin
credential the app's window gets — and reads it from the **first line of its stdin**, before any
request. Never an argument (`ps` shows arguments to every user) and never the environment (a process's
`/proc/<pid>/environ` is readable through the executor by whoever holds the admin credential): the
sidecar refuses to start with `AD4M_CUSTODY_CREDENTIAL` or `AD4M_CUSTODY_CREDENTIAL_FILE` set, or
without a non-blank first line ending in a newline (exit 2). The executor takes the same credential
the same way: started with `--custody-channel`, it reads the first line of its own stdin and exits 78
if either variable is set. It takes no identity store setting: it asks the executor which store it
uses, as below. After the credential line it speaks lines of JSON on stdin and stdout
(`src/sidecar.rs`):

```text
→ {"id": 1, "method": "start", "params": {"step": {"kind": "create"}}}
← {"id": 1, "result": {"screen": {"screen": "show-words", "words": […]}, "outcome": null}}
```

| Method           | Params    | Result                                        |
| ---------------- | --------- | --------------------------------------------- |
| `publicState`    |           | `CustodyPublic`                               |
| `forgetUnlinked` |           | `null` ("Unlinking this computer", below)     |
| `start`          | `{step}`  | `{screen, outcome}` — the step's first screen |
| `step`           | `{input}` | `{screen, outcome}` — the next screen         |
| `cancel`         |           | `null`, or `{screen, outcome}` (below)        |

**`publicState` only reads.** It publishes nothing, sends nothing, takes nothing from the inbox,
unlocks no master key and makes no key or secret-store item. Whatever changes something is a step
the person starts, or `forgetUnlinked`.

It makes one write on purpose: reading the private record raises that record's high-water mark
(`record-seen.json`, "Marks and kept publishes" below) to what was served. The mark is what refuses
an older record served back later, and a read that did not note what it accepted would leave every
record seen only on screen open to that rollback.

`cancel` answers `null` once the open step is ended and wiped, and the host may close the window.
Cancelling a shown code ends it on the executor (`identity.endPrepared`): its ticket read stops,
and every claim of it is cancelled, including one whose event has not reached custody yet. A cancel
that cannot finish answers `{screen, outcome}` instead, and the host shows that screen and keeps the
window open. That happens when the executor did not answer in 10 seconds, when it refused the call
or gave an unknown answer before custody saw a claim, or when this computer had already joined.
When the executor refuses or gives an unknown answer after custody saw a claim, custody cancels that
claim with `identity.cancelJoin`: the executor stops reading the code after its first claim, so a confirmed
cancel answers `null`, and an unconfirmed one answers the screen.

`outcome` is `done`, `failed` or `null` until a screen ends the step. Failures are
`{"id", "error": "<sentence>"}`, and a line that is not a request is answered with `"id": null`. No
error repeats what a request carried. Answers come as they are ready, not in order: a `wait-claim`
step can wait for minutes while `cancel` and `publicState` are answered. When stdin closes the open
step is cancelled and the process exits 0, so it never outlives its host; a bad configuration exits 2.
Log lines go to stderr and carry no secret.

**What is wiped, and what is not.** The master key, the seed and the words are held in `Secret`s and
`Zeroizing` buffers inside this crate, wiped when the step that made them ends. A word or a passphrase
the person types is copied before it gets here — by the window, the host's IPC, the JSON line and
serde — and those copies are not this crate's to wipe; it moves each into a `Secret` on arrival, so it
keeps no copy of its own past the step.

## The identity store

**The network names its identity store, not WE.** The executor's bootstrap seed carries
`identityStore: { url, keys }` — the store's URL and the keys that sign its heads — and the
executor uses that store unless it is given another. WE holds no store URL or key of its own; the
mainnet seed names `https://store.ad4m.dev` and its key, so an ordinary build makes, links and
revokes identities with no configuration. An account set up before seeds carried `identityStore`
keeps its old `mainnet_seed.seed` (both apps run `init` only when there is none); the executor
reads a seed without the field as its compiled-in network's store, so that account needs nothing
either.

A build on another store passes it to the executor as two settings, named as the executor's own CLI
names them: `AD4M_IDENTITY_STORE_URL` (where the store is) and `AD4M_IDENTITY_STORE_KEYS` (its
signing keys, comma-separated multikeys — the executor accepts a head from the store only when one
of these signed it). Given, they win over the seed's store. The Tauri app reads each from its
run-time environment, and otherwise from the value the build was compiled with (`option_env!` in
`apps/we-tauri/src-tauri/src/lib.rs`), so a build handed to somebody carries them; the Electron app
passes its environment to the executor it starts. Either app only passes them on: nothing in WE —
this crate and the sidecar included — reads them to decide anything.

```sh
# A demo Tauri build that carries its store. Set both while compiling; cargo rebuilds when they change.
AD4M_IDENTITY_STORE_URL=<store url> AD4M_IDENTITY_STORE_KEYS=<store key> pnpm tauri:build

# Development, or to point either app at another store for one run:
AD4M_IDENTITY_STORE_URL=<store url> AD4M_IDENTITY_STORE_KEYS=<store key> pnpm tauri:dev
AD4M_IDENTITY_STORE_URL=<store url> AD4M_IDENTITY_STORE_KEYS=<store key> pnpm electron:dev
```

`tests/live.rs` starts a local store and sets both.

**What store the executor uses, and whether it trusts it, is the executor's answer:**
`identity.status` reports `store: { url, trusted } | null`. The custody service asks it before every
step and for its public state (`status_and_store`, `trusted_store` in `src/service.rs`), in the Tauri
app and the sidecar alike; it restates no rule of the executor's. Link a device names `store.url` in
its offer link, which the claiming device publishes through.

**With no store, or one the executor trusts no key for, nothing can make or change an identity, and
the app says so.** That is a network whose seed names no store, or a build that names a store URL
without its key: the executor would refuse every publish (`no-store-keys`). So the custody service
refuses make, add-device, unlink and revoke before anything starts — before any words are made — and
reports `blocked` in its public state. The first-run screen then draws "Make my identity here"
disabled with the reason, and "Start now" is the way in. While the executor is not answering yet,
nothing is known and nothing is reported blocked; the step itself asks again.

The executor's agent language has to serve identity: the default mainnet agent language answers a
publish with "the agent language does not serve identity-append". ad4m's identity suite, and
`tests/live.rs`, run the executor with the centralized agent language for that reason.

## Pending identities

`create` keeps the identity's incept in `<custody dir>/pending-incepts.json` until its publish is
confirmed, and the next attempt publishes it again: `create` (or `show-code`, before it shows a
code) when the person starts it, with no unlock; never a state read, which reports it as `pending`.
That folder is shared by every account on the
computer, so an account only finishes — or reports — an incept that lists its own executor's device
key. An incept that can never be published is not retried forever: one whose executor already
speaks for another identity is forgotten, and one the store refused for good (its key already in a
key log, a different log under its identifier, an event it calls invalid) is shown with its cause
when the person next makes an identity, with "Discard" to forget it. Discarding forgets the
incept only; the master key stays where it rests.

## Marks and kept publishes

The same folder keeps what the identity client asks its vault to remember, none of it secret:

- `pending-publishes.json`: a signed key-log event not yet seen in a served log, one per identity, so
  a publish whose answer was lost is sent again rather than signed over. Keeping is a
  compare-and-set: a flow that finds another event at its seq or past it, in that slot or in the head
  mark below, keeps and publishes nothing, unless it is the kept event its log check chose to
  replace. One whose publish the store refused stays kept, written with `"refused": true`, and is not
  sent again, also after a restart. Keeping an event again clears the mark, and forgetting the event
  removes it.
- `head-used.json`: the newest key-log head a use of the master key was served with. A log that is
  older, or another branch, is refused before the master key signs or seals anything. Noting a head
  is a compare-and-set under the folder's lock: the mark rises only to a head whose log holds it.
  Where the mark holds another event at that seq, or is below it on a branch the head's log does not
  have, it stays and the flow stops. A head below the mark leaves it.
- `record-seen.json`: what this computer has accepted of the private record, so an older one served
  back is refused.

The two mark files are noted in `custody-metadata.json` and never removed. One that is noted but gone
is an error, not an empty start, since an empty start would accept the older log or record. No step in
the app resets a lost mark (`src/pending.rs`).

## Devices and the master key

The steps the main window may open (`IdentityStep`) besides `create`, `unlink` and `revoke`
(of another device):

| Step             | Where                          | What it does                                                                               |
| ---------------- | ------------------------------ | ------------------------------------------------------------------------------------------ |
| `add-device`     | a computer with the master key | gives a server an offer link (QR and text), then the match code, then signs the `add`      |
| `scan-device`    | a computer with the master key | "Enter code": takes the `coasys:device:1:…` code a new device shows and sends it the offer |
| `show-code`      | a computer of no identity yet  | "Show code": its device code as a QR code and a copyable link, until a holder links it     |
| `take-master`    | a linked device                | "Accept master key": keeps the master key another device sent here                         |
| `retry-send`     | a computer with the master key | "Send master key": unlocks and sends again each master key on the retry list               |
| `ask-master`     | a linked device                | "Ask for master key": posts a `send-master` request for a holder to answer                 |
| `answer-request` | a computer with the master key | answers another device's `send-master` or `confirm-revoke` request, on the person's yes    |
| `rename`         | a computer with the master key | names a device in the identity's private record                                            |

On the match screen of a link the person names the new device, names this computer too when the
private record does not list it yet, and — for a device that may keep it (a desktop app, not a
server) — chooses "Send it the master key". The `add` is published first; the device's
entry in the private record and, if chosen, the master key sealed to the device's inbox follow it.
What did not happen yet is said on the last screen (`Linked.note`):

- **The master key** a device was given waits in `<custody dir>/pending-pushes.json` until the store
  answers its put: it took it, or refused it for good (any refusal but a 5xx or 429). A failure
  before the put keeps it. The list is retried when a step the person started unlocks this computer's
  master key (a link, an answer, an unlink or a revoke), and by `retry-send`, which does only that.
  `publicState` says `unsent` while the list holds one.
- **The private record** (names, kinds, who keeps the master key) is written after each link,
  revoke, rename and answer; the client merges a write that raced another device's. A write that
  fails is said on the last screen and not retried: the device shows by its key id until it is
  named, and `rename` writes its whole entry when the record lacks one.

On the device, a master key waiting in its inbox stays there (`masterWaiting`) until the person takes
it with `take-master`. Where the store unlocks itself (the macOS keychain) it asks for nothing more:
the key is then behind the OS unlock like any other, and the device marks itself a holder in the
private record. A sealed store (a passphrase file, the Linux Secret Service) asks for the passphrase,
or for a new one when this computer keeps no master key yet.

A take keeps the key, writes the record, and only then acknowledges the inbox message. A record
write that fails leaves the message, so `masterWaiting` stays and a later take writes the record
(`MasterTaken.note` says the device list does not show it yet). An acknowledgement that fails is
logged, and the next take only acknowledges.

`publicState` carries what the Devices page draws: `devices` (the private record's names, kinds and
`holdsMaster`: `true`, `false` or `"offered"`), `requests` (what other devices asked, never their
signed parts), `masterWaiting`, `pending`, `unsent`, `masterLeft` and `encMismatch` (the log lists another enc key for this computer
than the one kept here: a master key sent to it cannot be opened, and `take-master` and `ask-master`
say to revoke this computer and link it again). Saying no to a request is closing the window: the
request waits until it expires.

What a card or a confirmation says about a device comes from the key log, never from the private
record, which any linked device can write. A request card names who asks by its key id and the
fingerprint of its signing key; a `confirm-revoke` card names each key it would revoke the same way
(`targets`), with the record's name only beside it ("listed as “…”"), and refuses a key the
log does not list. Whether a device **may still hold a valid master key** — on that card and on the
`revoke` step's confirmation (`mayHoldMaster`) — is the log's too: it made the identity, or the
claim it joined with said `canKeepMaster`. A record saying `holdsMaster: false` does not hide that,
and a revoke does not change the master key, so the person is told to replace it. Nor does an
unlink: the status lists every revoked or unlinked key that may still hold it (`endedHolders`, from
`keylog::ended_holders`, cleared by a rotation), and the device list warns on those rows.

## Unlinking this computer

The app unlinks its own computer through the executor (`identity.unlinkSelf`), with no master key
and no identity window. An unlinked computer keeps nothing that can act as the person, so the app
asks custody to delete the master key kept here, with `forgetUnlinked`, twice:

1. **Before the unlink**, while the executor still speaks for the identity: custody notes the
   identity and this computer's device key in `<custody dir>/leaving-keys.json` (no secret).
   Afterwards the executor has re-keyed and nothing says which key left. Where this fails, the app
   unlinks nothing.
2. **After it**: for each noted key whose identity the executor no longer speaks for, custody reads
   that identity's key log, and only if the log shows the key unlinked or revoked deletes the
   identity's master key, this computer's custody enc key, its retry-list entries and then the note.

A delete that fails, or an unlink whose publish was not seen yet, leaves the note. `publicState`
then says `masterLeft` once the log shows the key ended, and Settings offers "Delete master key",
which is the same call. No unlock is asked: deleting reads nothing. `forgetUnlinked` is refused while
a step is open.

The note covers the master key kept when it was written. The folder is shared, so another account on
the computer can link the same identity and keep its master key before a failed delete is tried
again. Every write of a master key is given a random id first (`master-stored.json`, public), the
note records the one current then, and a delete that finds another leaves the master key and its
retry-list entries, deletes the old device key's enc key and drops the note. Writing a master key
and deleting a left one both hold `masters.lock`, across processes.

Unlinking the computer that holds the only copy of the master key deletes that copy; the confirm
says so first. A device that was only sent the key, and has not accepted it, holds no copy.

## Testing

```sh
cd crates/custody
cargo test                       # vault, sealing, screens, the sidecar, command table, the executor boundary
```

It builds against the ad4m commit WE pins, by git (`Cargo.toml`; `tests/boundary.rs` fails if that
rev and `package.json`'s pin differ). Against a local ad4m checkout at that commit:

```sh
A=<ad4m>; P='patch."https://github.com/coasys/ad4m"'
cargo test --config "$P.ad4m-identity-client.path=\"$A/ad4m-identity-client\"" \
  --config "$P.ad4m-identity-core.path=\"$A/ad4m-identity-core\"" \
  --config "$P.ad4m-client.path=\"$A/rust-client\"" \
  --config "$P.ad4m-ldk.path=\"$A/ad4m-ldk/rust\""
```

The end-to-end test runs the three flows against a real identity-store and real executors, and a
desktop executor (`--custody-channel`, the custody credential on stdin, no `--operator`) whose first
link records its operator, after which another identity's offer is refused `first-link`; see the
header of `tests/live.rs` for what it needs. The executors are the one every WE live test runs
(`scripts/ad4m-executor.mjs --path`: `AD4M_EXECUTOR`, else the pinned download). `AD4M_REPO` names an
ad4m checkout only for the identity-store binary and its `tests/js` language directories:

```sh
pnpm e2e custody-live          # from the repository root
CUSTODY_LIVE=1 AD4M_REPO=<ad4m> cargo test --features cheap-kdf --test live -- --nocapture
```

It is a live contract test; `docs/testing/e2e.md` places it among the others.

In the Tauri app build the generated `Cargo.toml` patches this crate's ad4m crates to the seed's
checkout (`apps/we-tauri/src-tauri/Cargo.toml.template`), so there is one ad4m in the binary.
