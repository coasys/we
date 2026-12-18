import { describe, expect, it } from 'vitest';

import { readTemplate, TEMPLATE_SCHEMA_VERSION, templateVersionProblem } from '../src/templateFormat';
import { validateStructure } from '../src/validators';

const meta = { name: 'T', description: 'd', icon: 'i' };

describe("a template's format version", () => {
  it('reads a template stored without one as format 1, converted to the format this build writes', () => {
    expect(readTemplate({ meta, type: 'Column' }).schemaVersion).toBe(TEMPLATE_SCHEMA_VERSION);
    expect(readTemplate({ meta, type: 'Column', schemaVersion: 1 }).schemaVersion).toBe(TEMPLATE_SCHEMA_VERSION);
    expect(readTemplate({ meta, type: 'Column', schemaVersion: TEMPLATE_SCHEMA_VERSION }).schemaVersion).toBe(
      TEMPLATE_SCHEMA_VERSION,
    );
  });

  it('lets a template without one through the structural check, read as format 1', () => {
    expect(validateStructure({ meta, type: 'Column' }).valid).toBe(true);
    expect(validateStructure({ schemaVersion: 1, meta, type: 'Column' }).valid).toBe(true);
  });

  it('refuses a newer format before judging anything else about it', () => {
    // The shape below is broken too; only the version is reported, since a newer format may have changed the shape.
    const newer = TEMPLATE_SCHEMA_VERSION + 1;
    const result = validateStructure({ schemaVersion: newer, meta, type: 'Column', children: 'not a list' });
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual([
      { path: 'schemaVersion', message: expect.stringContaining(`template format ${newer}`), severity: 'error' },
    ]);
  });

  it('refuses a version that is not a whole number from 1', () => {
    for (const version of [0, 1.5, '1', null]) {
      expect(templateVersionProblem({ schemaVersion: version, meta, type: 'Column' }), String(version)).toContain(
        'whole number',
      );
    }
  });

  it('says nothing about a fragment, which has no version of its own', () => {
    expect(validateStructure({ type: 'Column', schemaVersion: 9 }).valid).toBe(false);
    expect(templateVersionProblem({ type: 'Column' })).toBeNull();
  });
});
