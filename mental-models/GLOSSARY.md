# Glossary

This file defines each term that WE uses in its own way, once, in alphabetical order. Each entry gives the term, its code names in brackets, the definition, one usage example, and the page that owns the term. "not: …" lists words that pages must not use for the term. A word is on a "not:" list only when it never names anything else in the repository. General technical terms and external products keep their usual meaning and have no entry, such as JSON, SolidJS, Lit, web component, custom element, CSS variable, ProseMirror, Yjs, Electron, Tauri, Vite, WebRTC, SFU and MCP. AD4M terms that WE uses in their AD4M meaning have no entry either, such as executor, agent, DID, perspective, neighbourhood, link, AD4M expression, language, Social DNA, SHACL and `Ad4mModel`. An entry states only what is specific to WE.

**Account** (`Account`, `AccountHost`, `AccountStore`, `PlatformAdapter.accounts`, `accounts.js`, `accounts.rs`): A data directory on a desktop computer that holds at most one agent's keys and data. A desktop target starts the executor against the selected account. To switch, Electron restarts the executor and Tauri restarts the app. Example: "The person picks a different account, and the app restarts the executor against its data directory." [Accounts](hosts/platform/accounts.md)

**Active modules** (`spaceStore.activeModules`): The modules that run in the space on screen for this agent: enabled by the space, installed by the agent and not muted by the agent here, plus the agent-scoped modules that the agent installed. A module's chrome and its rail buttons show only while it is active. Example: "Polls is not in `activeModules` until the community enables it." [Enablement](modules/registry/enablement.md)

**Activity shape** (`ActivityShape`, `contributes.activities`): The fields of one presence activity type that a module publishes, each typed `string`, `number`, `boolean` or `object`. Other modules read the activity without an import of the module. Example: "The transcription module declares the `transcribe` activity shape." [Contributions](modules/contract/contributions.md)

**Adapter** (`@we/backend-ad4m`, `@we/backend-inmemory`, `createAd4mBackendPorts`, `createInMemoryBackendPorts`): A package that implements the backend contract for one backend. Only an adapter knows a backend's native types. Example: "The in-memory adapter runs the stores' tests with no executor." [Adapters](data/adapters/README.md)

**Agent-scoped module** (`manifest.scope: 'agent'`): A module that the agent turns on for itself, everywhere, with no decision from a community. It is active also outside a space. Example: "Notes and Pocket are agent-scoped modules." [Enablement](modules/registry/enablement.md)

**Agreement** (`OperationAgreement`, `ConsensusRule`, `OperationDefinition.agreement`): The part of a declared operation that says who must agree before it runs: a count of people, or a consensus rule. Invoking the operation opens a run of a small workflow, and the writes happen when the agreement holds. A workflow state asks for the same thing with its `approvals`. Example: "The operation has an agreement of two reviewers, so the first call returns pending." [Agreement](data/entities/operations/agreement.md)

**AI context** (`@we/ai-context`, `generate.ts`, `schemaContext`): The reference about WE that `@we/ai-context` generates from the packages with a `"context"` field and the hand-written fragments. It goes to a short root `AGENTS.md`, the `AGENTS.md` of each folder it describes and `docs/reference/`, and its schema part goes to `schemaContext` for the in-app assistant. Example: "An added primitive appears in the AI context after `generate-context` runs." [AI context](hosts/ai/ai-context.md)

**Ambient action** (`markAction(fn, doc, { ambient: true })`): A public store action that a template can call when nobody is doing something, for example on render. It changes only what this agent looks at. Example: "`subgroupMessages` is an ambient action, so the Cards view calls it when a subgroup opens." [Store surface](modules/contract/store-surface.md)

**Anchor** (`contributes.anchors`, `{ type: '$slot', props: { anchor } }`): A named place in a module's own chrome where other modules put slots. In the block and transcription code, `anchor` also names the record that a write attaches to; that use is not this term. Example: "The live module puts its menu items into the call module's `call-menu` anchor." [Contributions](modules/contract/contributions.md)

**App before a session** (`BaseBoot`, `BaseHost`, `BaseStore`, `Bundle.base`, `meta.role: 'base'`): What WE draws while no backend is connected: the first run, the choice of where to connect, and the offline screen. `BaseBoot` draws the base template that the deployment's bundle brings, then mounts the app in the same page. Example: "The app before a session offers the hosts that the person added." [Before a session](hosts/boot/before-session.md)

**App bridge** (`startAppBridge`, `appBridge.ts`): The app-shell code that answers an embedded app's frame with the executor connection: the port and token on desktop, or a proxy over `postMessage` on web. It answers only frames from an origin that a registered embed names. Example: "The app bridge sends the embedded app its executor port." [Embedded apps](hosts/platform/embedded-apps.md)

**App page** (`meta.role: 'page'`, `shell.openView`): A template that is a page of an app and opens above everything. Only a bundle brings an app page. Example: "The bundle opens its directory as an app page." [Templates](interface/templates/README.md)

**App slot** (`needsRoles`, `needsParts`, `BundleSlot`, `Wiring`): A name that a bundle's workflows use for who counts toward a move. Each space wires it to one of its space roles or kinds of involvement, in a `Wiring` record. Not a slot or a view slot. Example: "The space wires the `reviewer` app slot to its `maintainer` role." [Bundles](interface/templates/bundles.md)

**App template** (`meta.role: 'app'`, `WeApp.schema.ts`, `resolveAppTemplate`): The template that draws the chrome around every space. The agent chooses it, and it is never a space's template. It places the sidebar and the module rail as host parts. Example: "The app template declares `meta.frame: { left: 80, narrow: { top: 56 } }`." [Chrome](interface/chrome/README.md)

**Append-only entity** (`EntitySchema.appendOnly`): An entity whose records are kept as they were written: a record is added, and never edited or deleted. Example: "`RoleGrant` is an append-only entity, so a role ends with a `RoleRevocation`." [Policy](data/spaces/policy.md)

**Assistant** (`AssistantStore`, `runAssistant`, `assistantToolsets`): The AI agent in the app that a person talks to and that changes the space on screen with the agent tools. The client that sends the request runs the reply. Example: "The assistant adds a view and the person undoes it." [In-app AI](hosts/ai/in-app.md)

