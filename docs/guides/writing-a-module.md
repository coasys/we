# Writing a module

A feature module is **stateful capability a community turns on**: calls, transcription, a poll, a
reading list. A module declares what it contributes and the host decides where it renders. This
guide is the shape of one, contribution by contribution, with a bundled module as the worked example
for each. The contract itself is `packages/module-system/shared/src/module.ts`; read this first,
then that.

If what you want is a different _arrangement_ of things that already exist — a feed, a page, a
theme — you want a template or a view, not a module. A module is for state and for code: something
that talks to a kernel, owns an entity, or does a thing a schema cannot express.

## The shape

```ts
export const pollsModule = defineModule({
  manifest: {
    id: 'polls',
    name: 'Polls',
    description: 'Ask the space a question and watch the answer arrive.',
    icon: 'chart-bar',
    // What its card reads inside somebody's post: the votes, and who is voting.
    requires: { groups: ['content', 'identity'] },
  },
  contributes: {
    entities: { manifest: POLLS_MANIFEST },
    parts: {
      pollCard: { node: pollCard, label: 'Poll', inputs: { block: { description: 'the Poll record to show' } } },
      pollComposer: { node: pollComposer, label: 'New poll' },
    },
    blocks: [{ entity: 'Poll', card: 'pollCard' }],
    views: [pollsView],
    functions: [pollsTallyFunction],
    settings: [{ key: 'revealBeforeVoting' /* … */ }],
  },
  createStore: (deps) => createPollsStore(deps),
});

export const createModule = (_host: ModuleHost) => pollsModule;
```

Three things, named as three. The **manifest** is who the module is and what it needs — shown at
install, compared at registration. **Contributions** are what it puts in front of a person — data the
host fans out to its registries. **`createStore`** is the one piece that is code, and it is optional.
What `pnpm create-module` scaffolds has none.

Every module package exports `createModule(host)`. That one shape is what lets the deployment's
registry be generated from the seed: `pnpm --filter @we/app-shell generate-modules` reads
`we-seed.json`, imports each package, and nothing else has to know a module exists.

## Start here

```sh
pnpm create-module bookmarks "Bookmarks" --icon bookmark
```

That writes `packages/module-system/bookmarks/` — a manifest, an entity, a panel the host opens and
closes, a part, and a lint test, with no store — and prints the five steps that follow. Or copy a
bundled module: **pocket** for one with a store over the agent's own data, **notes** for one that
writes compositions through the `documents` kernels and copies one into a space, **polls** for one that
uses most kinds of contribution, **call** for one built on kernels, with slots and an anchor.

## Declare what you can, write only what a declaration cannot say

The rule that shapes every good module. Almost everything a module does is expressible as data:

| You want                                         | Contribute                       | Example                          |
| ------------------------------------------------ | -------------------------------- | -------------------------------- |
| Records of a new kind                            | `entities` — an `EntityManifest` | `Poll`, `Vote`                   |
| A surface the host places, frames and remembers  | `panels`                         | the notes panel                  |
| A fragment templates can place                   | `parts`                          | `call.tile`, `polls.pollCard`    |
| A content type a person composes into a post     | `blocks`                         | a poll inside a post             |
| A section a space can enable                     | `views`                          | the polls section                |
| A function expressions can call                  | `functions`                      | `pollsTally({ votes, options })` |
| A decision the community or the agent makes      | `settings`                       | "record calls automatically"     |
| Overlay chrome that survives navigation          | `slots`                          | the call bar                     |
| A place other modules can add to                 | `anchors`                        | the call bar's `call-controls`   |
| A rail button that is not a panel's              | `launchers`                      | an action on the rail            |
| Room kept clear for fixed chrome                 | `reserve`                        | a bar fixed along one edge       |
| A whole application, in an iframe                | `embed`                          | an app with its own web address  |
| A framework component, when nothing else will do | `components`                     | `CesiumGlobe`                    |

What is left for code is small: a device, a peer connection, a running algorithm. Even a write that
depends on a read is a declaration: casting a vote means _finding the one you cast before_, and that is
the polls module's operation, `polls.vote`. Its store only runs the operation, says which poll a vote is
being written for, and reports a failure.

## Entities

Declared, never written against a backend:

```ts
export const POLLS_MANIFEST: EntityManifest = {
  version: '1',
  entities: {
    Poll: {
      blockable: true,
      authoring: { fields: ['question', 'options'] },
      display: { title: 'question' },
      properties: {
        question: { type: 'string', required: true, default: '' },
        options: { type: 'string', required: true, default: '' },
        version: { type: 'number', default: 0 },
      },
      relations: {},
    },
  },
};
```

