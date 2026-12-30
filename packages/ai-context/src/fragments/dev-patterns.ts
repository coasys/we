/**
 * Developer pattern fragments.
 *
 * Written to the AGENTS.md of the folder each one is about (see `layout.ts`) and intentionally
 * EXCLUDED from the in-app AI context (schemaContext.ts), because they are irrelevant when an AI is
 * editing JSON templates.
 *
 * Add patterns here that help agents working directly in the TypeScript codebase (stores, services,
 * tests, scripts). A new export needs a place in `layout.ts`.
 */

/** Writing Solid TSX over the design system. */
export const designSystemInTypeScript = `
### Using the Design System in TypeScript Components

When writing Solid TSX components (stores, editor panels, settings UI, etc.), always
reach for design system primitives before writing raw HTML elements with inline styles.

**Layout:** Use \`Column\`, \`Row\`, and \`Grid\` from \`@we/components/solid\` for all
flex and grid layouts. DS props (\`gap\`, \`p\`, \`px\`, \`bg\`, \`r\`, \`border\`, etc.)
cover the vast majority of layout needs without inline styles.
- \`Grid\` supports uniform columns (\`columns={3}\`), responsive auto-fill
  (\`minChildWidth="280px"\`), and custom templates (\`template="28px 1fr 28px"\`).
- Use the \`styles\` prop only for CSS that genuinely has no DS equivalent.

**Text:** Use \`we-text\` with its own props (\`fontSize\`, \`fontWeight\`, \`color\`,
\`truncate\`, \`variant\`, etc.) rather than passing everything through \`style={{}}\`.

**Interactive controls:** Use \`we-button\`, \`we-input\`, \`we-checkbox\`, \`we-select\`,
\`we-switch\` etc. — they bring theming, focus rings, hover states, and accessibility
for free. Never roll custom \`<button>\` or \`<input>\` elements when a primitive fits.

**Scrollable areas:** Use \`we-scroll-area\` instead of \`overflow: auto\` on a div —
it gives consistently styled scrollbars across themes.

**Dividers:** Use \`we-divider\` or the \`borderBottom\`/\`borderTop\` DS prop on a
\`Column\`/\`Row\` rather than a raw \`<hr>\` or border on a wrapper div.

**Token values:** Use \`tokenVar\` from \`@we/design-utils\` when you need a token value
inside a \`style={{}}\` object. Prefer DS props directly where possible.

**Name a colour ROLE, in code as well as in a schema.** \`tokenVar('color', 'text-muted')\`, not
\`tokenVar('color', 'neutral-600')\` — a step is invisible to the contrast corrections at apply time
wherever it is written, and \`tokenVar\` accepts a role name directly. \`pnpm audit:roles\` covers the
TypeScript and SCSS as well as the schemas, and gates CI.

Note what \`tokenVar\` does with a colour name it does not know. A lower-case word that is no role,
CSS colour or ramp position is read as a colour a theme names for itself (\`roles: { gutter: … }\`)
and becomes \`var(--we-role-<name>)\`; under a theme that does not name it, that is a variable
nothing declares, so a typo paints nothing, which reads as a design decision rather than a bug. The
template validator warns where no theme in reach names the word. Any other unknown name warns in
development and returns \`var(--we-color-<name>)\`.

Raw inline styles and hardcoded CSS variable strings (\`var(--we-color-neutral-400)\`)
are a signal that a DS prop or primitive is being missed — check before reaching for
\`style={{}}\`.
`;

