import { describe, expect, it } from 'vitest';

import { contextData } from './generated/contextData';
import { messageKeysCalled, messagesProblems, translate } from './messages';
import { buildValidationContext, validateSemantic } from './semanticValidation';
import { zTemplateMeta } from './zodSchemas';

const scope = {
  language: 'en',
  messages: {
    en: {
      welcome: 'Welcome back, {name}',
      entries: { one: '{count} entry', other: '{count} entries' },
      braces: 'Write {{name}} for {name}',
      onlyEn: 'Only in English',
    },
    'en-GB': { colour: 'Colour' },
    cy: {
      welcome: 'Croeso nôl, {name}',
      entries: { one: '{count} cofnod', two: '{count} gofnod', other: '{count} cofnod' },
    },
  },
};

describe('translate', () => {
  it('reads the first of the viewer languages that holds the key, then the base language, then the template’s own', () => {
    expect(translate({ key: 'welcome', args: { name: 'Ada' } }, scope, ['cy', 'en'])).toBe('Croeso nôl, Ada');
    expect(translate({ key: 'onlyEn' }, scope, ['cy'])).toBe('Only in English');
    expect(translate({ key: 'welcome', args: { name: 'Ada' } }, scope, ['cy-GB'])).toBe('Croeso nôl, Ada');
    expect(translate({ key: 'colour' }, scope, ['EN-gb'])).toBe('Colour');
    expect(translate({ key: 'welcome', args: { name: 'Ada' } }, scope, ['fr'])).toBe('Welcome back, Ada');
  });

  it('picks a plural form by count with the table’s language rules, falling back to other', () => {
    expect(translate({ key: 'entries', args: { count: 1 } }, scope, ['en'])).toBe('1 entry');
    expect(translate({ key: 'entries', args: { count: 1200 } }, scope, ['en'])).toBe('1,200 entries');
    expect(translate({ key: 'entries', args: { count: 2 } }, scope, ['cy'])).toBe('2 gofnod');
    expect(translate({ key: 'entries', args: { count: 6 } }, scope, ['cy'])).toBe('6 cofnod');
    expect(translate({ key: 'entries' }, scope, ['en'])).toBe('{count} entries');
  });

  it('fills placeholders, keeps a missing one as written and reads doubled braces as literal', () => {
    expect(translate({ key: 'braces', args: { name: 'x' } }, scope, ['en'])).toBe('Write {name} for x');
    expect(translate({ key: 'welcome' }, scope, ['en'])).toBe('Welcome back, {name}');
  });

  it('is total: an unknown key is itself, a non-string key is empty, no scope is the key', () => {
    expect(translate({ key: 'missing' }, scope, ['en'])).toBe('missing');
    expect(translate({ key: 3 }, scope, ['en'])).toBe('');
    expect(translate(null, scope, ['en'])).toBe('');
    expect(translate({ key: 'welcome' }, null, ['en'])).toBe('welcome');
  });
});

describe('messagesProblems', () => {
  it('accepts the spec’s shape', () => {
    expect(messagesProblems(scope.messages)).toEqual([]);
  });

  it('names each thing wrong', () => {
    expect(messagesProblems([])).toHaveLength(1);
    expect(
      messagesProblems({ en: { '1bad': 'x', plural: { one: 'a' }, form: { other: 'a', lots: 'b' }, num: 3 } }),
    ).toEqual([
      'messages.en: "1bad" is not a message key',
      'messages.en.plural has no "other" form',
      'messages.en.form: "lots" is not a plural form',
      'messages.en.num must be text or plural forms',
    ]);
  });
});

describe('the validator', () => {
  const template = (messages: unknown, text: string) => ({
    schemaVersion: 2,
    meta: { name: 'T', description: '', icon: '', language: 'en', messages },
    type: 'Column',
    children: [{ type: 'we-text', children: [{ $: text }] }],
  });
  const warnings = (node: object) =>
    validateSemantic(node as never, buildValidationContext(contextData))
      .errors.filter((e) => e.message.includes('t() names'))
      .map((e) => e.message);

  it('collects the literal keys t() names, and only those', () => {
    const keys = messageKeysCalled(template({}, "t({ key: 'a' }) + t({ key: local.k }) + x.t({ key: 'b' })"));
    expect([...keys.keys()]).toEqual(['a']);
  });

  it('warns on a key the template’s own table does not hold', () => {
    expect(warnings(template({ en: { a: 'A' } }, "t({ key: 'a' })"))).toEqual([]);
    expect(warnings(template({ en: { a: 'A' }, cy: { b: 'B' } }, "t({ key: 'b' })"))).toEqual([
      't() names the message "b", which the "en" table (meta.language) does not hold, so it draws as the key.',
    ]);
  });

  it('refuses a malformed table in meta', () => {
    const meta = { name: 'T', description: '', icon: '' };
    expect(
      zTemplateMeta.safeParse({ ...meta, messages: { en: { a: 'A', n: { one: 'x', other: 'y' } } } }).success,
    ).toBe(true);
    expect(zTemplateMeta.safeParse({ ...meta, messages: { en: { n: { one: 'x' } } } }).success).toBe(false);
    expect(zTemplateMeta.safeParse({ ...meta, messages: { en: { '1x': 'A' } } }).success).toBe(false);
  });
});