Every property is stored under `we://module/<id>/<property>`, whatever its name: a property called
`title` is your module's own, not the core `we://title`. **To share a core word, bind it**, and anything
that reads that word across every kind of record then finds yours too:

```ts
entities: { manifest: POLLS_MANIFEST, predicates: { 'Poll.question': 'we://title' } },
```

Decide this before anybody stores a record. A predicate is where the data lives, so changing one later
leaves the old records behind. The registry checks only the `predicates` map, where it refuses another
module's subtree and unknown schemes. It does not check that a flat `we://<word>` is a real core
predicate, so copy one from the core entities (`packages/entities/src/manifest/`) rather than inventing it.

`entities: { scope: 'agent' }` installs into the agent's personal space instead of the community's —
for what a person made or kept. Pair it with `manifest.scope: 'agent'` (the pocket, notes). The
personal space carries the ordinary space schema, so its records can be core content too: a note is a
post there, written through `agentData.documents`.

**A write of several records is a declared operation**, not a store method doing them one by one.
Put it in `operations` beside `entities` in the same manifest: it registers under your module's id
while the module does (`polls.vote`), `lintModule` runs the operations' static checks against your
entities and WE's, a template invokes it as `ops.<id>.<name>` (classified by what it writes, never by
hand), and your store runs it with `deps.operations.run('<id>.<name>', args)`. See "A write of
several records" in `docs/architecture/capabilities-and-surfaces.md`.

**Own the container, never the content.** A note is a core composition — a post nobody else can see —
and what the notes module owns is only where one was shared. A vote names its poll by id and is read
back by a query. Two nouns for one thing means records that can never meet.

## Panels

```ts
panels: [{ name: 'main', title: 'Notes', icon: 'note', node: panel, bid: { edge: 'right', size: 'md' } }];
```

One object. `name` is required and stable — a placement is remembered against `<id>:<name>`, and a
template's `meta.panels` names it. `icon` gives it a rail button; leave it off for a panel opened
some other way. `bid` is how it would like to open, and the host resolves it against the viewport
and remembers wherever somebody drags it.

**The host owns whether a panel is open.** The rail toggles it, a template opens it, the titlebar
closes it, and your module never sees the flag. This is the right owner for nearly every panel, and
none of the notes module's store is about its panel. If openness genuinely _is_ your module's own state — the
call's stage is up while there is a call to watch, the pocket resolves its root folder on opening —
name `open` (a boolean state key), `show` and `close` (action keys) on the panel, and the host reads
through. A `bid` may also be a store key, for a panel whose shape is state (a stage that wants `'full'`
while somebody shares a screen).

A panel's `node` renders against the **chrome bag**, so it sees every member of your store, marked or
not. Compose it out of your own parts with `{ type: '$part', props: { id: '<id>.<part>' } }` — the
pieces a template can then place on their own.

## Parts

Named fragments a template places. **A part is public API**: keep the set small and name each for
what it _is_. A part written against a subject — a feed over `modules.transcribe.collectionId` — names
it, so a placer may point it at another record:

```ts
parts: { transcriptFeed: { node: transcriptFeed, subject: 'modules.transcribe.collectionId' } }
```

Give each part a `label` and a one-line `description`. They are what the editor's parts palette
shows, and a part nobody can find is a part nobody places.

**Declare what a part needs from where it sits.** A part placed by somebody else lands in a page, in
another panel, or one level deep in an arrangement somebody opened. A part that reads a name its
parents bind (the row a tile is drawn for, the block a card shows) renders empty anywhere but its
home unless it says so:

```ts
tile: {
  node: tile,
  label: 'Participant tile',
  description: 'One person in the call: their video, or their face when it is off.',
  inputs: { tile: { description: 'the participant to show — one of modules.call.tiles' } },
},
```

A placer then binds it, by placing the part where something binds `tile` or by giving it:
`{ type: '$part', props: { id: 'call.tile', inputs: { tile: { $: '…' } } } }`.

An input with a `default` is optional, which is how a part offers words a placer may change without
opening it: a button's text, a field's label (empty for none). Declare one only for words a placer is
likely to want different — each is public API — and read it by name like any other input:

```ts
inputs: { unlockLabel: { description: 'The text of the button that signs in', default: 'Login' } },
```

