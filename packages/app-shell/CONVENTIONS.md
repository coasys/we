# @we/app-shell — conventions

The biggest package in the repo, and the one place framework, backend
contract, and product meet. These are the rules that keep it navigable.

## Layering

- `src/shared/` is framework-neutral: no Solid imports. Platform and backend
  **contracts** live here; their implementations live with the hosts
  (`createDesktopPlatform` is the one shared implementation, because the
  shape is identical across desktop hosts).
- `src/frameworks/solid/` is the app. A future second framework is a sibling
  directory, not edits here.
- Never import `@coasys/*` in this package's source
  ([the rule](../../docs/architecture/package-conventions.md)); data access goes through the ports from `@we/backend-shared`. The renderer, design
  system and modules never see a backend.

## Stores

- One store per concern, in `src/shared/stores/`, built by a `createXStore(deps)`
  factory on the reactivity port and the platform port (`deps.platform`, the
  `PlatformAdapter` the app supplies, which extends `PlatformPort`) and composed
  in `src/shared/composeStores.ts`, which `providers/BootController.tsx` calls:
  the stores it reads are its arguments, never a context lookup. **The
  composition order is load-bearing**: a store may read stores built before
  it, never after. Components read stores through `useStore('<name>Store')`
  (`frameworks/solid/stores/useStore.ts`), keyed by the names templates use;
  that directory is the only Solid-specific piece of the wiring, and
  `pnpm check:neutral-stores` refuses a Solid import anywhere under `shared/`,
  and, in `shared/stores/`, `shared/kernels/` and every file under `shared/`
  they load, a browser global (`window`, `document`, `localStorage`, …) or the
  runtime's time (`setTimeout`, `Date.now()`, `new Date()`, `performance`,
  `crypto.randomUUID()`): storage, the address, the window, its events, frames,
  the document, the other windows, the clipboard, timers, clocks and ids come
  from `platform`, so two compositions in one process share none of them. State
  a store keeps lives in its factory, never at module level. Store tests take
  `createTestPlatform()` and run without a DOM (the `stores` test project).
- A store with several jobs is one part per job (`stores/space/`,
  `stores/shell/`, `stores/layout/`, `stores/policy/`, `stores/records/`, `stores/template/`, `stores/theme/`, `stores/runtime/`, `stores/workflow/`, `stores/interpretation/`), each its own factory with its own test
  under every engine (`tests/support/engines.ts`), composed back into the one store templates read. Move a
  job between parts without changing the store's interface. A part takes the parts before it as
  `Pick`s; a need that points at a later part is a `provide*` call the composition makes once that
  part is built, never a closure.
- A part of a later store that reads an earlier store's parts, and whose members the earlier store
  fronts, is built by the earlier store and returned beside it (`createSpaceStore`'s `parts`: the
  task-state workflow, a part of the workflow store, and what the space extracts, a part of the
  interpretation store); `composeStores` hands it to the store it belongs to, which lends what it
  holds. What both share is built before both, in `composeStores` (the workflow watches). Neither is a
  `provide*` edge: nothing is lent back up.
- What a safety prompt is waiting on (`PROTECTED_SLOTS`) is held by the host's prompts
  (`stores/prompts.ts`), built first in `composeStores` and handed to each store that raises one.
  The store keeps its members and decides when the prompt is raised and what answering does; it
  holds no prompt state of its own. A new safety prompt is one more id there.
