/**
 * The renderer's own functions: the form-state readers — `error()`, `valid()`, `touched()`,
 * `formValid()` — `answered()`, `formatJson()`, `themeSides()`, `seededCover()`, `hueOf()` and `spanningForest()`, registered into the expression library by every
 * renderer.
 *
 * They are not the expression language's core. The form readers answer the renderer's form state,
 * the `$localMeta` a drawn `$localState` scope carries, which exists only where a template is
 * rendered; `answered` reads a read's status, which only a drawing has; `formatJson` lays text out
 * for a person to read, which nothing but a drawing needs. An
 * expression that must mean the same on every host (one checked with `functions: 'core'`) cannot
 * call them, and that is the point of keeping them out of the core library. Nor are they in a
 * function catalog: every renderer provides them, so a template never declares them.
 *
 * Registered by a call rather than as a side effect of importing this file: this package declares
 * no side effects, so a bundler is entitled to drop an import that binds nothing. The two places
 * that need the readers — the handlers that write the same state, and the validator that checks
 * calls against the registry — each call `defineRendererFunctions()`, and the second call is a no-op.
 */
import { hueOfColour, seededCover, seededHue } from '@we/design-utils';
import { defineFunction } from '@we/expressions';
import type { ThemeOverrides } from '@we/themes/presets';
// Not from `presets`, which would bring every preset (the showcase ones named after products) into each build.
import { themeSides, withThemeSide } from '@we/themes/sides';

import type { LocalMetaMap } from './propResolvers/local';
import { spanningForest } from './spanningForest';
import type { ValidationRule } from './types';
import { validateField } from './validation';

let defined = false;

const meta = (context: Record<string, unknown>) => context.$localMeta as LocalMetaMap | undefined;
const fieldName = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A key into an object field: text or a number; anything else means the field itself is judged. */
const isKey = (value: unknown): value is string | number =>
  typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));

/**
 * The messages for one key of an object field, judged against the rules given.
 *
 * Why the rules are passed rather than declared. A form whose fields come from data (a record's
 * declaration) holds its values in one object local, and the names of its keys are not known when
 * the template is written, so they cannot each be a `$localState` field with `validate`. The rules
 * travel with the row that draws the control instead, and the reader judges that one key by them,
 * with the same `validateField` a declared field uses. A `match` rule compares with another key of
 * the same object.
 */
function keyErrors(context: Record<string, unknown>, field: string, key: string | number, rules: unknown): string[] {
  const list = Array.isArray(rules) ? (rules.filter((r) => r && typeof r === 'object') as ValidationRule[]) : [];
  if (list.length === 0) return [];
  const accessor = (context.$local as Record<string, () => unknown> | undefined)?.[field];
  const held = accessor ? accessor() : undefined;
  const object = held !== null && typeof held === 'object' ? (held as Record<string, unknown>) : {};
  return validateField(object[key], list, (other) => object[other]);
}

