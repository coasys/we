/**
 * The create-account form: one voice and no jump.
 *
 * Each field holds the line its error will take, so "Enter a name" arriving moves nothing below it.
 * The password fields do the same in `CredentialField`; the name field is the one this form owns.
 */
import type { SchemaNode } from '@we/schema-shared';
import { signInForm } from '@we/template-shell';
import { describe, expect, it } from 'vitest';

function find(node: unknown, test: (n: SchemaNode) => boolean, found: SchemaNode[] = []): SchemaNode[] {
  if (Array.isArray(node)) for (const item of node) find(item, test, found);
  else if (node && typeof node === 'object') {
    const n = node as SchemaNode;
    if (typeof n.type === 'string' && test(n)) found.push(n);
    for (const value of Object.values(n)) find(value, test, found);
  }
  return found;
}

describe('the create-account form', () => {
  it('holds the name field’s error line', () => {
    const fields = find(signInForm, (n) => n.type === 'we-form-field' && n.key === 'name');
    expect(fields.length).toBeGreaterThan(0);
    for (const field of fields) expect(field.props?.reserveError).toBe(true);
  });

  it('asks for a name in one plain line', () => {
    expect(JSON.stringify(signInForm)).toContain('Enter a name');
    expect(JSON.stringify(signInForm)).not.toMatch(/[Pp]lease/);
  });
});
