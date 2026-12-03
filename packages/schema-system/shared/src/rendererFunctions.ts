/**
 * The renderer's own functions: the form-state readers — `error()`, `valid()`, `touched()`,
 * `formValid()` — and `formatJson()`, registered into the expression library by every renderer.
 *
 * They are not the expression language's core. The form readers answer the renderer's form state,
 * the `$localMeta` a drawn `$localState` scope carries, which exists only where a template is
 * rendered; `formatJson` lays text out for a person to read, which nothing but a drawing needs. An
 * expression that must mean the same on every host (one checked with `functions: 'core'`) cannot
 * call them, and that is the point of keeping them out of the core library. Nor are they in a
 * function catalog: every renderer provides them, so a template never declares them.
 *
 * Registered by a call rather than as a side effect of importing this file: this package declares
 * no side effects, so a bundler is entitled to drop an import that binds nothing. The two places
 * that need the readers — the handlers that write the same state, and the validator that checks
 * calls against the registry — each call `defineRendererFunctions()`, and the second call is a no-op.
 */
import { defineFunction } from '@we/expressions';

import type { LocalMetaMap } from './propResolvers/local';

let defined = false;

const meta = (context: Record<string, unknown>) => context.$localMeta as LocalMetaMap | undefined;
const fieldName = (value: unknown): string => (typeof value === 'string' ? value : '');

export function defineRendererFunctions(): void {
  if (defined) return;
  defined = true;

  defineFunction({
    name: 'error',
    category: 'form',
    params: ['field'],
    namesLocal: true,
    doc: "A field's first validation message, once it has been touched; empty otherwise. The field is named as a string.",
    example: "error('email')",
    impl: ([field], env) => {
      const entry = meta(env.context)?.[fieldName(field)];
      return entry && entry.touched() ? (entry.errors()[0] ?? '') : '';
    },
  });

  defineFunction({
    name: 'valid',
    category: 'form',
    params: ['field'],
    namesLocal: true,
    doc: 'Whether every validation rule on the field passes, touched or not. True for a field with no rules.',
    example: "valid('email')",
    impl: ([field], env) => {
      const entry = meta(env.context)?.[fieldName(field)];
      return entry ? entry.errors().length === 0 : true;
    },
  });

  defineFunction({
    name: 'touched',
    category: 'form',
    params: ['field'],
    namesLocal: true,
    doc: 'Whether the field has been blurred or marked with $touch.',
    example: "touched('email')",
    impl: ([field], env) => meta(env.context)?.[fieldName(field)]?.touched() ?? false,
  });

  defineFunction({
    name: 'formValid',
    category: 'form',
    params: [],
    doc: 'Whether every validated field in the enclosing $localState scope passes.',
    example: 'formValid()',
    impl: (_args, env) => {
      const map = meta(env.context);
      const fields = env.context.$localScopeFields as string[] | undefined;
      if (!map || !fields) return true;
      return fields.every((name) => (map[name]?.errors().length ?? 0) === 0);
    },
  });

  defineFunction({
    name: 'formatJson',
    category: 'display',
    params: ['options'],
    doc: 'A JSON string indented for reading, or the text unchanged when it will not parse, which is the case worth showing rather than swallowing. Options: text. For displaying a stored blob (an extraction pass\u2019s prompt and response); a template has no JSON.stringify of its own.',
    example: 'formatJson({ text: pass.prompt })',
    impl: ([options]) => formatJson(options),
  });
}

/**
 * JSON as a document rather than as a string.
 *
 * An extraction pass stores what the model was asked and what it answered, verbatim, and both arrive
 * as one unbroken line: unreadable at any width, and it turns whatever box it is put in into a
 * one-line trough with a horizontal scrollbar. Indenting is the whole difference. A template cannot
 * do it — the expression library has no `JSON.stringify` — and the alternatives were both worse:
 * storing the indentation would put whitespace into a field that replicates to every member of a
 * space, and teaching a code editor to reformat its own content would be a hidden behaviour.
 *
 * Left alone when it will not parse, deliberately: a model that returned prose, or JSON wrapped in a
 * code fence, is exactly the failure somebody opens the pane to diagnose. Total, like every function
 * an expression can call: anything that is not a string answers with the empty string.
 */
export function formatJson(options: unknown): string {
  const text = (options as { text?: unknown } | undefined)?.text;
  if (typeof text !== 'string' || !text) return '';
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}
