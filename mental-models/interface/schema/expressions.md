# Expressions

An **expression** is a prop or child value `{ $: '<source>' }`. It computes a value from stores, local state and bound names with one closed grammar: literals, references, comparison, boolean and arithmetic operators, string interpolation, a ternary, and five comprehension macros (`filter`, `map`, `find`, `exists`, `all`). A capability that the grammar lacks goes into the function library. The language is its own package, `@we/expressions`, and a declared operation uses the same language.

**Why:** With a closed grammar, an author, the validator and the AI context learn one language that does not grow. Each computation beyond the grammar is a catalogued function in the library (`ast.ts`). An expression cannot define functions, recurse or call a value's own methods (`a.f(b)` means the library call `f(a, b)`), so evaluation is total. Every node carries a `span`, so the checker can name a column. `@we/expressions` depends only on `@we/backend-shared`, so `@we/entities` can evaluate the expressions of a declared operation without the template code.

**Parent:** [Schema language](README.md)

<details><summary>How it works</summary>

1. `parseCached` parses the source once. A parse error resolves to `undefined` and warns once.
2. `buildEnvironment` binds the roots in this order: `local` (the node's `$localState` and `$queries`), a call-time root (`event`, `arg`, `result`), another context name (a `$each` variable, `surface`), a host global (`me`, `currentDataset`), then a store of the **template bag**.
3. `evaluateExpression` runs inside one memo of the reactivity port, so each tagged store read is a tracked dependency ([Renderer](../renderer/README.md)).
4. An expression that names `event`, `arg` or `result` (`CALL_TIME_ROOTS`) outside a handler becomes a deferred function. The `$invoke` dispatcher calls it with the callback's argument.
5. A call goes to the library (`getFunction`) first, then to a **host source** in the bag's `$sources` (for example `arrangedBoard`, `calendarMonth`), else it warns.

Property reads go through `readField` (`reach.ts`). Data reads as usual. A host object (an `Event`, a DOM `Node`, `Storage`, …) gives only the fields listed for its kind. The parser refuses `__proto__`, `constructor` and `prototype`. The `filter` and `find` functions match a where-object through `matchesWhere` (`where.ts`).

**Core and host functions.** Each function that `functions.ts` defines is core (`CORE_FUNCTIONS`), and a host cannot redefine it. A host adds functions with `defineFunction`, for example the form-state readers ([Handler tokens](handlers.md)). `checkExpression` with `functions: 'core'` refuses every name that is not core. The validation of a declared operation uses that check.

</details>

<details><summary>Where in the code</summary>

- [packages/schema-system/expressions/](../../../packages/schema-system/expressions): `@we/expressions`; see its [README.md](../../../packages/schema-system/expressions/README.md).
- [src/](../../../packages/schema-system/expressions/src): [ast.ts](../../../packages/schema-system/expressions/src/ast.ts) (`Expr`, `MacroName`, `CALL_TIME_ROOTS`, `DENIED_PROPERTIES`), [lexer.ts](../../../packages/schema-system/expressions/src/lexer.ts), [parser.ts](../../../packages/schema-system/expressions/src/parser.ts), [evaluate.ts](../../../packages/schema-system/expressions/src/evaluate.ts) (`evaluateExpression`), [check.ts](../../../packages/schema-system/expressions/src/check.ts) (`checkExpression`), [reach.ts](../../../packages/schema-system/expressions/src/reach.ts) (`readField`), [where.ts](../../../packages/schema-system/expressions/src/where.ts), [printer.ts](../../../packages/schema-system/expressions/src/printer.ts), [reactive.ts](../../../packages/schema-system/expressions/src/reactive.ts) (`markReactive`).
- [functions.ts](../../../packages/schema-system/expressions/src/functions.ts): `defineFunction`, `getFunction`, `CORE_FUNCTIONS`. A function defined here reaches the validator, the evaluator and the generated AI context.
- [propResolvers/expression.ts](../../../packages/schema-system/shared/src/propResolvers/expression.ts): `resolveExpressionProp`, `buildEnvironment`, `DEFERRED_ARG`.
- [packages/app-shell/src/shared/sources/index.ts](../../../packages/app-shell/src/shared/sources/index.ts): the host sources and their catalogue entries.
- [docs/spec/template/expressions.md](../../../docs/spec/template/expressions.md), [docs/spec/operations/expressions.md](../../../docs/spec/operations/expressions.md): the language in full.
- [packages/schema-system/CONVENTIONS.md](../../../packages/schema-system/CONVENTIONS.md): "Adding a Library Function".

</details>
