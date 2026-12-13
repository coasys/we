/**
 * Templates declare the element catalogs they draw from, and the validator and the host hold them to
 * it: `catalogs.core` once `requires` says what the template needs of a host, an extension's prefix
 * for any other custom element, a host whose core catalog is out of range refusing the install, and
 * a deprecated element or prop warning where it is named.
 */
import { describe, expect, it } from 'vitest';

import type { ContextData } from '../contextTypes';
import { contextData } from '../generated/contextData';
import { CORE_CATALOG_VERSION } from '../generated/coreCatalog';
import { requiresProblems } from '../requiresShape';
import { buildValidationContext, validateSemantic } from '../semanticValidation';

const ctx = buildValidationContext(contextData);
const issues = (schema: object, context = ctx) =>
  validateSemantic(schema as never, context)
    .errors.filter((e) => e.path.startsWith('meta.requires.catalogs') || e.message.includes('deprecated'))
    .map((e) => `${e.severity}: ${e.message}`);

const template = (requires: object | undefined, children: object[] = [{ type: 'we-text', children: ['Hi'] }]) => ({
  schemaVersion: 2,
  meta: { name: 'T', description: '', icon: '', ...(requires ? { requires } : {}) },
  type: 'Column',
  children,
});

describe('requires.catalogs', () => {
  it('is asked for once requires says what the template needs of a host', () => {
    expect(issues(template({ contracts: {} }))).toEqual([
      'error: Draws Column, from the core catalog, which meta.requires.catalogs does not list. Add "catalogs": { "core": "^1" }.',
    ]);
    expect(issues(template({ catalogs: { core: '^1' }, contracts: {} }))).toEqual([]);
  });

  it('is not asked for of a template that writes no requires, or only modules', () => {
    expect(issues(template(undefined))).toEqual([]);
    expect(issues(template({ modules: { polls: '*' } }))).toEqual([]);
  });

  it('names another custom element’s catalog by its prefix, reading node positions only', () => {
    const tree = [
      { type: 'sl-button', children: ['Go'] },
      // A `type` inside a prop's value is not an element.
      { type: 'we-input', props: { type: 'datetime-local' } },
    ];
    expect(issues(template({ catalogs: { core: '^1' }, contracts: {} }, tree))).toEqual([
      'error: Draws sl-button, from the "sl" element catalog, which meta.requires.catalogs does not list. Add "sl" to it.',
    ]);
    expect(issues(template({ catalogs: { core: '^1', sl: '^2' }, contracts: {} }, tree))).toEqual([]);
  });

  it('reads an element a contract brings as naming that contract, not a catalog', () => {
    const tree = [{ type: 'CredentialField', props: { purpose: 'current' } }];
    const all = (requires: object) =>
      validateSemantic(template(requires, tree) as never, ctx)
        .errors.filter((e) => e.path.startsWith('meta.requires'))
        .map((e) => e.message);
    expect(all({ catalogs: { core: '^1' }, contracts: {} })).toEqual([
      expect.stringContaining('Names the CredentialField element, brought by the "session" contract'),
    ]);
    expect(all({ catalogs: { core: '^1' }, contracts: { session: '^0.2' } })).toEqual([]);
  });

  it('refuses a catalog id that is neither core nor a prefix in use or known', () => {
    expect(issues(template({ catalogs: { core: '^1', widgets: '*' }, contracts: {} }))).toEqual([
      'error: "widgets" is not an element catalog this template uses or this host knows. Catalogs are "core" and an extension\'s element prefix.',
    ]);
  });

  it('is compared with the core catalog the host provides before an install', () => {
    const provides = {
      contracts: new Map(),
      functions: new Map(),
      modules: new Map(),
      parts: new Map(),
      catalogs: new Map([['core', CORE_CATALOG_VERSION]]),
    };
    expect(requiresProblems(template({ catalogs: { core: '^1' } }), provides)).toEqual([]);
    expect(requiresProblems(template({ catalogs: { core: '^2' } }), provides)).toEqual([
      `it needs the element catalog "core" at ^2; this host provides ${CORE_CATALOG_VERSION}`,
    ]);
  });
});

describe('a deprecated element or prop', () => {
  const marked = JSON.parse(JSON.stringify(contextData)) as ContextData;
  const text = marked.primitives.find((p) => p.tagName === 'we-text')!;
  text.deprecated = 'Use we-prose.';
  const variant = text.ownProps.find((p) => p.name === 'variant')!;
  variant.deprecated = '';
  const deprecating = buildValidationContext(marked);

  it('warns where it is named, saying what to use and when it goes', () => {
    expect(
      issues(template(undefined, [{ type: 'we-text', props: { variant: 'body' }, children: ['Hi'] }]), deprecating),
    ).toEqual([
      'warning: "we-text" is deprecated: Use we-prose. It goes at the next major of the core catalog.',
      'warning: "variant" on "we-text" is deprecated. It goes at the next major of the core catalog.',
    ]);
  });
});