**Backend connector** (`BackendConnector`, `ad4mConnector`, `createLocalAd4mConnector`, `createGuestConnector`, `inMemoryConnector`): The object that a target gives the app shell to reach its data: it initialises the backend and returns the backend ports. Example: "The Tauri target's backend connector asks the Rust process for the port and the credential." [Backend connector](hosts/platform/backend-connector.md)

**Backend contract** (`@we/backend-shared`, `BackendPorts`, `backendPorts.ts`): The set of ports that every backend implements, returned as one `BackendPorts` object for a session. Its required ports are `agentSession`, `lifecycle`, `schemas`, `profiles`, `ephemeral`, `livePool` and `dataBindings`; the other ports are feature-detected. Example: "The renderer and the stores depend on the backend contract, never on `@coasys/*`." [Backend contract](data/backend/README.md)

**Block** (`ContentBlock`, `registerBlock`, `BlockContribution`): One unit of content in a composition, a text block or a typed record, stored as one record and linked from a `CollectionBlock` root through `children`. A module can add a block type for one of its entities. Example: "A poll is a block, so a post can hold one." [Blocks](modules/blocks/README.md)

**Board** (`CollectionBlock` of kind `board`, `arrangedBoard`, `createBoardActions`): A record whose children are columns, where each column is a saved query with an arrangement. A column shows each task whose state matches the column's `slug`: its `status`, or its place in the workflow when a workflow governs it. Example: "A drop on a bound column of the board writes the task's `status`." [Boards](interface/chrome/boards.md)

**Board lane** (a board column with no `slug`, `lanesOnly` on `taskBoard`): A board column that shows only the cards that a person put in it. A drop on it writes one link on this board only. Example: "Move the card to the 'This week' board lane." [Boards](interface/chrome/boards.md) — not: swimlane

**Boot state** (`BootState`, `SessionStore.bootState`): The state of the session while the app shell starts: `initialising`, `login`, `createAgent`, `finishing`, `ready` or `error`. Example: "The boot state goes to `ready` when the session unlocks." [Session start](hosts/boot/session.md) — not: boot phase, boot stage

**Bundle** (format `we-bundle`, seed `bundles`, `judgeBundle`): A whole app as one JSON file. It can hold an app template, space templates, views, app pages, themes, record types, declared operations, workflows, a policy, a brand, a sign-in screen, a space gate and a base template. It names modules and cannot bring code. Example: "Install the bundle from a file in Settings." [Bundles](interface/templates/bundles.md) — not: applet

**Call record** (`recordCallId`, `CollectionBlock` with `kind: 'call'`): The `feed` collection that a call writes when it starts. The call id is derived from its id, and the transcript is written into it. Example: "Everyone who continues a call record joins the same call." [Calls](modules/bundled/calls/README.md)

**Call topology** (`CallTopology`): How a backend call session connects the participants: `mesh` (each to each) or `sfu` (through a relay server). Example: "The call activity carries the topology, so a participant can follow a switch." [Backend sessions](modules/bundled/calls/sessions.md)

**Capability group** (`TEMPLATE_SURFACE`, groups such as `content`, `navigation`, `space-admin`): A named set of store members that a template tier grants. A member that no granted group holds is absent from the template bag. Example: "The `appearance` capability group lets a space template choose among the agent's themes." [Template tiers](interface/templates/tiers.md)

**Cartridge** (`packages/templates/cartridges/`): The TypeScript source of a bundle or an example that WE ships. A build step writes the file from it. Example: "Change the cartridge, then generate the bundle again." [Bundles](interface/templates/bundles.md)

**Chart** (`@we/vis-core`, `@we/vis-solid`, `VisChart`): A JSON spec that a template writes for a drawing of data: the data, a mark, and encodings from fields to position, size and colour. Not a graph spec, which draws nodes and edges. Example: "The template gives the `VisChart` component a chart with a bar mark." [Visualisation](modules/visualisation.md)

**Chrome** (`HOST_PARTS`, `dockLayout.ts`, `--we-chrome-<edge>`): The app furniture around a template that stays across spaces: the sidebar, the module rail if the app has one, the call bar and the editing bar. Example: "Chrome at an edge moves inward for a displacing panel." [Chrome](interface/chrome/README.md)

**Clock** (`Clock`, `ClockRegistry`, `@we/clock`, `ClockStore`): A moment that something shows, plus the playback that moves it, found by a name in one app-wide registry. Two things that follow the same named clock show the same moment. Example: "The globe and the scrubber both follow the clock `events`." [Clocks](data/stores/clocks.md)

**Collapse** (`GraphEngine.collapse`, `ExpansionState`): Closing an expanded graph node. The engine removes only the nodes that no other open node holds, and bundles the edges that crossed the boundary into one weighted edge. Not the same as a fold. Example: "A collapse of the collection keeps a child that a second open node also holds." [Engine](modules/graph-system/engine.md)

**Collection mode** (`CollectionMode`): Who writes a collection and how: `document` (one author, reconciled on edit), `feed` (many agents append, never reconciled) or `collaborative` (one live session). It is stored on the record. Example: "A call record is a `feed` collection." [Persistence](modules/blocks/persistence.md)

**Component** (`@we/components`, `X.types.ts` + `X.solid.tsx`): A Solid component made from primitives that holds behaviour which needs the host's reactive framework, such as overlap calculation, measurement or focus. A template names it by its PascalCase `type`. Example: "`AvatarStack` is a component because it calculates overlap." [Components](interface/design-system/components.md)

**Component registry** (`componentRegistry`, `chromeComponentRegistry`): The map from a PascalCase `type` name to a Solid component, which the renderer reads. The chrome registry adds the components that only host chrome can use. Example: "Register the component in `componentRegistry.tsx`." [Component registry](interface/renderer/component-registry.md)

**Conformance suite** (`@we/backend-conformance`, `describeBackendConformance`, `ConformanceHarness`): One suite of the backend contract's behaviour that every backend runs through its own harness. Example: "The AD4M adapter runs the conformance suite through `test:live`." [Conformance suite](data/adapters/conformance.md)

**Conformance vector** (`@we/template-conformance`, `vectors/*.json`): A recorded case of the template language: an input and the output that a conforming implementation gives. The TypeScript implementation records the outputs. Example: "Another host renders each conformance vector of the render family." [Conformance](interface/renderer/conformance.md)