/** Working on the repository whatever the folder: branches, the executor and rebuilding. */
export const gitWorkflow = `
### Git Workflow — Default Branch & PR Summaries

\`main\` is the production branch — it only receives periodic merges for releases, each tagged
\`v<version>\` (the release steps are in \`docs/contributing/ad4m-and-deploys.md\`).
\`dev\` is where all active work happens. Always branch from \`dev\`, and always
diff/compare against \`dev\` (e.g. \`git diff dev...HEAD\`, \`git log dev..HEAD\`) —
never \`main\`, even though it exists.

**PR summary convention:** a PR description follows \`docs/contributing/pull-requests.md\`. When
asked to write one for a branch, base it on \`git diff dev...<branch>\` and the branch's commit
log, with these sections:

- **What** — what merging it changes, in a few bullets.
- **Why** — the problem, and why this is the right fix for it.
- **How** — where a reviewer should start and the route through the change; a table of files when
  it is wide, explaining *why* each changed rather than restating the diff.
- **Test plan** — what was actually verified, ticked, and what was not, unticked with the reason.
  **A checkbox is a thing that must be true before this merges, and nothing else is a checkbox.**
  \`- [x]\` done; \`- [ ]\` not done, and the PR is not finished. Anything that will never be
  ticked is a BULLET, not a box — a deferral is \`- **Deferred — …**\` with the reason and where it
  goes instead. GitHub counts every checkbox in a description and prints "6 of 7 tasks" on the PR,
  so a box nobody intends to tick makes that number wrong on every PR, and a number that is always
  wrong is one everybody learns to ignore. \`scripts/pr-tasks.mjs\` fails CI on an unticked box.

The description is the body and nothing else — no title heading above the sections, since it is
passed as \`gh pr create --body-file\` and anything above a stacking block breaks it. Give
the **title** alongside it, for \`--title\`, in Conventional Commits form: \`type(scope):
description\`, the type lowercase (\`feat\`, \`fix\`, \`refactor\`, \`perf\`, \`docs\`, \`test\`,
\`ci\`, \`chore\`), the scope optional, and the description short — under 60 characters, naming the
change rather than explaining it: \`ci: pin ad4m by commit\`.

**If the branch needs an ad4m change that has not merged yet**, pin that ad4m PR's snapshot on the
branch — \`pnpm bump:ad4m '#<N>'\` — and write nothing about it in the description. The preview, CI
and the live tests then run against that change, and the required check \`PR tasks / Not waiting on
ad4m\` holds the PR until the change is on ad4m \`dev\`. Import the new SDK API directly; never
redeclare its types or feature-check a method to compile against an older pin. The rules are in
\`docs/contributing/ad4m-and-deploys.md\`.

**Never commit a draft written for GitHub.** A PR description, an issue body or a review reply is
not part of the repo: keep the draft outside the repo, wherever you keep notes, or delete it before
committing. Nothing in \`.gitignore\` catches one, whatever it is called.

**Record a decision when one is made.** When a change settles something every later change has to
respect, add a record to \`docs/architecture/decisions/\` in the same PR — the bar and the format are
in that folder's README. Most PRs make no such decision; a few a month is the expected rate.

**Fix a problem in the layer that causes it.** When a template, a module or a feature runs into
something awkward — a primitive that ignores a prop, a theme that cannot express a look, a component
that wraps what it was given, a generated file nothing regenerates — trace it to where it comes from
and fix it there, in the same PR when it is in reach. A workaround in the layer above solves one
caller and teaches the next one to work around it too; the fix upstream improves every caller,
including the ones nobody has written yet. This is not speculative extraction: "three real uses
before abstracting" is about inventing a shared shape, and a defect has a cause whether one caller
has met it or ten.

**Put a styling change at the level it belongs to.** Before adjusting how something looks, decide
which of three it is:

| Level | When | Where |
|---|---|---|
| Template | It is about this content or this arrangement — what sits beside what, how a header is laid out | DS props on the template's nodes |
| Theme | It is a look another theme might choose differently — density, a selected row's mark, how strong a label is | colour roles, type roles, \`components.<name>\` (and \`.variants\`) |
| Design system or kit | The default is wrong or missing everywhere — rows that touch, a count narrower than it is tall | the primitive, component or fragment |

Signs a template change is really a patch: the same adjustment in a second place, a value that
overrides something a theme already controls, reaching for \`styles\`, or fighting a primitive's own
behaviour. When the vocabulary cannot say it — a theme setting that does not exist, a prop a
primitive does not take — that missing piece is the fix, not the local value.

**Say what you worked around.** When a problem in the architecture cannot be fixed in the PR that met
it, a workaround is fine — but name it, in the PR description or an issue, with where the real fix
belongs, so it is resolved rather than walked around again.

### Reading desktop executor logs

Electron keeps two different logs: \`ad4m.log\` holds host/startup output and starts with a pointer
to the Rust log; \`logs/executor-0.log\` holds the executor records. The viewer shows only that Rust
log; direct stdout/stderr (including early panics) stays in \`ad4m.log\`. ZIP export includes both. Runtime startup settings can
show a bounded live tail, filter it locally and follow new lines until the reader scrolls up.
The open panel polls every two seconds only in a visible window; closing it cancels queued reads.
The runtime-admin chrome surface classifies viewer lifecycle/status reads as ambient and file
actions/filter changes as non-ambient. Chrome uses gesture report mode: a missing gesture warns
but does not block the action. Space templates cannot access these runtime-admin members.
Count changes and remounts share one store-owned transport read; diagnostic errors never clear
foreground settings errors. Level filtering reads Rust record headers, not words in messages.
Electron alone offers managed-launch-scoped Open log folder and native-dialog ZIP export through the
host adapter, not arbitrary renderer paths. Menu/tray file-action failures are logged and shown
in a native error dialog; canceling an export stays silent. Default/network presets save log_config for the next
executor start. Default has no bare fallback level: unlisted targets such as kitsune2/iroh are
off, and language console.log (rust_executor debug) is hidden. Network debug enables kitsune2
and holochain_p2p at debug and iroh at info, but leaves language console.log hidden.
Debug everything exposes language console.log too, and instead uses the operator runtime.setLogFilter live override
for 1800 seconds, with UTC expiry/status and immediate explicit revert, without a restart or
config write. Debug and Revert writes are serialized per backend; optional status reads never block
startup discovery or tail polls, and their errors appear beside the filter controls even with the
viewer closed. Global debug retains the backend privacy and startup-message filters. An inherited RUST_LOG takes precedence over persistent startup presets. See \`apps/we-electron/DEVELOPMENT.md\`, Executor log diagnostics,
for retention, sharing precautions and exact presets.

`;

/** What a reviewer checks in every pull request, beside how one is described and merged (`docs/contributing/pull-requests.md`). */
export const reviewRules = `
### Review rules

Reviewers apply these to every PR, beside \`docs/contributing/pull-requests.md\`. Check a change against
them before you push.

**Keep \`mental-models/\` true in the same PR.** \`mental-models/\` describes how this code works, one
concept per page, from WE down to links into the code. A change to how the system works (a
component, a flow, who decides what, where a rule lives, what a term means) updates the page that
owns that concept in the same PR. A change to internals that no page describes updates nothing.
Follow \`mental-models/CONVENTIONS.md\` and keep the update small: change only the sentences the code
makes untrue, at the level the change lives; a new concept gets its own page under the right parent
and one line in the parent's Parts list, and a removed concept loses both. State the code as it is
after the PR: no plans, defects, PR numbers or history. Use the terms in
\`mental-models/GLOSSARY.md\`, and add a term there when a page needs a new WE term. Before you push,
check that every relative link in the changed pages resolves.

**A fix ships the test that fails without it.** Each fix adds a test that fails on the old code and
passes on the new code. Run it against the old code to make sure, and say so in the test plan.

**A fake behaves as the real dependency.** A fake refuses, orders and limits as the real dependency
does, and throws the same error shapes. A test that passes only because of its fake proves nothing.
The test goes through the path the product uses, not a payload assembled by hand.

**A late result does not replace newer state.** Before an async result writes, check that its space,
call, request or session is still the current one; if not, discard it. An earlier failure must not
undo a later choice.

**A failed read is not an empty answer.** Keep the error apart from "none". Do not mark the data
loaded, and do not keep the failure as a permanent miss: the next attempt tries again.

**Each exit path releases what the start acquired.** When a start fails, times out, is disposed or is
left, close the clients, stop the streams and timers, remove the subscriptions and delete the
temporary files. Use \`finally\` or the dispose hook, not only the success path.

**A comment states what the code does now.** When behaviour changes, change the docblock or comment
in the same commit. A comment never claims a guard, a platform or a guarantee the code does not have.

**Decide on a stable key or shape.** Do not branch on display text, on the text of an error message,
or on \`instanceof\` of an error class from another package: a label can change, and a bundled SDK has
its own copy of each class. Read a key or the error's shape (as \`rpcStatus\` does).

**Generate the generated files again after a merge.** Merge the hand-written sources, then run the
generators; do not keep either side's generated file. A second generation gives no diff.

**The PR description matches the last version of the change.** When the change moves on, update the
description. State each change in behaviour, each limit and each reset of stored data, so that a
reviewer does not have to find it in the diff.

**A UI change shows before and after.** A PR that changes UI has a \`### Screenshots\` section with
each changed surface before and after. Check each changed surface at a 390 px width too: the controls
stay on the screen and no label clips. Give each icon-only button, switch and custom trigger an
accessible name through its \`label\` prop, so a test finds it by role and name.
`;

