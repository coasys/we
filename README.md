# WE

WE is a decentralized application framework and design system built on AD4M. It provides everything needed to build dynamic, schema-driven applications — a token-based design system, a JSON-schema renderer, a graph engine, feature modules, and apps for web, desktop and phone.

**New here? Read [Why WE Exists](./VISION.md)** — the vision, the problem, and what WE is for.

## Quick Start

You need Node.js 24 and pnpm.

```bash
git clone https://github.com/coasys/we.git
cd we
pnpm setup-workspace                # install, build and configure everything

pnpm --filter @we/app-preview dev   # the whole app on sample data, no AD4M node needed
pnpm dev:web                        # the web app, connected to an AD4M node
pnpm dev:electron                   # the desktop app, with a node of its own
```

What each target needs, and what you will see when it opens, is in
**[Developer Setup](./docs/getting-started/developer-setup.md)**.

## Documentation

- **[Contributing](./CONTRIBUTING.md)** - The four contributor tracks, from reshaping your own space to adding to this repo
- **[Contribution Surfaces](./docs/contributing/surfaces.md)** - Every slot WE accepts a contribution into, and which one your intent belongs in
- **[Developer Setup](./docs/getting-started/developer-setup.md)** - The setup guide: what each target needs, commands, troubleshooting
- **[Seed System](./docs/getting-started/seed-system.md)** - Seed file architecture, configuration, and examples
- **[Codebase Map](./docs/architecture/codebase-map.md)** - Architecture: the stack, the seams, where things live
- **[All docs →](./docs/README.md)**

## Workspace Structure

### Packages

| Directory                                        | What it is                                                                                               |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| **[design-system/](./packages/design-system)**   | Tokens, themes, Lit primitives, Solid components, and the shared drag session                            |
| **[schema-system/](./packages/schema-system)**   | What a schema means (framework-neutral), the expression language, the Solid renderer, portable fragments |
| **[block-system/](./packages/block-system)**     | Block-based content: the composer, its marks and how they are stored                                     |
| **[entities](./packages/entities)**              | WE's record types (Space, blocks, …)                                                                     |
| **[backend-system/](./packages/backend-system)** | The backend contract, its AD4M adapter, and the in-memory reference implementation                       |
| **[query](./packages/query)**                    | The query language: what a query is, and how it is planned against a backend                             |
| **[graph-system/](./packages/graph-system)**     | The graph engine behind `GraphView`                                                                      |
| **[vis-system/](./packages/vis-system)**         | Charts as data                                                                                           |
| **[module-system/](./packages/module-system)**   | The feature-module contract and the bundled modules: calls, notes, transcription, the globe and others   |
| **[templates/](./packages/templates)**           | The shell's screens, the built-in space templates and views, the showcase, and whole apps as data        |
| **[app-shell](./packages/app-shell)**            | The application shell: stores, registries, boot                                                          |
| **[editor](./packages/editor)**                  | The template and theme editor                                                                            |
| **[agent-tools](./packages/agent-tools)**        | The tools WE gives AI agents, and its own assistant                                                      |
| **[ai-context](./packages/ai-context)**          | Generates the schema and agent reference (the `AGENTS.md` files) from code                               |

These are the main ones. How they fit together is in the
[Codebase Map](./docs/architecture/codebase-map.md).

### Apps

- **[@we/app-web](./apps/we-web)** - The web app
- **[@we/app-electron](./apps/we-electron)** - The desktop app. Linux today: macOS builds are paused until the AD4M executor builds there again, and Windows is not supported yet
- **[@we/app-tauri](./apps/we-tauri)** - A Tauri desktop app: maintained, but not fully tested or offered to users; Electron is the supported desktop app
- **[@we/app-mobile](./apps/we-mobile)** - The phone app: the web build in a Capacitor shell (Android; the iOS project is kept, not built in CI)
- **[@we/identity-site](./apps/identity-site)** - The static site behind the Coasys identity domain: the Connect frame an app embeds to sign a person in with one of their own devices
- **[@we/app-preview](./apps/we-preview)** - The whole app on in-memory data, with no node, for working on the interface
- **[playgrounds](./apps/playgrounds)** - Development playgrounds

## Features

### Deployments

- **One seed file**: `we-seed.json` says what a deployment includes, and the platform configuration is generated from it
- **White-labelling**: name, icon, boot screen and the app it opens in, from the seed
- **Embedded apps**: existing AD4M web apps run inside WE, in an iframe

### Framework & Design System

- **Schema-Driven UI**: Build interfaces from JSON schemas with `@we/schema-solid`
- **Component Library**: Tokens, themes, primitives and components
- **Backend Contract**: The renderer and design system never import a backend — AD4M is one adapter behind `@we/backend-shared`
- **Portable formats**: [specifications](./docs/spec/README.md) for running WE's templates and data in another program
- **Framework Support**: SolidJS today; the schema semantics are framework-neutral by construction

## Development

```bash
pnpm validate:seed      # Validate seed configuration (after a build)
pnpm validate:schemas   # Validate all template schemas
pnpm build              # Build all packages (serialized: cross-package builds share output dirs)
pnpm test               # Run every package's tests (--no-bail: see all failures at once)
pnpm typecheck          # Typecheck (packages that define a typecheck script)
pnpm lint               # ESLint, zero-warning policy
pnpm lint:css           # Stylelint over authored CSS
pnpm build:web          # Production builds per target
pnpm build:electron
pnpm build:tauri
```

## Support

For issues or questions, please open an issue on GitHub. To report a security problem, do not open an
issue: follow [SECURITY.md](./SECURITY.md).