**Content region** (`--we-chrome-left`, `-right`, `-top`, `-bottom`): The window minus the app's frame and minus each panel that displaces. The shell publishes its edges as CSS variables. Example: "The space template renders inside the content region." [Chrome](interface/chrome/README.md)

**Credential field** (`CredentialField`, `credential.ts`): The host-drawn password input on the boot screen. It writes the password to `credential.ts`, and the unlock and account-setup calls read it from there, so a template never holds the password. Example: "The boot template places the credential field, and the template sees only that a password is entered." [Protected pieces](interface/chrome/protected-pieces.md)

**Custody service** (`ad4m-custody`, `ad4m_custody::spawn`, `DesktopVault`, `custodySidecar.js`): The desktop process code that keeps the person's master key and runs the changes to the identity, such as make the identity, add a device or revoke a device. Its crate is in the ad4m repository, at the commit that WE pins. Tauri links it into its main process, and Electron runs it as a sidecar. On a phone, the device key plugin does this work. Example: "The custody service asks for the passphrase before it signs the revocation." [Custody](hosts/identity/custody.md) — not: custody server

**Data source** (`RendererDataBindings`, `DataBindingDeps`, `BackendPorts.dataBindings`): The part of the backend contract that the schema renderer reads data through: `$currentDataset`, `$getEntity`, `$getEntityForDataset`, `$queryAdapter` and the other bindings that the host adds to a template's store bag. Example: "`TemplateProvider` builds the data source from the current dataset handle and the profile cache." [Data source](data/backend/data-source.md)

**Dataset** (`DatasetRef`, `DatasetHandle`, `DatasetLifecyclePort`): The neutral name for one queryable data container; on AD4M it is a perspective. A `DatasetRef` pairs its id, name and shared address with an opaque handle that only the backend reads. Example: "Each space is backed by one dataset." [Dataset lifecycle](data/backend/lifecycle.md)

**Declared operation** (`OperationDefinition`, `runOperation`, `registerOperations`, `CORE_OPERATIONS`): A compound write declared as data in a manifest, under a namespace (`core`, a module id or a bundle id), and run by one runner in one transaction. Example: "`deleteRecords` runs `core.deleteRecords` once." [Declared operations](data/entities/operations/README.md)

**Definition** (`$defs`, `$ref`, `definitions.ts`): A node tree that a template holds once in its root `$defs` and uses at each `$ref` node. A patch inside a definition changes every use; a `split` patch gives one use its own copy. Example: "The card is one definition with six uses." [Schema nodes](interface/schema/nodes.md)

**Design token** (`@we/tokens`, `--we-<category>-<key>`): A named design value on a fixed scale, such as `space` `'300'`, that becomes one CSS variable. Example: "Set the gap to the design token `'300'`." [Design tokens](interface/design-system/tokens.md)

**Device key** (`DeviceKey`, `createDeviceKeyConnector`): The key that the phone keeps in native code, behind a plugin, and logs in to an executor with. Example: "The page asks the plugin for a signature and never reads the device key." [Phone](hosts/targets/phone.md)

**Disposition** (`Disposition`, `CapabilityGap`, `planQuery`): What a backend does with one query feature: `native`, `compute-up`, `degraded` or `unsupported`. Any gap that is not `degraded` refuses the query. Example: "On this backend, a projection sort without a `limit` has the disposition `degraded`." [Query planning](data/backend/queries.md)

**Drag payload** (`@we/drag`, `{ dataset?, entity, id }`, `dragSession`): The references that a drag carries, never DOM elements. The drop target decides what a drop means. Example: "The column reads the task id from the drag payload." [Drag](interface/design-system/drag.md)

**Editor** (`@we/editor`, `EditorHost`, `EditorStore`): The surface for editing templates and themes. It reaches its host only through the `EditorHost` contract. Example: "The editor's inspector panel opens beside the template." [Editor](interface/templates/editor.md)

**Effect summary** (`effectSummary`, `OperationEffects`, `describeEffects`): What a declared operation may write, per entity, worked out from its definition without running it. Example: "The install screen lists the effect summary of `core.placeCard` before the template gets its capability group." [Effects](data/entities/operations/effects.md)

**Embedded app** (`seed.apps`, `AppConfig`, `contributes.embed`, `we-iframe`): A separate AD4M app that the seed lists under `apps` and that WE registers as a module whose only contribution is an `embed`, shown in a frame. Example: "The seed `we-with-apps.seed.json` lists Flux as an embedded app." [Embedded apps](hosts/platform/embedded-apps.md) — not: mini app

**Entity** (`EntitySchema`, `CoreEntityDef`, `@we/entities`): A type of stored thing, declared in the manifest, for example `Space` or `TextBlock`. Example: "A module can declare its own entities beside the core entities." [Entities](data/entities/README.md)

**Entity proxy** (`defineEntity`, `getEntity`, `registerEntity`): The object that `@we/entities` exports for each entity name. It forwards every access to the class that the connected backend registered under that name. Example: "`Space.findAll(dataset)` calls the entity proxy, which calls the AD4M class." [Entity proxies](data/entities/proxies.md)

**Ephemeral port** (`EphemeralPort`, `EphemeralScope`, `EphemeralChannel`): The port for transient agent-to-agent state that is lossy, last-write-wins and gone on reload. Each protocol takes a named channel in a dataset's scope. Example: "Presence and call signalling run on the ephemeral port." [Ephemeral and presence](data/backend/ephemeral.md)

**Example** (seed `examples`, `packages/templates/cartridges/src/examples/`): A design that WE ships as a file, to look at and to copy parts from. A person or the assistant takes its parts, themes and record types into a space. Example: "The assistant reads a card from the `arkhive` example." [Bundles](interface/templates/bundles.md)

**Expander** (`Expander`): A graph plugin that answers "what is next to this node" for the node kinds it claims. All expanders that claim a node run, and their results merge by address. Example: "The `collection` expander opens a collection into its children." [Protocol](modules/graph-system/protocol.md)

**Expression** (`{ $: '<source>' }`, `evaluateExpression`, `ast.ts`): A prop or child value that computes a value from stores, local state and bound names with one closed grammar. A capability that the grammar lacks goes into the function library. An AD4M expression (content at a URL) keeps its AD4M meaning and is always written "AD4M expression". Example: "`{ $: 'navigation.viewNav' }` is an expression." [Expressions](interface/schema/expressions.md)