export function defineRendererFunctions(): void {
  if (defined) return;
  defined = true;

  defineFunction({
    name: 'error',
    category: 'form',
    params: ['field', 'key?', 'rules?'],
    namesLocal: true,
    doc: "A field's first validation message, once it has been touched; empty otherwise. The field is named as a string. With `key`, one key of an object field is judged by the `rules` given (none: no message), still once the field is touched — for a form whose fields come from data and live in one object local.",
    example: "error('recordValues', row.name, row.rules)",
    impl: ([field, key, rules], env) => {
      const name = fieldName(field);
      const entry = meta(env.context)?.[name];
      if (!entry || !entry.touched()) return '';
      if (isKey(key)) return keyErrors(env.context, name, key, rules)[0] ?? '';
      return entry.errors()[0] ?? '';
    },
  });

  defineFunction({
    name: 'valid',
    category: 'form',
    params: ['field', 'key?', 'rules?'],
    namesLocal: true,
    doc: 'Whether every validation rule on the field passes, touched or not. True for a field with no rules. With `key`, whether that key of an object field passes the `rules` given (none: true).',
    example: "valid('recordValues', row.name, row.rules)",
    impl: ([field, key, rules], env) => {
      const name = fieldName(field);
      if (isKey(key)) return keyErrors(env.context, name, key, rules).length === 0;
      const entry = meta(env.context)?.[name];
      return entry ? entry.errors().length === 0 : true;
    },
  });

  defineFunction({
    name: 'touched',
    category: 'form',
    params: ['field'],
    namesLocal: true,
    doc: 'Whether the field has been blurred or marked with $touch.',
    example: "touched('email')",
    impl: ([field], env) => meta(env.context)?.[fieldName(field)]?.touched() ?? false,
  });

  defineFunction({
    name: 'formValid',
    category: 'form',
    params: [],
    doc: 'Whether every validated field in the enclosing $localState scope passes.',
    example: 'formValid()',
    impl: (_args, env) => {
      const map = meta(env.context);
      const fields = env.context.$localScopeFields as string[] | undefined;
      if (!map || !fields) return true;
      return fields.every((name) => (map[name]?.errors().length ?? 0) === 0);
    },
  });

  defineFunction({
    name: 'answered',
    category: 'display',
    params: ['status'],
    doc: "Whether a read has answered: its status (`<name>Status`, beside every query and contract state member) is anything but `loading`. A failed first read has answered, with nothing; tell it apart with `status.state == 'error'`. Anything that is not a status: false.",
    example: 'answered(local.tasksStatus) && !count(local.tasks)',
    impl: ([status]) => answered(status),
  });

  defineFunction({
    name: 'formatJson',
    category: 'display',
    params: ['options'],
    doc: 'A JSON string indented for reading, or the text unchanged when it will not parse, which is the case worth showing rather than swallowing. Options: text. For displaying a stored blob (an extraction pass\u2019s prompt and response); a template has no JSON.stringify of its own.',
    example: 'formatJson({ text: pass.prompt })',
    impl: ([options]) => formatJson(options),
  });

  defineFunction({
    name: 'themeSides',
    category: 'display',
    params: ['theme'],
    doc: "A two-sided theme's sides, each as a theme of its own: { light, dark }, each the theme as worn on that side whichever side the person wears, for drawing both at once (a card cut between them). A theme that states one side has two, its base being the other. The theme as stored text or as parameters. A theme that states neither side, or anything that is not a theme: {}.",
    example: 'themeSides(theme.overrides).dark ? themeSides(theme.overrides).light : theme.overrides',
    impl: ([theme]) => sidesOf(theme),
  });

  defineFunction({
    name: 'seededCover',
    category: 'display',
    params: ['seed', 'hue?'],
    doc: "A cover drawn from an id, for something that has not chosen one: two soft glows over a deep wash in the hue its tile wears (the same twelve hues `we-avatar` draws from an id) and the hue a quarter-turn on, placed by the id. `hue`, a number of degrees, is a hue the thing chose (a space's `hue`), drawn instead of the id's; the glows still sit where the id puts them, and anything but a number is ignored. The same everywhere, for ever; it keeps its lightness in light and dark themes and follows the theme's saturation. A CSS background, for `bgImage`. A seed that is not text: ''.",
    example: 'space.coverImage ? space.coverImage : seededCover(space.id, space.hue)',
    impl: ([seed, hue]) =>
      typeof seed === 'string' && seed ? seededCover(seed, typeof hue === 'number' ? hue : undefined) : '',
  });

  defineFunction({
    name: 'seededHue',
    category: 'display',
    params: ['seed'],
    doc: "The hue, in degrees, that something with this id wears when it has chosen none: the one `we-avatar` draws its tile in and `seededCover` its cover. For showing a space's colour where it has no `hue` of its own: `space.hue ?? seededHue(space.id)`. A seed that is not text: absent.",
    example: 'space.hue ?? seededHue(space.id)',
    impl: ([seed]) => (typeof seed === 'string' && seed ? seededHue(seed) : undefined),
  });

  defineFunction({
    name: 'hueOf',
    category: 'display',
    params: ['colour'],
    doc: "The hue, a whole degree from 0 to 359, of a colour as `we-color-picker` gives one on `change`: a family by name (`teal`, `orange`, `accent`) as its default hue, or any CSS colour (hex, rgb(), hsl(), oklch()) as its OKLCH hue. Neutral, a grey and anything that is not a colour: absent. What a space's `hue` is set from (`ops.core.setSpaceHue`).",
    example: 'hueOf(event.detail)',
    impl: ([colour]) => hueOfColour(colour),
  });

  defineFunction({
    name: 'spanningForest',
    category: 'list',
    params: ['cards', 'links'],
    doc: "One tree out of connections, deciding which card sits under which. `cards` are records with an `id`; `links` are connections (`source`, `target`, `relationshipTypeId`, `createdAt`, `id`). Only a link with no `relationshipTypeId` between two given cards counts, and it puts `target` under `source`. Oldest link first: a link makes a card's parent only when the card has none yet and it closes no cycle, so a newer link never moves a placed card. Every other such link is a reference. Answers { roots, children, references, descendants, cards }: ids, except `cards`, which maps each id to its record; `children[id]`, `references[id]` and `descendants[id]` are absent for a card with none. A card with no such link is not in it. Anything that is not a list reads as [].",
    example: 'spanningForest(local.cards, local.links).children[card.id] ?? []',
    impl: ([cards, links]) => spanningForest(cards, links),
  });
}

/**
 * JSON as a document rather than as a string.
 *
 * An extraction pass stores what the model was asked and what it answered, verbatim, and both arrive
 * as one unbroken line: unreadable at any width, and it turns whatever box it is put in into a
 * one-line trough with a horizontal scrollbar. Indenting is the whole difference. A template cannot
 * do it — the expression library has no `JSON.stringify` — and the alternatives were both worse:
 * storing the indentation would put whitespace into a field that replicates to every member of a
 * space, and teaching a code editor to reformat its own content would be a hidden behaviour.
 *
 * Left alone when it will not parse, deliberately: a model that returned prose, or JSON wrapped in a
 * code fence, is exactly the failure somebody opens the pane to diagnose. Total, like every function
 * an expression can call: anything that is not a string answers with the empty string.
 */
export function formatJson(options: unknown): string {
  const text = (options as { text?: unknown } | undefined)?.text;
  if (typeof text !== 'string' || !text) return '';
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** Whether `status` is a read status other than `loading`. See `ReadStatus`. */
export function answered(status: unknown): boolean {
  if (status === null || typeof status !== 'object') return false;
  const state = (status as { state?: unknown }).state;
  return state === 'ready' || state === 'stale' || state === 'error';
}

/** See `themeSides` above: a theme's two sides, each worn whatever the person's side, or {} with one look. */
export function sidesOf(theme: unknown): Record<string, ThemeOverrides> {
  let parsed: unknown = theme;
  if (typeof theme === 'string') {
    try {
      parsed = JSON.parse(theme);
    } catch {
      return {};
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const overrides = parsed as ThemeOverrides;
  // One side stated is two: the base is the other (Slate states its light side over a dark base).
  if (!themeSides(overrides).length) return {};
  return { light: withThemeSide(overrides, 'light'), dark: withThemeSide(overrides, 'dark') };
}