export const executor = `
### The executor must match the pin (CRITICAL)

The pin installs the ad4m **client**, and the **executor** has to come from the same commit. A
mismatch does not fail at start — it shows up as a WS method that does not exist or a call that
hangs, which looks like a bug in your change. \`scripts/ad4m-executor.mjs\` chooses the executor for
the app, the live tests and setup: \`AD4M_EXECUTOR\`, else the seed's \`ad4m.executorPath\`, else (the
default — the checked-in seeds name none) the pinned commit's executor, downloaded from ad4m's CI
into \`~/.cache/we/ad4m-executor/<commit>/\`. Before running the app or \`pnpm verify:ad4m\`:

\`\`\`sh
pnpm ad4m:executor                      # fetches the pinned executor if it is missing
node scripts/ad4m-executor.mjs --path   # which binary would run
\`\`\`

**Download, do not build**: it takes seconds, \`cargo build\` the better part of an hour. Build only
when you are changing ad4m itself or nothing is published (macOS, a commit too old), and run that
build with \`AD4M_EXECUTOR=<path> pnpm dev:electron\` (or the same before \`pnpm verify:ad4m\`) —
nothing checks it against the pin, so check the commit yourself (\`node scripts/ad4m-pin.mjs
--commit\`). Do not commit an \`ad4m.executorPath\` into a checked-in seed: it would make every
checkout run a local build path. \`pnpm dev:electron\` runs the same command without failing; read its
\`[ad4m:executor]\` line rather than scrolling past it. Details:
\`docs/contributing/ad4m-and-deploys.md\`, "The executor you run locally".

**A new data directory at ad4m b5efaf6ae and later.** The executor stores SHACL, RDF and XSD terms under
their W3C IRIs (\`http://www.w3.org/ns/shacl#NodeShape\`, not \`sh://NodeShape\`) and keeps no alias for
the old ones. A store an older executor wrote holds the old IRIs and string reifier facts, and WE no
longer reads them, so start with an empty data directory (or a new \`--app-data-path\`) after moving the
pin across that commit. WE's own constants for these IRIs are in \`packages/backend-system/ad4m/src/iris.ts\`.
`;

export const endToEndTests = `
### End-to-end tests: three kinds

Beyond the jsdom suites, WE has three kinds of test that need a real browser or a real executor.
\`pnpm e2e\` lists every suite; \`pnpm e2e <suite>\` builds what it needs, fetches the executor and runs
it. The helpers they share (start an executor, mint a tenant, serve a build under the
production CSP, find Chrome, wait, keep artifacts) are \`@we/e2e\` (\`packages/e2e\`). The full map,
env vars and CI homes: \`docs/testing/e2e.md\`.

| Kind | Where | Runner · suffix | Run | CI |
|---|---|---|---|---|
| **Browser layout** — real Chrome, no executor | \`packages/app-shell/tests/browser/\`; \`3-primitives/src/*.browser.test.ts\` | own runner (\`run.mjs\`); vitest · \`.browser.test.ts\` | \`pnpm e2e browser-layout\`, \`pnpm e2e primitives-browser\` | \`build.yaml\` test job |
| **Live contract** — one surface against a real executor | \`packages/backend-system/ad4m/tests/live/\` | vitest · \`.live.ts\` | \`pnpm e2e backend-live\` (= \`pnpm verify:ad4m\`) | \`ad4m-live.yaml\` \`live\` |
| **Journey** — the built app, a person's path through it | \`apps/we-web/e2e/\` (steps in \`e2e/steps/\`) | node:test · \`.e2e.mjs\` | \`pnpm e2e calls\`, \`pnpm e2e spaces [--tier stub\\|real] [--only v1,v2]\`, \`pnpm e2e views [--groups a,b] [--sizes desktop,phone]\` | \`ad4m-live.yaml\` \`calls\` and \`spaces\` (stub); real tier: the ad4m nightly |

Every live test runs a fresh **multi-user** executor from the same chooser, as a hosted node does, and
mints a tenant on it (a host has no email and password sign-up; a tenant joins with a key, and needs ad4m's identity-store and holder through AD4M_TARGET_DIR: docs/testing/e2e.md). The spaces suite is the coasys-spaces product suite (space, call and
interpretation, social DNA, two workflows, an agent over MCP, the canvas, the page and a theme) — a stub
LLM by default, \`--tier real\` for a real model. Its Feed checks are \`it.todo\`, pending a product bug
(the Feed does not read a class a bundle declares); its env vars and backlog are in
\`apps/we-web/e2e/coasys-spaces/README.md\`. A failing journey step leaves a screenshot, the page's
aria snapshot and the executor log in \`WE_E2E_ARTIFACTS\` (a temp dir otherwise). Selectors are roles
and accessible names: when one is missing, add a \`label\` to the product node rather than reaching for
a CSS selector.

The **views** suite (\`apps/we-web/e2e/views/\`) opens every state that its four groups declare (\`before-session\`, \`app-settings\`, \`calls\`, \`space-pages\`; no more) of the Coasys app at a desktop and a phone size, in a
world that is the same each time (\`world.mjs\`, version \`world-v1\`: a fixed clock, Alice, Bob, Cleo and Dee, the spaces Quiet, Studio,
Crowded and Closed). Each state runs the common checks (no page error, no console error outside \`allowlist.json\`, no overflow on the phone),
its own \`checks\`, then takes a picture and the page's text and compares them with the baselines (\`same\`, \`changed\`, \`changed a lot\`, \`new\`,
\`missing\`). A picture never fails the run; a failed check does. A new view is a state in
\`apps/we-web/e2e/views/groups/<group>.view.mjs\` (\`{ group, views: [{ view, component, states: [{ state, as, open, ready, checks, masks, sizes }] }] }\`);
\`ready\` is a real signal, not a sleep, and \`masks\` are names from \`masks.mjs\`. Settings and the other shell overlay pages have no address:
open them through their rows. Results (\`report.html\`, \`summary.md\`, \`manifest.json\`, \`junit.xml\`, \`metrics.json\`) go to \`WE_VIEWS_ARTIFACTS\`.

A fourth suite is Playwright's: Coasys Connect, signing in to a host (\`apps/we-web/e2e-live/*.live.ts\`,
\`pnpm --filter @we/app-web test:connect\`, CI \`ad4m-live.yaml\` \`connect\`). It starts every service as the
real program (identity services, identity store with vouching, identity site and mail catcher through ad4m's
local universe launcher in \`AD4M_DIR\`; a host, a person's own executor with the custody service, the app
under Vite; it checks the link server) and leaves a screenshot of every
step in \`apps/we-web/e2e-live/screenshots/\`; \`docs/testing/e2e.md\` has the programs it needs.
`;