**Feature module** (`ModuleDefinition`, `createModule(host)`): A capability that a space or an agent turns on. It is a manifest and contributions as data, plus at most one store factory as code, and it is built in through the seed. Example: "The polls feature module adds two entities, a block and a view." [Modules](modules/README.md) — not: add-on

**First screen** (`FirstScreen`, `createFirstScreen`, `firstScreen.ts`, `afterFirstScreen`): The gate that holds the work the opening page does not need until that page is drawn, or until `FIRST_SCREEN_CEILING_MS`. Example: "The editor asks for the model status only after the first screen opens." [First screen](hosts/boot/first-screen.md)

**Fold** (`GraphEngine.setFolded`, `foldGraph`): Hiding part of a loaded graph for reading. Nothing is queried or laid out again, and an unfold puts each card back where it was. Not the same as a collapse. Example: "A fold on the canvas hides a card's children and keeps their positions." [Engine](modules/graph-system/engine.md)

**Foreign element** (seed `elements`, `generate-elements`): A custom element from a third-party library that a deployment bundles, such as a chart or a rating. The seed names the package and its tags. Example: "Add the rating library as a foreign element in the seed." [Foreign elements](interface/renderer/foreign-elements.md)

**Fragment** (`@we/schema-kit`, `@we/template-kit`, for example `emptyState`, `taskBoard`): A TypeScript function that takes one options object and returns plain schema nodes when a template is written. The stored template holds only the nodes that it returned. Example: "The confirm dialog inside `we-modal` is a fragment." [Fragments](interface/templates/fragments.md) — not: sub-template

**Function catalog** (`FUNCTION_CATALOGS`, `catalogFunctions`, `meta.requires.functions`, `contributes.functions`): A named, versioned set of functions that a host or a module lends to expressions, such as `permissions` with `can` and `canAt`. A host source belongs to one catalog. A template lists the id of each catalog whose functions it calls. Example: "A template that calls `can` lists the `permissions` function catalog." [Template tiers](interface/templates/tiers.md)

**Governance class** (`GOVERNANCE_CLASSES`): An entity whose records decide who may write: `Policy`, `Role`, `RoleGrant`, `RoleRevocation` or `Wiring`. A wildcard permission does not match an action on one, so the policy must name that action. Example: "`Wiring` is a governance class, so `*.create` does not cover it." [Policy](data/spaces/policy.md)

**Graph spec** (`GraphSpec`): The JSON that a template writes for a graph: seeds, expansion, layout, styles, behaviours, controls, viewport and `live`. A computational need is a registered plugin that the spec names. Example: "The schema map's graph spec names the `schema` seed and the `force` layout." [Protocol](modules/graph-system/protocol.md)

**Guardian** (`GuardianPort`, `GuardianStore`): A person that the owner of an identity chose to approve a recovery of that identity. A recovery needs a set number of guardians to agree, then a waiting time that a device the owner still holds can cancel. Example: "Three guardians are set, and two must agree." [Relationships](hosts/identity/relationships.md)

**Guest link** (`GuestJoinTarget`, `parseGuestLink`, `guestLink.ts`): A web link of the form `/join/<sharedId>?host=<executorUrl>` that names a shared space and the executor to reach it through. The web target takes it to the base app and Coasys Connect, then to the space's join gate; the link makes no account. Example: "A guest link names the space a visitor opens after signing in." [Web](hosts/targets/web.md)

**Handler token** (`$invoke`, `$setLocal`, `$toggleLocal`, `$callLocal`, `$resetLocal`, `$touch`): A prop value that becomes a function the element calls on an event. A method gets exactly the `args` that the template writes. Example: "The button's `onClick` is a `$invoke` handler token." [Handler tokens](interface/schema/handlers.md)

**History** (`@we/history`, `createHistory`, `HistoryEntry`, `HistoryStore`): A private stack of this agent's own inverse writes, applied as new forward writes, in one scope. Undo puts a change back; it does not restore a snapshot. Example: "The template gives the operation a key, and `undo(key)` replays the last entry of that history." [Records](data/stores/records.md)

**Hold** (`Held`, `Holds`, `hold`): One value that the screen draws before its write comes back, by key, with the data's value at the first draw after the write as its baseline. Not the same as a module's `holds`. Example: "The hold retires when the data differs from its baseline." [Optimism](data/entities/operations/optimism.md)

**Holds** (`contributes.holds`): A store key. While it is true, the module's chrome stays on screen in a space that has not enabled the module. Not the same as a hold. Example: "The call module's `holds` is `active`, so its chrome stays while the agent opens another space during a call." [Contributions](modules/contract/contributions.md)

**Host contract** (`HOST_CONTRACTS`, `HostContract`, `CONTRACT_HOMES`, `meta.requires.contracts`): A named, versioned set of host state and actions that any host can provide, read under its namespace, such as `navigation.params`. There are thirteen: `navigation`, `view-state`, `session`, `layout`, `presence`, `identity`, `space-settings`, `appearance`, `vocabulary`, `record-types`, `workflows`, `history` and `shell`. A capability group still decides the grant. Example: "`navigation.viewNav` is a member of the `navigation` host contract." [Template tiers](interface/templates/tiers.md) — not: capability profile

**Host part** (`HOST_PART_IDS`, `HOST_PARTS`, `{ type: '$part' }`): A piece that the host draws and a template of an app places by id: `host.sidebar`, `host.rail`, `host.signIn.form`, `host.signIn.accounts`, `host.spaceGate.join`, `host.spaceGate.initialize`, `host.spacePanel.settings` and `host.createSpace.form`. Example: "The app template places the `host.sidebar` host part." [Chrome](interface/chrome/README.md)

**Host source** (`$sources` in the template bag, for example `arrangedBoard`, `calendarMonth`): A function that the host gives to expressions for a calculation the function library does not have. An expression call that is not a library function goes to a host source. Example: "`arrangedBoard` is the host source that calculates a board's columns." [Expressions](interface/schema/expressions.md)