**Say when a part's module should be awake.** A part drawn from its own `$queries` needs nothing:
its subscriptions live and die with it. A part fed by your store, whose store works only while
somebody is looking, names two store actions the host calls as it is drawn and taken down. The Feed
does this, so that a template placing its view starts the subscription that a panel being opened
would otherwise start:

```ts
feedView: { node: feedView, label: 'Feed', whileShown: { show: 'watchFeed', hide: 'unwatchFeed' } },
```

Each call is once per drawing, so a part placed twice keeps your module working until both are gone.
Count them; do not toggle.

`lintModule` warns about a name a part reads that nothing inside it binds and it does not declare,
about a `local.*` it reads without declaring the `$localState` itself, and about an input it never
reads. A local cannot be an input: nothing outside a part can declare the state inside it, so state
two parts share belongs in your store, or in a part that holds both. Bundled modules are tested to
have no warnings.

**Place your own parts; do not paste them.** Your panel, and any part built of others, should place a
part with `{ type: '$part', props: { id: '<module>.<part>' } }` rather than naming the constant it
publishes. The two draw the same, so nothing on screen tells them apart until somebody arranges the
panel or opens the part: a placed piece comes across as a reference that keeps receiving your fixes, a
pasted one as a copy that never will. `lintModule` warns about a part's node found pasted into a panel
or into another part.

## The store, and what a template may reach

```ts
createStore: ({ signal, state, action, operations, notify }) => {
  const [voting, setVoting] = signal('');
  async function vote(pollId: string, option: string) {
    setVoting(pollId);
    try {
      await operations?.run('polls.vote', { poll: pollId, option });
    } catch {
      notify?.('error', 'Could not record your vote.');
    } finally {
      setVoting('');
    }
  }
  return {
    voting: state(voting, 'The id of the poll a vote is being written for, or empty.'),
    vote: action(vote, 'Casts this agent’s vote on a poll, or changes it.'),
    plumbing: () => 'right', // unmarked: the module's own chrome sees it, no template does
  };
};
```

Reactivity is **injected** — `signal`, `effect` — so a store never imports a framework. That is not
tidiness: a module bundle importing its own copy of a reactive framework gets a second runtime, and
reactivity silently stops crossing the boundary. Both come from the host's `ReactivityPort`
(`@we/reactivity`), the same port the host's own stores and the renderer take; its README lists the
three timing guarantees a store may rely on, and nothing else is promised. A setter takes a value,
never an updater.

**"Me" is two questions.** `deps.selfId()` is this device's key — the `author` of what it writes, the
peer it is in a call. `deps.selfIds()` is every id that is this person, this device first: what one of
my other computers wrote is mine too. Anything that is one per _person_ — a vote, an answer — may stand
once per device, so a reader keeps each person's newest (`newestWritten`, `newestPerPerson` in
`@we/optimism`). A module function is handed the host's `personOf` as its second argument
(`FunctionHost`), which is how the polls module's `tally` counts every voter once.

**Members are private by default.** `deps.state(accessor, doc)` and `deps.action(fn, doc)` publish a
member with a required one-sentence description; everything else is visible only to your own panels
and parts. A marked state member is read in an expression as `modules.<id>.<name>`; a marked action is
called with `$invoke` and cannot be read. The description is what the generated reference prints, and
what the validator checks a template's `modules.<id>.<name>` against — a member you did not mark is
as unknown to a template as one you never had.

**A template's call to an action runs only when somebody asked for it** — a press, key or typing that
reached the element calling it. An image finishing loading cannot call your action. That needs nothing
from your components, however late they emit; the renderer handles it. What it needs from you is one
decision per action: if it changes only what this agent is looking at — opens your panel, pages a list,
reports a measured box — publish it with `deps.action(fn, doc, { ambient: true })` so it works from any
event. Anything that stores, publishes, spends tokens or reaches a device stays as it is. When unsure,
leave it off: a template can always put the call on a click.