- A pure algorithm another host has to agree with is a kernel in
  `src/shared/kernels/`, with recorded vectors (`pnpm --filter @we/app-shell
record:kernels`; prettier the JSON after, except `dockLayout.json`). See
  "Kernels" in `docs/architecture/package-conventions.md`.
  A store needing something from a later one is a design smell — the existing
  upward hand-overs (`provideSpaceAppearance`, `provideInstalledModules`,
  `provideTemplateSaver`, `provideDatasetOnScreen` / `provideModuleGate`,
  `provideAgentDid`, `provideVocabularies` / `provideContentHomes`,
  `provideInterpretationEnroller`, and `provideEditingProbe`, which the
  editing session reaches through its host's `onReplacedUnderSession`) are
  tolerated debt, not a pattern to extend. Two stores that read each other
  are split at the parts instead: the theme store's library and choice of
  theme are built before the template store, the `appearance` part both
  read for which template and theme apply in a space beside them, and the
  rest of the theme store after (`composeStores`).
- A store never hands another store something, or registers with a registry
  every store sits above (the module host services, the host dock stores, the
  module settings reader, the named-theme lookup, the entity write check, the
  identity domain), from inside its own builder. It returns what it lends
  (`createSpaceStore`'s `lends`, the module services beside the dataset,
  profile, presence and interpretation stores) and `wireHost`
  (`src/shared/wireHost.ts`, called by `composeStores` once every store is
  built) makes every one of those calls, in one place. A registration with a
  process-wide registry returns its own taking away, which removes that
  registration and no other, and the composition hands it to its cleanup —
  more than one composition can be alive at once, and they do not end in the
  order they began.
- A mechanism several stores need is written once in `src/shared/` and used, not written again:
  `distinctSignal` for a write that skips what is held, `latest` / `latestBy` for the newest of
  overlapping calls (per key), `followLive` for a live query, `perSpace` for a copy of what the
  space on screen holds, `stableList` for a derived list whose rows keep their identity, and
  `createPersisted` for a value kept in the platform's storage.
- **Which "me".** Several answers sound alike and are not one fact. Read the one the question is
  about, from where it is held, and never derive it again:

  | Question                                                                                     | Read                                                          | Held by                                                                         |
  | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------- |
  | What does this device sign with? The operation's `invoker`, and this device's own kept state | `me.did`                                                      | the session                                                                     |
  | Who am I, for a comparison or a role?                                                        | `me.person`; "is this mine" is `ownDids` (`identity.ownDids`) | the session, from its one read of who this device speaks for (`identityStatus`) |
  | The same, inside a declared operation                                                        | `invokerDids` for authorship; `last(invokerDids)` for a grant | the composition's operations, from the session                                  |
  | Who can sign in on this device?                                                              | `accountStore.accounts`                                       | the account store                                                               |

  A key that is not one of mine goes through `PersonPort` (`profileStore.personOf`); one of mine is
  answered from the session and never asked of the backend.

- A store's public surface is schema-facing API. Every state member and
  action is reachable from templates through an expression or `$invoke`, interpreted into
  the generated reference by `@we/ai-context` — so name members for template
  authors, document them in `ai-context/src/fragments/stores.ts`, and treat
  removals as breaking (a stale fragment entry fails the build).
- No scratch members on stores. A debug helper on the store surface is
  template-reachable vocabulary (`spaceStore.test` existed; it is gone).
- Async actions that schemas await (`$invoke` + `onSuccess`) must reject on
  failure — `onSuccess` firing on a failed join is a lie in the UI.

## Schemas

- Built-in templates live in `packages/templates/`: `shell`, `default`, `views` and
  `showcase` as `.schema.ts` files, and `cartridges` for the apps that ship as bundles.
  `src/shared/schemas/` holds only the shell's test harness. Validate with `pnpm --filter @we/schema-shared validate` after any
  change.
- Developer-only surfaces (the schema test harness) are DEV-gated at their
  registration site, not shipped and hidden.

## UI code

- Use DS components and props (`Column`/`Row`/`we-*` with `gap`/`p`/`bg`/…),
  not raw divs with `style={{}}` — the `design-system/prefer-ds-props` lint
  rule enforces the overlap. Raw `style` is for CSS with no DS equivalent
  (three.js mounts, router internals).
- Logging: `console.warn`/`error` for real diagnostics; anything chattier is
  DEV-gated. User-facing failures go through the toast service / `$onError`,
  not the console.

## Tests

- `tests/` runs against `@we/backend-inmemory`'s ports — no executor. If a
  store behaviour can't be tested that way, that is a gap in the in-memory
  backend's conformance surface; extend it there rather than mocking around
  it.
