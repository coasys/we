# Solid playgrounds

Small apps that run one part of WE on its own, with no AD4M. Start one with
`pnpm --filter <package> dev`.

| Folder                                    | Package                         | Port | What it shows                                                              |
| ----------------------------------------- | ------------------------------- | ---- | -------------------------------------------------------------------------- |
| [portable-ui-slice](./portable-ui-slice/) | `@we/playground-portable-slice` | 3200 | WE's renderer, design system and template editor over an in-memory backend |
| [render-bench](./render-bench/)           | `@we/playground-render-bench`   | 3300 | What the renderer and design system cost, against raw DOM and plain Solid  |
| [graph-explorer](./graph-explorer/)       | `@we/playground-graph-explorer` | 3300 | The graph engine, its expanders and its layouts over an in-memory dataset  |

`render-bench` and `graph-explorer` ask for the same port. With both running, the second takes the
next free one and prints it.