**Host mode** (`hostMode`, `keepHostView`, the `host` shell view): The app as the host's pages while the node's hosting is on — an operator's state rather than a view of a space. It keeps only the host view and Settings open, and closes the narrow chat sheet. Example: "Start hosting opens host mode; stop hosting leaves it." [Host mode](interface/chrome/host-mode.md) — not: hosting (the node's own ports and members, in [Hosting](hosts/platform/hosting.md))

**Identity window** (`@coasys/identity-portal`, `runIdentityWindow`, `IdentityTransport`, `identityWindow.js`): The separate page that is the only one that runs a change to the identity: a window of its own on a desktop, and a page that the app leaves for on a phone. It draws the custody service's screens and sends back what the person types. Example: "The identity window shows the recovery words." [Identity window](hosts/identity/identity-window.md) — not: key window, vault window

**Interpretation** (`InterpretationKernel`, `createInterpretationRuntime`): Extraction passes that a language model runs over a collection, and the proposals that they make, which a person accepts or rejects. The host owns the runs, and a module reaches them through the `interpretation` kernel. On AD4M, a pass runs AD4M's own interpretation engine (`runInterpretation`). Example: "After a call, an interpretation pass over the transcript can propose a task." [Interpretation](modules/bundled/transcription/interpretation.md)

**Journey** (`*.e2e.mjs`, `apps/we-web/e2e/`): An end-to-end test that follows a person's path through the built web app, in Chrome, against a real executor with several accounts. Example: "The calls journey starts a call between two devices." [End-to-end tests](hosts/targets/development/e2e.md)

**Kept part** (`meta.role: 'part'`, `meta.sample`): A piece of a template that a person kept to use again: one node with the queries and local state it reads. It is stored as a `Template` record and is put into a template, never used as one. Not the same as a module part or a host part. Example: "Put the kept part into the space template." [Templates](interface/templates/README.md)

**Kernel** (`requires.kernels`, `deps.kernels`, `KERNEL_NAMES`): A host capability that a module asks for by name, as a neutral type that any host can implement. The store gets only the kernels that its manifest names. Example: "The feed module asks for the `records` and `interpretation` kernels." [Kernels](modules/contract/kernels.md)

**Launcher** (`ModuleLauncher`, `contributes.launchers`): A rail button that calls a store action and is not a panel's button. Example: "The live module's launcher is \"Follow the driver\"." [Contributions](modules/contract/contributions.md)

**Library** (`library.ts`, `BundleListing`, the `library` capability group): The templates, themes, kept parts and bundles that a person holds in we-root, to use in any space. Example: "Keep the post card in the library." [Templates](interface/templates/README.md)

**Live pool** (`LivePool`, `createLivePool`, `BackendPorts.livePool`): The part of the backend ports that keeps one backend subscription for each distinct question, however many readers ask it. Example: "The board and the inspector share one subscription through the live pool." [Template queries](interface/renderer/queries.md)

**Local state** (`$localState`, `local.<name>`, `syncParam`, `persist`): The ephemeral state that a node declares and its subtree reads as `local`. A field can mirror a query parameter or persist on the device. Example: "The search text is local state with `syncParam`." [Handler tokens](interface/schema/handlers.md)

**Manifest** (`EntityManifest`, `CORE_MANIFEST`, `CORE_DEFS`, `validateManifest`): The neutral declaration of entities, from which the record types and each backend's classes are generated or compiled. Example: "The in-memory adapter compiles the same manifest that AD4M uses." [Manifest](data/entities/manifest.md)

**Module panel** (`PanelContribution`, dock id `<moduleId>:<name>`): A surface that a module declares and that the host places in a dock, frames, opens and remembers. A panel with an icon gets a rail button. Example: "The transcript panel opens beside the call." [Contributions](modules/contract/contributions.md)

**Module part** (`contributes.parts`, `ModulePart`, `<moduleId>.<name>`): A named fragment that a module publishes and that a template places with `$part`. A part is public API. Example: "A template places `polls.pollComposer` to let members ask a question." [Contributions](modules/contract/contributions.md)

**Module rail** (`host.rail`, `core:chromeRail`, `CHROME_RAIL_PX`): The 56px chrome strip on the right that holds the module launchers and pickers, in an app that places it. WE's own app does not place it. Example: "The module rail moves down to clear the call bar." [Chrome](interface/chrome/README.md) — not: right sidebar

**Module setting** (`ModuleSetting`): One value that a module lets somebody decide, declared with its levels and its resolution. The host draws the controls, stores the answers and gives the resolved values to the store. Example: "`recordCalls` is a module setting that resolves by `restrict`." [Module settings](modules/contract/settings.md)

**Module surface** (`moduleSurface`): What a module is, derived from its contributions: `app`, `chrome`, `content` or `capability`. It decides whether the community has a switch for the module. Example: "The globe module is a `capability` module, so it has no switch." [Lint and compatibility](modules/registry/lint.md)

**Node address** (`entityAddress`, `parseAddress`, `NodeKind`): The one stable string that identifies a graph node, made and parsed only in `address.ts`. The engine treats it as opaque. Example: "Two expanders that return the same node address make one node." [Protocol](modules/graph-system/protocol.md)

**Node operator** (`$each`, `$single`, `$if`, `$agent`, `$routes`, `$animate`, `$surface`, `$part`, `$panels`, `$slot`, `$viewSlot`, `$ref`): A node whose `type` starts with `$`. It controls structure, not appearance. Example: "`$each` is the node operator for a list." [Node operators](interface/schema/operators.md)

**Node prop** (`COMPONENT_NODE_PROPS`, `nodePropsOf`): A component prop typed as an element, such as `FlipCard`'s `front`, whose node the renderer draws and gives to the component. Example: "Write the card's back face as a node prop." [Schema nodes](interface/schema/nodes.md)

**Optimism** (`@we/optimism`, `hold`, `done`, `reconcile`, `Rules`): The package of pure functions that hold values drawn before their writes come back and decide, by five rules, when to stop believing them. It is a promise about presentation, not a cache and not part of the backend contract. Example: "A live read applies the optimism rules to each prediction it draws." [Optimism](data/entities/operations/optimism.md)

**Outbox** (`@we/module-capture`): The list on the device that holds each capture until the space has stored it. Example: "The voice note stays in the outbox while the network is absent." [Capture](modules/bundled/capture.md)

