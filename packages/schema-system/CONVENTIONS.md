# Schema System — Design Conventions

Rules and patterns for building and maintaining the schema-driven rendering system (`@we/schema-shared` + `@we/schema-solid`).

## Package Structure

| Directory           | Package                    | Purpose                                                         |
| ------------------- | -------------------------- | --------------------------------------------------------------- |
| `expressions/`      | `@we/expressions`          | The expression language and its core functions                  |
| `shared/`           | `@we/schema-shared`        | Framework-agnostic types, prop resolvers, validators, mutations |
| `kit/`              | `@we/schema-kit`           | Portable fragments                                              |
| `frameworks/solid/` | `@we/schema-solid`         | SolidJS renderer implementation                                 |
| `conformance/`      | `@we/template-conformance` | Vectors recorded from this implementation                       |

All operator resolution logic lives in `shared/` — the renderer layer (`frameworks/solid/`) only handles DOM construction and framework-specific reactivity.

## Four Layers, One Grammar

The `$`-constructs a schema writes are four different kinds of thing, and only three of them are
tokens:

| Layer     | Spelling                                                                                                              | Why it is what it is                                                  |
| --------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Structure | Node types `$each`, `$if`, `$routes`, `$animate`, `$single`, `$surface`, `$slot`, `$agent`; `$localState`, `$queries` | Arrangement — what section-level remixing operates on                 |
| Query     | `{ $query }`, `$queries`                                                                                              | An IR the backend pushes down                                         |
| Handlers  | `$invoke`, `$setLocal`, `$toggleLocal`, `$toggleLocalIn`, `$callLocal`, `$touch`, `$resetLocal`                       | A closed set of verbs; grants and `destructive` flags attach to verbs |
| Values    | `{ $: "count(local.rows) > 0 && local.search != ''" }`                                                                | One expression language — closed grammar, open function library       |

The value layer is its own package, `@we/expressions` (`expressions/src/`), so that something with
no renderer — the entity layer evaluating a declared operation — can run it without the schema
engine: `ast.ts` (the grammar and why it is closed), `lexer.ts`/`parser.ts`, `printer.ts` (canonical
round trip for the editor), `evaluate.ts` (total, inert, reactive), `check.ts` (column-precise
static checking), `functions.ts` (the core library). `shared/src/propResolvers/expression.ts` is
the dispatcher branch that evaluates it, and `shared/src/rendererFunctions.ts` registers the
form-state readers, `formatJson` and `spanningForest`, which are the renderer's and so not core.

**Rules:**

- **No new value operators, and no new syntax.** The grammar in `ast.ts` is final. A need for
  computation is a function (below) or a host source.
- Handler tokens use the `$` prefix followed by a **single lowercase word**.
- Renderer-level operators appear as `node.type` values and are handled in `SchemaRenderer.tsx`.
- **Strings are text.** A plain string in a prop, in `children` or in an `$invoke` argument is a
  literal; a reference is always `{ $: '…' }`. The validator rejects the old string spelling
  (`'$item.name'`), and `dispatcher.ts` resolves nothing from a string.

## Adding a Library Function

A function is code, and gets the bar code gets: **three real uses**, or a divergence that is already
a bug. Then:

1. **Define it** in `expressions/src/functions.ts` with `defineFunction({ name, category,
params, doc, example, impl })`. `params` in the library notation (`limit?`, `...values`); `doc`
   one sentence saying what it answers and what it does with bad input.
2. **Keep it pure and total.** No I/O, no throwing. Wrong-typed input answers with the empty value
   of its kind (`[]`, `''`, `0`, `false`, `undefined`) — a template that renders too little is
   recoverable, one that throws mid-paint takes the tree with it.
3. **Test it** in `expressions/src/expressions.test.ts`. Every function defined there is **core**
   (`CORE_FUNCTIONS`): callable from a declared operation as well as a template, so it must mean the
   same on every host.
4. **Regenerate the context** — `pnpm --filter @we/ai-context generate-context`. The reference
   lists the library from the registry; there is no doc to edit. `OPERATORS.md` and `README.md`
   describe the layers, not the functions.

Nothing else changes: not the parser, not the validator, not the renderer, not the zod union.

A function the host provides, rather than the language, is a **catalog function**:

1. **Describe it** in `shared/src/catalogs/functions.ts`: what it reads, what it answers, an example.
2. **Implement it** under `packages/app-shell/src/shared/sources/`, and map its name to the code in
   `index.ts` there. `catalogFunctions.test.ts` fails when a function has only one of the two.
3. **Regenerate the context**, which also prints the description into `docs/spec/host-functions/`.

## Adding a Handler Token

Rare, and deliberately so — the verbs are enumerable because grants attach to them. When one is
genuinely needed (a new _kind_ of side effect, not a new computation):

