# Block system

What people write in WE is a composition of blocks: text, images, callouts, embeds. The block system holds
the content model, the editor and the renderer, in two packages:

| Package                                                                 | Purpose                                                                                           |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `@we/block-shared` ([`shared/`](./shared/README.md))                    | Framework-agnostic content model, standoff marks, Portable Text projection, registry, persistence |
| `@we/block-solid` ([`frameworks/solid/`](./frameworks/solid/README.md)) | SolidJS `BlockComposer`, `BlockRenderer`, all block components, the editor schema and plugins     |

For architecture, conventions, and how to add new block types, see [`CONVENTIONS.md`](./CONVENTIONS.md).

---

## Quick Start

```tsx
import { BlockComposer, BlockHostProvider, BlockRenderer, registerCoreBlockComponents } from '@we/block-solid';
import { registerCoreBlocks } from '@we/block-shared';
import '@we/block-solid/styles';

// Registration is idempotent — safe to call at module load time
registerCoreBlocks();
registerCoreBlockComponents();

// The host says where blocks live, who can be mentioned and how a post is written — once
<BlockHostProvider dataset={() => currentDataset} mentions={() => members} writes={writes}>
  {/* Editable composer — writes its edit of `post` itself, through the host's `writes` */}
  <BlockComposer editorState={savedState} post={id} onReady={(api) => (save = api.save)} onSaved={() => close()} />

  {/* Read-only renderer — walks the content, instantiates no editor */}
  <BlockRenderer editorState={savedState} />
</BlockHostProvider>;
```

`writes` is how the host runs a save (`ComposerWrites` in `@we/block-shared`). Without it, the composer
hands its document to `onSave` instead.

---

## What `@we/block-solid` exports

### Components

| Export                  | Description                                                                                   |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| `BlockComposer`         | The editor: one ProseMirror document per composition, with WE's chrome as plugins             |
| `BlockRenderer`         | Read-only walker with file-address resolution; `Blocks` renders a block list inline           |
| `BlockHostProvider`     | Context: what the host lends the blocks — see [its props](./CONVENTIONS.md#blockhostprovider) |
| `BlockDisplayOverrides` | Context provider to override display components per render                                    |
| `BlockToolbar`          | The floating per-block settings toolbar shell input components use                            |

### Editor

| Export                                    | Description                                                            |
| ----------------------------------------- | ---------------------------------------------------------------------- |
| `createBlockSchema(customTypes)`          | The ProseMirror schema for a set of registered block types             |
| `contentToDoc` / `docToContent`           | Content blocks ⇄ ProseMirror document                                  |
| `blockToNode` / `nodeToBlock`             | One block ⇄ one node                                                   |
| `transformBlock(view, pos, type)`         | Change the block at `pos` to another kind (the block menu's operation) |
| `insertBlocks` / `insertBlockAtSelection` | Insert nodes beside a block, or at the selection                       |
| `moveBlock(view, from, to, before)`       | Reorder — into and out of collections — in one transaction             |

---

## Directory structure of `@we/block-solid`

```
frameworks/solid/src/
├── components/
│   ├── BlockComposer.tsx         # The editor: EditorView + plugins + overlays
│   ├── BlockRenderer.tsx         # Read-only walker (text through the schema's serializer)
│   ├── BlockHost.tsx             # What the host lends the blocks
│   ├── BlockDisplayOverrides.tsx # Context for display component overrides
│   ├── BlockMenu/                # Block-type picker (slash command, handle settings)
│   ├── BlockToolbar/             # Per-block settings toolbar shell
│   ├── BlockPlaceholder/         # Empty-state placeholder for media blocks
│   ├── CollectionBlock/          # CollectionDisplay (walker) + CollectionInput (layout toolbar)
│   └── <Type>Block/              # <Type>Display + <Type>Input per block type
├── editor/
│   ├── schema.ts                 # The ProseMirror schema — the one definition of the DOM
│   ├── converter.ts              # Content blocks ⇄ document
│   ├── nodeViews.tsx             # Custom-block and collection node views (Solid roots)
│   ├── commands.ts               # Transform / insert / move / list commands
│   ├── blockIndex.ts             # Block positions and depths
│   ├── collab.ts                 # Live co-editing: binds the document to a shared session
│   ├── context.ts                # What the chrome shares (EditorContext)
│   └── plugins/                  # handles, chrome, placeholders, keymap, input rules, mentions, links, toolbar, slash
├── core-block-components.ts      # registerCoreBlockComponents()
└── styles/
    ├── blocks.scss               # Shared block styles (composer and renderer)
    ├── editor.scss               # Composer chrome: toolbar, mention menu, ProseMirror essentials
    ├── handles.scss              # Block handles and the drop indicator
    ├── placeholders.scss         # Placeholder text
    ├── block-inputs.scss         # Block input UI styles
    └── index.scss                # Aggregator (exported as ./styles)
```

---

## Building & testing

```bash
pnpm --filter @we/block-solid build   # CSS is emitted separately: consumers import @we/block-solid/styles
pnpm --filter @we/block-solid test    # converter round-trips and composer/renderer DOM parity
pnpm --filter @we/block-shared test   # the content model, saving and links
```

## Related Packages

- `@we/app-shell` — mounts the composer and renderer, and provides the host context
- `@we/entities` — data models for all block types
- `@we/schema-solid` — draws the templates that place a composer or a renderer
