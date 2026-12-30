# Host contracts: members

Every member of every contract, with its shape, its arguments, its capability group and the change
events it is part of, and for state how fresh it is: `Own` for the person’s own change and `Peers`
for somebody else’s ([Freshness](README.md#freshness)), `—` where the contract promises no timing;
and whether it `Loads`: answers later than a template first draws, so its status reads `loading` until
it has ([Read status](README.md#read-status)).
The normative rules for reading this listing are in [the README](README.md); the same data, for
tooling, is [`contracts.json`](contracts.json).

| Contract | Namespace | Version | Members |
| --- | --- | --- | --- |
| [Navigation](#navigation) | `navigation` | 0.5.0 | 12 |
| [View state](#view-state) | `viewState` | 0.4.0 | 22 |
| [Session](#session) | `session` | 0.2.0 | 3 |
| [Layout](#layout) | `layout` | 0.2.0 | 6 |
| [Presence](#presence) | `presence` | 0.2.0 | 8 |
| [Identity](#identity) | `identity` | 0.5.0 | 10 |
| [Space settings](#space-settings) | `spaceSettings` | 0.6.0 | 10 |
| [Appearance](#appearance) | `appearance` | 0.4.0 | 17 |
| [Vocabulary](#vocabulary) | `vocabulary` | 0.2.0 | 5 |
| [Record types](#record-types) | `recordTypes` | 0.7.0 | 7 |
| [Workflows](#workflows) | `workflows` | 0.6.0 | 16 |
| [History](#history) | `history` | 0.1.0 | 3 |
| [Shell](#shell) | `shell` | 0.9.0 | 40 |

## navigation

**Navigation, version 0.5.0, written under `navigation`.** The address, and moving around it: where the person is, the query on the page, the sections of the space on screen, and going somewhere else. Which spaces the person holds is not here: a space template sees only the space it is in, and the list is `shell.spaces`, granted apart.

### State

| Member | Shape | Group | Events | Own | Peers | Loads | Holds |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `navigation.currentPath` | `string` | `view-state` | `address` | — | — | — | The path on screen, without its query. |
| `navigation.segments` | `string[]` | `view-state` | `address` | — | — | — | The path split at each "/", empty segments left out. |
| `navigation.templateSegments` | `string[]` | `view-state` | `address` | — | — | — | The segments below the prefix the host mounts the template under: the template’s own coordinate space, the same wherever the host puts it. |
| `navigation.params` | `Record<string, string>` | `view-state` | `address` | — | — | — | The address’s query parameters, by name, as text. A record’s id is one of these, never a segment. |
| `navigation.spacePath` | `string` | `navigation` | `space` | — | — | — | The path the space on screen’s own pages hang off, empty outside a space. For a link that must reach the space from a surface whose "~/" is its own root. |
| `navigation.viewNav` | `{ id: string, segment: string, label: string, icon: string, path: string }[]` | `navigation` | `space` | — | — | — | The sections of the space on screen, as a navigation strip reads them: those the community enabled, less those this person hid, in order. The same list the host builds the section routes from. |

### Actions

| Member | Arguments | Group | Ambient | Events | Does |
| --- | --- | --- | --- | --- | --- |
| `navigation.navigate` | `to: string`, `options?: { query?: Record<string, string> }` | `navigation` | yes | `address`, `space` | Goes to a path, resolved against the route the calling node is in: "." is that route, ".." the one above, "./x" a page below, "~/x" from the template’s root, "?q" the page on screen with that query, and an absolute path leaves the template — and may leave the space, putting another one, or none, on screen. |
| `navigation.setParam` | `name: string`, `value: string \| null`, `options?: { push?: boolean }` | `view-state` | yes | `address` | Writes one query parameter, or removes it with null. Replaces the history entry unless `push` asks for a new one. |
| `navigation.back` | none | `navigation` | yes | `address` | Goes back one history entry. Does nothing at the start of the session’s history. |
| `navigation.navigateToSpace` | `spaceId: string`, `view?: string` | `navigation` | yes | `address`, `space` | Goes to a space the person holds, by its dataset id or its shared id, and optionally to one of its sections. |
| `navigation.openRecordRef` | `ref: string` | `navigation` | yes | `address`, `space` | Goes to whatever a record reference names: the space, and the record’s own page in it. A reference naming only a dataset opens the space; one naming a person does nothing. |
| `navigation.joinSpace` | `link: string` | `navigation` | no | `address`, `space` | Asks to join the space a link names — a share link, the backend’s own address for it, or the id from either. The host always asks the person first, in a prompt of its own that names the space as the link resolves it and says that joining shares who they are with its members. Nothing changes until they agree; a refusal changes nothing, causes no event and answers as a refused action does. Agreed, the space is joined, or found among those held, and gone to as `navigateToSpace` goes to a space — unless the address already names it, which is kept with its page and query. Going to one of its pages is `navigateToSpace` with a view, which a template chains on the join’s success. |

### Events

| Event | Changes | When |
| --- | --- | --- |
| `address` | `navigation.currentPath`, `navigation.segments`, `navigation.templateSegments`, `navigation.params` | The address changed: a navigation, a query parameter written, or a step through history. |
| `space` | `navigation.spacePath`, `navigation.viewNav` | A different space is on screen, or the sections of this one changed. |

## view-state

**View state, version 0.4.0, written under `viewState`.** What the person is looking at that is not the address and is never stored in a space: the panels a template declared, which of them are open and with what, scrolling to something, and named clocks. Every host that draws a template has these, a phone and a page rendered once included.

### State

| Member | Shape | Group | Events | Own | Peers | Loads | Holds |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `viewState.panelInstances` | `{ id: string, panel: string, inputs: object, title?: string }[]` | `view-state` | `panels` | — | — | — | The panel instances open on screen: which declared panel each is of, and what it was opened with. |
| `viewState.clocks` | `Record<string, { at: number \| null, atIso: string, atLabel: string, from: number \| null, to: number \| null, progress: number, playing: boolean, speed: number, loop: boolean, canPlay: boolean, viewFrom: number \| null, viewFromIso: string, viewTo: number \| null, viewToIso: string }>` | `view-state` | `clock` | — | — | — | Named clocks: a moment being looked at and the playback that moves it. Everything naming a clock follows the same one. `at` is milliseconds since 1970, or null for "show everything". `viewFrom`/`viewTo` are the range in view — what a timeline is scrolled to, and what layers following the view draw — or null when nothing has narrowed it. |
| `viewState.reactionOrders` | `Record<string, string[]>` | `view-state` | `reactionOrders` | `held` | `on-visit` | — | By record id, the order its reaction types were settled into on a press, as type ids: what a template passes to `signalTypesByUse` as `order`, so the row the person pressed does not move under them. Emptied whenever the address changes or another space is on screen, so a record looked at again is drawn by use. |

### Actions

| Member | Arguments | Group | Ambient | Events | Does |
| --- | --- | --- | --- | --- | --- |
| `viewState.openTemplatePanel` | `panelId: string` | `view-state` | yes | — | Puts back a declared panel that was closed. Not an instance of its own, so `panelInstances` does not change; where the host provides layout, the arrangement does (its `layout` event). |
| `viewState.closeTemplatePanel` | `panelId: string` | `view-state` | yes | — | Closes a panel the template declared, by its id. Not an instance, so `panelInstances` does not change; where the host provides layout, the arrangement does (its `layout` event). |
| `viewState.openPanel` | `panelId: string`, `inputs?: object`, `options?: { key?: string, title?: string }` | `view-state` | yes | `panels` | Opens another instance of a declared panel with these inputs, or brings forward the one already open with the same inputs (or `key`). |
| `viewState.dragPanel` | `panelId: string`, `inputs?: object`, `pointer: { x: number, y: number, pointerId?: number }`, `options?: { key?: string, title?: string }` | `view-state` | yes | `panels` | Takes an instance out by the pointer that is dragging it. Nothing opens while the pointer is held: the snap guides and an outline show where it would go, and the instance is opened as `openPanel` does at the snap point or lane edge under the pointer when it is released there. Released over none, or cancelled, nothing opens. An instance already open with these inputs is moved, not opened again. Only while a press is held. Answers when the pointer is let go: the instance id, or an empty string where nothing opened. |
| `viewState.revealPanel` | `panelId: string`, `inputs?: object`, `options?: { key?: string }` | `view-state` | yes | — | Brings forward the instance `openPanel` opened with these inputs, and answers its id; answers an empty string, and does nothing, where none is open. |
| `viewState.closePanel` | `instanceId: string` | `view-state` | yes | `panels` | Closes an instance `openPanel` opened. |
| `viewState.scrollToId` | `id: string` | `view-state` | yes | — | Scrolls the element with that id into view. |
| `viewState.play` | `name: string` | `view-state` | yes | `clock` | Plays the clock from where it is, or from the start; does nothing with no range to cross. |
| `viewState.pause` | `name: string` | `view-state` | yes | `clock` | Stops the clock where it is. |
| `viewState.toggle` | `name: string` | `view-state` | yes | `clock` | Plays or pauses the clock. |
| `viewState.seek` | `name: string`, `at: number \| string \| null` | `view-state` | yes | `clock` | Shows that moment, in milliseconds or as an ISO date; null shows everything again. |
| `viewState.seekProgress` | `name: string`, `fraction: number` | `view-state` | yes | `clock` | Shows the moment that far through the clock’s range, from 0 to 1. |
| `viewState.setSpeed` | `name: string`, `speed: number` | `view-state` | yes | `clock` | Plays faster or slower; 2 is twice as fast, and 1 the default. |
| `viewState.setLoop` | `name: string`, `loop: boolean` | `view-state` | yes | `clock` | Starts again at the end rather than stopping. |
| `viewState.configure` | `name: string`, `settings: { from?: number \| string, to?: number \| string, speed?: number, duration?: number \| string, rate?: number, loop?: boolean, viewFrom?: number \| string \| null, viewTo?: number \| string \| null }` | `view-state` | yes | `clock` | Sets several things at once: a fixed range, how long the whole range takes to play, a fixed pace (`rate` 1 is real time), or the range in view. |
| `viewState.setView` | `name: string`, `from: number \| string \| null`, `to: number \| string \| null` | `view-state` | yes | `clock` | Shows that range — milliseconds or ISO dates, either order — on everything following the clock; null for either clears it, and followers show everything again. Not kept inside the playing range, and the moment does not move. |
| `viewState.zoomView` | `name: string`, `factor: number`, `around?: number \| string \| null` | `view-state` | yes | `clock` | Zooms the range in view: 2 shows twice as long, 0.5 half as long, keeping `around` in place (by default the moment, else the middle). With no view yet it zooms the playing range; never narrower than a second. |
| `viewState.panView` | `name: string`, `by: number \| string` | `view-state` | yes | `clock` | Moves the range in view later by milliseconds or a span (`"7d"`), earlier when negative (`"-7d"`). Does nothing with no view. |
| `viewState.holdReactionOrder` | `record: string`, `ids: string[]` | `view-state` | yes | `reactionOrders` | Holds the order a record’s reaction types are drawn in now, as type ids, until the address changes. Called by a reaction’s own press, before the reaction is written. |

### Events

| Event | Changes | When |
| --- | --- | --- |
| `panels` | `viewState.panelInstances` | A panel instance opened or closed. |
| `clock` | `viewState.clocks` | A clock moved, started, stopped or was reconfigured. A playing clock changes on every frame it moves. |
| `reactionOrders` | `viewState.reactionOrders` | An order was held, or the address changed or another space came on screen and every order went. |

## session

**Session, version 0.2.0, written under `session`.** Signing in, met at the depth a template chooses: the whole of it as the host’s part, the current step described as data for the template to draw in its own style, or the step alone for a template redrawing each state. Never a secret: a password is the host’s own field, placed by the template and read by the host.

Defined by [host-contracts/session.md](../host-contracts/session.md): each member names its section.

### State

| Member | Shape | Group | Events | Own | Peers | Loads | Defined by | Holds |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `session.signInStep` | `'switching' \| 'setUpAi' \| 'settingUp' \| 'starting' \| 'waitingOnPerson' \| 'preparing' \| 'unlock' \| 'create' \| 'failed' \| 'ready'` | `session` | `signIn` | — | — | — | [host-contracts/session.md#the-requirement](../host-contracts/session.md#the-requirement) | Which state signing in is in. `ready` is signed in; `unlock` and `create` ask the person something; `failed` could not start; `waitingOnPerson` waits on the person in another window and offers Start again; the rest are waits. |
| `session.signIn` | `{ step: string; title: string; message: string; fields: { id: string; name: string; label: string; control: 'text' \| 'credential' \| 'image'; required: boolean; rules: object[]; options: object[]; placeholder: string; accept: string; initial: string; purpose: '' \| 'current' \| 'new' }[]; actions: { id: string; label: string; primary: boolean }[]; error: string; busy: boolean; part: string }` | `session` | `signIn` | — | — | — | [host-contracts/session.md#the-described-step](../host-contracts/session.md#the-described-step) | The current step, described: what it asks for as a record form’s rows (a `credential` row is the host’s password field, placed with its `purpose`), what can be done, why the last attempt failed, whether an answer is being acted on, and a host part to place for what cannot be described. |

### Actions

| Member | Arguments | Group | Ambient | Events | Defined by | Does |
| --- | --- | --- | --- | --- | --- | --- |
| `session.submitSignIn` | `action: string`, `values?: Record<string, unknown>` | `session` | no | `signIn` | [host-contracts/session.md#answering-a-step](../host-contracts/session.md#answering-a-step) | Answers the current step with one of its actions and its fields’ values by name, never a password. Ends done, or refused with `no-step` when the step has moved on, `invalid` for a value it refuses, or `failed`. |

### Events

| Event | Changes | When |
| --- | --- | --- |
| `signIn` | `session.signInStep`, `session.signIn` | Signing in moved to another step, or the step it is on changed: an answer is being acted on, or why the last one failed. |

### Elements

| Element | Props | Is |
| --- | --- | --- |
| `CredentialField` | `purpose`: `current` to prove who the person is, `new` to set a credential. `onSubmit`: Fired when the person finishes typing (Enter), with nothing: the value stays with the host. | The host’s credential field, placed for a `credential` row. What is typed reaches the host and never the template; `session.submitSignIn` reads it from here. |

## layout

**Layout, version 0.2.0, written under `layout`.** How the panels a template declared are arranged on a screen that docks them in lanes: which lanes are folded away, whether the person has moved anything from where the template put it, and putting it all back. A host that draws panels one at a time, or not at all, leaves this contract out and still provides view-state.

### State

| Member | Shape | Group | Events | Own | Peers | Loads | Holds |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `layout.layoutDirty` | `boolean` | `view-state` | `layout` | — | — | — | One of the template’s declared panels has been moved, resized or closed, or a lane folded — what a "reset layout" control is gated on. False for a template declaring no panels. |
| `layout.collapsedLanes` | `string[]` | `view-state` | `layout` | — | — | — | The lanes of the template on screen the person has folded away, by name. |

### Actions

| Member | Arguments | Group | Ambient | Events | Does |
| --- | --- | --- | --- | --- | --- |
| `layout.toggleLane` | `lane: string` | `view-state` | yes | `layout` | Folds a lane away, or brings it back. Its contents stay mounted while folded. |
| `layout.setLaneCollapsed` | `lane: string`, `collapsed: boolean` | `view-state` | yes | `layout` | Folds a lane away or brings it back, as said rather than flipped. |
| `layout.focusInLane` | `lane: string` | `view-state` | yes | — | Moves focus into a lane just brought back: its selected row, else its first control. What the way back from a view covering the lane calls after `setLaneCollapsed`, so the keyboard is left on screen. Nothing a contract reads changes. |
| `layout.resetTemplateLayout` | none | `view-state` | yes | `layout` | Puts every declared panel back as the template declared it, reopening the closed ones and unfolding every lane. |

### Events

| Event | Changes | When |
| --- | --- | --- |
| `layout` | `layout.layoutDirty`, `layout.collapsedLanes` | A declared panel moved, resized, closed or was put back, or a lane folded or unfolded. Closing or reopening a declared panel through view-state is one of these too. |

## presence

**Presence, version 0.2.0, written under `presence`.** Who else is in the space on screen right now, and what this person says about themselves to them. Nothing here is stored: it is said while the person is present and gone when they are not.

### State

| Member | Shape | Group | Events | Own | Peers | Loads | Holds |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `presence.available` | `boolean` | `presence` | `roster` | — | — | — | There is anybody to be present to here. False in a personal space; gate presence on it rather than drawing an empty roster. |
| `presence.peers` | `PresentAgent[]` | `presence` | `roster` | — | — | — | Every peer known in the space on screen, offline included, most recently seen first. A PresentAgent is { did, name, avatar, tone, focus, activities, availability }. |
| `presence.online` | `PresentAgent[]` | `presence` | `roster` | — | — | — | The peers who are not offline: who is here. |
| `presence.onlineHere` | `PresentAgent[]` | `presence` | `roster` | — | — | — | The peers on the same page as this person, for a presence strip on a page. It changes when they move and when this person does. |
| `presence.availability` | `'available' \| 'busy' \| 'away' \| 'invisible'` | `presence` | `self` | — | — | — | What this person says about their own availability, as it is published to others: available until they say otherwise. What their own presence dot reads. |

### Actions

| Member | Arguments | Group | Ambient | Events | Does |
| --- | --- | --- | --- | --- | --- |
| `presence.setAvailability` | `availability: 'available' \| 'busy' \| 'away' \| 'invisible'` | `presence` | no | `roster`, `self` | Sets the status said with this person’s presence. Invisible stops saying anything at all. |
| `presence.setActivity` | `activity: { type: string, id?: string, nodeId?: string, [key: string]: unknown }` | `presence` | no | `roster` | Says or replaces what this person is doing — in a call, editing or typing into a record, claiming some work — keyed by its type and id. |
| `presence.clearActivity` | `type: string`, `id?: string` | `presence` | no | `roster` | Withdraws an activity; with no id, every one of that type. |

### Events

| Event | Changes | When |
| --- | --- | --- |
| `roster` | `presence.available`, `presence.peers`, `presence.online`, `presence.onlineHere` | Somebody arrived, left, moved, or changed what they say about themselves — this person included, so their own move to another page, which changes who shares it, is one too. |
| `self` | `presence.availability` | This person changed what they say about their own availability. |

## identity

**Identity, version 0.5.0, written under `identity`.** Who people are, as their profiles say: the person viewing, the people of the space on screen, and anybody a template has a DID for — and whom the person viewing has muted and what they have read. A person may write from several devices, each signing with a DID of its own; the host answers every one of those DIDs as the person. Profiles only — never keys, devices or accounts.

### State

| Member | Shape | Group | Events | Own | Peers | Loads | Holds |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `identity.ownProfile` | `{ did: string, name: string, firstName?: string, lastName?: string, handle?: string, bio?: string, avatar?: string, coverImage?: string, location?: object } \| undefined` | `identity` | `profiles` | — | — | yes | The viewing person’s own profile. `name` is assembled for display and never empty; ask firstName, lastName or handle whether they have set one. |
| `identity.profiles` | `AgentProfileSummary[]` | `identity` | `profiles` | — | — | — | Every profile the host holds, each { did, name, firstName, lastName, handle, bio, avatar, coverImage, location }. Look one up by DID; `$agent` asks for one the host does not hold yet. A DID that one of a person’s devices writes under is answered with that person’s profile, here and in `$agent`, so a record’s author finds the person whichever device wrote it. |
| `identity.memberDids` | `string[]` | `identity` | `members` | — | — | — | The DIDs of everybody in the space on screen, the viewing person included: one DID per person, however many of their devices joined. |
| `identity.ownDids` | `string[]` | `identity` | `self` | — | — | — | Every DID that is the viewing person — whichever of their devices wrote a record, and the DID they are listed under among members and profiles. "Is this me" is `X in identity.ownDids`: a record’s author, a member, a holder. This device’s DID comes first and the one the person is listed under last, so `last(identity.ownDids)` is the same on every one of their devices. Never empty once somebody is signed in. |
| `identity.mutedDids` | `string[]` | `content` | `muted` | `held` | `on-visit` | — | The DIDs the viewing person has muted, in every space. Theirs alone: a template hides what these people wrote on this person’s screen, and nothing is removed for anybody else. A muted person is listed under every DID the host knows them by, so `author in identity.mutedDids` hides what any of their devices wrote. |
| `identity.readMarkers` | `{ nodeId: string, lastReadAt: string }[]` | `content` | `read` | `held` | `on-visit` | — | When the viewing person last read each node of the space on screen, one row per node they have opened there; no other space’s. Theirs alone, like the mute list. No row means never read. A list rather than a map keyed by node id: find the row with find(identity.readMarkers, { nodeId: … }). |

### Actions

| Member | Arguments | Group | Ambient | Events | Does |
| --- | --- | --- | --- | --- | --- |
| `identity.markRead` | `nodeId: string` | `content` | yes | `read` | Notes that the viewing person has read a node of the space on screen, now. Their own and nobody else’s, so it may run with nobody asking: opening a thread is reading it. |
| `identity.updateOwnProfile` | `fields: { firstName?: string, lastName?: string, handle?: string, bio?: string }` | `agent` | no | `profiles` | Changes what the viewing person says about themselves: the fields given, and only those. |
| `identity.setOwnProfileImage` | `field: 'avatar' \| 'coverImage'`, `image: File \| null` | `agent` | no | `profiles` | Sets the viewing person’s picture or cover image to an image they chose, or removes it with null. The host stores the image as it stores images. |
| `identity.updateOwnLocation` | `update: { latitude?: number, longitude?: number, city?: string, country?: string }` | `agent` | no | `profiles` | Changes where the viewing person says they are. What is not given is kept from where they said before; with no latitude and longitude given or kept, nothing changes. |

### Events

| Event | Changes | When |
| --- | --- | --- |
| `profiles` | `identity.ownProfile`, `identity.profiles` | A profile arrived or changed. |
| `members` | `identity.memberDids` | Somebody joined or left the space on screen, or a different space is on screen. |
| `self` | `identity.ownDids` | Somebody signed in or out, or the viewing person gained or lost a device. |
| `muted` | `identity.mutedDids` | The viewing person muted or unmuted somebody. |
| `read` | `identity.readMarkers` | The viewing person opened a node, so its read marker moved forward; or a different space is on screen, with its own markers. |

## space-settings

**Space settings, version 0.6.0, written under `spaceSettings`.** The space a template is drawn in, what this person sees of it, and their own settings for it. Pinned to the space on screen — a template cannot reach another space through these. What every member sees is data: the space’s own record (its name, pictures and defaults, read as `currentSpace`) and its rules (`policy`), changed by the space’s operations. What only this person sees is the host’s: the sections and modules they hide and their own module settings.

### State

| Member | Shape | Group | Events | Own | Peers | Loads | Defined by | Holds |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `spaceSettings.currentSpace` | `Space \| null` | `content` | `space` | `held` | `live` | — | [records/README.md#records-and-their-metadata](../records/README.md#records-and-their-metadata) | The Space record of the space on screen (name, description, avatar, coverImage, hue, defaultTemplateId, defaultThemeId, location, root, and its other fields). On arrival in a space the host holds, this reads the record the host already has at once, then the space’s own read when it answers. Null only outside a space, or for a space the host has never read. |
| `spaceSettings.canAdministerCurrentSpace` | `boolean` | `navigation` | `space` | — | — | — | — | Whether this person administers the space on screen: they hold its `admin` role, or made it while nobody does; a personal space is its owner’s. Where the backend does not enforce the space’s rules it is true for everybody in the space: to show whether they hold the `admin` role, read `spaceSettings.policy.roles`. The same answer the operations only an administrator may run check, under every set of rules — including rules nobody may change, or that give changing them to another role, since whether somebody may change the rules is a separate question (`can` with `Policy.edit`). Gate a settings control on it, not on who wrote a record. |
| `spaceSettings.myModuleSettings` | `{ group: string, groupLabel: string, key: string, label: string, description: string, type: string, options: object[], value: unknown, source: string, set: boolean, locked: boolean, lockedBy: string }[]` | `space-settings` | `settings` | `held` | `on-visit` | — | — | The settings this person has for the capabilities of the space on screen, as rows a screen draws: `value` resolved across every level, `source` the level that decided it, `set` whether this person holds one, `locked` whether a level above forces it. |
| `spaceSettings.viewSlots` | `{ id: string, label: string, accepts: { subject: string, entity?: string, kind?: string }, options: { id: string, name: string, icon: string, entity?: string, kind?: string, editable: boolean, fromSpace: boolean }[], recordOptions?: { id: string, name: string, icon: string, entity?: string, kind?: string, editable: boolean, fromSpace: boolean }[], chosen: string }[]` | `navigation` | `space` | — | — | — | — | The view slots (`$viewSlot`) of the space template on screen, each with the views that fit what it shows and the view the community chose for it: what a switcher beside a slot lists and the space’s settings offer. `chosen` is the community’s choice, empty for the template’s own; a reader’s own choice is the address’s (`navigation.params['view-<slot>']`), and the community’s changes through the space’s operation (`ops.core.setSlotView`). An option is `editable` where it can be changed where it is drawn, and `fromSpace` where it is the space’s own. A slot that takes any record also has `recordOptions`: the views that draw one type of record (a work item’s page), each with its `entity`, which a list of views draws under that type’s shape. They are not choices for the slot, so `options` leaves them out. |
| `spaceSettings.policy` | `{ loaded: boolean, preset: string \| null, format: number, permissions: object[], frozen: boolean, me: string \| null, roles: string[], sentences: string[] }` | `content` | `policy` | `landed` | `live` | — | [policy/README.md](../policy/README.md) | The space on screen’s policy, as the host reads it for the viewing person: what `canAt({ record })` — every action on a record, open or closed with why — and `can({ policy, action, record })` decide from. `preset` names the preset it is exactly, or is null for one the community wrote; `permissions` are its rules as the space holds them; `roles` the roles the viewing person holds here; `sentences` each rule in the host’s words. It decides what to offer only; every write is judged again when it is made. |
| `spaceSettings.wirings` | `{ bundle: string, slots: { slot: string, kind: 'role' \| 'part', hint: string, to?: string, uses: { workflow: string, state: string }[] }[] }[]` | `space-settings` | `wiring` | `landed` | `on-visit` | — | [policy/README.md](../policy/README.md) | Which of the space on screen’s roles and kinds of involvement fill each installed app’s slots — the names an app’s workflows count people by — one entry per app that declares any, read from the newest version of the app’s `Wiring` record. A role slot is filled by a role’s slug, a part slot by a kind of involvement’s; `to` is absent while a slot is unwired, and a step counting an unwired slot refuses every ask into it as `unwired`. `uses` lists the steps that count the slot. Changed only by whoever may take `Wiring.edit`. |

### Actions

| Member | Arguments | Group | Ambient | Events | Defined by | Does |
| --- | --- | --- | --- | --- | --- | --- |
| `spaceSettings.prepareSpaceImage` | `field: 'avatar' \| 'coverImage'`, `image: File` | `space-settings` | no | — | — | Makes a picture the person chose into what the space’s record stores for that field — sized for it — and answers with it, for `ops.core.setSpaceImage` to write. Stores nothing itself. |
| `spaceSettings.setViewVisible` | `viewId: string`, `visible: boolean` | `space-settings` | no | `space` | — | Shows or hides a section for this person only, without changing what the community has. The sections `navigation` lists follow (its `space` event). |
| `spaceSettings.setModuleVisible` | `moduleId: string`, `visible: boolean` | `space-settings` | no | — | — | Shows or hides a module for this person only, without changing what the community runs. Nothing else in a contract reads which modules this person hides, so no event follows. |
| `spaceSettings.setMyModuleSetting` | `group: string`, `key: string`, `value?: unknown` | `space-settings` | no | `settings` | — | Sets this person’s own value of one setting in the space on screen; with no value, clears it. |

### Events

| Event | Changes | When |
| --- | --- | --- |
| `space` | `spaceSettings.currentSpace`, `spaceSettings.canAdministerCurrentSpace`, `spaceSettings.viewSlots` | The space on screen changed, or a different one is on screen, or what its template’s view slots offer changed. |
| `settings` | `spaceSettings.myModuleSettings` | A setting changed at any level this person’s value resolves through. |
| `policy` | `spaceSettings.policy` | The space’s policy changed, or a different space is on screen. |
| `wiring` | `spaceSettings.wirings` | An app’s slots were wired again in this space, or a different space is on screen. |

## appearance

**Appearance, version 0.4.0, written under `appearance`.** Which template and theme this person is looking at, and what they may choose between: the templates and themes on offer here, the ones on screen, switching between them, and this person’s own choice for the space on screen. Choosing is always this person’s own — it changes what they see and nothing anybody else does. A space’s defaults are its record’s, and change through operations.

### State

| Member | Shape | Group | Events | Own | Peers | Loads | Holds |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `appearance.switcherGroups` | `{ label: string, items: { id: string, name: string, icon: string, editable: boolean, renders: string[] }[] }[]` | `appearance` | `templates` | — | — | — | The templates this person may switch to here, grouped as a switcher lists them: the space’s own, this person’s, and those the host brings. A row’s `id` is the host’s key for that choice — what `switchTemplate` takes and `currentSwitcherId` names — and `editable` says whether it can be changed in place rather than copied first. `renders` names the record types the template declares it draws (its `recordViews` and `draws`), usually none. |
| `appearance.currentSwitcherId` | `string` | `appearance` | `template` | — | — | — | The id of the switcher row for the template on screen. |
| `appearance.templateOverrideOptions` | `{ label: string, value: string }[]` | `appearance` | `templates` | — | — | — | What this person may choose to see in the space on screen instead of its default template, as a picker lists it: following the space, following their own default, then every template they have. A `value` is what `setSpaceTemplateOverride` takes. |
| `appearance.builtInThemes` | `Theme[]` | `appearance` | `themes` | — | — | — | The themes the host brings itself. A Theme is { id, name, … }. |
| `appearance.installedThemes` | `Theme[]` | `appearance` | `themes` | `held` | `on-visit` | — | The themes this person keeps for themselves, which follow them into every space. |
| `appearance.spaceThemes` | `Theme[]` | `appearance` | `themes` | `held` | `on-visit` | — | The themes the space on screen holds; empty outside a space. |
| `appearance.themeOverrideOptions` | `{ label: string, value: string }[]` | `appearance` | `themes` | — | — | — | What this person may choose to see in the space on screen instead of its default theme, as `templateOverrideOptions` lists templates. A `value` is what `setSpaceThemeOverride` takes. |
| `appearance.currentThemeId` | `string` | `view-state` | `theme` | — | — | — | The id of the theme on screen: this person’s choice for the space on screen where they made one; else the space’s default or a theme the template on screen brings, the space’s first when that template is the space’s own default; else their own default. |
| `appearance.spaceThemePinned` | `boolean` | `appearance` | `theme` | — | — | — | This person has chosen a theme for the space on screen other than the one that would show anyway — whether a "use the space’s theme" control has anything to undo. |
| `appearance.brand` | `{ active: boolean, name: string, mark: string, wordmark: string, about: string, aboutPage: string, words: { how?: string, record?: string, records?: string, recordType?: string, recordTypes?: string } }` | `appearance` | `brand` | — | — | — | The app in use, as it names and draws itself: `active` while an app brings a brand of its own, its `name` (the host’s own name otherwise), its `mark` and `wordmark` as image addresses (empty for none), a sentence `about` it, and the id of its own About page (empty for none), which `shell.openView('about')` opens. `words` is what the app calls some of the host's own things: `how`, the space panel's How it works area, and `recordType` and `recordTypes`, what it calls a kind of record and their list there (`shape`, `Shapes`). A word it leaves out is absent, so read one with a fallback. |
| `appearance.themeMode` | `'light' \| 'dark' \| 'system'` | `appearance` | `theme` | `held` | `on-visit` | — | Whether this person sees the light side of themes, the dark one, or whichever their system asks for. |

### Actions

| Member | Arguments | Group | Ambient | Events | Does |
| --- | --- | --- | --- | --- | --- |
| `appearance.switchTemplate` | `id: string` | `appearance` | no | `template`, `theme` | Shows the template a switcher row offers, by the row’s id, keeping the section on screen where the template has it — and the theme it brings, where it brings one. For now only: entering the space again shows what its default and this person’s choice say. |
| `appearance.setSpaceTemplateOverride` | `value: string` | `appearance` | no | `template`, `templates`, `theme` | Chooses what this person sees in the space on screen instead of its default template, by a `templateOverrideOptions` value, and shows it, with the theme it brings where it brings one. Theirs alone: nobody else’s screen changes. |
| `appearance.applyTheme` | `themeId: string` | `appearance` | no | `theme` | Shows a theme where this person is: chosen for the space on screen, or as their own default outside a space. |
| `appearance.clearSpaceThemePin` | none | `appearance` | no | `theme` | Withdraws this person’s choice of theme for the space on screen, so its default shows again. |
| `appearance.setSpaceThemeOverride` | `value: string` | `appearance` | no | `theme`, `themes` | Chooses what this person sees in the space on screen instead of its default theme, by a `themeOverrideOptions` value, and shows it. |
| `appearance.setThemeMode` | `mode: 'light' \| 'dark' \| 'system'` | `agent` | no | `theme` | Chooses the light side, the dark one, or the system’s, for this person everywhere. |

### Events

| Event | Changes | When |
| --- | --- | --- |
| `templates` | `appearance.switcherGroups`, `appearance.templateOverrideOptions` | The templates on offer changed — a different space is on screen, or one was added or removed — or what the space and this person default to did. |
| `template` | `appearance.currentSwitcherId` | A different template is on screen. |
| `themes` | `appearance.builtInThemes`, `appearance.installedThemes`, `appearance.spaceThemes`, `appearance.themeOverrideOptions` | The themes on offer changed — a different space is on screen, or one was added or removed — or what the space and this person default to did. |
| `theme` | `appearance.currentThemeId`, `appearance.spaceThemePinned`, `appearance.themeMode` | A different theme is on screen, or this person’s choice for the space on screen changed. |
| `brand` | `appearance.brand` | A different app is in use, or the app in use changed how it names or draws itself. |

## vocabulary

**Vocabulary, version 0.2.0, written under `vocabulary`.** The words the space on screen has for its work: the states a task moves through and the kinds of part people have in a record, each in the community’s order and read the same way on every host, with the ones still offered. The `TaskState` and `InvolvementType` records stay the truth: they are changed through operations (`ops.core.*`), and a template may still `$query` them. A host providing this contract MUST order and normalise the rows by the rules its vectors record (`vectors/vocabularyOrder.json` in the reference host): task states by the community’s order (`Space.taskStates`), then by what each counts as (open, active, blocked, done, cancelled), then by slug, then by id; kinds by what each means (responsible, reviewing, committed, interested, declined), then by slug, then by id, leaving out a kind with no slug — slugs and ids compared by code point.

Defined by [workflows/definition.md](../workflows/definition.md): each member names its section.

### State

| Member | Shape | Group | Events | Own | Peers | Loads | Defined by | Holds |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `vocabulary.taskStates` | `{ id: string, slug: string, name: string, semantic: 'open' \| 'active' \| 'blocked' \| 'done' \| 'cancelled', icon: string, color: string, retired: boolean, approvals: number, approverKind: string, evidence: { entity: string, where?: Record<string, string \| number \| boolean>, via: string, min: number }[] }[]` | `content` | `taskStates` | `held` | `live` | yes | [workflows/definition.md#states](../workflows/definition.md#states) | Every state the space’s tasks can be in, withdrawn ones included, in the order above; empty while its status reads `loading` (`taskStatesStatus`). `slug` is what `TaskBlock.status` holds, and a rename keeps it. A field a record does not hold reads as its default: a name as the slug, an unknown semantic as `open`, approvals as 1, an approver kind as anybody’s (empty). `evidence` is what must be there before a task enters the state, each requirement as stored: an entity, conditions on it, the relation the task holds it through (empty for anywhere) and how many; `requirementLabel` words one. |
| `vocabulary.offeredTaskStates` | `{ id: string, slug: string, name: string, semantic: 'open' \| 'active' \| 'blocked' \| 'done' \| 'cancelled', icon: string, color: string, retired: boolean, approvals: number, approverKind: string, evidence: { entity: string, where?: Record<string, string \| number \| boolean>, via: string, min: number }[] }[]` | `content` | `taskStates` | `held` | `live` | yes | [workflows/definition.md#states](../workflows/definition.md#states) | The states a person should be offered: `taskStates` without the withdrawn ones. Work already in a withdrawn state keeps it. |
| `vocabulary.involvementKinds` | `{ id: string, slug: string, name: string, semantic: 'responsible' \| 'reviewing' \| 'committed' \| 'interested' \| 'declined', reflexive: boolean, appliesTo: string[], icon: string, color: string, retired: boolean }[]` | `content` | `involvementKinds` | `held` | `live` | yes | [host-functions/catalogs.md#involvements](../host-functions/catalogs.md#involvements) | Every kind of part a person can have in a record here — assigned, reviewing, going — withdrawn ones included, in the order above; empty while its status reads `loading` (`involvementKindsStatus`). `slug` is what `Involvement.kind` holds. A `reflexive` kind is one a person takes for themselves (an answer, such as going), rather than one somebody gives them. `appliesTo` lists the kinds of record it is offered on, empty for every kind; an unknown semantic reads as `responsible`. |
| `vocabulary.offeredInvolvementKinds` | `{ id: string, slug: string, name: string, semantic: 'responsible' \| 'reviewing' \| 'committed' \| 'interested' \| 'declined', reflexive: boolean, appliesTo: string[], icon: string, color: string, retired: boolean }[]` | `content` | `involvementKinds` | `held` | `live` | yes | [host-functions/catalogs.md#involvements](../host-functions/catalogs.md#involvements) | The kinds a person should be offered: `involvementKinds` without the withdrawn ones. |
| `vocabulary.taskFlow` | `string \| undefined` | `content` | `taskStates` | `landed` | `live` | yes | [workflows/definition.md](../workflows/definition.md) | The name of the workflow the host keeps from the space’s task states, where any of them asks for agreement before a task enters it (more than one approval, an approver kind, or something that must be there first); no value where none does, or where the host has no workflows. Moving a task into a state that asks is a move through this workflow, and its runs say which tasks are waiting. |

### Events

| Event | Changes | When |
| --- | --- | --- |
| `taskStates` | `vocabulary.taskStates`, `vocabulary.offeredTaskStates`, `vocabulary.taskFlow` | A task state was made, changed, withdrawn or brought back, or the community reordered them; or a different space is on screen. |
| `involvementKinds` | `vocabulary.involvementKinds`, `vocabulary.offeredInvolvementKinds` | A kind of involvement was made, changed, withdrawn or brought back; or a different space is on screen. |

## record-types

**Record types, version 0.7.0, written under `recordTypes`.** The kinds of record the space on screen knows of, and how each is drawn, made and named: WE’s own and the modules’, the record types the community defined (which win over a built-in of the same name), and the classes the space already held that nothing here declares. What lets a template draw a record of a type it was not written for — a record type a community defined this morning is drawn at once. Read-only: a community defines a record type in its settings, and records are written through `record.*` and operations. Derived from the declarations by rules its vectors record (`vectors/recordCatalog.json` in the reference host), so two hosts draw a record the same way; labels sort by code point.

Defined by [records/record-types.md](../records/record-types.md): each member names its section.

### State

| Member | Shape | Group | Events | Own | Peers | Loads | Defined by | Holds |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `recordTypes.displays` | `Record<string, { entity: string, label: string, plural: string, icon: string, title: string, summary: string, media: string, mediaRelation: string, fields: { name: string, label: string, kind: string, role: 'title' \| 'summary' \| 'media' \| 'detail', options: string[], vocabulary: string, target: string, many: boolean }[] }>` | `content` | `recordTypes` | `landed` | `on-visit` | yes | [template/record-display.md#a-display](../template/record-display.md#a-display) | How a record of each kind is drawn, by entity name: what many of them are called (`plural`, "Action items"), the property naming it (`title`), the one beneath (`summary`), its picture (`media`, or `mediaRelation` for an image it links to), and every field worth showing, in order. A field whose values are a community vocabulary names it (`vocabulary`, such as `taskState`), and its `options` are the community’s own — a task’s `status` offers the space’s state slugs, not the three a record type declares. Index it by a row’s type: `recordTypes.displays[row.__subjectClass]`. |
| `recordTypes.kinds` | `{ label: string, value: string, icon: string, hue: string, group: string }[]` | `content` | `recordTypes` | `landed` | `on-visit` | yes | [template/record-display.md#a-display](../template/record-display.md#a-display) | Every kind that can be shown, each with its name, glyph and the palette hue it is drawn in where the community chose no colour: what can be made, then what can only be shown (a drawn connection, the space’s vocabulary, every built-in block). |
| `recordTypes.creatable` | `{ label: string, value: string, icon: string, hue: string, group: string, description: string, via: 'form' \| 'composer' }[]` | `content` | `recordTypes` | `landed` | `on-visit` | yes | [records/record-types.md#a-record-type](../records/record-types.md#a-record-type) | What a person can make here, the community’s own record types first, then the built-ins, each group by label. `via` says how one is made: a surface that can only host a form lists the `form` ones. |
| `recordTypes.declared` | `{ name: string, source: 'core' \| 'module' \| 'space' \| 'foreign', plumbing: boolean, properties: string[], nameProperty?: string, interpretationHint?: string, adoption?: 'auto' \| 'never', label: string, icon: string, authorable: boolean, blockable: boolean, composed: boolean, authoring: string[] \| null, fields: Record<string, { type: string, required?: boolean, default?: string \| number \| boolean \| null, options?: (string \| number)[], format?: 'file', control?: string }>, relations: Record<string, { target: string, many: boolean }>, shapeId?: string, targetClass?: string }[]` | `content` | `recordTypes` | `landed` | `on-visit` | yes | [records/record-types.md#a-record-type](../records/record-types.md#a-record-type) | Every class the space knows of, each once, from where its name resolves: the community’s record types, the built-ins, the modules’, then the classes the space holds that none of those names (`foreign`), each group by name. `plumbing` marks the host’s own structural classes — the space, its settings, its vocabularies — which a map of what the space has defined leaves out; `nameProperty` is the property naming an instance. Each row also carries what a form for one reads (the `records` catalog’s `recordForm` takes this list): its `label` and `icon`; `authorable`, true for a record type the community defined, every field of which is the author’s; `adoption`, present as `auto` or `never` where the kind says what a pass reading a call does with one it finds (absent means it asks first: `ask`); `blockable` and `composed`, whether it is content and whether it is written in the composer; `authoring`, the fields a person fills in for a built-in kind, in order, or null; and each field and relation as declared. A record type the community defined carries `shapeId`, its own record, which the space’s settings open it by; a class another app wrote carries `targetClass`, the class it is stored as, where the backend says. |
| `recordTypes.spaceDefined` | `{ id: string, name: string, icon: string, description: string, version: number, problems: string[] }[]` | `content` | `recordTypes` | `landed` | `on-visit` | yes | [records/record-types.md#the-document](../records/record-types.md#the-document) | The community’s own record types as the space keeps them, one that cannot be adopted included: `problems` says why, and is empty for a healthy one, whose fields and relations are its row of `declared`. `id` is the record type’s own record, what `shell.openRecordTypeEditor` and `shell.deleteRecordType` take; `version` is raised by every accepted edit. |
| `recordTypes.hintable` | `string[]` | `content` | `recordTypes` | `landed` | `on-visit` | yes | [records/record-types.md#annotations](../records/record-types.md#annotations) | The built-in kinds whose declaration says how a pass reading a conversation is to understand them, so a space may tune those words (`shell.openRecordTypeHints`). A community’s own record type may always be tuned, and is not listed. |
| `recordTypes.interpretable` | `string[]` | `content` | `recordTypes` | `landed` | `on-visit` | yes | [records/record-types.md#annotations](../records/record-types.md#annotations) | The kinds a pass reading a conversation may write here: the built-ins that say they can be, the community’s record types that say so, then the classes the space already held, those saying how to be read first. A held class named like one of the others is left out, since the name means the other. |

### Events

| Event | Changes | When |
| --- | --- | --- |
| `recordTypes` | `recordTypes.displays`, `recordTypes.kinds`, `recordTypes.creatable`, `recordTypes.declared`, `recordTypes.spaceDefined`, `recordTypes.hintable`, `recordTypes.interpretable` | A record type was defined, changed or removed, the space’s key changed how a kind is drawn, or the space’s vocabulary changed (a field drawing from it offers its words); or a different space is on screen. |

## workflows

**Workflows, version 0.6.0, written under `workflows`.** The space’s workflows — rules over a record’s state, each a set of steps, the moves allowed between them and what entering a step takes (people agreeing, or something being there) — and the records going through them. Every workflow the space runs is read here, the one the host keeps from the space’s task states (`vocabulary.taskFlow`) included; which one a template shows is the template’s own state, read as `workflows.details[name]`, and laid out as lanes by the `workflowLanes` function. Whoever administers the space writes and removes a workflow (`save`, `remove`); putting one away is the operation `ops.core.setWorkflowArchived`. Asking for a move and agreeing with one are the same call (`move`): there is no separate approval. Voting against a move asked for, or abstaining, is `reject` or `abstain`; a person’s last vote on a move is the one that counts. A final step may call a declared operation when a record enters it (`onComplete`): the operation’s writes land with the move, as whoever’s ask completed it. An operation needing agreement runs as one of these: invoking it opens a run of the one-step workflow it is short for, apart from the record, and others agree through `move` on that run (`canAt()` names it).

Defined by [workflows/README.md](../workflows/README.md): each member names its section.

### State

| Member | Shape | Group | Events | Own | Peers | Loads | Defined by | Holds |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `workflows.workflowsAvailable` | `boolean` | `content` | `workflows` | — | — | — | [workflows/README.md#levels](../workflows/README.md#levels) | The space on screen has workflows at all: its backend offers them and the space is one this host keeps its own records in. False outside a space. Gate a workflow control on it. |
| `workflows.capabilities` | `{ requirements: ('approvals' \| 'evidence' \| 'consensus' \| 'completion' \| 'runs')[], enforcement: 'server' \| 'peers', sealedEvidence: boolean, contention: 'stall' \| 'first' } \| null` | `content` | `workflows` | — | — | — | [workflows/README.md#what-an-engine-declares](../workflows/README.md#what-an-engine-declares) | What the backend holding the space can enforce, and how: the kinds of requirement it holds a step to (`consensus`: a step’s agreement may be a rule richer than a count — a ratio, a majority, everyone, no objection, or a combination; `completion`: a final step may call a declared operation whose writes land with the move; `runs`: a run may be opened apart from any record, as an operation needing agreement opens one for each invocation — without it, such an operation is refused when its bundle is installed), whether a rule holds against software that ignores it (`server`) or only on screens that apply it (`peers`), whether a move’s evidence is sealed, and what happens when two moves out of a step are both agreed (`stall`: neither happens until somebody withdraws; `first`: the earlier wins). Null without workflows. Fixed for the backend, so it promises no freshness. |
| `workflows.list` | `{ name: string, label: string, editable: boolean, records: number, running: number, archived: boolean, entities: string[], steps: { name: string, label: string, final: boolean }[], moves: { from: string, to: string }[] }[]` | `content` | `workflows`, `runs` | `landed` | `live` | yes | [workflows/definition.md](../workflows/definition.md) | Every workflow in the space, put-away ones included (`archived`), by label. `entities` are the kinds of record one may be started on, empty for any; `records` how many are going through it, `running` how many of those are not at a final step (one nothing leaves). `steps` and `moves` are empty until its definition has been read. `editable` says the host’s own editor can write it; the task workflow never is, since the task states write it. |
| `workflows.runs` | `Record<string, { record: string, state: string \| null, since?: number, lastActivity?: number, waiting: { to: string, approvers: string[], rejecters?: string[], abstainers?: string[], askedAt?: number, note?: string }[], stalled: boolean }[]>` | `content` | `runs` | `landed` | `live` | — | [workflows/moves.md#watching-and-history](../workflows/moves.md#watching-and-history) | By workflow, every record going through each workflow not put away, as the backend reports it: where it stands (null where the backend cannot say yet), when it started and last saw activity (milliseconds since the epoch, where known), the moves asked for out of where it stands and who asked, and whether two agreed moves have left it stuck. A workflow is absent until its first answer. The task workflow’s runs are what `arrangedBoard` takes as `runs`. |
| `workflows.byRecord` | `Record<string, { workflow: string, label: string, state: string \| null, stateLabel: string, waiting: number, stalled: boolean, next: { name: string, label: string }[], asks: { to: string, toLabel: string, approvers: string[], rejecters: string[], needs: number, note: string, mine: boolean }[] }[]>` | `content` | `runs` | `landed` | `live` | — | [workflows/moves.md#watching-and-history](../workflows/moves.md#watching-and-history) | By record id, every workflow not put away the record is going through — the task workflow included — and where it stands in each: the moves it may be asked to make from there (`next`, empty until the definition is read) and each move asked for, with whether this person asked (`mine`). What a card’s chips and an inspector read. |
| `workflows.details` | `Record<string, { name: string, label: string, hint: string, entities: string[], editable: boolean, archived: boolean, rule: 'next' \| 'next-and-back' \| 'any', definition: { name: string, entities: string[], hint?: string, states: { name: string, requires?: Record<string, unknown>[], hint?: string, onComplete?: { call: string, args?: Record<string, unknown> } }[], transitions: { from: string, to: string, name?: string }[] }, steps: { name: string, label: string, final: boolean, approvals: number, approverKind: string, approverLabel: string, evidence: { entity: string, via: string, min: number, max: number \| null, label: string }[], requires: string[], hint: string, alsoFrom: string[] }[], transitions: { from: string, to: string, fromLabel: string, toLabel: string }[], records: { id: string, record: string, title: string, kind: string, startedAt: string, state: string \| null, stateLabel: string, stalled: boolean, waiting: { to: string, toLabel: string, approvers: string[], rejecters: string[], needs: number, note: string, mine: boolean }[], walk: { name: string, label: string, at: 'done' \| 'current' \| 'ahead' }[], next: { name: string, label: string }[] }[], recordsStatus: { state: 'loading' \| 'ready' \| 'stale' \| 'error', why?: string } }>` | `content` | `workflows`, `runs` | `landed` | `live` | yes | [workflows/definition.md](../workflows/definition.md) | By name, every workflow not put away, once its definition is read: the definition as stored (what an editor opens it from, `workflowDraftOpen`), each step with what entering it takes in words, every move it allows (`transitions`), the sequence rule its moves follow (`next`: only forward, one step at a time; `next-and-back`: and one back; `any`: anywhere), and each record going through it, newest first, as a walk — the steps taken, the one it is at, the ones ahead — with what it is called, the moves waiting on it and where it may go next. How it is drawn as lanes is not state: `workflowLanes` lays a definition out. `recordsStatus` is the records’ read status. |
| `workflows.active` | `{ id: string, workflow: string, label: string, record: string, title: string, kind: string, state: string \| null, stateLabel: string, lastActivity: string, waiting: number, stalled: boolean }[]` | `content` | `runs` | `landed` | `live` | — | [workflows/moves.md#watching-and-history](../workflows/moves.md#watching-and-history) | What is going on: every record still going through a workflow it can be started on — not at a final step — across all of them, the one with the latest activity first (by when it started, where the backend cannot say), a record in two workflows two rows. `lastActivity` is an ISO date, empty where unknown. The task workflow is not among them: the board is where a task is. |
| `workflows.moves` | `Record<string, Record<string, { from: string, to: string, fromLabel: string, toLabel: string, approvers: string[], at: number \| null, when: string, evidence: string[], note: string }[]>>` | `content` | `moves` | `landed` | `on-visit` | — | [workflows/moves.md#watching-and-history](../workflows/moves.md#watching-and-history) | By workflow, then by record id, the moves a record has made, oldest first: from where to where, who agreed, when (`when` as an ISO date, empty where the backend cannot say), the records cited as evidence and any note. Read from the backend when `loadMoves` asks, so a record is absent until it has been asked for, and it is read again by asking again. |

### Actions

| Member | Arguments | Group | Ambient | Events | Defined by | Does |
| --- | --- | --- | --- | --- | --- | --- |
| `workflows.start` | `workflow: string`, `record: string` | `content` | no | `workflows`, `runs` | [workflows/moves.md#entering-a-workflow](../workflows/moves.md#entering-a-workflow) | Starts a record on a workflow, at its first step. Refused for the task workflow, which a task enters by its first move. |
| `workflows.move` | `workflow: string`, `record: string`, `to: string`, `note?: string` | `content` | no | `workflows`, `runs` | [workflows/moves.md#asking-for-a-move](../workflows/moves.md#asking-for-a-move) | Asks for a record to move to a step, and ends as the ask came to: done once it has moved (or already stood there); pending with `why` `approvals` while it is recorded and short of agreement, `unconfirmed` while the engine has not answered (it usually carries on), `stalled` while two agreed moves wait for one to be withdrawn, `held` when this ask agreed a move into a final step that calls an operation and completing it was refused to this person or the operation failed (`message` says which; the ask is recorded, and somebody who may complete it moves the record by asking); refused with `why` `not-allowed` (no move from where it stands to there) or `unmet` (what the step asks to be there is not). Each carries `outcome`, the engine's own word (`moved`, `already-there`, `waiting`, `already-approved`, `slow`, …). `record` may instead be a run opened apart from a record, as `canAt()` gives it (`run`), to agree with an invocation of an operation needing agreement. The same call whether this person is first to ask or agreeing with somebody who did, and it replaces any vote of theirs against the move. A task's state is read from its run once it has one, so a move through the task workflow writes nothing to the task; a board that also places the card does it in `onSuccess`, keeping the state (`keepState`). |
| `workflows.reject` | `workflow: string`, `record: string`, `to: string` | `content` | no | `workflows`, `runs` | [workflows/moves.md#voting-against](../workflows/moves.md#voting-against) | Votes against a move somebody has asked for, as this person's last vote on it: an ask of theirs for the same move goes. Ends pending with `why` `approvals` once recorded; refused with `why` `not-asked` when nobody has asked for that move, or by the space's rules, which judge it as a vote (`<workflow>.<step>.vote`). Never moves the record. Whether a vote against stops a move is the step's rule: a count ignores it, a majority weighs it, `noVeto` is stopped by it. |
| `workflows.abstain` | `workflow: string`, `record: string`, `to: string` | `content` | no | `workflows`, `runs` | [workflows/moves.md#voting-against](../workflows/moves.md#voting-against) | Abstains on a move somebody has asked for — neither for nor against — as this person's last vote on it. As `reject` otherwise: an ask of theirs for the move goes, nobody having asked refuses `not-asked`, and it never moves the record. |
| `workflows.withdraw` | `workflow: string`, `record: string` | `content` | no | `workflows`, `runs` | [workflows/moves.md#withdrawing](../workflows/moves.md#withdrawing) | Takes back every vote this person has on the moves a record is waiting on — for, against or abstaining. Never anybody else’s ask, nor a move that has happened. |
| `workflows.loadMoves` | `workflow: string`, `record: string` | `content` | yes | `moves` | [workflows/moves.md#watching-and-history](../workflows/moves.md#watching-and-history) | Reads the moves a record has made in a workflow into `moves`. Reads only, so it may run with nobody asking. |
| `workflows.save` | `definition: WorkflowDefinition`, `isNew: boolean` | `space-settings` | no | `workflows`, `runs` | [workflows/definition.md#a-valid-definition](../workflows/definition.md#a-valid-definition) | Writes a workflow — a new one, or an edit of one by its name — as `workflowDefinition` of a draft says it, answering its name. Refused, with nothing written, for anybody who does not administer the space (`spaceSettings.canAdministerCurrentSpace`), for the task workflow, which the task states write, for one `editable` says the host cannot write, for a new one named like another, and for anything the backend’s capabilities cannot hold. |
| `workflows.remove` | `name: string` | `space-settings` | no | `workflows`, `runs` | [workflows/moves.md#removing-a-workflow](../workflows/moves.md#removing-a-workflow) | Deletes a workflow nothing is going through. Refused as `save` is, and for one a record is still in: put that away instead (`ops.core.setWorkflowArchived`), which keeps its records. |

### Events

| Event | Changes | When |
| --- | --- | --- |
| `workflows` | `workflows.workflowsAvailable`, `workflows.capabilities`, `workflows.list`, `workflows.details` | A workflow was made, changed, put away, brought back or removed, or its definition was read; or a different space is on screen. |
| `runs` | `workflows.list`, `workflows.runs`, `workflows.byRecord`, `workflows.details`, `workflows.active` | A record was started on a workflow, a move was asked for, agreed, withdrawn or made, or a record was named; or a different space is on screen. |
| `moves` | `workflows.moves` | A record’s moves were read; or a different space is on screen. |

## history

**History, version 0.1.0, written under `history`.** Undo and redo by key, of this person’s own acts. A template records an act by invoking an operation with `{ history: key }` (and `label`, and `coalesce` for acts that are one, such as the steps of a drag), and the host remembers what undoes it: each write the run made, guarded by what it left. An undo is a new write of this person’s own, judged as the same writes made by hand would be, never a rollback of anybody else’s. It is replayed whole or not at all: where anything it would put back has changed since, nothing is written, the person is told, and nothing older is undone on that press. A key is the template’s own (`canvas:<id>`): another template cannot read or press it, and it is kept per space. A run that deletes something it cannot make again clears its key. Nothing here can replay an arbitrary set of writes; the host only ever replays what a run of this person’s recorded.

### State

| Member | Shape | Group | Events | Own | Peers | Loads | Holds |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `history.of` | `Record<string, { canUndo: boolean, canRedo: boolean, undoLabel: string, redoLabel: string }>` | `content` | `history` | `held` | `live` | — | Each of this template’s keys holding anything, by the key it was recorded under: whether a press of undo or redo there would do something, and the label of the act it would undo or redo. A key holding nothing is absent, so read `history.of[key].canUndo ?? false`. Somebody else’s writes never change it. |

### Actions

| Member | Arguments | Group | Ambient | Events | Does |
| --- | --- | --- | --- | --- | --- |
| `history.undo` | `key: string` | `content` | no | `history` | Puts back this person’s latest act under `key`, whole. Where it no longer applies as a whole it is dropped, the person is told, and nothing else is undone. |
| `history.redo` | `key: string` | `content` | no | `history` | Does again the latest act undone under `key`, whole, or drops it as undo does. |

### Events

| Event | Changes | When |
| --- | --- | --- |
| `history` | `history.of` | An act was recorded, undone, redone, dropped or forgotten under one of the template’s keys. |

## shell

**Shell, version 0.9.0, written under `shell`.** The app’s own chrome, for an app that draws it: the person’s spaces in their order, the host’s conversation with the assistant and its editor’s ways in, the views the host opens above everything (its settings, the person’s profile, its About, and the app’s own pages), the panel of the space’s settings, the host’s dialogs for making and joining a space and for editing a model, and the launchers of the modules available here. A host that draws no app chrome — one that only draws spaces — does not provide it, so a template drawing a button from here gates it on `{ $: "shell" }`, which reads true only where the host provides the contract. Opening anything needs somebody asking; closing does not, since it takes nothing away.

### State

| Member | Shape | Group | Events | Own | Peers | Loads | Holds |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `shell.spaces` | `{ id: string, spaceId: string, recordId: string, name: string, description: string, avatar: string, hue?: number, kind: 'personal' \| 'shared' \| 'foreign' \| 'joinable', loading: boolean, canAdminister: boolean \| null, discovery: 'listed' \| 'hidden', location: { latitude?: number, longitude?: number, city?: string, country?: string, countryCode?: string } \| null, defaultTemplateId: string, defaultThemeId: string }[]` | `spaces` | `spaces` | `landed` | `on-visit` | — | The person’s spaces, in the order they keep them: every space they hold, a row each, then the ones their order does not name yet in the order the host came to hold them. Where the host offers a space everybody may join and the person has not, a row for joining it comes first (`kind` `joinable`, known by its `spaceId`, with no `recordId`). `id` is the person’s own id for the space, `spaceId` the one it is reached at — `navigation.navigateToSpace` takes either. `kind` is `shared` or `personal` for a space, and `foreign` for something held that is not one yet, which includes a space whose own record has not been read, while `loading` says so. `hue` is the hue, 0 to 359, the space chose for its generated tile and cover, absent where it chose none: `seededCover(space.id, space.hue)` draws its cover. `canAdminister` says the person administers the space, as `spaceSettings.canAdministerCurrentSpace` defines it, and is `null` while the host has not yet read that space’s rules; a host reads them when something offers that space’s settings, never all at once. A row carries no link for reaching the space from outside. A template filters the rows (by `kind`) or sorts them again; the order itself is the host’s to keep. Which spaces there are, and this person’s own changes to one, arrive live; a change somebody else makes to a space arrives at the latest when that space is next on screen. Granted as `spaces`, apart from the rest of `shell`: a space template sees only the space it is in, so it is held by the app’s own chrome, and by an app or a built-in that the person or the host let see which spaces they are in. |
| `shell.activeView` | `string` | `navigation` | `view` | `held` | `on-visit` | — | The view open above everything: `settings`, `profile`, `about`, one of the app’s own pages by its id, or another view of the host’s own. Empty while none is. |
| `shell.viewPath` | `string \| null` | `navigation` | `view` | `held` | `on-visit` | — | Where inside the open view it stands, as a path without its query (`/users`, `/spaces/space`); null before the view has said. What the page answers as parameters stays the host’s. A rail lights the entry for one page of a view with it. |
| `shell.spaceSettingsOpen` | `boolean` | `navigation` | `spaceSettings` | `held` | `on-visit` | — | The panel of the space’s settings is open. |
| `shell.appSettingsOpen` | `boolean` | `navigation` | `appSettings` | `held` | `on-visit` | — | The person’s own settings are open as a panel beside the space. Only where the app in use places no Settings page of its own; there `shell.openView` opens that page. |
| `shell.appSettingsPath` | `string` | `navigation` | `appSettings` | `held` | `on-visit` | — | Where in that panel the person is — a settings path such as `/appearance` — kept while it is closed. |
| `shell.assistantOpen` | `boolean` | `navigation` | `assistant` | `held` | `on-visit` | — | The assistant is open: the agent that builds a space while somebody talks to it, one panel for the whole app holding the person’s own conversations and each space’s. It opens by itself on a space that is new and nothing has been built in, unless the person closed it there. |
| `shell.assistantNotice` | `"unread" \| "waiting" \| null` | `navigation` | `assistant` | `held` | `on-visit` | — | Whether any of the assistant’s conversations has something the person has not seen: `unread` for a reply that came back while they were elsewhere, `waiting` for a question or options it waits on them for, which wants a stronger mark. Null for nothing. For a dot on the way into the assistant. |
| `shell.assistantNotices` | `Record<string, "unread" \| "waiting">` | `navigation` | `assistant` | `held` | `on-visit` | — | The same, by place: a space’s dataset id (a row of `shell.spaces` by its `id`), or `personal` for the person’s own conversations. A place with nothing unseen is absent. For a dot on a space’s face: `shell.assistantNotices[space.id]`. |
| `shell.holarchy` | `{ stage: { width: number, height: number }, spaces: { id: string, x: number, y: number, r: number, insideOf: string[], inside: string[] }[], lines: { parent: string, child: string, paths: string[] }[], current: string, entering: string, arriving: string }` | `spaces` | `spaces` | `landed` | `live` | — | The person’s spaces as a graph, for an app that draws them so. A space may be inside any number of others — one is inside another when the other holds a record of it, which every member of the other reads — so there is no root and no tiers, only lines. `spaces` has an entry for each space the person holds, keyed by `id`, the same `id` as its row in `shell.spaces` (which carries its name and picture), placed by a force layout on a `stage` of the size given: `x` and `y` its centre and `r` its orb’s radius, in the stage’s own pixels, for the app to scale to the window. `insideOf` is the ids of the spaces it is directly inside and `inside` the ids of the spaces directly inside it, which is how a space’s own settings list them. `lines` has one entry for each "inside" line, `child` inside `parent`, with `paths`: three stripes along one curve as SVG path data on the stage, for a `we-shape` the stage’s size. `current` is the id of the space on screen, empty where there is none, for the app to light. `entering` is the id of the space `shell.enterSpace` is going into while it zooms and then fades out over the space’s canvas, and empty otherwise. `arriving` is the id of the space on screen for a moment after `shell.showHolarchy`, and empty otherwise. Placement is the same for the same spaces and lines, and moves when one is made, joined, left, put inside another or taken out. |
| `shell.moduleLaunchers` | `{ id: string, icon: string, label: string, active: boolean, busy: boolean, concealed: boolean }[]` | `navigation` | `modules` | `held` | `on-visit` | — | A launcher for each panel a module available here asks a button for, then each launcher a module declares beside its panels, in the order the modules are listed. `active` says its panel is open (or the module says it is doing what the launcher starts), `busy` that the module is working in the background, `concealed` that its panel is open where nobody can see it. Ordering or grouping them further is the template’s. |

### Actions

| Member | Arguments | Group | Ambient | Events | Does |
| --- | --- | --- | --- | --- | --- |
| `shell.openView` | `view: string`, `path?: string` | `navigation` | no | `view` | Opens a view above everything: `settings`, `profile`, `about` (the app’s own About page where it has one), or one of the app’s own pages by its id. Any other id opens nothing. `path`, where given, opens it at that page inside the view (`/users`); without it the view opens where it last stood. |
| `shell.closeView` | none | `navigation` | yes | `view` | Closes the view open above everything, if one is. |
| `shell.openSpaceSettings` | `section?: string`, `focus?: string` | `navigation` | no | `spaceSettings` | Opens the panel of the space’s settings at a section — `about`, `people`, `vocabulary`, `features` or `workflows` — and, where given, at one thing in it: a word of the vocabulary by its id, a workflow by its name. A section the host does not have opens the top one. What the panel then lets the person change is decided inside it, not by whoever opened it. |
| `shell.closeSpaceSettings` | none | `navigation` | yes | `spaceSettings` | Closes the panel of the space’s settings. |
| `shell.openAppSettings` | `path?: string` | `navigation` | no | `appSettings` | Opens the person’s settings as a panel beside the space, at a settings path where given (`/appearance`, `/devices`). `shell.openView` with `settings` comes here too wherever the panel is what Settings is. |
| `shell.toggleAppSettings` | none | `navigation` | no | `appSettings` | Opens the settings panel where it is closed and closes it where it is open — for a launcher. |
| `shell.closeAppSettings` | none | `navigation` | yes | `appSettings` | Closes the settings panel. |
| `shell.openAssistant` | none | `navigation` | yes | `assistant` | Opens the assistant. Opening it asks it nothing: what it is asked is the person’s to type or say. |
| `shell.openAssistantWith` | `draft: string` | `navigation` | no | `assistant` | Opens the assistant on a new conversation with `draft` in its field, for the person to read and send: a search box’s question, carried over. Never sent from here, and only on a press: a template offers the words, the person asks. |
| `shell.closeAssistant` | none | `navigation` | yes | `assistant` | Closes the assistant. A reply it is writing carries on. |
| `shell.toggleAssistant` | none | `navigation` | yes | `assistant` | Opens the assistant where it is closed, and closes it where it is open. |
| `shell.openCreateSpace` | none | `navigation` | no | — | Opens the host’s own dialog for making a space. Opening it makes nothing: the person fills it in and presses its button. |
| `shell.openJoinSpace` | `link?: string` | `navigation` | no | — | Opens the host’s own dialog for joining a space, holding `link` where one is given. Opening it joins nothing: the person presses its button. |
| `shell.openRecordTypeEditor` | `id?: string` | `space-settings` | yes | — | Opens the host’s own dialog for a record type of the space: a new one, or the one `id` names (a row of `recordTypes.spaceDefined`). Opening it changes nothing: the person fills it in and presses its button, and the space’s rules decide whether the write is allowed. |
| `shell.openRecordTypeHints` | `entity: string` | `space-settings` | yes | — | Opens the host’s own dialog for the words that tell a pass reading a conversation how to understand a kind, in this space: a community’s own record type, or a built-in of `recordTypes.hintable`. Opening it changes nothing. |
| `shell.deleteRecordType` | `id: string` | `space-settings` | no | — | Removes a record type of the space, by its `id` in `recordTypes.spaceDefined`. Records of it keep their data; the space no longer lists the record type, and nothing new can be made from it. A host asks the person before it runs it for a template. |
| `shell.updateRecordType` | `id: string`, `changes: { label?: string, icon?: string, description?: string, hint?: string, adoption?: 'ask' \| 'auto' \| 'never' }` | `space-settings` | no | — | Changes what a record type of the space says about itself, by its `id` in `recordTypes.spaceDefined`, without opening its editor: `label` (what a person reads it as), `icon`, `description`, `hint` (the words a pass reading a conversation is told about it) and `adoption` (what that pass does with a record of this kind it finds: `ask` puts it before a person as a suggestion, `auto` writes it as a record, `never` does not look for it). A key left out stays as it is. Its fields and name are not touched. Raises its version; the space’s rules decide whether the write is allowed. |
| `shell.reorderSpaces` | `ids: string[]` | `spaces` | no | `spaces` | Keeps the person’s spaces in a new order, by row `id`: the order `spaces` lists them in from then on. Ids it does not hold are left out, and spaces it holds that the list does not name keep their place after the ones it does. Private to the person: nobody else’s list changes. |
| `shell.enterSpace` | `id: string` | `spaces` | no | `spaces` | Goes into a space of `shell.holarchy`, by its `id`, after a zoom: `holarchy.entering` names the space for the length of the zoom (a little over half a second), then the address changes to the space, the picture fades out over its canvas for a moment more, and `entering` is empty again. Does nothing while another zoom runs, or for an id the person does not hold. |
| `shell.showHolarchy` | none | `spaces` | no | `spaces` | Draws the holarchy from the space on screen, as the zoom into a space played in reverse: `holarchy.arriving` names that space for a moment, so the picture is drawn zoomed in on its orb, and then clears, which a transition on the picture answers by settling it. Does nothing where no space is on screen, or while it is already arriving. |
| `shell.openChat` | `request?: { datasetId?: string, spaceName?: string, draft?: string, prefill?: string }` | `view-state` | no | — | Opens the host’s conversation with the assistant: the one about the space on screen, or the app’s own with no space named. Words a template gives (`draft` or `prefill`) are put in the composer for the person to read and send, never sent: a template asks, a person sends. From a space’s template the conversation is always the space on screen’s, whatever `datasetId` says or leaves out, so such a template names none; a host drawing app chrome may name another space, or none for the app’s own. |
| `shell.startFork` | none | `appearance` | yes | — | Opens the host’s own dialog for naming a copy of the template on screen. Opening it copies nothing: the person names the copy and presses its button. |
| `shell.startFresh` | none | `appearance` | yes | — | Opens the host’s own dialog for naming a new, empty template. Opening it makes nothing: the person names it and presses its button. |
| `shell.startView` | `slot: { id, label, accepts }` | `appearance` | yes | — | Opens the host’s own dialog for naming a new view for a view slot — a row of the slots the space template marks. Once named, the view is made drawing what the slot hands over, shown in the slot for this reader and edited there. Opening it makes nothing. |
| `shell.editView` | `id: string` | `appearance` | no | — | Opens the host’s editor on a view where the space draws it — the way back to one made for a slot. A built-in view or page (a module’s too) is first copied into the space and the copy edited (a section’s copy takes its place for every member; a slot’s page stays and its copy is a new view, shown in that slot for this reader); only whoever runs the space may. Answers whether it opened. |
| `shell.enterTemplateEditing` | `action?: 'edit' \| 'fork' \| 'fresh'` | `appearance` | no | — | Opens the host’s editor on the template on screen (`edit`, the default), or the dialog for a copy (`fork`) or a new one (`fresh`). Answers whether an editing session opened: asking to edit one the person may not change, a built-in, offers its copy instead. Saving is the editor’s own controls’. |
| `shell.enterThemeEditing` | `themeId?: string` | `appearance` | no | — | Opens the host’s theme editor on a theme by its id, else on the one being edited, else on the theme on screen. Saving is the editor’s own controls’. |
| `shell.startThemeFork` | `themeId?: string` | `appearance` | yes | — | Opens the host’s own dialog for naming a new theme, a copy of the one named, or of the theme on screen without one. Opening it makes nothing. |
| `shell.launchModule` | `id: string` | `navigation` | no | `modules` | Presses a launcher, by its row’s id: opens its panel, closes it where it is open and in sight, brings it into sight where it is open and hidden, or does what the module’s own launcher does. |

### Events

| Event | Changes | When |
| --- | --- | --- |
| `spaces` | `shell.spaces`, `shell.holarchy` | A space was made, joined, left or put in another place in the person’s order, what a space says of itself was read or changed, or whether the person administers it was read. |
| `view` | `shell.activeView`, `shell.viewPath` | A view above everything was opened or closed, or moved to another of its pages. |
| `spaceSettings` | `shell.spaceSettingsOpen` | The panel of the space’s settings was opened or closed. |
| `appSettings` | `shell.appSettingsOpen`, `shell.appSettingsPath` | The person’s settings panel was opened or closed, or moved to another of its pages. |
| `assistant` | `shell.assistantOpen`, `shell.assistantNotice`, `shell.assistantNotices` | The assistant was opened or closed, or one of its conversations came to have, or stopped having, something the person has not seen. |
| `modules` | `shell.moduleLaunchers` | A module became available or stopped being, a panel opened or closed, or a module changed what a launcher says; or a different space is on screen. |

---

Generated from [`contracts.ts`](../../../packages/schema-system/shared/src/contracts/contracts.ts) by
`pnpm --filter @we/schema-shared generate:contracts`, which the package build runs. Do not edit it by hand.
