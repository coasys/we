# Capabilities and surfaces

Where a new thing goes: is it a module or part of the host, does it ship a panel or a fragment, who
decides where it sits, and how two capabilities work together without knowing about each other.

Written down because the answers turn out to be deducible from four rules, and because half of what
follows is _why not_ — the shapes that look right, have been proposed more than once, and are
refused on purpose. Those are the parts that get re-litigated when nobody wrote down the reason.

`chrome-and-panels.md` names the things on screen and the rules about which moves for which; this
is the layer above it, about who owns what.

## Four questions, one owner each

Every feature answers four questions, and they have different owners. Most arguments about where
something belongs are two of these being answered as one.

|                 | Question                         | Owner                                                               |
| --------------- | -------------------------------- | ------------------------------------------------------------------- |
| **Capability**  | What can it do?                  | a port, a host store, or a module                                   |
| **Composition** | What is it made of?              | the capability ships defaults; the interface arranges them          |
| **Placement**   | Where does it sit, and is it up? | the host, from the interface's declaration and the reader's choices |
| **Connection**  | What is it wired to?             | the space, as data                                                  |

## Capability: port, host store, or module

Work down the list and stop at the first that fits.

1. **Does the backend do it?** → a **port**. `TranscriptionPort`, `InterpretationPort`,
   `EphemeralPort`. Declared in `@we/backend-shared`, implemented per backend, wired by the host.
2. **Do other capabilities or the host's own surfaces _call_ it?** → a **host store**. They cannot
   call a module, so anything with more than one caller has to be reachable without an install.
3. **Can a deployment omit it, with nothing else calling it?** → a **module**. Its own store, its
   own entities, its own chrome, its own launcher, enabled per space.

**Complexity never decides.** Modules may ship stores — `createStore` is the optional code half of
the contract, and `@we/module-transcribe`'s is the largest store in the repo. "It has a lot of
state" is not an argument for the host. Nor is "it needs a device" or "it needs the model": those
are **kernels** (`packages/module-system/shared/src/kernels.ts`), which a module asks for by name
in its manifest and the host hands to its store — `records`, `presence`, `view`, `ephemeral`,
`media`, `peerConnection`, `transcription`, `languageModel`, `interpretation`, `secrets`. A capability
that is only a kernel plus a declaration is a module.

**Neither does how core it feels.** Calls are as central to WE as anything and are a module, because
a deployment can ship without them and nothing else calls them.

### A write of several records: a declared operation

| The intent                                                | The surface                                                     |
| --------------------------------------------------------- | --------------------------------------------------------------- |
| One record written, read or deleted                       | `record.*` from a template, the `records` kernel from a module  |
| A write of several records, or a read deciding a write    | **Declared operation** — `operations` in the declaring manifest |
| Behaviour that is not a write: a device, a timer, a model | A store action (host or module), as above                       |

A vote that must not count twice, a board with its columns, a post with its blocks: these are one
act made of several writes, and a store method doing them one by one leaves half of them behind
when the third fails, and gives every other caller its own copy of the steps to keep in agreement.
An operation is that act declared as data (`@we/entities`' `operations/`, the format in
`backend-shared/src/manifest.ts`) and run by one runner in one transaction, through the backend's own
write path, so the write check judges each write as it would one made by hand.

Everything that writes reaches the same runner: a template with
`{ "$invoke": "ops.<namespace>.<name>", "args": [{ …params }] }`, a module store with
`deps.operations.run(name, args)`, an agent with `run_operation`. The namespace is whoever declared
it, assigned by the host: `core` for WE's own manifest, a module's id for what its
`contributes.entities.manifest` declares (registered while the module is), a bundle's id for an
app's. What a template may invoke is **derived**, never written: the effect summary says which
entities it writes, `operationGroups.ts` maps those to the narrowest capability group that covers
them, and a destructive one (a delete, an unlink that puts the record nowhere) is confirmed by the
host as `record.delete` is; a move from one holder to another (`unlink` with `moveTo`) is not. An
operation that writes counts as a write for the gesture rule; one that only reads does not.

An entity the operation **chooses when it is called** (`oneOf` with a category: any record type, any
block type) is not in that group, because nothing knows it before the call. The bag hands the runner
a judgement instead (`admitsChosen`), asked with the entity actually passed, from the same table and
the template's own grants: `core.deleteRecords` held by a template granted only `content` deletes a
post and is refused a task state (`notGranted`), and no space template reaches the agent's own
records through it, whatever the operation names. A category never stands for the widest group it
might reach, which would make a generic delete need settings permission to delete a post.

