/**
 * The core catalog's machine-readable listing agrees with what the reference reads.
 *
 * `catalog/node-props.json` is written by the same step as `componentNodeProps.ts`, from the same
 * value, so a renderer or validator in another language reads the same node props this one does.
 * A hand edit of either, or a generator that wrote only one, fails here.
 */
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { buildCoreCatalog, type CoreCatalog, nextCoreCatalog } from '../../shared/src/catalogs/core';
import { COMPONENT_NODE_PROPS } from '../../shared/src/generated/componentNodeProps';
import { contextData } from '../../shared/src/generated/contextData';

const catalog = JSON.parse(readFileSync(new URL('../catalog/node-props.json', import.meta.url), 'utf8')) as {
  catalog: string;
  version: number;
  nodeProps: Record<string, string[]>;
};

describe('catalog/node-props.json', () => {
  it('is the core catalog’s', () => {
    expect(catalog.catalog).toBe('core');
    expect(catalog.version).toBe(1);
  });

  it('lists the node props the reference reads, component by component', () => {
    expect(catalog.nodeProps).toEqual(COMPONENT_NODE_PROPS);
  });
});

describe('catalog/core.json', () => {
  const core = JSON.parse(readFileSync(new URL('../catalog/core.json', import.meta.url), 'utf8')) as CoreCatalog;
  const built = buildCoreCatalog(contextData, core.version);

  it('is what the design system’s declarations build, so a hand edit fails here', () => {
    expect(core).toEqual(built);
  });

  it('carries the version its own diff steps to: nothing changed since it was written', () => {
    expect(nextCoreCatalog(core, built).version).toBe(core.version);
  });

  it('is a semantic version from 1.0.0', () => {
    expect(core.version).toMatch(/^[1-9]\d*\.\d+\.\d+$/);
  });

  it('agrees with node-props.json for every core element (a module’s components are its own catalog’s)', () => {
    for (const [name, props] of Object.entries(catalog.nodeProps))
      if (core.elements[name]) expect(core.elements[name].nodeProps).toEqual(props);
  });
});
