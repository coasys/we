# @we/editor

WE's template and theme editing surface — the visual overlay, the design toolbar, the panel dock, and
the inspector/code/theme panels.

## Embeddable

The editor reaches its host **entirely** through `EditorHost`. It imports no backend, no store, and
nothing from WE's shell:

```ts
import { EditorHostProvider, DesignToolbar, RightPanelContainer } from '@we/editor';

<EditorHostProvider value={{ template, theme, session, identity, images }}>
  <DesignToolbar />
  <RightPanelContainer />
</EditorHostProvider>
```

An application supplies those ports from whatever state it already has. WE forwards its stores
(`EditorHostAdapter`); a third-party app forwards its own; a test forwards plain signals.

The port surface is large, because the editor genuinely drives a lot — it is an authoring tool, not a
widget. It is also honest: that list _is_ what an adopting application must satisfy, with nothing
hidden behind an ambient import.

## Why the ports, and not just imports

The editor previously called `useAiStore()` / `useThemeStore()` / … directly. Two consequences:

- It could only ever run inside WE.
- The dependency graph was **circular** — the shell imports the editor's components, and the editor
  imported the shell's stores. That is what blocked extracting it at all.

Both are fixed by depending on a shape rather than an implementation.

## `.` and `./ai`

The AI panel is a **separate entry point, not a separate package**. A deployment without an API key
needs to not _ship_ prompt code, which is an import-level property that entry points already give.
A package boundary buys install-level optionality — worth it for heavy or licensed dependencies, not
for fetch calls and prompt strings.

The boundary is still real: **`src/components/**` must not import `src/ai/**`.** That keeps a later
extraction a `git mv` rather than a redesign, for the day a second consumer exists or the assistant
outgrows template editing.

## Geometry

The panel dock pins to whichever element `mountTemplateEditor` was given
(`positioning: 'container'`, the default), or to the window (`positioning: 'viewport'`). WE's shell
uses the viewport default — its dock runs the full height of the screen and the shell offsets its own
content viewport to make room.

Opt-in rather than inferred. Always using `absolute` and expecting the host to supply a positioned
ancestor would silently drop the dock against the window in any host that has none — a layout that
looks _nearly_ right, which is the worst kind of wrong. `mountTemplateEditor` also sets
`position: relative` on the element it is given when needed, so the default works without further
setup.

**The selection overlay needs nothing.** It reads viewport rects via `getBoundingClientRect` — twelve
times, which reads as viewport coupling and has twice been reported as such — but eleven of those are
inputs to `toRelative`, which subtracts the overlay's own rect and cancels the viewport out. Its root
is `position: absolute; width: 100%; height: 100%`, so it fills whatever it is mounted in. The
twelfth is a cursor-tracking drag ghost appended to `document.body`, which is _supposed_ to be in
viewport coordinates.

It is off by default in `mountTemplateEditor` only because it draws _over_ the template, which an
application mounting the editor beside its content does not want. `tests/geometry.test.ts` pins the
property so the next grep gets an answer rather than an inference.

## The session: `./session`

The editing session — modes, panels, the working schema's history, the fork picker, the chat and the
theme being edited — is the editor's own, and runs on any reactivity:

```ts
import { createEditorSession } from '@we/editor/session';

const session = createEditorSession(host, reactivity); // host: EditorSessionHost
```

`./session` loads nothing of Solid: it is written against `@we/reactivity`'s port and the types in
`src/hostTypes.ts` (which `host.ts` re-exports beside its Solid context). The package lists it in
`"we": { "neutralExports": ["./session"] }`, and `pnpm check:neutral-stores` walks every file it
reaches and refuses a Solid import anywhere among them, naming the chain.

A host composes one session wherever it composes its stores and hands it to the components as
`EditorHost.session`. `EditorSessionHost` is what it supplies: the edit target, the templates, the
themes (`ThemeLibraryPort`), the language model and agents, where chats are kept, the validator's
context, the window's keys, toasts and the first-screen gate. WE implements it in app-shell's
`editorSessionHost.ts`.

## What belongs on which side

**The host owns what it renders from; the editor owns the session that changes it.**

A theme being edited is the session's draft. The host renders it — the live preview reads it — so the
session hands every change to the host (`ThemeLibraryPort.preview`), and asks the host what only the
host can answer: how a theme is drawn (`opened`, `rebased`) and how one is kept (`save`). The template
being edited is the same shape: its working copy is the host's live document, which the session
changes through the edit target.

The geometry of the panels is the host's too: the session says only that a panel is open and at which
edge it starts (`aiDockEdge` and its siblings); where it goes after that, and its size, are the host
dock system's.
