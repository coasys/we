# @we/schema-shared

Schema semantics: everything the renderer needs to turn a template into DOM, parameterized by a
framework's reactivity primitive rather than importing one.

## What belongs here

**Anything the renderer needs to turn a template into DOM.**

- `SchemaNode` and the token types
- the renderer's own functions (`rendererFunctions.ts`): the form-state readers, `formatJson` and `spanningForest` (the rule is `spanningForest.ts`),
  registered into the expression library by every renderer
- `propResolvers/` — `{ $ }` expressions, `$invoke`, `$setLocal`, the handler `$if`, `$query`, …
- validation — structural, semantic, field-level
- `indexer` — addressing and patching a stored template
- `componentMeta`, `scope`, `conditionModel`, `recordViews`, `themeStyles`

## What doesn't

**The expression language itself** — grammar, checker, evaluator, core library. That is
`@we/expressions`, which this package depends on and re-exports, so that code with no renderer can
evaluate an expression. **Anything about where data comes from.** That is `@we/backend-shared`. **Anything about declaring or
mounting a module.** That is `@we/module-shared`.

## The re-export

This package re-exports `@we/expressions`, and nothing else. Import the backend contract from
`@we/backend-shared` and the module contract from `@we/module-shared`. The module contract depends on
this package for `SchemaNode`, so re-exporting it here would make the two circular.