**Saying something outside your own panels** goes through `deps.notify(tone, message, options?)`,
which the host turns into a toast. `success`, `warning` and `error` report an outcome; `info` is news,
something that arrived. News and outcomes may carry one thing to do about them (`options.action`, a
button on the notice) and how long they stay (`options.duration`). A notice carrying somebody's
words names them (`options.from`: a name, an avatar, and their id for the avatar's pattern), drawn
above the message, and may swap the tone's icon for its own (`options.icon`). The Feed's notice for a
bot's answer is the example: the robot icon, the bot's avatar and name, its words, and Open, which
shows the Feed.

**Who somebody is** comes from `deps.identities`: `get(id)` reads the host's cached profile (a name, an
avatar, and `kind: 'bot'` when the agent's own profile says it is one), and `fetch(id)` asks for one
not cached yet. Tell a bot by its `kind`, never by how its record was written: a record WE's own
composer did not write is every other app's too.

Teardown goes through `deps.onDispose(fn)`, never a `destroy` key on the store: store keys are
template-callable vocabulary.

## Kernels — what a store may reach

A kernel is a host capability a module asks for **by name**:

```ts
manifest: {
  requires: {
    kernels: ['records', 'presence'];
  }
}
```

The registry refuses a module naming a kernel the host does not implement, with a sentence; the deps
bag carries only the kernels you asked for under `deps.kernels`; an install screen lists them. The
kernels are in `packages/module-system/shared/src/kernels.ts`:

| Kernel           | For                                                                                                                         |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `records`        | Records in the space — `create`, `link`, `update`, `remove`, and **`find` / `subscribe`**, the read half a module never had |
| `agentData`      | The agent's own records, for `entities: { scope: 'agent' }`                                                                 |
| `presence`       | Who is here and what they are doing; publish an activity of your own                                                        |
| `view`           | The screen — where this agent's pointer is, what is in view, what to show them instead, what to draw on top                 |
| `ephemeral`      | Peer-to-peer transport, for coordinating without storing                                                                    |
| `media`          | `getUserMedia` / `getDisplayMedia`; `publish` what you capture, `input()` what another module did                           |
| `peerConnection` | `RTCPeerConnection`s, overridable in a test                                                                                 |
| `transcription`  | Speech to text on the node's model; `available()` says whether there is one                                                 |
| `languageModel`  | One prompt in, text back, on the node's own model                                                                           |
| `interpretation` | Turning what was said into typed records                                                                                    |
| `secrets`        | A `type: 'secret'` setting's value — an API key — reached here and never through `settings()`                               |
| `clocks`         | Named clocks shared with templates and the globe — the moment something shows, and the playback that moves it               |
| `files`          | Store a file where file-format fields keep theirs, and get the address to write; a `data:` URI when there is no file store  |

`call` is also a kernel: the medium itself, for a module that carries calls, on a deployment whose
backend offers one.

Kernels that depend on the backend carry an `available()`; **degrade rather than throw** when one
answers no. A module must also survive a kernel being absent: a host may legitimately have no
transport, and a test builds your store with none.

The one trigger a module has is `records.subscribe` — records changed. Anything periodic has no medium
yet, deliberately; see `docs/architecture/capabilities-and-surfaces.md`.

### Drawing on somebody else's surface

`view.decorate(() => marks)` is how a module puts something at a _place_ — a peer's cursor, a pin on a
card, a highlight on a record an interpretation pass touched. A mark is `{ id, at, node }`: the node is a
`SchemaNode`, so what it looks like stays data, and the host owns positioning and easing, because only
the host can turn a frame into pixels.

**Nothing you send is a pixel.** `LiveAnchor` names the frame it is in — a canvas's own world units, a
fraction of a record's box, a fraction of the content region — and a mark whose frame is not on screen
is not drawn. Two agents have different window sizes, different panels docked and different zoom, so a
pixel offset means somewhere else entirely on the other screen; the sender cannot see it go wrong,
because their own cursor is always in the right place.

Two rules that bite:

- **Key by `id`.** A mark is drawn once while its id is present, and only its position changes. Build
  anything that can change later — a name that arrives after the first message — as an expression
  inside the node rather than a value baked into it, or it will never update.
- **A record is anchorable only if something stamped it.** `we-draggable` publishes `data-we-record`
  from its `recordId`, which covers most cards; anything else opts in. See the primitives'
  CONVENTIONS.md, including why the marker usually has no box of its own.

## Blocks, views and functions

A **block** is an entity a person composes into a post: `{ entity: 'Poll', card: 'pollCard' }` names
one of your parts as the card, and the block renders wherever a composition does, drawn over the record
bound as `block`. Mark the entity `blockable` (which obliges a `version`). Without an `input`
component the block is inserted through the record form rather than typed in place — the honest limit
of a declaration.

**Inside somebody's post, your card reaches only your own store (`modules.<id>.*`) and `block`.** If it
queries records or reads who is looking, the manifest names the capability groups it needs:
`requires: { groups: ['content', 'identity'] }`. It then gets those the template around it also has.
Without them the card works in your own panel and is empty inside a post. A group the host does not
know refuses the module at registration.

A **view** is a section a space may enable — a `TemplateSchema` with `meta.role: 'view'` and an `id`.
It joins the catalogue beside the built-in sections and `Space.enabledViews` gates it exactly the same
way. A module still cannot change the address space.

A **function** is lent to expressions and described as a function catalog's is — `{ name, options,
answers, doc, example, fn }`, called with one options object. Its name starts with your module's id
(`pollsTally`; a dashed id in camel case), which `lintModule` requires: a call has no namespace, so the
prefix is what keeps two modules, or a module and a function catalog, from lending one name, and it
is how a template calling it names your module in `meta.requires`. Pure and total: wrong-typed input
answers with the empty value of its kind, never a throw.

## Settings, activities, holds

`settings` declares what a community or an agent decides; the value comes back resolved through
`deps.settings()`, and the host renders the control. `restrict` is for the decisions a lower level may
refuse and never grant. `type: 'secret'` is for a value a template must never see.

`activities` declares the presence activities you publish — `{ call: { id: 'string', record: 'string' } }`
— so the second module cooperating with you reads them from a declaration rather than from your tests.
The presence kernel warns, in development, about a publish that disagrees.

`holds` names a store key that keeps your chrome on screen in a space that has not enabled you, while
true — a call that outlives navigating away from it. Make it false the moment you stop holding anything.

## Capabilities meet in a medium, never in each other

A module may not depend on a module. Two capabilities that cooperate meet in something the host
provides: the **graph** (one writes records, the other reads them), **presence**, **ephemeral**,
**anchors** (`anchors: ['call-controls']` and `{ type: '$slot', props: { anchor: 'call-controls' } }`
in your chrome; another module contributes a slot to it). A bare `{ $: 'modules.call' }` condition
is the one permitted reference to another module by name: it asks whether it is installed.

A **template** that reaches your module by name says so — `meta.requires.modules: ['polls']` — so a
deployment without it sees the reason instead of a blank panel. One that uses your module where it
is present and does without it elsewhere lists it in `meta.requires.optionalModules` instead, which
neither refuses an install without it nor keeps it switched on.

## Testing

```ts
import { buildStore, fakeDeps, fakeOperations, lintModule } from '@we/module-testing';