export const executorBuild = `
### Building the AD4M Executor Binary

Only when changing ad4m (see above). The ad4m repo has two artefacts with confusingly similar names:

| Artefact | Cargo flag | Crate location | What it builds |
|---|---|---|---|
| \`ad4m-executor\` **library** | \`-p ad4m-executor\` | \`rust-executor/\` | Library only — **does NOT update the binary** |
| \`ad4m-executor\` **binary** | \`--bin ad4m-executor\` | \`cli/\` (package \`ad4m\`) | The actual executable used by WE |

**Always use \`--bin\` to rebuild the running binary:**
\`\`\`sh
cargo build --release --bin ad4m-executor
\`\`\`

Using \`-p ad4m-executor\` will appear to succeed (Cargo reports "Finished") but the
binary at \`target/release/ad4m-executor\` will NOT be updated — any Rust changes
(log lines, bug fixes) will be silently absent from the running app.

After rebuilding, verify with:
\`\`\`sh
ls -la target/release/ad4m-executor   # timestamp must be fresh
strings target/release/ad4m-executor | grep "your log string"
\`\`\`

**After modifying \`@coasys/ad4m\` TypeScript (e.g. \`core/src/model/Ad4mModel.ts\`):**

The root \`package.json\`'s pnpm \`overrides\` pin \`@coasys/ad4m\` and \`@coasys/connect\` to one
**ad4m commit** — on \`dev\` and feature branches its pkg.pr.new snapshot
(\`https://pkg.pr.new/coasys/ad4m/@coasys/ad4m@<full sha>\`), on \`main\` a published npm version — and
every WE build installs exactly that. Workspace packages declare \`"*"\`; never write a version into
one. \`scripts/ad4m-pin.mjs\` is the one reader of the pin (\`--commit\` prints the ad4m commit), and
\`pnpm bump:ad4m\` the one writer: \`dev\`, a sha, \`'#<N>'\` for an ad4m PR's head, or a version. It also
writes the snapshot's integrity into the lockfile, which pnpm does not do for a URL, so move the pin
with it rather than by hand.

So a local \`cd ad4m/core && pnpm run build\` does NOT get picked up by WE — changes to \`@coasys/ad4m\`
reach WE once they are pushed to an ad4m PR or \`dev\` and the pin moves to that commit. A bot keeps
one PR open that moves it to ad4m \`dev\`'s head once a day (\`.github/workflows/bump-ad4m.yaml\`); a
feature that needs a new ad4m pins it in its own PR. CI runs \`pnpm verify:ad4m\` on both (the \`AD4M
live\` workflow); it is not a required check, so read its result before merging either.
The whole policy is in \`docs/contributing/ad4m-and-deploys.md\`.

For active local iteration you can temporarily switch the override to
\`"@coasys/ad4m": "file:../ad4m/core"\` (then \`pnpm install\`) so \`pnpm run build\` in
\`ad4m/core\` is picked up directly — just remember to switch it back to the pin before committing
\`package.json\`.

Type-only changes (e.g. widening a TS type) don't need any of this — WE's schema types
(\`packages/schema-system/shared/src/types.ts\`) type dynamic query fields (\`where\`,
\`order\`, \`include\`) as loose \`Record<string, unknown>\` shapes, so they pass through
as plain JSON regardless of which \`@coasys/ad4m\` build is installed.

Rust changes to the \`ad4m-executor\` binary are unaffected by any of this — see above.
`;

export const syntheticParticipants = `
### Looking at something that needs other people

Some UI cannot be reached alone. The call stage solves its layout against the panel's box, so
judging it means dragging a real panel around with a real multi-party call running — which one
person cannot start, and which no unit test can answer.

In a development build the call bar carries a \`−  N  +\` pair: press \`+\` and a synthetic
participant with real moving video joins the stage, which re-solves on the click. They join at the
*tile* layer, so the mesh and presence are untouched and this says nothing about signalling — it is
a layout harness. What it does exercise is everything downstream of "there are N participants": the
tiling solve, the spotlight's choice of axis, fit-to-content at each arrangement, the mute badge and
the avatar fallback. The count is kept in memory, so a reload resets it (as does the call ending), and
it is on screen so it cannot be silently left on. See \`module-system/call/src/devPeers.ts\`.

Worth copying the shape when another module has the same problem. Two things make it safe and
usable: the whole path is behind \`import.meta.env.DEV\`, spread conditionally into the module's
\`slots\` and store at *definition* time so a production build contains no node and no callable
action rather than an inert one — and the control is where the thing it changes is, rather than a
console incantation, so the loop it exists to support is not broken by leaving the app to use it.
`;

