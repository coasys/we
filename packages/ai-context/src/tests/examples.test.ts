/**
 * The reference's examples are copied, so each is held to what the code it describes does.
 */
import { CORE_DEFS, CORE_MANIFEST } from '@we/entities/manifest';
import { buildValidationContext, type ContextData, validateSemantic } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import contextJson from '../../context.json';
import { designSystemProps } from '../fragments/design-system-props.js';
import * as devPatterns from '../fragments/dev-patterns.js';
import { patterns } from '../fragments/patterns.js';
import { schemaOperators } from '../fragments/schema-operators.js';
import { storePatterns } from '../fragments/store-patterns.js';
import { generateStoresText } from '../fragments/stores.js';

type Json = Record<string, unknown>;

/** The first JSON object written after `heading` — braces matched outside strings. */
function exampleAfter(fragment: string, heading: string): Json {
  const from = fragment.indexOf(heading);
  if (from < 0) throw new Error(`no "${heading}" in the fragment`);
  const start = fragment.indexOf('{', from);
  let depth = 0;
  let inString = false;
  for (let i = start; i < fragment.length; i++) {
    const char = fragment[i];
    if (inString) {
      if (char === '\\') i++;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return JSON.parse(fragment.slice(start, i + 1)) as Json;
  }
  throw new Error(`unterminated example after "${heading}"`);
}

/** Every object and array inside a value, itself included. */
function within(value: unknown): unknown[] {
  if (!value || typeof value !== 'object') return [];
  return [value, ...Object.values(value).flatMap(within)];
}

const context = buildValidationContext(contextJson as unknown as ContextData);
const errorsIn = (schema: Json) => validateSemantic(schema, context).errors.map((error) => error.message);

describe.each([
  ['validate-on-submit', exampleAfter(schemaOperators([], []), 'Typical form pattern — validate on submit:')],
  ['local state', exampleAfter(storePatterns, 'Local state (form with validation):')],
])('the %s form example', (_name, example) => {
  const nodes = within(example) as Json[];
  const declared = Object.keys(example.$localState as Json);

  it('is a schema the validator accepts', () => {
    expect(errorsIn({ type: 'Column', ...example, meta: { stores: ['store', 'myStore'] } })).toEqual([]);
  });

  it('writes only fields it declares', () => {
    const written = nodes.flatMap((node) => (typeof node.$setLocal === 'string' ? [node.$setLocal] : []));
    expect(written.filter((field) => !declared.includes(field))).toEqual([]);
  });

  it('holds its button busy from before the action until it settles', () => {
    const button = nodes.find((node) => node.type === 'we-button')!;
    const field = (button.props as { loading: { $: string } }).loading.$.replace('local.', '');
    const chain = nodes.find((node) => Array.isArray(node) && node.some((step) => (step as Json).$invoke));
    const steps = chain as unknown as Json[] | undefined;
    const invoke = steps?.findIndex((step) => step.$invoke) ?? -1;

    expect(steps?.slice(0, invoke)).toContainEqual({ $setLocal: field, value: true });
    expect(steps?.[invoke].onFinally).toContainEqual({ $setLocal: field, value: false });
  });
});

describe('the list-with-empty-state example', () => {
  const example = exampleAfter(patterns, '### A list with its empty state');
  const gate = (example.children as Json[])[0].props as { condition: { $: string }; then: Json; else: Json };

  it('asks whether the query has answered before whether it answered with nothing', () => {
    expect(gate.condition.$).toBe('answered(local.postRowsStatus)');
    expect((gate.then.props as { condition: { $: string } }).condition.$).toBe('count(local.postRows)');
    expect(gate.else.type).toBe('we-skeleton');
  });

  it('is a schema the validator accepts', () => {
    // The one placeholder node stands for the empty-state recipe above it.
    const filled = JSON.stringify(example).replace('{"…":"the empty state above"}', '{"type":"we-text"}');
    expect(errorsIn(JSON.parse(filled) as Json)).toEqual([]);
  });
});

describe('prose examples', () => {
  it('indexes a mixed row by the key that names its entity', () => {
    const written = [
      patterns,
      schemaOperators([], []),
      // The store reference is rendered from the members the generator read off the stores.
      generateStoresText((contextJson as unknown as ContextData).storeEntries),
    ].join('\n');
    const keys = [...written.matchAll(/recordTypes\.displays\[row\.(\w+)\]/g)].map((match) => match[1]);
    // `RECORD_TYPE_KEY` in the backend contract (`backend-system/shared/src/recordContract.ts`).
    expect(new Set(keys)).toEqual(new Set(['__subjectClass']));
    expect(keys).toHaveLength(3);
  });

  it('calls only accessors a declared to-many relation of Space has', () => {
    const calls = Object.values(devPatterns).flatMap((section) => [
      ...section.matchAll(/\bspace\.(add|get|remove|set)([A-Z]\w*)\(/g),
    ]);
    expect(calls.length).toBeGreaterThan(0);
    for (const [call, verb, name] of calls) {
      const relation = name[0].toLowerCase() + name.slice(1);
      expect(['add', 'remove', 'set'], call).toContain(verb);
      expect(CORE_MANIFEST.entities.Space.relations?.[relation]?.cardinality, call).toBe('many');
      expect(CORE_DEFS.Space.methodRelations, call).toContain(relation);
    }
  });

  it('names the weight text already has as its inherited default', () => {
    const named = /fontWeight: '(\w+)'` \(normal\)/.exec(designSystemProps)?.[1] ?? '';
    const weights = contextJson.tokens.find((category) => category.name === 'font.weight');
    expect((weights?.values as Record<string, string> | undefined)?.[named]).toBe('400');
  });
});