1. **Create the resolver** in `shared/src/propResolvers/<name>.ts`. Follow the existing signature —
   `stores`, `context`, `memo`, `resolvePropFn` for nested resolution — and take any computed
   argument as an expression rather than inventing a sub-grammar for it.
2. **Add the type** to `shared/src/types.ts` and the `OperatorToken` union; **export** it from
   `shared/src/index.ts`.
3. **Wire the dispatcher** (`dispatcher.ts`) and the **zod union** (`zodSchemas.ts`);
   `operatorParity.test.ts` fails until both agree.
4. **Teach the validator** (`semanticValidation.ts`) what the token may name.
5. **Tests** in `shared/tests/propResolvers.test.ts`; **docs** in the `schema-operators` fragment.

## Resolver Patterns

### Reactive vs. Plain Values

Resolvers that produce **derived values** (computed from stores or context) must wrap their return in `markReactive(memo(...))` so the renderer can track reactive dependencies:

```ts
return markReactive(
  memo(() => {
    // Compute derived value here
  }),
);
```

Resolvers that produce **static values** or **functions** (like `$invoke`) can return plain values.

**Rule:** If the resolved value could change when a store signal updates, it must be wrapped in `markReactive(memo(...))`.

### Nested Resolution

When an operator's payload may itself contain operators, delegate back to `resolvePropFn`:

```ts
const resolved = resolvePropFn(part, stores, context, memo);
```

The dispatcher handles recursion depth limits (max 10) automatically.

### The `REACTIVE_ACCESSOR` Symbol

`markReactive()` tags a function with the `REACTIVE_ACCESSOR` symbol. The renderer uses this to distinguish reactive accessors from event handlers — accessors get unwrapped, event handlers pass through to the DOM.

## Context Resolution (the names an expression reads)

`$each`, `$single` and `$agent` bind their `as` name (default `item`) into the render context, and
an expression reads it as a root: `{ $: 'item.name' }` → `context.item.name`. `index` and `prev`
are bound alongside. The root order in `buildEnvironment` is `local`, then the context, then the
host's `$`-globals (`me`, `currentDataset`, `surface`), then the store namespace — so a name bound
by `$each` shadows a store of the same name, as the validator also assumes.

For nested `$each` loops, use distinct `as` values to avoid shadowing: `as: 'team'` → `team.name`.

## Component Resolution

The renderer resolves `node.type` to a component using these rules (in order):

1. **Operator** — `$each`, `$if`, `$routes`, `$animate`, `$single` are handled as special cases.
2. **Registry lookup** — check the component registry by exact name.
3. **Native element** — a lowercase single word (`div`, `span`) on the allowlist in `shared/src/templateElements.ts`. One that is not on it draws nothing, with one warning.
4. **Web component** — any hyphenated name (`we-button`), registered or not.
5. **Anything else** — an unknown PascalCase or `$` type draws a missing-component marker and logs an error. It never throws, so one bad node costs that node and not the page.

**Naming convention:** PascalCase names (e.g. `AppShell`) are expected to be registered components.

The node types the host resolves before rendering (`$part` and others) are in [OPERATORS.md](./OPERATORS.md).

## Schema Structure

```ts
{
  type: 'we-box',           // Component to render
  props: { ... },           // Props resolved via the dispatcher
  children: [ ... ],        // Child nodes (SchemaNode[]) or text strings
  slots: { header: ... },   // Named slot content (SchemaNode per slot)
  slot: 'sidebar',          // Which parent slot this node fills
  theme: { accentHue: 200 },  // Scoped parametric theme overrides
  routes: [ ... ],          // Route definitions (for $routes)
  $localState: { ... },     // Scoped mutable local state (signals, writable)
  $queries: { ... },        // Hoisted reactive query subscriptions (read-only, injected into $local)
}
```

- **Fragments**: Omit `type` to render children directly (no wrapper element). Useful with `theme` for scoped theming.
- **Text nodes**: Use plain strings in `children` arrays (e.g. for `<we-text>` content).
- **Slots**: Components declare slot support; schemas fill them via the `slots` map. The renderer passes slot elements as props.

## Type System

- `SchemaProp` — the recursive base type for all prop values. Kept as `string | number | boolean | Record<string, unknown> | SchemaProp[] | undefined` for Zod compatibility.
- `OperatorToken` — union of all typed operator tokens. Opt-in for schema authors who want autocomplete; not enforced at the `SchemaNode.props` level.
- Individual token types (`ExpressionToken`, `InvokeToken`, `SetLocalToken`, etc.) are exported for use in utility functions and type guards.

**Rule:** New operator types are added to the `OperatorToken` union but `SchemaProp` stays generic — the Zod validation layer handles structural validation separately.