const ops = fakeOperations({ 'polls.vote': () => undefined });
const store = buildStore(pollsModule, fakeDeps({ operations: ops.access }));
await store.vote('poll-1', 'tea');
expect(ops.calls).toEqual([{ name: 'polls.vote', args: { poll: 'poll-1', option: 'tea' } }]);
expect(lintModule(pollsModule).problems).toEqual([]);
```

Each function given to `fakeOperations` answers for the operation it names, and every call is recorded.
A store that writes through the `records` kernel takes
`fakeDeps({ kernels: { records: fakeRecords().kernel } })`, whose `rows` are what it wrote.

`buildStore` hands the store only the kernels the manifest names, as the registry does, so a test
cannot pass while the manifest forgets one. `lintModule` is the registry's own judgement, pure.
`pnpm validate:schemas` checks your fragments the way it checks every template, and knows your module's
members, parts and entities once the reference is regenerated.

## Shipping

1. `we-seed.json` `modules` — the id, or `{ "id": "polls", "enabled": false }` to ship it for
   communities to opt into rather than switching it on in every existing space.
2. `packages/app-shell/package.json` depends on the package, and `packages/ai-context/package.json` has it
   in `devDependencies`.
3. `pnpm install`, then `pnpm --filter @we/module-<id> build`.
4. `pnpm --filter @we/app-shell generate-modules` — the registry is generated; there is no hand list.
5. `pnpm --filter @we/ai-context generate-context` — the reference documents your module, and the
   validator learns its names.
6. `pnpm validate:schemas` and `pnpm --filter @we/module-<id> test`.

A module from **outside this repository** arrives the same way: publish the package, and a deployment
names it — `{ "id": "polls", "package": "@acme/we-module-polls" }` — adds the dependency and rebuilds.
The deployment trusts it the way it trusts `@we/module-call`. That is the distribution rung for code:
a deployment, not a marketplace. Nothing `import()`s a module from an expression, at any rung.

## What is refused, and why

- **Routes.** Installing a module never changes the address space; ship a view.
- **Middleware.** A capability observes and produces; nothing sits in another's write path.
- **Module-to-module imports or `modules.<other>.<member>` reads.** A per-space toggle must not become a
  dependency graph a person has to reason about.
- **Framework imports in a module package.** Contribute a component through `ModuleHost` if you must;
  see the globe.
- **A `destroy` on the store.** Teardown is the host's, through `deps.onDispose`.