export const rebuilding = `
### Rebuilding — scope it to what changed

A full \`pnpm build\` walks the whole monorepo and takes minutes. Reserve it for the end of a piece of
work, where the point is to prove the packages still agree. During iteration, rebuild only what you
touched and what depends on it:

\`\`\`sh
pnpm --filter @we/tokens --filter @we/themes build     # a design-token change
\`\`\`

**Some packages are read from source while developing.** \`@we/primitives\`, \`@we/components\` and
\`@we/backend-inmemory\` declare a \`development\` export condition pointing at \`src\`, which Vite's dev
server, app-shell's component tests and the browser harness resolve — so an edit there shows up
without a build. A production build still takes \`dist\`. Every other package with a \`dist\` still needs
rebuilding, as below. After changing which file a package's exports point at, clear the test caches
(\`node_modules/.vitest-cache\`, \`packages/app-shell/node_modules/.vite\`): a cached transform keeps the
import paths it resolved, so an untouched test file goes on running the old copy while an edited one
picks up the new.

**Do rebuild, though — a stale \`dist\` is invisible and wastes more time than the build saves.** Three
symptoms worth recognising, all of which have happened here:

- *"I changed the source and the app is unchanged."* The package ships a \`dist\` and it was not
  rebuilt. Note that packages differ: \`@we/template-shell\` has no \`dist\` and is consumed as source,
  so a change there lands immediately, while \`@we/module-call\` does — which is how the call bar and
  the chrome rail, which are meant to match, ended up different colours from one edit.
- *"The build says it failed but the error names a package I did not touch."* A dependency's types
  moved. Rebuild the chain in dependency order — tokens, then themes, then schema-shared, then
  whatever consumes them.
- *"The adapter's test still sees the old behaviour."* A test that imports \`@we/backend-ad4m\` by its
  own name resolves through the package's \`exports\` to \`dist\`, so it runs the last build rather than
  \`src\`. Rebuild the package before \`pnpm --filter @we/backend-ad4m test\`.

To find what is stale rather than guessing:

\`\`\`sh
for d in $(find packages -name dist -maxdepth 4 -type d | grep -v node_modules); do
  p=$(dirname $d)
  [ -f "$d/index.js" ] && [ -n "$(find $p/src -newer $d/index.js -name '*.ts*' 2>/dev/null | head -1)" ] && echo "STALE: $p"
done
\`\`\`

Vite caches too. If a rebuilt package still is not picked up by a running dev server, clear
\`node_modules/.vite\` in the app and restart it — an \`ERR_MODULE_NOT_FOUND\` or a "does not provide an
export named X" for something that plainly is exported is the tell.
`;

export const schemaValidation = `
### Running Schema Validation (no build needed)

During codebase work, run this from the repository root, as CI does. It runs the validator directly
from TypeScript source via \`tsx\`, so no build step is required:

\`\`\`sh
pnpm validate:schemas
\`\`\`

This validates every \`.schema.ts\` under \`packages/app-shell/src/shared/schemas/\`,
\`packages/templates/\` and \`packages/module-system/\`, and the bundles in \`bundles/\`. Route and
section files that are not named \`.schema.ts\` are still covered, because the template that composes
them is — the walk descends into whatever a validated schema imports.

Further audits run over the same trees and are easy to miss. They all **import and walk the composed
tree** rather than grepping source, which is the only way to attribute a node that a fragment from
another package contributed:

\`\`\`sh
pnpm audit:roles                               # a scale position where a role belongs
pnpm audit:surfaces                            # a surface-sunken invisible against its ground
pnpm --filter @we/schema-shared tooltip-audit  # nodes asking the browser for a tooltip via \`title\`
pnpm --filter @we/schema-shared query-audit    # queries that read a growing list whole
pnpm --filter @we/schema-shared size-audit     # how big each template is, and what it says twice
\`\`\`

Run them after any template, view or fragment change. A \`neutral-600\` label is invisible to the
whole contrast layer — never measured against what is behind it — so \`role-audit\` is the only thing
that will report it.

**The first two gate CI**, so a scale position or an invisible well fails the build rather than
waiting to be noticed. Both are at zero; keep them there.

\`role-audit\` has a **code half** as well, which the root script runs by default: paths after
\`--code\` are scanned textually rather than imported, because a colour in a \`style={{}}\`, an
\`.scss\` rule or a CodeMirror theme is a string in a file and there is no tree to walk. It reads
four spellings — \`var(--we-color-<hue>-<step>)\`, \`tokenVar('color', '<hue>-<step>')\`, a DS prop in
TSX (\`color="neutral-800"\`), and a raw hex or \`rgb()\` next to a property that paints — plus a name
handed to \`tokenVar\` that is **no colour at all**, which compiles to a variable nothing declares and
paints nothing. Four of the editor's dividers were \`ui-200\`, a ramp that has never existed.

A genuine palette is exempt, with its reason, in one of two places: \`CODE_PALETTES\` for a whole file
(syntax highlighting, a WebGL scene, a theme's own definitions) or a \`role-audit: palette\` marker in
the comment above the line, for a file that is mostly chrome and has one swatch. The reasons print on
every run. \`EditorOverlay\` is the case worth reading: its annotation colours are fixed on purpose,
because they are drawn over the template being edited in whatever theme its author is choosing.

\`surface-audit\` judges a well by what is behind it rather than by the roles table's wording, which
is looser than the ramp. \`surface-sunken\` is derived from \`page\`, so a trough on the page is right;
on \`chrome\` it is half a lightness point away and **inverts** between light and dark, and on another
\`surface-sunken\` there is no difference at all. Those two fail.

\`query-audit\` is the one whose findings are invisible in development and expensive in a real space.
A \`$query\` with no \`limit\` re-reads, re-hydrates and re-fingerprints every row of its entity on
every change to that entity, so a list that grows costs O(n²) over a session — fine at twenty rows
and unusable at two thousand, which is a transcript after forty minutes. It reports only what
nothing else bounds: \`where.id\`, a \`scope\` with \`levels\` or \`limitPerAnchor\`, and a curated
vocabulary all count as bounded. A list that really is read whole on purpose is declared in
\`DELIBERATE\` in the script, **with the reason**, and the reasons are printed on every run so they
get reviewed rather than accumulated.

Two things about its reach, both worth knowing when adding a schema:

- **Every export in a file is checked**, not just the first one found — so a fragment file
  exporting several sections is judged on all of them.
- **A schema that fails to import is an error**, not a skip, so an unloadable schema cannot look
  identical to a clean one.

\`size-audit\` measures what a template COSTS to carry around, which is a different question from
whether it is correct. A template is data, and everything downstream pays for its size by the
character: the editor sends the whole schema to a language model on every turn and gets a whole
schema back, the undo history holds a copy per edit, and a template crossing the wire carries all
of it. The hard limit is a model's context window, so a shape written twice is not untidy — it
halves what can be reasoned about.

It reports two things per schema, and they want different answers:

- **\`$if sides share N chars\`** is a branch pair whose two sides say some of the same thing. This
  is the one to fix, and the fix is usually one node with the condition in its props rather than a
  \`$if\` holding the content down both sides — the same DOM, half the bytes, no new machinery.
  \`buildCard\` in \`@we/schema-kit\` was exactly that, at 150,445 characters a copy in \`CardsView\`.
- **\`repeat ×N\`** is a shape written out N times, which is usually a FRAGMENT called N times and
  not a defect at all: a tree cannot name a shape and point at it, so a fragment's output is a
  copy by construction. Reported because it is where the cost is, not because there is an edit.

Neither gates CI. Size is a judgement — a rich template is big — and the honest summary is the
\`gzip\` ratio beside it: around 4× means a template that says each thing once, and past about 8×
means most of it is repetition. Pass \`--show\` to print the head of each repeated subtree, without
which the report names a shape it gives no way to find.

Asset imports (\`import cover from './cover.jpg'\`) resolve to a stub, so a schema that references
an image validates without a bundler. See \`src/cli/assetHooks.mjs\`.

For per-file validation or other options, see the **Schema Validation** section above.
`;

