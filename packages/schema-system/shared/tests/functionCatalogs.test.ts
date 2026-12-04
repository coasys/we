/**
 * The function catalogs as definitions: what makes a flat function name safe to call without saying
 * which catalog it came from, and the generated listing another host reads.
 */
// Registers the renderer's own functions, as the validator does.
import '../src/semanticValidation';

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { listFunctions } from '@we/expressions';
import { describe, expect, it } from 'vitest';

import {
  CATALOG_OF_FUNCTION,
  FUNCTION_CATALOG_OF,
  FUNCTION_CATALOGS,
  renderFunctionCatalogSpec,
} from '../src/catalogs';
import { HOST_CONTRACTS } from '../src/contracts';
import { contextData } from '../src/generated/contextData';

const specDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../docs/spec/host-functions');
const names = FUNCTION_CATALOGS.flatMap((catalog) => catalog.functions.map((fn) => fn.name));

describe('the function catalogs', () => {
  it('name every function once, across every catalog', () => {
    // A call carries no catalog, so a name two catalogs both defined would be a call nobody can place.
    expect(names.length).toBe(new Set(names).size);
    expect(CATALOG_OF_FUNCTION.size).toBe(names.length);
  });

  it('have ids of their own, distinct from every contract id', () => {
    const ids = FUNCTION_CATALOGS.map((catalog) => catalog.id);
    expect(ids.length).toBe(FUNCTION_CATALOG_OF.size);
    const contracts = new Set(HOST_CONTRACTS.map((contract) => contract.id));
    expect(ids.filter((id) => contracts.has(id))).toEqual([]);
  });

  it('are versioned', () => {
    for (const catalog of FUNCTION_CATALOGS) expect(catalog.version, catalog.id).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('take no name the core library or the renderer already answers', () => {
    const library = new Set(listFunctions().map((fn) => fn.name));
    expect(names.filter((name) => library.has(name))).toEqual([]);
  });

  /*
    A module's functions are named with its id first (`pollsTally`), which is what keeps a module
    from lending a catalog's name. That holds only while no catalog function is spelled like one: a
    catalog adding `pollsTally` would collide with the module that already lends it.
  */
  it('reserve no module prefix: no function starts with a shipped module’s id and then a capital', () => {
    const prefixes = (contextData.modules ?? []).map((module) =>
      module.id.replace(/-([a-z0-9])/g, (_, next: string) => next.toUpperCase()),
    );
    expect(prefixes.length).toBeGreaterThan(0);
    const taken = names.filter((name) =>
      prefixes.some((prefix) => name.startsWith(prefix) && /^[A-Z]/.test(name.slice(prefix.length))),
    );
    expect(taken).toEqual([]);
  });

  it('describe every option with a type and a sentence', () => {
    for (const catalog of FUNCTION_CATALOGS)
      for (const fn of catalog.functions) {
        expect(fn.answers, fn.name).not.toBe('');
        expect(fn.example.startsWith(`${fn.name}(`), fn.name).toBe(true);
        for (const option of fn.options) {
          expect(option.type, `${fn.name}.${option.name}`).not.toBe('');
          expect(option.doc, `${fn.name}.${option.name}`).not.toBe('');
        }
      }
  });
});

/*
  The build regenerates these, and CI fails on a tracked file the build changed. This says the same
  thing sooner, in the package's own tests, and names the command.
*/
describe('the function catalogs spec listing', () => {
  const { json, markdown } = renderFunctionCatalogSpec();

  it.each([
    ['functions.json', json],
    ['catalogs.md', markdown],
  ])('%s is what the definitions print — run pnpm --filter @we/schema-shared generate:catalogs', (file, expected) => {
    expect(readFileSync(resolve(specDir, file), 'utf-8')).toBe(expected);
  });
});