**Outcome** (`ActionOutcome`, `toOutcome`, `onSuccess`, `onPending`, `onRefused`, `onFinally`): What a handler token's action ended as: done, pending or refused, with `why` and `message` where there is a reason. Example: "The template shows the `message` of the outcome in a toast." [Handler tokens](interface/schema/handlers.md)

**Panel** (`dockRegistry`, `PanelHost`, `meta.panels`, `viewState.openPanel`): A surface that a module, the editor or a template opens beside the content. The host chooses where it goes, and it is floating, snapped, displacing or maximised. The code also calls it a dock. Example: "Notes open as a floating panel." [Panels](interface/chrome/panels.md) — not: flyout

**Panel lane** (`PanelLane`, `EdgeLanes`, `$panels`, `band`): A row of panels along one axis: a band at a window edge, or a `$panels` outlet in a template. Panels that share a place in a panel lane are a group, drawn as tabs. Example: "The template's `$panels` outlet is a panel lane." [Panels](interface/chrome/panels.md)

**Personal space** (`access: 'personal'`, `createSpace`): A space whose dataset is local and not published. Example: "A personal space can still be listed in the global dataset." [Spaces](data/spaces/README.md)

**Platform adapter** (`PlatformAdapter`, `webPlatform`, `electronPlatform`, `tauriPlatform`, `previewPlatform`): The object that a target gives the app shell to say where WE runs: app URLs, desktop or not, development or not, and the optional host parts such as accounts and executor settings. It extends the platform port. Example: "The web platform adapter has no `accounts`." [Platform](hosts/platform/README.md)

**Platform port** (`PlatformPort`, `createBrowserPlatform`, `createTestPlatform`, `port.ts`): What a store reaches of the place it runs: storage, the address and history, the window, animation frames, an image codec and the drawn document. A browser target answers it with `createBrowserPlatform`, and a store test with `createTestPlatform`. Example: "The theme store writes the theme on the document through the platform port." [Platform port](hosts/platform/port.md)

**Policy** (`Policy`, `Permission`, `evaluate`, `policyInForce`, `createPolicyCheck`, `PolicyStore`, `enforcesSpaceRules`): A space's allow-list of permissions, kept as versioned `Policy` records in the space and judged at the write check where the backend declares `enforcesSpaceRules`. On another backend the policy is kept and shown, and no write is refused by it. There are no deny rules; an `except` takes away. Example: "A space with no policy reads as the open policy." [Policy](data/spaces/policy.md)

**Prediction** (`createPredictions`, `speculateOperation`, `withPredictions`, `withPredictedReads`): The writes that one invocation of a declared operation is predicted to make, drawn by every read until the real rows replace them by id. Example: "A card moves at once, because the read draws the prediction of `core.placeCard`." [Predictions](data/entities/operations/predictions.md)

**Presence** (`PresenceState`, `createHeartbeatPresence`, `derivePeers`, `PresenceStore`): The protocol on the ephemeral port that publishes where each agent is and what it is in. Liveness is measured from the age of `updatedAt` and is never sent. Example: "Presence carries only the `agentId`; the profile comes from `$identities`." [Ephemeral and presence](data/backend/ephemeral.md)

**Preview host** (`@we/app-preview`, `apps/we-preview`, `__wePreview`): The app shell over an in-memory backend and one fixture, built to render a template for a screenshot. Example: "`we-render` serves the preview host and waits for `__wePreview`." [Preview host](hosts/targets/development/preview.md)

**Primitive** (`@we/primitives`, `we-*` tags, `DesignSystemElement`): A Lit custom element with a `we-` name that holds focus, the top layer, measurement or keyboard behaviour. A template names it by its tag, and any framework renders it. Example: "`we-modal` is a primitive because it traps focus." [Primitives](interface/design-system/primitives.md)

**Protected piece** (`CredentialField`, `PROTECTED_SLOTS`, `safeMode`): A part of the interface that no template, theme, seed or bundle can replace: the password field, the safety prompts (the ids in `PROTECTED_SLOTS`) and safe mode. Example: "The install prompt is a protected piece." [Protected pieces](interface/chrome/protected-pieces.md)

**Query IR** (`@we/query`, `QueryIR`, `compileQuery`, `routeQuery`, `executeQueryIR`): The backend-neutral, versioned description of the data a template asks for, which each backend plans and lowers or refuses. Example: "`routeQuery` compiles the `$query` to the query IR before the adapter plans it." [Query planning](data/backend/queries.md)

**Reactivity port** (`ReactivityPort`, `@we/reactivity`, `solidReactivity`): The reactive primitives (`signal`, `memo`, `effect`, `untrack`, `batch`, `root`, `onCleanup`) that the prop resolvers and every store receive, so they import no framework. The Solid host supplies `solidReactivity`. Example: "A renderer for another framework supplies only its reactivity port." [Reactivity port](interface/renderer/reactivity.md)

**Record** (`RecordInstance`, `RecordStore`): One stored instance of an entity. Example: "A `Placement` record holds where one card sits on one canvas." [Entities](data/entities/README.md)

**Record page** (`/record/:entity`, `RecordPage`, `RECORD_SLOT`, `meta.recordViews`): The page of one record. It is a view slot, so a view draws it. Example: "The record page of a call is a view for the `call` kind." [View slots and record pages](interface/templates/view-slots.md)

**Record-type editor** (`shapeWizard.ts`, `ShapeDraft`, `ShapeStore`): The editor in which a person builds or changes a shape, as a draft that is checked before it is saved. Example: "The model's draft opens in the record-type editor." [Shapes](data/spaces/shapes.md) — not: shape wizard

**Relationship credential** (`CredentialView`, `PeopleStore.people`, `identity.vrc*`): A record that two people made together, in person, and that both devices keep. Each device signs it with its own key, and the executor can check it later. A credential has a context, such as friend. A space can ask for a number of credentials of one context as vouches. Example: "Ana and Ben made a relationship credential in the friend context." [Relationships](hosts/identity/relationships.md) — not: certificate

**Renderer** (`RenderSchema`, `@we/schema-solid`): The adapter that walks a schema tree, resolves each prop, maps the node operators onto Solid's control flow, and mounts each node. Example: "The renderer mounts `we-button` as a custom element." [Renderer](interface/renderer/README.md)

