# @we/template-cartridges

Whole apps as data. A **cartridge** is one app written in TypeScript: its chrome, space templates, views,
theme, record types and sample content. The build turns each into a **bundle** file, which a deployment
builds in or a person installs. A cartridge brings no code of its own; it composes what WE already has.

What a bundle holds and how one is installed is in
[Apps as data](../../../docs/architecture/apps-as-data.md).

## What is here

| Folder                                                          | What it is                                                                          |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [`src/coasys/`](./src/coasys/README.md)                         | Coasys's app                                                                        |
| [`src/coasys-calm/`](./src/coasys-calm/README.md)               | Coasys with one bar across the top and a space as its canvas, built beside `coasys` |
| [`src/project-management/`](./src/project-management/README.md) | Goals and work items, to add to any space: record types, a workflow and views       |
| `src/field-guide/`, `src/tool-library/`                         | Two smaller apps. `field-guide` is the one to copy                                  |
| `src/examples/`                                                 | Whole designs to learn from or start a space with, read from the library on demand  |

The package exports each cartridge, `cartridgeBundles()` (every bundle), `toBundle` and `toFixture`
(a cartridge as a bundle, or as a filled preview space), and `shape` (a record type, written as the model
wizard writes one).

## Building

```bash
pnpm --filter '@we/template-cartridges...' build
```

This writes `bundles/<id>.bundle.json`, `bundles/examples/<id>.example.json` and the examples' larger
pictures and recordings under `bundles/assets/`, at the repository root. The `...` builds what the package
depends on first. The files are build output and are not committed: **change the cartridge, not the file.**

## Adding one

Follow [Bundles](../../../docs/contributing/surfaces.md#bundles). An example goes in the `examples` list in
`src/examples/index.ts` instead, with its labels, a note on why the design works, and the parts worth
taking alone.

- In an example, write pictures as `data:` URLs. The build moves the large ones to files.
- Do not list the record types, workflows or operations a template names. `toBundle` works those out.
- Sample content is for previews. An app's bundle leaves it out; an example keeps it.

## Testing

```bash
pnpm --filter @we/template-cartridges test
pnpm validate:seed
```

Run the build before the second.
