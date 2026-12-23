# WE documentation

| I want to…                          | Start with                                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------------------------ |
| Know what WE is for                 | [Why WE Exists](../VISION.md)                                                              |
| Run WE on my machine                | [Developer Setup](getting-started/developer-setup.md)                                      |
| Add something to WE                 | [Contribution Surfaces](contributing/surfaces.md), then [CONTRIBUTING](../CONTRIBUTING.md) |
| Ship my own version of WE           | [The Seed System](getting-started/seed-system.md)                                          |
| Run WE's formats in another program | [Specifications](spec/README.md)                                                           |
| Know who may do what in a space     | [Space policy](architecture/space-policy.md)                                               |
| Report a security problem           | [SECURITY](../SECURITY.md)                                                                 |

## Getting started

- [Developer Setup](getting-started/developer-setup.md): what each target needs, the first run, commands and troubleshooting
- [The Seed System](getting-started/seed-system.md): how `we-seed.json` decides what a deployment includes, and how to build another one
- [Why a Meta-App Instead of Many Separate Apps?](architecture/meta-app-vs-separate-apps.md): the case for one environment that grows
- [Practical Examples](architecture/examples.md): imagined communities, and how each could use WE

## Guides

- [Writing a Module](guides/writing-a-module.md): adding a stateful capability, such as polls or notes, that a space can turn on
- [Authoring a Theme](../packages/design-system/2-themes/THEME_AUTHORING.md): every setting a theme has, and how to write one
- [Converting a Design](guides/converting-a-design.md): turning HTML, a token file or a screenshot into a theme and a template
- [Embedding External Apps](guides/embedding-external-apps.md): running an existing web app inside WE, and connecting it safely

- [Desktop hosting](guides/hosting.md): Run this computer as a HoloFuel host from Settings
- [Hosting connectivity](guides/hosting-connectivity.md): TLS, tunnels and checking a host

## Contributing

- [Contribution Surfaces](contributing/surfaces.md): every kind of thing you can add, where it goes, how it is registered and how to check it
- [CONTRIBUTING](../CONTRIBUTING.md): the ways to contribute, the workflow, and working with an AI agent
- [UI copy](ui-copy.md): how the words a person reads are written, the term list, and the check that enforces it
- [Pull Requests](contributing/pull-requests.md): how a change is described, stacked, reviewed and merged
- [Builds, Deploys and Releases](contributing/ad4m-and-deploys.md): which AD4M each branch uses, pinning a change that needs a newer one, and releasing
- [End-to-end Tests](testing/e2e.md): the tests that need a real browser or a real node, including the browser layout tests

## How WE works

**Start here:** the [Codebase Map](architecture/codebase-map.md), with the package list in
[packages/AGENTS.md](../packages/AGENTS.md).

- [Package Conventions](architecture/package-conventions.md): how packages are named, what may depend on what, and where AD4M may be imported
- [Capabilities and Surfaces](architecture/capabilities-and-surfaces.md): deciding between a port, a store and a module. Read it before adding a module, panel or store

### Templates and what they draw

- [Views](architecture/views.md): the swappable parts of a space, and how they differ from a whole template
- [Routing & View State](architecture/routing-and-view-state.md): what belongs in the path, the query string, the device or nowhere
- [Template Fragments](architecture/template-fragments.md): reusable arrangements, and when one is worth extracting
- [Theming](architecture/theming.md): how tokens, roles and themes turn into colours on the page
- [Visualisation](architecture/visualisation.md): charts written as data, and what they do not do
- [Time and Calendars](architecture/time-and-calendars.md): clocks, and a community's own units of time

### The app around them

- [Apps as Data](architecture/apps-as-data.md): the bundle format, installing one, and what an installed app may do
- [Chrome and Panels](architecture/chrome-and-panels.md): the frame around a space, and the panels that open in it
- [What the Host Keeps](architecture/protected-pieces.md): the few pieces no template or app can replace
- [Distribution](architecture/module-marketplace.md): which contributions can be shared without a new build, and which cannot

### Data and people

- [Relations](architecture/relations.md): where a connection between two things should live. Read it before adding one
- [Boards](architecture/boards.md): how columns, cards and states fit together
- [Workflows](architecture/workflows.md): states, moves, and moves that need somebody's agreement
- [Space Policy](architecture/space-policy.md): roles and rules in a space, and what is enforced today
- [Transcripts](architecture/transcripts.md): how what is said in a call is stored and drawn
- [Agents](architecture/agents.md): the assistant and other AI agents, and what they can reach
- [Hosts](architecture/hosts.md): joining a host as a tenant, leaving it, and running one for other people

### Cost

- [Performance](architecture/performance.md): what the template and design systems cost, measured against plain DOM and Solid

## Specifications

[The family](spec/README.md): WE's portable formats, for another implementation to read and run. Most have
a conformance suite.

- [Records](spec/records/README.md): what a stored record is, and how it is written
- [Query](spec/query/README.md): asking for records, live or once
- [Operations](spec/operations/README.md): writes of several records, declared as data
- [Bridges](spec/bridges/README.md): carrying records to and from other systems
- [Workflows](spec/workflows/README.md): states and the moves between them
- [Policy](spec/policy/README.md): who may write what, and how that is judged
- [Templates](spec/template/README.md): the stable core of the template format
- [Host Contracts](spec/host-contracts/README.md): what a host offers a template
- [Host Functions](spec/host-functions/catalogs.md): the functions a template may call

## Decisions

[Decision records](architecture/decisions/README.md): the choices every later change has to respect, what
lost, and when to look again.

## Generated reference

Written by `@we/ai-context`. Edit the source named in a file's header, never the file.

- [Contribution surfaces, short form](reference/contribution-surfaces.md): the routing table agents read
- [Development reference](reference/development.md): rebuilding, testing and working in the repository
- [Reference index](../AGENTS.md#reference-index): components, tokens, expressions, stores and the rest

Documentation for one package lives with it: usually a README for what it is, and a `CONVENTIONS.md`
where it has authoring rules. Working notes — plans, research, drafts — are kept outside the repo.