**Requirement** (`WorkflowState.requires`): What a workflow state asks for before a record enters it: `approvals`, which is a count of agents or a consensus rule, or `evidence`, which is records that must exist. Example: "The state Done has a requirement of two approvals." [Workflows](data/backend/workflows.md)

**Role** (colour roles such as `surface`, `text-muted`, `accent-border`; type roles `TYPE_ROLES`): A design token that says what a colour or a text style is for. A theme changes roles, and a scale position cannot express a relation that inverts between light and dark. A template's kind is its `meta.role`, and a space's `Role` record is a space role: neither is a role in this sense. Example: "Use the `text-muted` role, not a grey from the scale." [Design tokens](interface/design-system/tokens.md)

**Role revocation** (`RoleRevocation`): A record that ends a role grant. The grant itself is kept, so the space roles that an agent held at an earlier time can still be read. Example: "An admin writes a role revocation when a moderator steps down." [Policy](data/spaces/policy.md)

**Run** (`WorkflowPort.open`, `WorkflowView`): One passage through a workflow. It belongs to a record, or it is opened apart from a record and keeps its own parameters. An interpretation pass is not a run in this sense. Example: "The agreement opens a run with the arguments of the operation." [Workflows](data/backend/workflows.md)

**Safe mode** (`safeMode.ts`, `?safe`, `leaveSafeModeInto`): A state of one tab that draws only WE's own templates and themes and changes nothing. It starts from `?safe`, a key chord, or a render that did not finish. Example: "Open the tab in safe mode and choose another app." [Protected pieces](interface/chrome/protected-pieces.md)

**Scene** (`layout` in `@we/vis-core`): The shapes that `@we/vis-core` calculates from a chart. `@we/vis-solid` draws it. Example: "Another renderer can draw the same scene." [Visualisation](modules/visualisation.md)

**Schema node** (`SchemaNode`, `type`, `props`, `children`, `id`): One object in a template tree. Each node has a permanent `id`, so an edit names a node, not a position. Example: "The patch targets the schema node by its `id`." [Schema nodes](interface/schema/nodes.md)

**Seed** (`we-seed.json`, `WE_SEED`, `WeSeedModule`): The JSON file that describes one deployment: its modules, templates, views, bundles, elements, examples, space starters, embedded apps and deployment settings. The module registry is generated from its `modules` list. Example: "A module that the seed does not name is not in the bundle." [Seed](modules/registry/seed.md)

**Seed source** (`SeedSource`, `seeds.source`): A graph plugin that gives the nodes a graph starts with, before any expansion. Not the deployment seed. Example: "The `query` seed source loads the instances of one entity type." [Protocol](modules/graph-system/protocol.md)

**Setting level** (`SETTING_LEVELS`): Where a module setting's answer is stored, and who decides it: `deployment`, `agent`, `space` or `agent-in-space`. Example: "`showCallTranscripts` has only the `agent-in-space` setting level." [Module settings](modules/contract/settings.md)

**Shape** (`Shape`, `ShapeStore`, `SchemaPort.shapes`, `createJsonShapeStore`, `createAd4mShapeStore`): An entity that a space defines for itself, stored once in its backend's schema form and read and written as a manifest. Example: "`ShapeStore` registers each shape for its dataset only." [Shapes](data/spaces/shapes.md)

**Shared space** (`access: 'shared'`, `share`, `joinSpace`): A space whose dataset is published, so other agents can join it; its `Space` record's `url` is the shared id. Example: "A shared space is a neighbourhood on AD4M." [Spaces](data/spaces/README.md)

**Sidebar** (`host.sidebar`, `core:sidebar`, `SIDEBAR_PX`): The 80px chrome strip on the left that holds the spaces, the profile and settings. Example: "Maximise the panel to hide the sidebar." [Chrome](interface/chrome/README.md) — not: left rail

**Sign-in step** (`SignInStep`, `signInStep`, `signInStep.ts`): The one step the boot screen shows, computed from the boot state and the account flags: `switching`, `setUpAi`, `settingUp`, `starting`, `preparing`, `unlock`, `create`, `failed` or `ready`. Example: "The boot screen shows the password form when the sign-in step is `unlock`." [Session start](hosts/boot/session.md) — not: login step

**Slot** (`SlotContribution`, `slotRegistry`): A module's chrome at a named anchor, over the content, that stays when the agent navigates. A view slot and an app slot are different things. Example: "The transcription module's call control is a slot at the `call-controls` anchor." [Contributions](modules/contract/contributions.md)

**Space** (`Space`, `SpaceStore`): A community or a context, backed by one dataset, with a `Space` record in that dataset that holds its name, views, modules and defaults. Example: "Every member reads the same `enabledViews` from the space's `Space` record." [Spaces](data/spaces/README.md)

**Space gate** (`core:spaceGate`, `Bundle.spaceGate`): The screen at a space's address while the space cannot be drawn: the person has not joined it, or it is not set up. Example: "The space gate offers the join button." [Joining](data/spaces/join.md)

**Space role** (`Role`, `RoleGrant`, `ADMIN_ROLE` in `spaceRoles.ts`): A named group of members in one space, given by `RoleGrant` records and ended by `RoleRevocation` records. A policy permission can name it as its actor (`{ role }`). Example: "The creator holds the `admin` space role." [Policy](data/spaces/policy.md)

**Space starter** (`SpaceStarter`, seed `spaceStarters`): The records, settings and landmarks that a new space starts with, as data in a seed or a bundle. Example: "The `blank-slate` space starter makes three task states." [Creating and sharing](data/spaces/create.md)

**Space template** (`meta.role: 'space'` or no `meta.role`, `{ path: '$views' }`): A template that owns a space's chrome, arrangement and route table. It marks where the space's views go with a `$views` route, and a place whose content can change with a view slot. Example: "The space template shows the nav strip from `navigation.viewNav`." [Templates](interface/templates/README.md) — not: shell template

**Store** (`create<X>Store`, `composeStores`, `StoreRegistry`, `useStore`): A framework-neutral factory in `@we/app-shell` that holds reactive state and actions for one area, read by templates. `composeStores` builds the stores in a fixed order because each reads the stores built before it. Example: "`DatasetStore` reads the ports from `SessionStore`." [Stores](data/stores/README.md)