Every one of those callers reaches the runner through the host's operation runner,
`operations.invoke` (`createOperations` in `app-shell/src/shared/invokeOperation.ts`), which does
the same things for every operation, so no store wraps one to do them. There is one runner per composed
store graph, made by `composeStores` with its own queues and its own predictions (`createPredictions`
in `@we/entities`), and the stores, the renderer's bindings and the components that invoke an
operation are handed it; the entity stand-ins draw the predictions of the composition bound to them.
So two compositions in one process never wait on, or draw, each other's writes.

- **It draws the writes before they land.** The operation is run once speculatively, over the
  dataset as the host sees it, recording its writes instead of making them; those writes are laid
  over every read the host makes (the entity proxies' reads, and the renderer's data bindings through
  `predictedBindings.ts`) until the real run, made with the same invocation id, has written rows of
  the same ids and they have arrived. A failed run withdraws what was drawn. This replaced the
  per-store holds (a board's, an involvement's, a reaction's): one mechanism, built on
  `@we/optimism`'s rules for when to stop believing a held value, judged per read.
- **It previews, on the surface that asked.** An invocation with `preview: { key }` runs the
  speculation alone — no real run, no queue — and draws its writes into the caller's own preview
  layer (`createPreviewLayer` in `@we/entities`; one per template bag, made by `buildTemplateBag`,
  and the canvas's own for `recordStore.previewCardStyle`). Only that surface's reads lay it over
  theirs, and no speculation reads it, so a commit is predicted from what is real. A real call with
  `replacesPreview` draws its prediction and takes the preview away in one change, so the surface
  never shows the old value between them. The same mechanism as the prediction, scoped to one
  surface: there is no store-side preview of its own.
- **It queues by the operation's `serial` key**, so two presses that both read before either wrote
  run one after another, whatever called them.
- **It says a failure once**: an error the operation declares in its own words, a refusal not at all
  (the write check said it), anything else in the caller's.
- **It reads the files an invocation carries.** An operation's params are closed types, so it sees a
  file only as `FileData` JSON. A file control (`we-file-upload`) hands what is picked to the
  composition's file table (`fileTable.ts`, answered from the document through `@we/design-utils`'
  `fileHold`) and reports a token, `{ fileToken, name, type, size, preview? }`: plain data a template
  holds and passes on, with nothing to read the bytes with. The table refuses a file too large to
  store where it was picked (a picture over 25 MB, anything else over 7 MB, since a file travels as
  base64 inside a request the backend limits to 10 MB), re-encodes a picture through the platform's
  codec, and makes the token's `preview` from that re-encoded copy. The runner's adapter
  (`createOperations(predictions, { prepareArgs, landed })`) replaces each token with its file's
  `FileData` once per invocation, before the speculation and the real run, which are still queued in
  press order and wait for it; a token whose file is gone fails with "That file is no longer
  available. Pick it again." A held file is let go once a run carrying it succeeds, or when the
  draft holding it is thrown away, and after an hour nothing used it; a failed save keeps it.
- **It does the host's work around the operation, for every caller.** What only this host can do
  before an operation runs, or after it lands — the modules and sections a space has before its
  community decides, the spaces list and the discovery listing for a space nobody is looking at, a
  vocabulary nothing follows live read again, extraction told which states a task may be put in, a
  post's blocks read for a caller that holds none — is a _host step_, registered once against the
  operation's name (`operations.hostSteps(name, { prepare, landed })`, from `wireHost`, taken away
  with the composition). `prepare` turns the args as given into the args the operation reads, inside
  the same shared preparation as the files, so press order holds and the speculation draws what the
  real run will write. It runs for a preview as well, told so (`preview: true`): a `prepare` with a
  side effect — installing the shape a place is written with — skips it there, since a preview writes
  nothing, and one that only reads runs as for a real call, so the preview draws what the call
  would. `landed` runs after a real run that succeeded, with the prepared args and the
  result, and is awaited before the invocation answers; what it throws is logged, never the
  caller's, since the operation succeeded. So a template, WE's own settings, a module and an agent
  invoking `core.updateSpaceMeta` all get the same follow-on work, and no store action exists only to
  do it.

Every caller goes through `operations.invoke`, an agent included: WE's own conversation runs
`run_operation`, `update_record` and a `create_record` with rules through the `invoke` its host
injects into the data toolset, so an agent's write queues behind the person's own presses.