export const closedGrammar = `
### Schema System — The Grammar Is Closed

**No new value operators, and no new syntax.** The value layer is one expression language —
\`{ "$": "count(local.rows) > 0 && local.search != ''" }\` — with a closed grammar (references,
comparison, boolean and arithmetic operators, interpolation, a ternary, five comprehension macros)
and an open **function library** (\`packages/schema-system/expressions/src/functions.ts\`).
There are no other value tokens: a store read, a local read, a comparison, a count, a label — each
is an expression, and a plain string anywhere in a schema is text.

A need for computation the language lacks is answered on the **code** side of the data/code line:

- **A function in the library** — \`defineFunction({ name, category, params, doc, example, impl })\`.
  Pure and total: wrong-typed input answers with the empty value of its kind, never a throw. Same
  bar as a component: three real uses, not one. The generated context lists it from the registry, so
  there is no doc to update.
- **A catalog function** — described in a named, versioned function catalog
  (\`schema-system/shared/src/catalogs/functions.ts\`) and implemented by this host in
  \`packages/app-shell/src/shared/sources/index.ts\`, reachable as \`calendarMonth({ … })\`. The
  context and the validator read the catalog; a template lists the catalog in
  \`meta.requires.functions\`. A module lends one through \`contributes.functions\`, named with its
  id first (\`pollsTally\`).

Neither changes the parser, the validator's grammar, the renderer or the LLM's view of the syntax.
That is the whole reason for the split: the accretion pressure that produced forty operators now
lands where a docblock and a registry entry absorb it.

**Common mistake:** rebuilding a library function out of operators. \`count(filter(arr, { id: val })) > 0\`
is \`arr.exists(x, x.id == val)\`; \`val in arr\` tests the values themselves. Read the library table in the schema reference before composing.

**Common mistake:** \`count(local.items) > 0\` as a \`$if\` condition. Conditions use truthiness; \`0\`
is falsy, so \`count(local.items)\` alone is the condition. Keep the comparison where a prop wants a
real boolean — \`&&\`/\`||\` already answer with one.

**Handlers stay tokens.** \`$invoke\`, \`$setLocal\`, \`$toggleLocal\`, \`$toggleLocalIn\`, \`$callLocal\`,
\`$touch\`, \`$resetLocal\` are the statement layer — about seven verbs, enumerable on purpose because
capability grants and \`destructive\` flags attach to verbs. Their *arguments* take expressions, and an
expression naming \`event\`/\`arg\`/\`result\` at the top level of \`args\` or as a \`$setLocal\` \`value\`
is evaluated when the handler fires.
`;

export const packageConventions = `
### Package Conventions

Each package may have a \`CONVENTIONS.md\` at its root with package-specific rules.
Always read \`CONVENTIONS.md\` before creating or modifying files in that package.

\`docs/contributing/surfaces.md\` links every conventions file. The ones most often needed:
- \`packages/design-system/2-themes/THEME_AUTHORING.md\` — **read this before writing or editing a
  theme.** A theme is an object of numbers, not a stylesheet: polarity plus a lightness range, hues
  as OKLCH angles (blue is 263, not 220), saturation as a fraction of what the hue can hold, and
  roles pinned only where the parametric default is wrong. Several roles are *derived at apply time*
  — foregrounds, fills and interaction states all correct themselves — so pinning them is overruling
  a measurement, which is occasionally right and usually not.
- \`packages/entities/CONVENTIONS.md\` — entity authoring: what makes one a block, predicates, the type statement, WeNode, the Entity.create() pattern
- \`packages/templates/kit/CONVENTIONS.md\` — fragment authoring: what belongs in the kit, extraction threshold, options-object API, body style
`;

