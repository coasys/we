# Schema System

The schema system provides a framework-agnostic, schema-driven UI renderer designed for modular web apps. It turns declarative JSON-like schemas into live, reactive UIs, supporting layouts, routing, slots, and dynamic data/actions.

## Packages

- **`@we/schema-shared`** (`shared/`) — Framework-agnostic types, validators, prop resolvers, and mutations
- **`@we/expressions`** (`expressions/`) — The expression language: grammar, checker, evaluator and core functions
- **`@we/schema-kit`** (`kit/`) — Portable fragments, for templates and modules alike
- **`@we/schema-solid`** (`frameworks/solid/`) — SolidJS renderer implementation
- **`@we/template-conformance`** (`conformance/`) — Recorded vectors that a second renderer is checked against

## Features

### Values: one expression language

Anything computed — a condition, a label, a count, a filtered list — is one expression in a
`{ $: '…' }` token, with a closed grammar and an open function library
(the `@we/expressions` package, `expressions/src/`):

| Written as                                                     | Answers                                  |
| -------------------------------------------------------------- | ---------------------------------------- |
| `{ $: "identity.memberDids.count() > 0" }`                     | a boolean                                |
| `{ $: "` `` `/space/${item.uuid}` `` `" }`                     | a string                                 |
| `{ $: "item.author in identity.ownDids ? 'mine' : 'theirs'" }` | a value                                  |
| `{ $: "filter(local.rows, { role: 'admin' }, 5)" }`            | a list — the where-object `$query` takes |
| `{ $: "items.filter(x, x.done).map(x, x.title)" }`             | a list, by comprehension                 |
| `{ $: "plural(count(local.rows), 'row', 'rows')" }`            | a library call                           |

References start from a store, `local`, a name `$each` bound, `me`, `surface`, or `event` inside a
handler. Checked statically with a column; total and inert at paint. A plain string is always
text — a reference is always `{ $: '…' }`.

### Handler and query tokens

| Token         | Purpose                             | Example                                                                  |
| ------------- | ----------------------------------- | ------------------------------------------------------------------------ |
| `$invoke`     | Store method call + async lifecycle | `{ $invoke: 'store.method', args: [{ $: 'arg.id' }], onSuccess: [...] }` |
| `$setLocal` … | Write local state                   | `{ $setLocal: 'page', value: { $: 'local.page + 20' } }`                 |
| `$if`         | Choose between handlers             | `{ $if: { condition: { $: 'formValid()' }, then: { $invoke: '…' } } }`   |
| `$query`      | Data retrieval                      | `{ $query: { entity: 'Post', where: { … } } }`                           |

### Renderer Operators

Operators that appear as the `type` field and control rendering structure:

| Operator       | Purpose                                         |
| -------------- | ----------------------------------------------- |
| `$if` (node)   | Conditional rendering with optional transitions |
| `$each`        | List rendering with context injection           |
| `$routes`      | Route outlet placeholder                        |
| Fragment       | Renders children without wrapper (no `type`)    |
| Native element | An allowed HTML tag, such as `div`              |

[OPERATORS.md](./OPERATORS.md) has the full list, with the ones the host resolves before rendering.

### Other Features

- **Slots:** Named slots for layout composition
- **Component registry:** PascalCase → registered component, a hyphenated name → web component, an allowed lowercase name → HTML element
- **REACTIVE_ACCESSOR:** Signal tagging for web component prop unwrapping
- **Schema validation:** Zod-based validation with `validateSchema()`
- **Schema mutations:** `findMutations()` for diff-based updates, `updateSchema()` for applying changes
- **Schema versioning:** `schemaVersion` field for future migrations
- **Transitions:** `TransitionConfig` for animated `$if` node show/hide (`fade`, `slide`, `scale`)
- **Operator token types:** `ExpressionToken`, `InvokeToken`, `QueryToken`, `OperatorToken`, etc. for typed schema authoring

See [OPERATORS.md](./OPERATORS.md) for the full operator reference.

## Usage

1. **Install:**

   ```sh
   pnpm add @we/schema-shared @we/schema-solid solid-js
   ```

2. **Create a component registry in your app:**

   ```ts
   import { MyComponent, AnotherComponent } from './components';
   export const registry = {
     MyComponent,
     AnotherComponent,
     // ...other components
   };
   ```

3. **Render a schema:**

   ```tsx
   import { RenderSchema } from '@we/schema-solid';
   import { registry } from './registry';

   <RenderSchema node={mySchema} stores={myStores} registry={registry} />;
   ```

## Extending to Other Frameworks

- Shared types and prop resolvers are in `shared/`.
- Framework-specific renderers are in `frameworks/` (`frameworks/solid/`; another framework's goes beside it).
- To add support for another framework, implement a renderer that uses the shared logic and passes the correct JSX type.

## API

### `@we/schema-shared`

- **Types:** `SchemaNode`, `TemplateSchema`, `RouteSchema`, `SchemaProp`, `ComponentRegistry`, `RenderProps`, `RendererOutput`, `TransitionConfig`
- **Operator token types:** `ExpressionToken`, `InvokeToken`, `IfToken`, `QueryToken`, `SetLocalToken`, `TouchToken`, `ResetLocalToken`, `ToggleLocalToken`, and `OperatorToken`, the union of every token
- **Expressions** (from `@we/expressions`): `parseExpression()`, `printExpression()`, `evaluateExpression()`, `checkExpression()`, `defineFunction()`, `listFunctions()`
- **Functions:** `resolveProp()`, `resolveProps()`, `splitProps()`, `validateSchema()`, `findMutations()`, `hasToken()`
- **Constants:** `REACTIVE_ACCESSOR`

### `@we/schema-solid`

- **`RenderSchema`:** Main renderer component
- **`updateSchema()`:** Apply mutations to a reactive Solid store

## License

MIT
