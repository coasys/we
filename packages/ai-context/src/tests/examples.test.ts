/**
 * The reference's examples are copied, so each is held to what the code it describes does.
 */
import { CORE_DEFS, CORE_MANIFEST } from '@we/entities/manifest';
import {
  buildValidationContext,
  type ContextData,
  validateSemantic,
  validateStructure,
  withEntities,
} from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import contextJson from '../../context.json';
import { referenceSections } from '../assembler.js';
import { contributionSurfaces } from '../fragments/contribution-surfaces.js';
import { designSystemProps } from '../fragments/design-system-props.js';
import * as devPatterns from '../fragments/dev-patterns.js';
import { panels } from '../fragments/panels.js';
import { patterns } from '../fragments/patterns.js';
import { recipes } from '../fragments/recipes.js';
import { routing } from '../fragments/routing.js';
import { rules } from '../fragments/rules.js';
import { schemaOperators } from '../fragments/schema-operators.js';
import { storePatterns } from '../fragments/store-patterns.js';
import { generateStoresText } from '../fragments/stores.js';
import type { AssembledContext } from '../types.js';
import { asNode, examplesIn, isShorthand, type Json, objectAt } from './jsonExamples.js';

/** The first JSON object written after `heading` — braces matched outside strings. */
function exampleAfter(fragment: string, heading: string): Json {
  const from = fragment.indexOf(heading);
  if (from < 0) throw new Error(`no "${heading}" in the fragment`);
  const written = objectAt(fragment, fragment.indexOf('{', from));
  if (written) return JSON.parse(written) as Json;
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

/**
 * Every JSON example in the reference, run through the validator.
 *
 * An author copies these, so one the validator refuses is a mistake taught. Warnings count: a prop or
 * a member that does not exist is only a warning, and it is still wrong to teach.
 *
 * What this cannot see: an example that validates and does the wrong thing (a path that leaves the
 * space, a record type the template never meets), an example written as TypeScript, and prose.
 */
describe('every JSON example in the reference', () => {
  /** Names an example uses for something of the author's own. */
  const STAND_INS = {
    entities: ['EntityName', 'MyBlock', 'Sighting', 'Book', 'Thought'],
    components: ['SomeCard'],
    stores: ['store', 'myStore', 'listStore'],
  };

  /**
   * Examples that are part of something, and are not checked as they stand: each is found by how it
   * starts, with why. An example that is wrong on purpose is marked in the text instead, with WRONG
   * on its own line or the line above.
   */
  const FRAGMENTS: [starts: string, why: string][] = [
    ['{ "theme": { "$": "theme.overrides" } }', 'a prop'],
    ['{ "en": { "opening"', 'a message table'],
    ['{ "one": "{count} entry"', "one message's plural forms"],
    ['{ "contracts": { "navigation"', 'the value of meta.requires'],
    ['{ "host.sidebar"', 'the value of meta.requires.parts'],
    ['{ "core": "^1" }', 'the value of meta.requires.catalogs'],
    ['{ "path": "$views" }', 'a route'],
    ['{ "subject": "record"', 'an entry of meta.draws'],
    ['{ "subject": "space"', 'an entry of meta.draws'],
    ['{ "dataset": { "$": "currentDataset" } }', 'a component prop, which takes the dataset itself'],
    ['{ "author": { "$"', 'a where clause'],
    ['{ "respondsTo": true }', 'an include'],
    ['{ "photo": true }', 'an include'],
    ['{ "columns": 3 }', 'the value of mdUpProps'],
    ['{ "$replies":', 'an include'],
    ['{ "$descendants":', 'an include'],
    ['{ "thread": true }', 'an include'],
    ['{ "messages": { "include"', 'an include'],
    ['{ "name": "type", "push"', 'the value of syncParam'],
    ['{ "when": { "$": "local.draft', 'the value of leaveGuard'],
    ['{ "anchorId": { "$"', 'part of a scope'],
    ['{ "condition": { "$": "count(local.signalTypes)', 'a prop of $if'],
    ['{ "$if": { "condition", "then", "else" } }', 'the key names alone'],
    ['{ "Sighting": "https:', 'the value of meta.requires.recordTypes'],
    ['{ "dataset": "weApp.spaces.rootDataset" }', "an operation's second argument"],
    ['{ "preview":', "an operation's second argument"],
    ['{ "replacesPreview":', "an operation's second argument"],
    ['{ "history":', "an operation's second argument"],
    ['{ "bg":', 'a prop'],
    ['{ "width":', 'a size'],
    ['{ "id": "key", "node"', 'an entry of meta.panels'],
    ['{ "id": "settings", "module"', 'an entry of meta.panels'],
    ['{ "id": "page", "closable"', 'an entry of meta.panels'],
    ['{ "right": { "frame"', 'the value of meta.edges'],
    [
      '{ "$queries": { "produced": { "entity": { "$": "recordTypes.interpretable" }, "scope"',
      'its local is declared above it',
    ],
    [
      '{ "type": "we-modal", "props": { "size": "lg", "close": { "$setLocal": "composeOpen"',
      'its local is declared above it',
    ],
    ['{ "type": "$if", "props": { "condition": { "$": "local.display.mediaRelation', 'its local is declared above it'],
    ['{ "$invoke": "ops.core.example"', 'an operation that does not exist, for the shape of a call'],
    ['{ "type": "we-drop-zone"', "the Pocket's own panel, which may call an action its module keeps private"],
  ];

  const live = contextJson as unknown as ContextData;
  const sections = referenceSections({
    ...(contextJson as unknown as AssembledContext),
    fragments: {
      schemaOperators: schemaOperators([], []),
      designSystemProps,
      stores: generateStoresText(live.storeEntries),
      storePatterns,
      recipes,
      patterns,
      routing,
      panels,
      rules,
    },
  });
  const texts: Record<string, string> = {
    ...Object.fromEntries(Object.entries(sections).filter(([, text]) => typeof text === 'string')),
    contributionSurfaces,
    ...devPatterns,
  } as Record<string, string>;

  const oneLine = (text: string) => text.replace(/\s+/g, ' ');
  const examples = Object.entries(texts).flatMap(([section, text]) =>
    examplesIn(text).map((example) => ({ ...example, section, line: oneLine(example.text) })),
  );
  const fragmentOf = (line: string) => FRAGMENTS.find(([starts]) => line.startsWith(starts));
  const complete = examples.filter(
    (example) => !example.lead.includes('WRONG') && !isShorthand(example) && !fragmentOf(example.line),
  );
  const known = {
    ...withEntities(context, STAND_INS.entities),
    storeNames: new Set([...context.storeNames, ...STAND_INS.stores]),
    componentNames: new Set([...context.componentNames, ...STAND_INS.components]),
  };

  const faultsIn = (node: Json) => {
    const found = [...validateStructure(node).errors, ...validateSemantic(node, known).errors];
    return found.map((fault) => `${fault.path}: ${fault.message}`);
  };

  it('is JSON', () => {
    expect(complete.filter((example) => !example.value).map(({ section, line }) => `${section}: ${line}`)).toEqual([]);
  });

  it('is something a template can hold, or is marked as a fragment', () => {
    const unplaced = complete.filter((example) => example.value && !asNode(example.value));
    expect(unplaced.map(({ section, line }) => `${section}: ${line}`)).toEqual([]);
  });

  it('passes the validator', () => {
    const refused = complete.flatMap(({ section, line, value }) => {
      const node = value && asNode(value);
      const faults = node ? faultsIn(node) : [];
      return faults.length ? [{ section, example: line, faults }] : [];
    });
    expect(refused).toEqual([]);
    expect(complete.length).toBeGreaterThan(100);
  });

  it('marks no fragment that is not there', () => {
    const unused = FRAGMENTS.filter(([starts]) => !examples.some((example) => example.line.startsWith(starts)));
    expect(unused).toEqual([]);
  });

  it('refuses what the validator does, when written as an example', () => {
    const faults = (text: string) => examplesIn(text).flatMap((example) => faultsIn(asNode(example.value!)!));
    expect(faults('{ "$query": { "entity": "Channel", "dataset": { "$": "currentDataset" } } }')).not.toEqual([]);
    expect(faults('{ "type": "we-text", "props": { "size": "600" } }')).not.toEqual([]);
    expect(faults('{ "$": "spaceSettings.notAMember" }')).not.toEqual([]);
    expect(faults('{ "type": "we-text", "props": { "fontSize": "600" } }')).toEqual([]);
  });
});