A store action that wraps an operation is kept only for host work around it that is not about the
operation alone — asking a workflow, settling a staged suggestion, keeping an undo history, an
upload — or for a caller that names a space the way the store does. Work that belongs to the
operation itself, whoever calls it, is a host step. See the
[operations spec](../spec/operations/execution.md#running-speculatively) for what a host may draw.

Reach for one when a store method would otherwise be a sequence of writes with a precondition
between them. Do not reach for one for behaviour the step set cannot say — a device, the clock, a
model call — which stays a store action.

### Called versus observed

A capability that only **observes records and produces records** is never called by anyone — it is
_wired_ — so it stays a module however many things use it. Translation, summarisation, tagging and
redaction are all leaves, and the host does not accrete them.

This is the distinction that keeps rule 2 from swallowing the world. Interpretation is host state
because the host itself calls it: the shell reports whether the node is capable, space settings show
its targets, and `DatasetStore` gathers the turns. Move that configuration into the space and those
calls go away — at which point interpretation could legitimately be a processor module. Its home
follows from where the configuration lands, not from taste.

### When two capabilities seem to need each other

Three things it can be, and it is always one of them. The rule that forbids a module depending on a
module is what forces the question, and answering it has produced better structure every time:

1. **A port is missing.** The capability is really the backend's, and both modules want it. WebRTC is
   the case: the call module owns the peer connections, so nothing else can carry data between agents,
   and the answer is a port in `@we/backend-shared` plus a kernel — not code moving sideways into
   another module.
2. **A medium is missing.** They want to _meet_, and there is nowhere to do it. Live cursors wanted to
   know where somebody is looking; the answer was the `view` kernel, not a reference to whatever
   module happened to know.
3. **One of them is a library.** They share an algorithm rather than a capability, and it belongs in a
   package both import at build time — which is packaging, not a runtime dependency, and is already
   how the globe family works.

If it is none of the three, the dependency is probably real and the two are one capability.

## Capabilities meet in a medium, never in each other

A module may not depend on a module. Stated as a prohibition it explains nothing, and the missing
half is where the join is supposed to go. Positively:

> **Capabilities meet in a medium the host provides — the graph, presence, ephemeral, anchors — and
> never in each other.**

This is already how the two most obviously cooperating modules work. `@we/module-transcribe` finds
the live call through **presence** — the `call` activity, whose shape the call module declares in
its `activities` so the reader learns it from a declaration rather than from the other module's
tests — and never reads `modules.call.*`; its one reference is the bare `{ $: 'modules.call' }`
that asks whether calls are installed at all. Modules extend each other's chrome through
**anchors**: one declares `anchors: ['call-controls']`, others contribute, `$slot` renders them.
Neither is a dependency, and turning either module off degrades to "nothing matched" rather than to
something broken.

Two capabilities that meet in the **graph** need nothing at all: one writes records, the other reads
them, and neither knows the other exists. That is the strongest form, and the one to reach for.

### Why not allow declared module-to-module composition

Modules here are per-space switches, not build-time packages. A dependency turns one toggle into a
graph a person has to reason about — switching calls off silently disabling three other things, in a
settings screen that said nothing about them — and it would need resolution in the seed, in
per-space enablement, and in the marketplace. Medium composition needs none of that.

A module **family** may share packages at build time (the globe is module, protocol, layers and
widget). That is packaging; the modules still do not reach for each other at runtime.

## A join between two capabilities is a policy, and policies live with the state they read

"While a call's transcript is growing, keep interpreting it" belongs to neither transcription nor
interpretation. It is a **policy**, and putting it inside either capability is what creates a
dependency between them — which is exactly how `@we/module-transcribe` came to hold the watch
lifecycle and re-publish nine of interpretation's members.

Policies belong with the state they read: the space. `Space.autoInterpret` and
`Space.extractionTargets` are already two thirds of this one, and the auto-processor it registers is
already a scope query stored in the shared graph. Written as data rather than as an effect inside a
capability, a policy becomes a **wire**: a trigger, a selector over records, a processor, and its
options.

A wire names **records, never modules**. If it named modules it would be module-to-module coupling
moved into data; naming records means any producer writing the same shape feeds the same processor,
which is what makes both sides reusable. The selector needs no new language — `{ entity, where }` is
the where-object `$query`, `filter` and `find` already take.

## Configuration: availability intersects, settings resolve

A capability answers to two different kinds of decision and they must not be confused, because the
rule that makes one correct makes the other useless.

**Whether it runs here is availability**, and it is four answers to one boolean — registered ∩
installed ∩ enabled, less muted. Every layer can only _subtract_, because "available" is the kind of
thing anyone in the chain may withhold: the deployment says what exists, the agent says what they
want anywhere, the community says what it runs, the agent says what they want here.

**What it does when it runs is a setting**, and a setting is a value. Those resolve by
**specificity** — deployment, then the agent everywhere, then the community here, then the agent
here — because a community choosing a value is choosing it rather than setting a floor. AND-ing
values would make it impossible to express anything but a boolean, and impossible to express that
except as a veto.

The veto is real for some settings, so it is declared per setting rather than assumed: `restrict` is
the AND, for the ones a lower level may refuse and never grant. Recording is the case — a community
that has switched it off is not overridable by a member, and a member who has switched it off is not
overridable by the community. A decision about a microphone travels in one direction only.

Two rules that hold at every level. **Absent is not off**: a level that has never been touched has no
opinion, so a setting added later does not silently take effect as `false` in every space that
predates it. And **clearing writes silence**, never a value that happens to equal the default — a
stored default goes on overruling everything less specific while its control reads as untouched.

A capability declares its settings and reads back resolved values; it never sees a level, and it
never reads a `Space`. That is what keeps the policy beside the state that holds it rather than in
the module, and it is why the declaration also renders the control: a module that adds a setting
gets a screen with nothing to register, which is the step whose omission is otherwise silent.

**What is not a setting**: a processor's own configuration. `Space.autoInterpret` and
`Space.extractionTargets` look like settings and are the parameters of a _wire_ — whether one exists,
and what its processor writes. They stay where they are until wires do, because moving them onto the
settings layer would be migrating them twice.

## Composition: a capability's presentation is a default, not a monopoly

Modules ship presentation, as data. `@we/module-notes` and `@we/module-call` contain no framework
code at all; every piece of their UI is a schema fragment. That is right and does not change.

What is wrong is presentation being _only_ available whole. A module's panel is usually several
surfaces in one — the transcribe panel is a feed, a record control, an interpretation readout, a
proposals review and a target list — and an interface that wants them arranged differently can today
only hand-write copies. So:

- A module publishes **named parts** (`contributes.parts`, keyed `<moduleId>.<name>`), and
  composes its own panel out of them. Templates that place the whole panel are unaffected.
- A host capability's parts are host-authored fragments in `@we/template-kit`. Templates cannot
  import modules — that edge is sideways — so a part is named as a string and resolved by the host.
- Parts take **arguments**. A feed hardcoded to its module's own collection cannot be reused over
  another one, so a part's signature is part of its public API.

**Named parts are public API.** A module cannot reshape them without breaking templates it has never
heard of, so keep the set small and named for what a part _is_ rather than how it looks.

## Placement: three rungs, for every property

Every reader-visible property of a surface resolves the same way, in the same order:

| Property       | Suggestion                                                    | Declaration                 | Disposition                      |
| -------------- | ------------------------------------------------------------- | --------------------------- | -------------------------------- |
| Position, size | the module's opening bid (`bid`)                              | `meta.panels`               | what the reader dragged          |
| Openness       | the host's flag, or the module's `open` key when it claims it | `meta.panels`               | what the reader opened or closed |
| Content        | the capability's default parts                                | the interface's composition | —                                |

The disposition is stored per interface, so switching template is non-destructive and an author
improving a layout is not overruled forever by one stray drag.

**The host owns whether a panel is open** unless the module says otherwise. The rail toggles it, a
template opens it, the titlebar closes it, and the module never sees the flag — which is why nothing
in the notes module's store is about its panel. A module claims openness by naming `open`, `show` and `close` keys on
the panel, and only when the flag genuinely is its own state: the call's stage is up while there is
a call to watch, and `join` raises it. Read such an `open` as a **request** — "this surface is
wanted, somebody pressed record" — rather than as placement. It then belongs to no panel in
particular: the interface has declared what plays that role, and the host resolves one against the
other.

### Panel, view, or layout

- **Panel** if it must float, be moved, be closed, or outlive the route.
- **Layout** inside a view otherwise — a dashboard where nothing overlaps is a `Grid` of cards.
- **View** when a _page_ needs its own arrangement. `meta.panels`' `route` says _whether_ a panel is
  present, never _where_: a panel that moved between pages would work until the reader dragged it
  once, because a placement is keyed by template and panel and outranks every declaration.

## Grants follow authorship, not render site

What a node may name is decided by **who wrote it**. Repo-authored chrome gets chrome grants
wherever it renders; a template's node gets template grants wherever it renders — including inside a
dock frame, which is itself chrome and needs `chrome-only` members the template must not have. The
same holds the other way round: WE's own part placed inside an installed app (`host.signIn.form`) is
drawn with chrome grants, though the app around it is drawn at the narrower app tier (see
`apps-as-data.md`, "What an installed app may do").

## What is refused, and why

|                                   | Why                                                                                                                                                                                            |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A module contributing routes**  | Installing a module never changes the address space. It ships parts; an interface gives them a page, or its family ships a _view_, which is separately installable. URLs stay the interface's. |
| **Middleware**                    | A capability observes and produces; nothing sits in another's write path. Moderation acts after the fact. Interception is where a plugin system becomes an attack surface.                     |
| **Extending another entity**      | Relate, don't extend — a record pointing at a `TaskBlock`, not a column added to it. See `relations.md`.                                                                                       |
| **Per-route panel positions**     | Breaks on the first drag; see the three rungs.                                                                                                                                                 |
| **Module-to-module dependencies** | Turns a per-space toggle into a dependency graph a person must reason about.                                                                                                                   |

## Open, and deliberately unbuilt

- **Triggers.** A wire is _trigger + selector + processor_, and the graph offers exactly one
  trigger: records changed. Anything periodic — a digest, a nightly re-index — has no medium.
- **Declared shapes.** The media are typed by convention: `type: 'call'` on an activity, `kind:
'call'` on a collection, an anchor string. `anchors` is declared and a contribution to an anchor
  nobody opened is reported; records and activities have no equivalent. Wires need this, or an
  unmatched wire fails as silence — the failure this codebase keeps meeting.
- **Consent for wires.** A wire is shared, so joining a space inherits its automations, and one
  spends an LLM budget on whichever peer runs it. `autoInterpret` already has this property; a wire
  is far more expressive, so node-level consent should be explicit rather than implied by
  membership.
- **A group the host declares.** Settings are grouped by module id today, so a capability the host
  holds rather than a module — interpretation — has nowhere to declare one. The storage is keyed by
  a string and cares about nothing else, so a host group is additive with no migration; it is unbuilt
  because it would have no members until interpretation is a module, and a declaration nothing reads
  is the globe's catalogue again.
- **Intents.** The one case medium composition genuinely cannot serve: "I want _somebody_ to do X",
  where observing is not enough. A polls card wanting to start a call about the poll, a canvas wanting
  to gather a card into whatever holds gathered things. That is not a dependency on the call module —
  it is a request that some installed capability handles — and the shape is `contributes.intents`
  handlers with declared payloads, an emit path from a fragment and from `deps`, and host resolution
  (one handler runs, several offer a chooser, none is reported). It is what commands are in VS Code
  and intents are in Android, and it is the biggest single lever on composability here. Unbuilt
  because nothing in the repo has yet wanted one badly enough to pin the shape down, and an
  extension point with no consumer is the globe's catalogue again.
- **Declared record kinds.** `type: 'call'` on an activity now has a declaration to check against;
  `kind: 'call'` on a collection does not. A module cannot say "I produce collections of this kind" or
  "I consume them", so two capabilities agreeing about a record agree by copying each other's guesses —
  and an unmatched consumer fails as silence, which is the failure this codebase keeps meeting.
- **A vocabulary rung.** The globe family shares packages at build time and it works, but nothing
  names it as a legitimate way for two modules to agree on a shape. Naming it is most of what stops
  the next author reaching for a runtime dependency instead.
- **Soft `uses`.** A module declaring which others it works better with, for the install screen and
  the linter only — never a requirement and never a runtime call. It would let a settings screen say
  "polls works with calls" without turning a toggle into a dependency graph.
- **Space presets.** A space's setup is already a bundle of records — template, theme, enabled
  modules and views, shapes, signal types — with no name, so every space is assembled by hand. Seed
  is to deployment as preset would be to space. Worth naming once wires exist and not before.

A template must **not** carry wires. It is the thing you install from a stranger, and the worst an
installed template can do today is name capabilities you granted; carrying wires would let one start
LLM passes on your node. If a template wants to express one, it does so the way `meta.themeId`
suggests a theme — a suggestion adopted by somebody who can administer the space, never a setting.