/** Working with records through their entity classes. */
export const recordPatterns = `
These patterns apply to TypeScript code in stores, services, tests, and scripts
that work directly with AD4M model classes. They do NOT apply to JSON template schemas.

### Record CRUD Patterns

A record is written through its entity's class. Use the static factory method for creation —
**never** \`new Entity() + manual property assignment + save()\`.

**Create**
\`\`\`ts
const space = await Space.create(perspective, {
  uuid: crypto.randomUUID(),
  name: 'My Space',
  description: 'A description',
  discovery: 'listed',
});
\`\`\`

**Read all**
\`\`\`ts
const spaces = await Space.findAll(perspective);
\`\`\`

**Read one** (first match by property)
\`\`\`ts
const space = await Space.findOne(perspective, { where: { name: 'My Space' } });
\`\`\`

**Read by id** — there is no \`findById\`; use \`findOne\` with a \`where\` clause:
\`\`\`ts
// ✅ Correct
const space = await Space.findOne(perspective, { where: { id } });

// ❌ Wrong — findById does not exist
const space = await Space.findById(perspective, id);
\`\`\`

**Update**
\`\`\`ts
space.name = 'New Name';
await space.save();
\`\`\`

**Delete**
\`\`\`ts
await space.delete();
\`\`\`

**HasMany relations**
\`\`\`ts
await space.addTaskStates(taskState);        // add<RelationName>(instance or id)
await space.removeTaskStates(taskState);     // remove<RelationName>(instance or id)
await space.setTaskStates([first, second]);  // set<RelationName>(list) — replaces the whole relation
\`\`\`

Accessor names derive from the to-many relation's name in the manifest, for the relations its \`methodRelations\` lists: e.g. \`taskStates\` → \`addTaskStates\` / \`removeTaskStates\` / \`setTaskStates\`. There is no \`get\` accessor: the property holds the ids, and \`include\` (below) loads the records.

**Anti-pattern — do not use:**
\`\`\`ts
// ❌ Wrong
const space = new Space(perspective);
space.uuid = crypto.randomUUID();
space.name = 'My Space';
await space.save();

// ✅ Correct
const space = await Space.create(perspective, { uuid: crypto.randomUUID(), name: 'My Space' });
\`\`\`

---

### Include / Projection Patterns

Relations declared in an entity's manifest can be eagerly loaded or counted
in the same query using the \`include\` option on \`findAll\` / \`findOne\`.

**Eager-load a relation (full instances)**
\`\`\`ts
// signals is declared on WeNode as \`signals: string[]\`. Include hydrates
// the URIs into Signal instances at runtime, but the static field type stays
// string[] (it reflects the unhydrated state). Cast to read the instances:
const nodes = await Space.findAll(perspective, { include: { signals: true } });
const sigs = nodes[0].signals as unknown as Signal[];
\`\`\`

**Count a relation (number, no instances fetched)**

Use a \`$\`-prefixed key with \`{ from, count: true }\`. The projection key flows
into the result row's type via \`IncludeExtras\`, so the value is typed directly:
\`\`\`ts
const spaces = await Space.findAll(perspective, {
  include: { $signalCount: { from: 'signals', count: true } },
});
const n: number = spaces[0].$signalCount ?? 0;
\`\`\`

**Filtered subset — named \`$\`-projection returning instances**

Use a \`$\`-prefixed key with \`{ from, where, limit }\`. The matched instances are
attached to each result under that key. With \`limit: 1\` the value is the scalar
or \`null\`; without a limit (or with limit > 1) it's an array:
\`\`\`ts
const spaces = await Space.findAll(perspective, {
  include: {
    $mySignal: {
      from: 'signals',
      where: { signalTypeId: 'some-id', author: myDid },
      limit: 1,
    },
  },
});
const mySignal = spaces[0].$mySignal; // Signal | null — typed via IncludeExtras
\`\`\`

In JSON schema nodes the \`where\` values are resolved tokens. Signal types have no store accessor —
resolve one by slug from a hoisted \`$queries\` subscription (see "Signal types" in Store Usage Patterns):
\`\`\`ts
// Schema node — tokens resolved at render time
$queries: { signalTypes: { entity: 'SignalType', subscribe: true } },
// …
include: {
  $myLikeSignal: {
    from: 'signals',
    where: {
      signalTypeId: { $: "find(local.signalTypes, { slug: 'like' }).id" },
      author: { $: 'identity.ownDids' },
    },
    limit: 1,
  },
}
// Access the result: { $: 'post.$myLikeSignal.value' }
\`\`\`

Note: \`count: true\` works as a plain literal — the typed projection (\`TypedIncludeProjection\`)
contextually narrows it to the \`true\` literal, so it needs no \`as const\`.

---

### Parents by relation name

A record created under another — a signal on a node, a message in a channel, a reply to a post —
names where it goes by the RELATION it joins, as the parent entity declares it, never by how a
backend stores that relation:
\`\`\`ts
await Signal.create(dataset, { signalTypeId, value }, {
  parent: { id: nodeId, relation: 'signals' },
});
await TextBlock.create(dataset, { text }, {
  parent: { id: channelId, relation: 'children', entity: 'CollectionBlock' },
});
\`\`\`

Add \`entity\` where the name alone does not decide — \`children\` is declared on more than one
entity, so name \`CollectionBlock\`. \`signals\` and \`responses\` live on \`WeNode\` and mean the same
thing on every record, so they need none. An unknown or ambiguous name is refused with what to add,
rather than written somewhere a query will never look. The same shape (\`ParentRef\` in
\`@we/backend-shared\`) is what a module's \`createEntity\`, a referrer lookup and an interpretation
scope take.
`;

/** Working inside the AD4M adapter. */
export const adapterPatterns = `
### Watching the graph from \`@we/backend-ad4m\`

To hear that something changed in a perspective, open a live query on the executor with \`perspective.liveSparql\`
rather than \`perspective.on('link-added' | 'link-removed')\`. A link listener receives every link of a
peer-sync burst in JS and filters there. The executor re-runs a subscription only for a diff that
touches one of its predicates, and pushes only when the result changes.

That filter needs SPARQL that writes each predicate out as a full \`<iri>\`: the executor reads the
predicates from the query text. A variable predicate (even one a \`FILTER\` pins down), a prefixed
name, or a Prolog query makes it re-run the subscription on every diff. \`onProposalsChanged\` in
\`interpretationAdapter.ts\` shows the pattern, and \`interpretationDecisions.test.ts\` pins its query.

What the SDK and executor do around a subscription, so a watch can rely on it:

- A live query has one handle: \`first\` is the first result, \`subscribe(fn)\` calls \`fn\` at once with
  the current snapshot once the query is no longer loading (while it loads, the first call comes when
  it opens, so never rely on data being there synchronously) and then on each change, and
  \`dispose()\` stops it. A snapshot says \`initial\` for the value the handle opened on, so a watch
  that only wants changes acts only on \`status === 'ready' && !initial\`: a handle that fails to open
  sends one \`error\` snapshot, which is not a change.
  Read the first result from the handle rather than reading and watching separately.
- After a websocket reconnect, the SDK re-opens the query and a changed result reaches every
  subscriber, so a watch hears a refresh. The SDK notifies only when the result, the status or
  \`reopening\` changed, so a reconnect that succeeds at once with the same rows is silent. A re-open
  that fails and retries does notify: once when \`reopening\` turns true and once when a retry
  succeeds, both \`ready\`, possibly with the same rows. Same rows keep the last snapshot's
  \`initial\`, so these two are not \`initial\` once the handle has delivered a change. A watch that
  must act only on changed rows compares \`data\` with the result it last handled. Never rely on a callback
  after every reconnect.
- A subscription belongs to the subscriber that opened it and to its socket: identical queries are
  independent, and each ends when it is disposed or its socket closes. Independent is not free — the
  executor evaluates every one of them on each change that matches — so still hold one subscription
  per perspective and query, count its holders, and dispose it a grace period after the last one
  lets go, so a surface remounting does not tear one down and open another. \`onProposalsChanged\`
  shows how.

### Reading and registering shapes from \`@we/backend-ad4m\`

Where the browser signs in through Coasys Connect, the \`PerspectiveProxy\` the app holds comes from the SDK
copy bundled inside \`@coasys/connect\`, not from the \`@coasys/ad4m\` this repo pins: an SDK fix
reaches that path only when @coasys/connect republishes, so measure performance work there against that
copy. The desktop's local executor and the phone's key login open an \`Ad4mClient\` from the pinned
\`@coasys/ad4m\` themselves.

The executor holds a shape registry per perspective. Read it with \`perspective.shapes(names?)\`: one
call, one record per registered class (\`name\` is the local name of the target class, sorted by
name). Two apps can each have a class with the same local name, so a lookup by target class checks
\`record.shape.targetClass\` too — \`storedShapeOf\` in \`sdnaEntities.ts\` shows how. Do not read
shapes from links or with SPARQL: the registry is the one source the model queries use.

Write it with \`perspective.registerShapes(shapes)\` (or \`Model.register(p)\` /
\`Ad4mModel.registerAll(p, models)\`). The executor compares each shape with the stored one and writes
only a changed one, and the call answers once queries see the new shapes, so do not read first, sleep
after, or write hints again after. One call refuses two shapes for one class, a shape URI another
class already holds, or a \`node_shape_uri\` not ending in \`{Class}Shape\` — and writes nothing from
the call. Two classes may share a name (\`we://Topic\` beside \`flux://Topic\`): each is addressed by
its target class IRI, and the bare name reads the least IRI. WE's own links on a shape
node (annotations, the tuned-hints marker) are links, read and written as links; the executor keeps
them when it rewrites a shape.
`;

