/**
 * A template's messages: its own words in more than one language, and the reader `t()` answers with.
 * See `docs/spec/template/messages.md`.
 *
 * The reader is here, beside the shape, rather than in a host: picking a table, a plural form and
 * filling placeholders is the same on every host, and the function-catalog vectors pin it, so a
 * second host implements it from the spec and checks it against the same cases.
 */

import { type Expr, isExpressionToken, parseExpression, walkExpr } from '@we/expressions';

/** The plural forms a message may give, by CLDR category. `other` is required. */
export const PLURAL_FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;
export type PluralForm = (typeof PLURAL_FORMS)[number];

/** A message: text with `{name}` placeholders, or one per plural form. */
export type Message = string | ({ other: string } & Partial<Record<PluralForm, string>>);

/** One language's table: key to message. */
export type MessageTable = Record<string, Message>;

/** `meta.messages`: BCP 47 tag to table. */
export type TemplateMessages = Record<string, MessageTable>;

/** What a render pass holds for `t()`: the template's tables and the language it is written in. */
export interface MessageScope {
  messages: TemplateMessages;
  language?: string;
}

const KEY = /^[A-Za-z][A-Za-z0-9._]*$/;

/** Whether a key is well formed: a letter, then letters, digits, `.` and `_`. */
export function isMessageKey(key: string): boolean {
  return KEY.test(key);
}

/** What is wrong with a `meta.messages`, one sentence each; empty when it is well formed. */
export function messagesProblems(messages: unknown): string[] {
  if (!messages || typeof messages !== 'object' || Array.isArray(messages))
    return ['messages must be an object of language to table'];
  const problems: string[] = [];
  for (const [tag, table] of Object.entries(messages)) {
    if (!table || typeof table !== 'object' || Array.isArray(table)) {
      problems.push(`messages.${tag} must be a table of key to message`);
      continue;
    }
    for (const [key, message] of Object.entries(table as Record<string, unknown>)) {
      if (!isMessageKey(key)) problems.push(`messages.${tag}: "${key}" is not a message key`);
      if (typeof message === 'string') continue;
      if (!message || typeof message !== 'object' || Array.isArray(message)) {
        problems.push(`messages.${tag}.${key} must be text or plural forms`);
        continue;
      }
      const forms = Object.entries(message as Record<string, unknown>);
      if (!('other' in message)) problems.push(`messages.${tag}.${key} has no "other" form`);
      for (const [form, text] of forms) {
        if (!(PLURAL_FORMS as readonly string[]).includes(form))
          problems.push(`messages.${tag}.${key}: "${form}" is not a plural form`);
        else if (typeof text !== 'string') problems.push(`messages.${tag}.${key}.${form} must be text`);
      }
    }
  }
  return problems;
}

const lower = (tag: string) => tag.toLowerCase();
const baseOf = (tag: string) => lower(tag).split('-')[0];

/** The table `key` is read from, and its language: see "The table" in the spec. */
function tableFor(scope: MessageScope, key: string, languages: readonly string[]): [string, MessageTable] | null {
  const tables = Object.entries(scope.messages);
  const holding = (match: (tag: string) => boolean) =>
    tables.find(([tag, table]) => match(tag) && Object.prototype.hasOwnProperty.call(table, key));
  for (const wanted of languages) {
    const exact = holding((tag) => lower(tag) === lower(wanted));
    if (exact) return exact;
  }
  for (const wanted of languages) {
    const base = holding((tag) => lower(tag) === baseOf(wanted));
    if (base) return base;
  }
  const own = scope.language;
  return own ? (holding((tag) => lower(tag) === lower(own)) ?? null) : null;
}

const pluralRules = new Map<string, Intl.PluralRules>();
function pluralForm(language: string, count: number): PluralForm {
  let rules = pluralRules.get(language);
  if (!rules) {
    try {
      rules = new Intl.PluralRules(language);
    } catch {
      rules = new Intl.PluralRules('en');
    }
    pluralRules.set(language, rules);
  }
  return rules.select(count);
}

function asText(value: unknown, language: string): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') {
    try {
      return new Intl.NumberFormat(language).format(value);
    } catch {
      return String(value);
    }
  }
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}

/** Fill `{name}` placeholders; `{{` and `}}` are literal braces; a missing argument stays as written. */
function fill(text: string, args: Record<string, unknown>, language: string): string {
  return text.replace(/\{\{|\}\}|\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, name: string | undefined) => {
    if (match === '{{') return '{';
    if (match === '}}') return '}';
    return name !== undefined && Object.prototype.hasOwnProperty.call(args, name)
      ? asText(args[name], language)
      : match;
  });
}

/**
 * `t({ key, args })`: the message `key` in the first of `languages` that has it, its plural form
 * chosen by `args.count`, its placeholders filled. The key itself when no table holds it; `''` for a
 * key that is not a string. Total.
 */
export function translate(
  options: unknown,
  scope: MessageScope | null | undefined,
  languages: readonly string[],
): string {
  const { key, args } = (options && typeof options === 'object' ? options : {}) as { key?: unknown; args?: unknown };
  if (typeof key !== 'string') return '';
  const found = scope?.messages && typeof scope.messages === 'object' ? tableFor(scope, key, languages) : null;
  if (!found) return key;
  const [language, table] = found;
  const values = args && typeof args === 'object' && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
  const message = table[key];
  let text: unknown = message;
  if (message && typeof message === 'object') {
    const count = values.count;
    const forms = message as Record<string, unknown>;
    const form = typeof count === 'number' && Number.isFinite(count) ? pluralForm(language, count) : 'other';
    text = typeof forms[form] === 'string' ? forms[form] : forms.other;
  }
  return typeof text === 'string' ? fill(text, values, language) : key;
}

/**
 * The keys a template's `t()` calls name as literals, with where each is: what a validator checks
 * against the template's own table. A key computed at run time is not judged here.
 */
export function messageKeysCalled(schema: unknown): Map<string, string> {
  const keys = new Map<string, string>();
  const walk = (value: unknown, path: string): void => {
    if (Array.isArray(value)) {
      value.forEach((entry, i) => walk(entry, `${path}[${i}]`));
      return;
    }
    if (!value || typeof value !== 'object') return;
    const node = value as Record<string, unknown>;
    if (isExpressionToken(node)) {
      try {
        walkExpr(parseExpression(node.$), (expr: Expr) => {
          if (expr.kind !== 'call' || expr.callee !== 't' || expr.receiver) return;
          const options = expr.args[0];
          if (options?.kind !== 'object') return;
          const key = options.entries.find((entry) => entry.key === 'key')?.value;
          if (key?.kind === 'literal' && typeof key.value === 'string' && !keys.has(key.value))
            keys.set(key.value, path);
        });
      } catch {
        // A syntax error is reported by the expression check.
      }
      return;
    }
    for (const [name, entry] of Object.entries(node)) if (name !== 'meta') walk(entry, path ? `${path}.${name}` : name);
  };
  walk(schema, '');
  return keys;
}