**Store surface** (`markState`, `markAction`, `storeSurface`): The members of a module store that a template can reach as `modules.<id>.<name>`. A member is private until the store marks it, with a required `doc`. Example: "`vote` is on the polls store surface." [Store surface](modules/contract/store-surface.md)

**System dataset** (`SYSTEM_DATASETS`, `SYSTEM_DATASET_NAMES`, `isSystemDataset`): A dataset that the host makes for itself and that is never a space: `we-root`, `we-personal` or `we-test`. Example: "The write check does not judge a write to a system dataset." [Datasets](data/stores/datasets.md) — not: system perspective

**Target** (`apps/we-web`, `apps/we-electron`, `apps/we-tauri`, `apps/we-mobile`, `@we/app-*`): An app package that runs the app shell on one kind of device. The web and desktop targets give it a platform adapter and a backend connector. A desktop target also starts the executor and the custody service. The phone target packages the build of the web target in a native shell. Example: "The phone target copies `apps/we-web/dist` unchanged." [Targets](hosts/targets/README.md) — not: wrapper app

**Template** (`TemplateSchema`, root node with `meta` and `schemaVersion`): A root schema node with `meta` and `schemaVersion` that the renderer draws against a template bag. `meta.role` says what it is: `space` (the default), `view`, `app`, `page`, `part` or `base`. Example: "The space renders its default template." [Templates](interface/templates/README.md)

**Template bag** (`buildTemplateBag`, `templateBag`, `chromeBag`): The object of stores and host contract namespaces that a template renders against. It holds only the members that the template's tier grants. Example: "`trustAgent` is not in the template bag of a space template." [Template tiers](interface/templates/tiers.md)

**Template query** (`$query`, `$queries`): A `$query` token in a template: a backend-neutral question for records of one or more entities, which the renderer turns into a live subscription. Example: "The list's `items` is a template query for `TaskBlock` records." [Template queries](interface/renderer/queries.md)

**Template tier** (`SPACE_TIER`, `APP_TIER`, `CHROME_TIER`, `PRE_SIGN_IN_TIER`, `BASE_TIER`): A list of capability groups that a template gets. A space template gets `SPACE_TIER`, and WE's own chrome gets `CHROME_TIER`. An installed app gets the groups of `APP_TIER` that the person agreed to at install. An app's sign-in screen gets `PRE_SIGN_IN_TIER`, and a base template gets `BASE_TIER`. Example: "Settings renders at the chrome template tier." [Template tiers](interface/templates/tiers.md)

**Theme** (`applyThemeVars`, `THEME_PRESETS`, `themeRegistry`): An object of settings, not a stylesheet, that becomes CSS variables on one root. It names roles and families, never the internals of a component. Example: "The space wears the `retro` theme." [Themes](interface/design-system/themes.md)

**Theme tier** (system, components, CSS; `--we-theme-<component>[--<variant>]-<key>`): One of the three levels at which a theme speaks. The system tier sets the colour families, roles, type roles, shape and density. The components tier sets one component or one variant apart from its family. The CSS tier holds effects that no setting expresses. Example: "Set the soft button radius at the components theme tier." [Themes](interface/design-system/themes.md) — not: subtheme

**Toolset** (`RecordToolset`, `toolsets`, `templateToolset`, `themeToolset`): A set of agent tools for one kind of record that holds nothing between calls. A host passes each call the record as it is stored at the time of the call and writes the properties the call returns. Example: "The template toolset gives `template_read`, `template_update` and `template_create`." [Agent tools](hosts/ai/agent-tools.md)

**Validation context** (`ValidationContext`, `buildValidationContext`): The names that the semantic validation pass checks a template against: the components and their props, the store members, the entities, the declared operations, the expression functions and the host sources. Example: "The editor adds the space's shapes to the validation context." [Validation](interface/schema/validation.md)

**View** (`meta.role: 'view'`, `meta.segment`, `meta.draws`, `Space.enabledViews`): A template that renders one part of a space. The host expands a space template's `$views` route into one route per view, at the view's URL segment. A view can also fill a view slot. Example: "Hide the calendar view for yourself." [Views](interface/templates/views.md)

**View slot** (`$viewSlot`, `expandViewSlots`, `Space.slotViews`, `?view-<slot>`): A place in a space template that one of several views can fill. It has an id, what it accepts, the subject it gives to its view, and a default. The reader's choice in the address comes first, then the community's choice, then the default. Example: "The record page is a view slot, so a community can choose another view for a task." [View slots and record pages](interface/templates/view-slots.md)

**WE app contract** (`WE_APP_CONTRACTS`, `weApp.<area>`, `we://app/<area>`, `weAppUses`): A named set of members that only WE's host provides, such as `weApp.editor`. A template that lists one in `meta.requires` says that it needs WE. Example: "Settings reads the accounts through the `weApp.session` WE app contract." [Template tiers](interface/templates/tiers.md)

**we-personal** (`SYSTEM_DATASET_NAMES.personal`, `personalDataset`): The system dataset that holds what the agent made or kept, such as notes and the Pocket, with the ordinary space schema. Nothing that repairs configuration reaches it. Example: "Agent-scoped module records live in we-personal." [Datasets](data/stores/datasets.md)

**we-root** (`SYSTEM_DATASET_NAMES.root`, `rootDataset`, `installRoot`): The system dataset that holds the app's configuration: `AgentSettings`, installed templates and themes, per-space preferences. Its schema is installed again on every boot, and a repair or a reset may touch it. Example: "The default theme is read from `AgentSettings` in we-root." [Datasets](data/stores/datasets.md) — not: root perspective

**Workflow** (`WorkflowPort`, `WorkflowDefinition`, `WorkflowCapabilities`, `WorkflowStore`): A set of rules over a record's state: the states, the moves between them, and what each state requires before a record enters it, which is approvals or evidence. Example: "The space's task states run as a workflow when one of them asks for agreement." [Workflows](data/backend/workflows.md)

**Write check** (`EntityWriteCheck`, `checkEntityWrite`, `registerEntityWriteCheck`): The one function that every record write passes before the backend makes it. The host registers it, and every backend calls it from its own write path. Example: "`SpaceStore` registers the policy check as the write check." [Write path](data/entities/writes.md)
