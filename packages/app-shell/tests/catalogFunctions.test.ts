/**
 * WE's implementations held to the function catalogs they implement.
 *
 * The catalogs are data in `@we/schema-shared`; the code that answers them is in `shared/sources/`,
 * mapped by name. A catalog function with no implementation is a name the validator accepts and the
 * renderer answers with nothing, and an implementation in no catalog is a function no template can
 * declare it needs — so the two lists are one list, checked here.
 */
import { createGraphModule } from '@we/module-graph';
import { FUNCTION_CATALOGS } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { CAPABILITY_GROUPS } from '../src/shared/registries/templateSurface';
import { catalogFunctions, graphModuleFunctions, hostSourceBag } from '../src/shared/sources';

const catalogued = FUNCTION_CATALOGS.flatMap((catalog) => catalog.functions.map((fn) => fn.name));

describe('the catalog functions this host implements', () => {
  it('implement every catalog function, and nothing outside the catalogs', () => {
    expect(Object.keys(catalogFunctions).sort()).toEqual([...catalogued].sort());
    expect(Object.keys(hostSourceBag()).sort()).toEqual([...catalogued].sort());
  });

  it('are in catalogs whose ids are no capability group', () => {
    const groups = new Set(Object.keys(CAPABILITY_GROUPS));
    expect(FUNCTION_CATALOGS.map((catalog) => catalog.id).filter((id) => groups.has(id))).toEqual([]);
  });
});

describe("the graph module's functions", () => {
  it('are declared by the module and answered by this host, name for name', () => {
    const declared = (createGraphModule('<GraphView>', graphModuleFunctions).contributes?.functions ?? []).map(
      (fn) => fn.name,
    );
    expect(declared.sort()).toEqual(Object.keys(graphModuleFunctions).sort());
    // The host's own answer, handed back through the module.
    const lent = createGraphModule('<GraphView>', graphModuleFunctions).contributes?.functions ?? [];
    for (const fn of lent) expect(fn.fn).toBe(graphModuleFunctions[fn.name]);
  });
});