/** Where Solid and the Lit primitives meet. */
export const solidAndLit = `
### Solid + Lit Web Component Props: \`prop:\` and \`weProps\`

In Solid JSX, a camelCase prop with a **computed** value on a \`we-*\` element is assigned as a
**lowercased property** — \`fontSize={x}\` becomes \`el.fontsize = x\` — which the Lit element
never reads, so the value is dropped without a trace. A literal (\`fontSize="400"\`) compiles to an
attribute and works, which is what makes this hard to see. A spread is computed by nature:
\`{...SECTION_LABEL_PROPS}\` delivered \`variant\` and \`color\` and silently dropped
\`textTransform\` and \`letterSpacing\`, so every editor panel title lost its capitals.

- A computed camelCase prop: write \`prop:fontSize={x}\`. (\`styles\` is the exception: plain.)
- A spread: write \`{...weProps(OBJ)}\` from \`@we/design-utils/solid\`, which prefixes every key.

\`pnpm check:we-props\` gates CI on both.

---

### Solid + Lit Web Component Event Handling

**How the event type generator works** (\`packages/design-system/3-primitives/scripts/generate-framework-declarations.ts\`):

For Solid, two categories of event props are generated per element:
- **Native DOM events** → camelCase delegated handlers (\`onClick\`, \`onInput\`, \`onChange\`, etc.) via Solid's synthetic delegation system
- **Custom Lit events** declared in the Custom Elements Manifest → \`'on:eventname'\` direct listeners (e.g. \`'on:select'\`, \`'on:toggle'\`)

The \`on:eventname\` syntax is Solid's escape hatch for adding a direct \`addEventListener\` on the host element, bypassing delegation entirely.

**\`we-menu-item\` — always use \`on:select\`, not \`onClick\`**

\`we-menu-item\` dispatches a \`select\` CustomEvent (composed, bubbles) when clicked — this is its designed public API. The generated Solid type already includes \`'on:select'?: (event: CustomEvent) => void\`.

\`\`\`tsx
// ✅ Correct — uses designed API, already typed, works through shadow DOM + popover
<we-menu-item value={opt.value} on:select={() => handleSelect(opt)}>
  <we-text>{opt.label}</we-text>
</we-menu-item>

// ❌ Wrong — a press is not a choice: \`select\` is the item's own event, and it also fires from the keyboard
<we-menu-item value={opt.value} on:click={() => handleSelect(opt)}>

// ❌ Unreliable — onClick uses Solid delegation which may not reach elements
// inside shadow DOM or we-popover's browser top-layer
<we-menu-item value={opt.value} onClick={() => handleSelect(opt)}>
\`\`\`

**Why delegation fails inside \`we-popover\`**: Solid's delegated events (\`onClick\`, etc.) are registered at the Solid root element. Events from inside shadow DOM stacks or the browser's Popover API top layer may not reach the delegation root correctly due to shadow boundary retargeting. Always prefer \`on:select\` for \`we-menu-item\` — it adds a direct listener on the host element itself.

**General rule for other web component events**: if you need to listen to a native DOM event (e.g. \`click\`, \`input\`) on a \`we-\` primitive inside a deep shadow DOM context and \`onClick\`/\`onInput\` prove unreliable, use a \`ref\` callback with \`addEventListener\` directly — this never has delegation issues:
\`\`\`tsx
<we-some-element ref={(el) => el.addEventListener('click', handler)} />
\`\`\`

---

### Shadow DOM + Slots: Third-party Library Root Detection

Lit primitives (\`we-scroll-area\`, \`we-popover\`, etc.) use Shadow DOM with \`<slot>\`.
Light-DOM children are slotted through, but their \`assignedSlot\` property points into
the Shadow Root. Any library that auto-detects its document root by walking up via
\`assignedSlot\` will end up scoped to the **ShadowRoot** rather than the main document.

**Symptoms when a library is incorrectly scoped to a ShadowRoot:**
- Styles injected by the library don't apply to its own DOM elements (which live in the light DOM)
- \`document.activeElement\` checks fail because the library checks \`shadowRoot.activeElement\` instead
- Everything works only after another instance of the same library mounts outside the web component

**Known affected library: CodeMirror 6**

CM6's \`getRoot()\` follows \`assignedSlot\` into the Shadow Root. Symptoms: editor shows
only the gutter (unstyled), cursor/focus detection broken. Fix: always pass
\`root: containerRef.ownerDocument\` to the \`EditorView\` constructor. \`ownerDocument\`
skips the slot chain and always returns the main \`Document\`.

\`\`\`tsx
// ✅ Always do this when mounting a CodeMirror EditorView inside any we-* component
view = new EditorView({
  parent: containerRef,
  root: containerRef.ownerDocument,
  ...
});
\`\`\`

**General rule for other libraries**: if a third-party library accepts a \`document\`,
\`root\`, or \`container\` option and uses it for style injection or focus detection,
pass \`element.ownerDocument\` explicitly rather than letting the library auto-detect.
`;
