import { describe, expect, it } from 'vitest';

import { zRouteSchema, zSchemaNode, zSchemaProp, zTemplateMeta, zTemplateSchema } from '../src/zodSchemas';

describe('zodSchemas', () => {
  // --- SchemaNode ---
  it('parses a minimal schema node', () => {
    const node = { type: 'div' };
    expect(() => zSchemaNode.parse(node)).not.toThrow();
  });

  it('takes a node theme with every key a theme has — a sized type role, a button’s hover', () => {
    const node = {
      type: 'Column',
      theme: {
        typeStyles: { overline: { size: '200', weight: 700 } },
        components: { button: { variants: { outline: { hover: { fill: 'accent', text: 'on-accent' } } } } },
      },
    };
    expect(() => zSchemaNode.parse(node)).not.toThrow();
  });

  it('takes the parts a component reads and the new states, and refuses a part or key that does nothing', () => {
    const theme = (components: unknown) => zSchemaNode.safeParse({ type: 'Column', theme: { components } });
    expect(
      theme({
        switch: { parts: { thumb: { fill: 'text', width: '14px' }, track: { selected: { fill: 'green' } } } },
        tab: {
          selected: { fill: 'surface', borderWidth: '3px' },
          focus: { shadow: 'sm' },
          disabled: { text: 'text-faint' },
        },
      }).success,
    ).toBe(true);
    const wrongPart = theme({ switch: { parts: { knob: { fill: 'text' } } } });
    expect(wrongPart.success).toBe(false);
    expect(wrongPart.error?.issues[0].message).toContain('it has track, thumb');
    expect(theme({ switch: { parts: { thumb: { padding: '2px' } } } }).success).toBe(false);
    expect(theme({ checkbox: { parts: { check: { selected: { fill: 'accent' } } } } }).success).toBe(false);
    expect(theme({ badge: { parts: { base: { fill: 'accent' } } } }).success).toBe(false);
    expect(theme({ input: { borderSides: 'top bottom', borderStyle: 'dashed' } }).success).toBe(true);
    expect(theme({ input: { borderSides: 'underneath' } }).success).toBe(false);
    expect(theme({ input: { borderStyle: 'groove' } }).success).toBe(false);
  });

  it('takes a leaveGuard of `when` and `message`, and nothing else', () => {
    const guarded = (leaveGuard: unknown) => zSchemaNode.safeParse({ type: 'Column', leaveGuard }).success;
    expect(guarded({ when: { $: "local.draft != ''" } })).toBe(true);
    expect(guarded({ when: { $: "local.draft != ''" }, message: 'Your note is not saved.' })).toBe(true);
    expect(guarded({ message: 'Your note is not saved.' })).toBe(false);
    expect(guarded({ when: true, message: 3 })).toBe(false);
    expect(guarded({ when: true, onLeave: { $invoke: 'x.y' } })).toBe(false);
  });

  it('parses a schema node with no type (fragment)', () => {
    const node = { children: [{ type: 'div' }] };
    expect(() => zSchemaNode.parse(node)).not.toThrow();
  });

  it('parses a schema node with all optional fields', () => {
    const node = {
      type: 'Column',
      props: { gap: 300, label: 'hello' },
      slots: { header: { type: 'we-text' } },
      slot: 'content',
      routes: [{ type: 'Page', path: '/home' }],
      children: [{ type: 'we-button' }, 'plain text'],
    };
    expect(() => zSchemaNode.parse(node)).not.toThrow();
  });

  it('parses deeply nested children', () => {
    const node = {
      type: 'a',
      children: [{ type: 'b', children: [{ type: 'c', children: [{ type: 'd' }] }] }],
    };
    expect(() => zSchemaNode.parse(node)).not.toThrow();
  });

  it('takes an expression among the children, and no other token', () => {
    expect(() => zSchemaNode.parse({ type: 'Column', children: ['text', { $: 'post.title' }] })).not.toThrow();
    const refused = (child: unknown) => {
      const result = zSchemaNode.safeParse({ type: 'Column', children: ['text', { type: 'Row', children: [child] }] });
      expect(result.success, JSON.stringify(child)).toBe(false);
      return result.error!.issues[0]!;
    };
    for (const handler of [
      { $invoke: 'identity.markRead' },
      { $setLocal: 'open', value: true },
      { $toggleLocal: 'open' },
      { $resetLocal: '$scope' },
      { $if: { condition: true, then: { $toggleLocal: 'open' } } },
    ]) {
      const issue = refused(handler);
      expect(issue.path).toEqual(['children', 1, 'children', 0]);
      expect(issue.message).toContain('event prop');
    }
    expect(refused({ $query: { entity: 'Post' } }).message).toContain('$queries');
    expect(refused({ $storee: 'x' }).message).toContain('is not a token');
    // A node carrying $-keys of its own is still a node.
    expect(() =>
      zSchemaNode.parse({
        type: 'Column',
        children: [{ type: 'Row', $localState: { a: { type: 'string', initial: '' } } }],
      }),
    ).not.toThrow();
  });

  it('rejects unknown properties (strict)', () => {
    const node = { type: 'div', unknown: 1 };
    expect(() => zSchemaNode.parse(node)).toThrow();
  });

  // --- SchemaProp ---
  it('accepts all SchemaProp union arms', () => {
    expect(() => zSchemaProp.parse('hello')).not.toThrow(); // string
    expect(() => zSchemaProp.parse(42)).not.toThrow(); // number
    expect(() => zSchemaProp.parse(true)).not.toThrow(); // boolean
    expect(() => zSchemaProp.parse(undefined)).not.toThrow(); // undefined
    expect(() => zSchemaProp.parse({ $: 'x.y' })).not.toThrow(); // expression
    expect(() => zSchemaProp.parse(['a', 1, true])).not.toThrow(); // array
  });

  it('accepts token objects as SchemaProp records', () => {
    expect(() => zSchemaProp.parse({ $: 'userStore.name' })).not.toThrow();
    expect(() => zSchemaProp.parse({ $invoke: 'navigation.navigate', args: ['/'] })).not.toThrow();
    expect(() =>
      zSchemaProp.parse({ $if: { condition: { $: 'local.ok' }, then: { $invoke: 'a.b' }, else: { $invoke: 'c.d' } } }),
    ).not.toThrow();
  });

  // --- TemplateMeta ---
  it('parses valid TemplateMeta', () => {
    expect(() => zTemplateMeta.parse({ name: 'T', description: 'd', icon: 'i' })).not.toThrow();
  });

  it('rejects TemplateMeta with missing fields', () => {
    expect(() => zTemplateMeta.parse({ name: 'T' })).toThrow();
    expect(() => zTemplateMeta.parse({})).toThrow();
  });

  it('rejects TemplateMeta with extra fields (strict)', () => {
    expect(() => zTemplateMeta.parse({ name: 'T', description: 'd', icon: 'i', extra: true })).toThrow();
  });

  it('accepts how an app frames the panels at its edges, and only a frame it knows', () => {
    const meta = { name: 'T', description: 'd', icon: 'i' };
    expect(() => zTemplateMeta.parse({ ...meta, edges: { right: { frame: 'flush' } } })).not.toThrow();
    expect(() => zTemplateMeta.parse({ ...meta, edges: { right: { frame: 'glass' } } })).toThrow();
    expect(() => zTemplateMeta.parse({ ...meta, edges: { middle: { frame: 'flush' } } })).toThrow();
  });

  // --- TemplateSchema ---
  it('requires a template to say its format version', () => {
    // A reader supplies it for one stored without (readTemplate); the format itself requires it.
    const template = {
      meta: { name: 'T', description: 'd', icon: 'i' },
      type: 'root',
    };
    expect(() => zTemplateSchema.parse(template)).toThrow();
    expect(() => zTemplateSchema.parse({ ...template, schemaVersion: 1 })).not.toThrow();
  });

  it('parses a template schema with id and schemaVersion', () => {
    const template = {
      id: 'tmpl-1',
      schemaVersion: 1,
      meta: { name: 'T', description: 'd', icon: 'i' },
      type: 'root',
    };
    expect(() => zTemplateSchema.parse(template)).not.toThrow();
  });

  it('rejects template schema without meta', () => {
    expect(() => zTemplateSchema.parse({ type: 'root' })).toThrow();
  });

  it('rejects template schema with extra fields (strict)', () => {
    const template = {
      schemaVersion: 1,
      meta: { name: 'T', description: 'd', icon: 'i' },
      type: 'root',
      bogus: 123,
    };
    expect(() => zTemplateSchema.parse(template)).toThrow();
  });

  // --- RouteSchema ---
  it('parses a valid route schema', () => {
    const route = { type: 'Page', path: '/home' };
    expect(() => zRouteSchema.parse(route)).not.toThrow();
  });

  it('rejects route schema without path', () => {
    expect(() => zRouteSchema.parse({ type: 'Page' })).toThrow();
  });

  it('rejects route schema with extra fields (strict)', () => {
    expect(() => zRouteSchema.parse({ type: 'Page', path: '/', extra: 1 })).toThrow();
  });

  // --- local reads / $setLocal tokens ---
  it('reads a local through an expression', () => {
    expect(() => zSchemaProp.parse({ $: 'local.name' })).not.toThrow();
  });

  it('accepts $setLocal with an expression value', () => {
    expect(() => zSchemaProp.parse({ $setLocal: 'name', value: { $: 'event.target.value' } })).not.toThrow();
  });

  it('accepts $setLocal with a literal value', () => {
    expect(() => zSchemaProp.parse({ $setLocal: 'name', value: 'hello' })).not.toThrow();
  });

  it('accepts $setLocal with merge', () => {
    expect(() => zSchemaProp.parse({ $setLocal: 'location', merge: { city: { $: 'event.detail' } } })).not.toThrow();
  });

  it('rejects $setLocal with neither value nor merge', () => {
    expect(() => zSchemaProp.parse({ $setLocal: 'name' })).toThrow();
  });

  // --- $toggleLocal ---
  it('accepts $toggleLocal token as SchemaProp', () => {
    expect(() => zSchemaProp.parse({ $toggleLocal: 'showComments' })).not.toThrow();
  });

  it('rejects $toggleLocal with empty string', () => {
    expect(() => zSchemaProp.parse({ $toggleLocal: '' })).toThrow();
  });

  it('rejects $toggleLocal with extra keys (strict)', () => {
    expect(() => zSchemaProp.parse({ $toggleLocal: 'name', extra: true })).toThrow();
  });

  // --- $localState on SchemaNode ---
  it('accepts SchemaNode with $localState declaration', () => {
    const node = {
      type: 'Column',
      $localState: {
        name: { type: 'string', initial: '' },
        loading: { type: 'boolean', initial: false },
        count: { type: 'number', initial: 0 },
      },
    };
    expect(() => zSchemaNode.parse(node)).not.toThrow();
  });

  it('accepts $localState with file type and null initial', () => {
    const node = {
      type: 'Column',
      $localState: {
        thumbnail: { type: 'file', initial: null },
      },
    };
    expect(() => zSchemaNode.parse(node)).not.toThrow();
  });

  it('rejects $localState with invalid field type', () => {
    const node = {
      type: 'Column',
      $localState: { name: { type: 'object', initial: {} } },
    };
    expect(() => zSchemaNode.parse(node)).toThrow();
  });

  it('rejects $localState with missing initial', () => {
    const node = {
      type: 'Column',
      $localState: { name: { type: 'string' } },
    };
    expect(() => zSchemaNode.parse(node)).toThrow();
  });

  // --- Validation tokens ---

  it('reads validation state through the expression functions', () => {
    expect(() => zSchemaProp.parse({ $: "error('name')" })).not.toThrow();
    expect(() => zSchemaProp.parse({ $: 'formValid()' })).not.toThrow();
  });

  it('accepts $touch token with field name', () => {
    expect(() => zSchemaProp.parse({ $touch: 'name' })).not.toThrow();
  });

  it('accepts $touch token with $all', () => {
    expect(() => zSchemaProp.parse({ $touch: '$all' })).not.toThrow();
  });

  it('accepts $resetLocal token', () => {
    expect(() => zSchemaProp.parse({ $resetLocal: '$scope' })).not.toThrow();
  });

  it('accepts $resetLocal naming one field', () => {
    expect(zSchemaProp.safeParse({ $resetLocal: 'email' }).success).toBe(true);
    expect(zSchemaProp.safeParse({ $resetLocal: '' }).success).toBe(false);
  });

  it('rejects $resetLocal with extra keys', () => {
    expect(() => zSchemaProp.parse({ $resetLocal: '$scope', extra: true })).toThrow();
  });

  // --- Validation rules in $localState ---

  it('accepts $localState with validate rules', () => {
    const node = {
      type: 'Column',
      $localState: {
        name: {
          type: 'string',
          initial: '',
          validate: [{ rule: 'required' }, { rule: 'minLength', value: 3 }],
        },
      },
    };
    expect(() => zSchemaNode.parse(node)).not.toThrow();
  });

  it('accepts $localState with custom messages', () => {
    const node = {
      type: 'Column',
      $localState: {
        email: {
          type: 'string',
          initial: '',
          validate: [
            { rule: 'required', message: 'Email is required' },
            { rule: 'pattern', value: '^[^@]+@[^@]+$', message: 'Invalid email' },
          ],
        },
      },
    };
    expect(() => zSchemaNode.parse(node)).not.toThrow();
  });

  it('accepts $localState with match rule', () => {
    const node = {
      type: 'Column',
      $localState: {
        confirmPassword: {
          type: 'string',
          initial: '',
          validate: [{ rule: 'match', field: 'password', message: 'Passwords must match' }],
        },
      },
    };
    expect(() => zSchemaNode.parse(node)).not.toThrow();
  });

  it('accepts $localState with all rule types', () => {
    const node = {
      type: 'Column',
      $localState: {
        field: {
          type: 'string',
          initial: '',
          validate: [
            { rule: 'required' },
            { rule: 'minLength', value: 1 },
            { rule: 'maxLength', value: 100 },
            { rule: 'min', value: 0 },
            { rule: 'max', value: 999 },
            { rule: 'pattern', value: '.*' },
            { rule: 'match', field: 'other' },
          ],
        },
      },
    };
    expect(() => zSchemaNode.parse(node)).not.toThrow();
  });

  it('rejects invalid rule name', () => {
    const node = {
      type: 'Column',
      $localState: {
        name: {
          type: 'string',
          initial: '',
          validate: [{ rule: 'invalid' }],
        },
      },
    };
    expect(() => zSchemaNode.parse(node)).toThrow();
  });

  it('rejects minLength without value', () => {
    const node = {
      type: 'Column',
      $localState: {
        name: {
          type: 'string',
          initial: '',
          validate: [{ rule: 'minLength' }],
        },
      },
    };
    expect(() => zSchemaNode.parse(node)).toThrow();
  });

  it('accepts $localState without validate (backwards compatible)', () => {
    const node = {
      type: 'Column',
      $localState: {
        name: { type: 'string', initial: '' },
      },
    };
    expect(() => zSchemaNode.parse(node)).not.toThrow();
  });
});
